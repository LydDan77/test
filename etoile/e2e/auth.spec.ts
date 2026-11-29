import { expect, test, type Page } from "./support/test";
import {
  authForm,
  authFormAlert,
  emailField,
  freshAccount,
  hasSessionCookie,
  nameFields,
  passwordFields,
  signOut,
  signUpFreshAccount,
  submitSignIn,
  submitSignUp,
} from "./support/account";

const WRONG = "That email or password is not right. Check them and try again.";

/** Home's title is its greeting: "Good afternoon, Lydia." By night "Hello, Lydia."; before any plan exists, "Welcome, Lydia." */
const HOME_TITLE = /^(Good (morning|afternoon|evening)|Hello|Welcome), .+\.$/;
const homeHeading = (page: Page) => page.getByRole("heading", { level: 1, name: HOME_TITLE });
const firstName = (account: { name: string }) => account.name.trim().split(/\s+/)[0];

test("landing page offers both ways in", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Étoile", level: 1 })).toBeVisible();
  await expect(page.getByText("Plan it. Share it. Know before you go.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Create an account" })).toHaveAttribute("href", "/sign-up");
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
  expect(errors, errors.join("\n")).toEqual([]);
});

test("health check answers, and says nothing about where the database is", async ({ request }) => {
  for (const path of ["/api/health", "/api/health?verbose"]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const body = await response.json();
    expect(body, path).toMatchObject({ ok: true, app: "etoile" });
    // Never the data directory or the database host: this address needs no sign-in.
    // (In development ?verbose adds the driver's name and the query time, nothing more.)
    expect(body, path).not.toHaveProperty("location");
    expect(JSON.stringify(body), path).not.toMatch(/\.data|\/home|memory:|postgres(ql)?:|@|:\d{4}/i);
    expect(Object.keys(body).sort().join(), path).toMatch(/^app,(driver,)?ok(,queryMs)?$/);
  }
});

test("every response carries the security headers", async ({ request }) => {
  for (const path of ["/", "/sign-in", "/api/health", "/no-such-page-anywhere"]) {
    const headers = (await request.get(path)).headers();
    expect(headers["x-frame-options"], path).toBe("DENY");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
    expect(headers["cross-origin-opener-policy"], path).toBe("same-origin");
    expect(headers["permissions-policy"], path).toContain("camera=()");
    expect(headers["permissions-policy"], path).toContain("microphone=()");
    expect(headers["permissions-policy"], path).toContain("geolocation=()");
    expect(headers["x-powered-by"], path).toBeUndefined();
    const policy = headers["content-security-policy"];
    for (const directive of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"]) {
      expect(policy, `${path}: ${directive}`).toContain(directive);
    }
  }
});

test("the content security policy does not get in the app's own way", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (/content security policy/i.test(message.text())) violations.push(message.text());
  });
  await page.goto("/");
  await page.goto("/sign-up");
  const account = freshAccount();
  await submitSignUp(page, account);
  await expect(homeHeading(page)).toBeVisible();
  // The theme script in <head> ran (it is inline, which the policy has to allow).
  await page.evaluate(() => localStorage.setItem("theme", "dark"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(violations, violations.join("\n")).toEqual([]);
});

test("sign up, land on Home, sign out, sign in again; a wrong password is refused", async ({ page, context }) => {
  const account = freshAccount("Lydia Hartley");
  const sessionCookie = async () => (await context.cookies()).find((c) => c.name.endsWith("etoile_session"));

  // Sign up through the real form.
  await page.goto("/");
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page.getByRole("heading", { name: "Create an account", level: 1 })).toBeVisible();
  await submitSignUp(page, account);

  // Land on Home, signed in, with the name showing.
  await expect(page).toHaveURL("/");
  await expect(homeHeading(page)).toBeVisible();
  await expect(homeHeading(page)).toContainText(firstName(account));
  // The home clock was created from the browser's time zone: it is the first clock on Home,
  // named for a screen reader as "Chicago, home: 2:41 PM, …".
  const browserZone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const city = browserZone === "UTC" ? "UTC" : browserZone.split("/").pop()!.replace(/_/g, " ");
  await expect(page.getByRole("link", { name: new RegExp(`^${city}, home: `) })).toBeVisible();

  // The session cookie is httpOnly, SameSite=Lax and invisible to scripts.
  const cookie = await sessionCookie();
  expect(cookie).toBeDefined();
  expect(cookie!.httpOnly).toBe(true);
  expect(cookie!.sameSite).toBe("Lax");
  expect(cookie!.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(await page.evaluate(() => document.cookie)).not.toContain("etoile_session");

  // Still signed in after a full reload: the session is in the database, not in page state.
  await page.reload();
  await expect(homeHeading(page)).toBeVisible();

  // Someone who is signed in has no use for the auth pages.
  await page.goto("/sign-in");
  await expect(page).toHaveURL("/");
  await expect(homeHeading(page)).toBeVisible();

  // Sign out with the real button (it lives under You): back to the landing page, cookie gone from the browser.
  await page.goto("/you");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(page).toHaveURL("/");
  await expect(homeHeading(page)).toHaveCount(0);
  expect(await sessionCookie()).toBeUndefined();
  // And the token it held is dead on the server too: putting it back signs nobody in.
  await context.addCookies([{ name: cookie!.name, value: cookie!.value, url: "http://localhost" }]);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(homeHeading(page)).toHaveCount(0);
  await context.clearCookies({ name: cookie!.name });

  // A wrong password is refused.
  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
  await submitSignIn(page, { email: account.email, password: "not the password" });
  await expect(authFormAlert(page)).toHaveText(WRONG);
  await expect(page).toHaveURL("/sign-in");
  // The email is still there to correct; nobody is signed in.
  await expect(emailField(page)).toHaveValue(account.email);
  await expect(passwordFields(page)).toHaveValue("");
  expect(await sessionCookie()).toBeUndefined();

  // The right password signs in again.
  await submitSignIn(page, account);
  await expect(page).toHaveURL("/");
  await expect(homeHeading(page)).toBeVisible();
  await expect(homeHeading(page)).toContainText(firstName(account));
  expect(await sessionCookie()).toBeDefined();
});

test("an unknown email gets the same message as a wrong password", async ({ page }) => {
  await page.goto("/sign-in");
  await submitSignIn(page, { email: freshAccount().email, password: "correct horse battery staple" });
  await expect(authFormAlert(page)).toHaveText(WRONG);
  await expect(page).toHaveURL("/sign-in");
});

test("signing up twice with one email is refused", async ({ page }) => {
  const account = await signUpFreshAccount(page);
  await signOut(page);

  await page.goto("/sign-up");
  await submitSignUp(page, { name: "Someone Else", email: account.email.toUpperCase(), password: "another long password" });
  // said once, under the field it is about (and spoken: the sentence is an alert)
  await expect(authFormAlert(page)).toHaveText("An account with this email already exists.");
  await expect(emailField(page)).toHaveAttribute("aria-invalid", "true");
  await expect(page).toHaveURL("/sign-up");
  // What was typed is still there, except the password.
  await expect(nameFields(page)).toHaveValue("Someone Else");
  await expect(passwordFields(page)).toHaveValue("");
});

test("sign-up refuses a password that is too easy to guess", async ({ page }) => {
  await page.goto("/sign-up");
  const account = freshAccount();
  await submitSignUp(page, { ...account, password: "qwertyuiop" });
  // one sentence, under the Password field, and nowhere else on the page (findings A7 and D30:
  // it used to be shown under the field and again, in bold, above the button)
  await expect(authFormAlert(page)).toHaveText("That password is too easy to guess. Try a few words together.");
  await expect(page.getByText("That password is too easy to guess", { exact: false })).toHaveCount(1);
  await expect(passwordFields(page)).toHaveAttribute("aria-invalid", "true");
  const describedBy = await passwordFields(page).getAttribute("aria-describedby");
  await expect(page.locator(`[id="${describedBy}"]`)).toHaveText("That password is too easy to guess. Try a few words together.");
  await expect(page).toHaveURL("/sign-up");
  expect(await hasSessionCookie(page)).toBe(false);
  // The same account with a real password goes through.
  await submitSignUp(page, account);
  await expect(homeHeading(page)).toBeVisible();
});

test("sign-up says what is wrong with each field, once, in the app's own words", async ({ page }) => {
  await page.goto("/sign-up");
  // The browser's own bubbles ("Please lengthen this text to 10 characters or more") are
  // switched off by the form itself: the server checks the same things and answers in a
  // sentence under each field (finding F52).
  await expect(authForm(page)).toBeVisible();
  expect(await authForm(page).evaluate((form: HTMLFormElement) => form.noValidate)).toBe(true);
  await submitSignUp(page, { name: "Short Password", email: "not-an-email", password: "short" });
  await expect(page.getByText("Enter a valid email address.")).toHaveCount(1); // beside the field, and not again above the button
  await expect(page.getByText("Use at least 10 characters.")).toHaveCount(1);
  await expect(emailField(page)).toHaveAttribute("aria-invalid", "true");
  await expect(nameFields(page)).toHaveValue("Short Password");
  // each sentence is an alert of its own, so a screen reader says it the moment it appears
  await expect(authFormAlert(page)).toHaveText(["Enter a valid email address.", "Use at least 10 characters."]);

  // every field empty: three sentences, three fields marked, and still nothing said twice
  await page.goto("/sign-up");
  await expect(authForm(page)).toBeVisible();
  await passwordFields(page).press("Enter");
  await expect(authFormAlert(page)).toHaveText(["Enter your name.", "Enter a valid email address.", "Use at least 10 characters."]);
  await expect(page.getByText("Enter your name.")).toHaveCount(1);
});

test("sign-in keeps its one line above the button: a wrong password belongs to no field", async ({ page }) => {
  await page.goto("/sign-in");
  await submitSignIn(page, { email: "nobody-here@example.com", password: "not the password at all" });
  await expect(authFormAlert(page)).toHaveText("That email or password is not right. Check them and try again.");
  await expect(authForm(page).locator('[aria-invalid="true"]')).toHaveCount(0);
});

test("pages that need an account send a signed-out visitor to sign-in, and back afterwards", async ({ page }) => {
  // src/proxy.ts answers before anything renders: a 307 with the original path in ?next=.
  const response = await page.request.get("/plans/0123456789ab/flights?step=2", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(response.headers()["location"]).toContain("/sign-in?next=%2Fplans%2F0123456789ab%2Fflights%3Fstep%3D2");
  for (const path of ["/plans", "/heads-up", "/you"]) {
    const r = await page.request.get(path, { maxRedirects: 0 });
    expect(r.status(), path).toBe(307);
    expect(r.headers()["location"], path).toContain(`/sign-in?next=${encodeURIComponent(path)}`);
  }
  // Public addresses are not touched by the proxy.
  for (const path of ["/", "/sign-in", "/sign-up", "/api/health"]) {
    expect((await page.request.get(path, { maxRedirects: 0 })).status(), path).toBe(200);
  }

  const account = await signUpFreshAccount(page);
  await signOut(page);

  // Sign-in goes back to where the person was headed.
  await page.goto("/sign-in?next=%2F%3Ffrom%3Dnext%23top");
  await submitSignIn(page, account);
  await expect(page).toHaveURL("/?from=next#top");
  await expect(homeHeading(page)).toBeVisible();

  // Someone already signed in who opens such a link is sent straight on.
  await page.goto("/sign-in?next=%2F%3Fagain%3D1");
  await expect(page).toHaveURL("/?again=1");
});

// Each of these would take the browser to another site if it were used as written. The last
// four start with a single "/" and only turn into "//host" once the dot segment is removed.
const OFF_SITE = [
  "https://evil.example/",
  "//evil.example/",
  "/\\evil.example",
  "javascript:alert(1)",
  "/sign-in?next=/sign-in",
  "/.//evil.example/login",
  "/%2e//evil.example",
  "/plans/..//evil.example",
  "/.//127.0.0.1:3000/api/health",
];

test("the ?next= target cannot send anyone off the site", async ({ page }) => {
  const account = await signUpFreshAccount(page);

  for (const attack of OFF_SITE) {
    await signOut(page);
    await page.goto(`/sign-in?next=${encodeURIComponent(attack)}`);
    await submitSignIn(page, account);
    // Signed in, and still here: the bad target was replaced by Home.
    await expect(homeHeading(page), attack).toBeVisible();
    await expect(page, attack).toHaveURL("/");
  }
});

test("someone who is already signed in is not sent off the site by a ?next= link either", async ({ page, context }) => {
  await signUpFreshAccount(page);
  // If the browser ever asks for evil.example, answer, so that the test sees where it landed
  // instead of a network error.
  let leftTheSite = false;
  await context.route(
    (url) => url.hostname.endsWith("evil.example"),
    async (route) => {
      leftTheSite = true;
      await route.fulfill({ status: 200, contentType: "text/html", body: "<title>EVIL</title>" });
    },
  );

  for (const attack of OFF_SITE) {
    // The sign-in page itself redirects a signed-in visitor to the target, without any form.
    await page.goto(`/sign-in?next=${encodeURIComponent(attack)}`);
    await expect(homeHeading(page), attack).toBeVisible();
    const url = new URL(page.url());
    expect(url.origin, attack).toBe("http://localhost:" + url.port);
    expect(url.hostname, attack).toBe("localhost");
    expect(url.pathname, attack).toBe("/");
  }
  expect(leftTheSite).toBe(false);
  // A real path on the site still works.
  await page.goto("/sign-in?next=%2F%3Ffrom%3Dcontrol");
  await expect(page).toHaveURL("/?from=control");
});

// NOTE: in dev mode (E2E_MODE=dev, the mode this spec is run in while building) this test
// passes with or without the form guard in src/app/layout.tsx: `next dev` answers a plain POST
// with a whole document. It only proves the guard against a production build (`npm run e2e`),
// where without the guard the first half ends on a blank page. Do not read a pass in dev mode
// as "the guard works".
test("a form sent before the page's scripts have loaded still works", async ({ page }, testInfo) => {
  if (process.env.E2E_MODE === "dev") {
    testInfo.annotations.push({ type: "note", description: "dev mode: passes with or without the form guard; meaningful only against a production build" });
  }
  const account = await signUpFreshAccount(page);
  await signOut(page);

  // Hold every script back, as a slow connection would, so the form is sent as a plain POST
  // before React has made the page interactive.
  await page.route("**/_next/static/**/*.js", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });

  // A wrong password: the message appears once the page that came back is interactive.
  await page.goto("/sign-in?next=%2F%3Ffrom%3Dnext", { waitUntil: "domcontentloaded" });
  await submitSignIn(page, { email: account.email, password: "not the password" });
  await expect(authFormAlert(page)).toHaveText(WRONG);
  await expect(emailField(page)).toHaveValue(account.email);

  // The right password: signed in, and taken to where ?next= pointed.
  await page.goto("/sign-in?next=%2F%3Ffrom%3Dnext", { waitUntil: "domcontentloaded" });
  await submitSignIn(page, account);
  await expect(page).toHaveURL("/?from=next");
  await expect(homeHeading(page)).toBeVisible();
});

test("a session cookie that is made up does not sign anyone in", async ({ page, context }) => {
  await context.addCookies([{ name: "etoile_session", value: "forged-forged-forged-forged-forged-forged-f", url: "http://localhost" }]);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(homeHeading(page)).toHaveCount(0);
});

test("the shared steps survive a restyle of the auth form", async ({ page }) => {
  // What a designer may well do: a show-password button, a "Confirm password" field, first and
  // last name apart, and a "Sign in" button in the page header. The steps every feature spec
  // starts with must not care. The real form is rearranged in the browser, then used.
  await page.goto("/sign-up");
  await expect(passwordFields(page)).toHaveCount(1);
  // Wait until React has taken over the form: changing the page before that would be undone.
  await page.waitForFunction(() => {
    const form = document.querySelector("form:has(input[type=password])");
    return !!form && Object.keys(form).some((key) => key.startsWith("__reactProps$"));
  });
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>("form:has(input[type=password])")!;
    const password = form.querySelector<HTMLInputElement>("input[type=password]")!;
    // A show-password button whose name contains "password".
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.setAttribute("aria-label", "Show password");
    toggle.textContent = "Show";
    password.after(toggle);
    // A second password field. (Not sent: it has no name.)
    const confirmLabel = document.createElement("label");
    confirmLabel.textContent = "Confirm password";
    const confirm = document.createElement("input");
    confirm.type = "password";
    confirmLabel.append(confirm);
    toggle.after(confirmLabel);
    // A "Last name" beside the name field, which becomes "First name".
    const name = form.querySelector<HTMLInputElement>("input[name=name]")!;
    name.labels![0].textContent = "First name";
    const lastLabel = document.createElement("label");
    lastLabel.textContent = "Last name";
    const last = document.createElement("input");
    last.id = "restyle-last-name";
    lastLabel.htmlFor = last.id;
    name.after(lastLabel, last);
    // A header with its own "Sign in" and "Create account" buttons.
    const header = document.createElement("header");
    header.innerHTML = '<button type="button">Sign in</button> <button type="button">Create account</button>';
    document.body.prepend(header);
    // And the form's own button says something else now.
    form.querySelector<HTMLButtonElement>("button[type=submit]")!.textContent = "Get started";
  });
  await expect(passwordFields(page)).toHaveCount(2);

  const account = freshAccount("Lydia Hartley");
  await submitSignUp(page, account);
  await expect(homeHeading(page)).toContainText(", Lydia."); // the first-name field is the one that is sent
  expect(await hasSessionCookie(page)).toBe(true);
  await expect(page.locator("#restyle-last-name")).toHaveCount(0);

  // signOut() uses the control when the page has one …
  await signOut(page);
  expect(await hasSessionCookie(page)).toBe(false);
  // … and still signs the browser out on a page that has none.
  await page.goto("/sign-in");
  await submitSignIn(page, account);
  await expect(homeHeading(page)).toBeVisible();
  await page.evaluate(() => document.querySelectorAll("form").forEach((form) => form.remove()));
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
  await signOut(page);
  expect(await hasSessionCookie(page)).toBe(false);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
});

// ------------------------------------------------------------------------------------------------
// The look. These pages are the first ones a person sees, so the spec that walks them also
// checks that they are in the design system: its type, its one filled button, its shell.
// (How each component looks is checked by eye against the drawings, at /dev/kit.)

test("the landing and account pages are in the app's look", async ({ page }) => {
  await page.goto("/");
  // The idea in one line, then what the app does in one sentence (finding D25: a visitor could
  // not tell what it was for), a plate that shows the idea, one filled button.
  await expect(page.getByText("Every trip is a constellation.")).toBeVisible();
  await expect(page.getByText("flights, a place to stay, who’s coming, and one page to share with everyone.", { exact: false })).toBeVisible();
  // The plate is a real figure with names on it and lines between the ones who said yes,
  // never a lone sparkle; the metaphor is said once, there.
  const plate = page.getByRole("region", { name: "What a plan looks like" });
  await expect(plate).toBeVisible();
  await expect(plate.getByText("Every yes lights a star.")).toBeVisible();
  await expect(page.getByText("lights a star", { exact: false })).toHaveCount(1);
  for (const name of ["Lydia", "Nora", "Megan", "Tom", "Ben"]) await expect(plate.locator("svg text", { hasText: name })).toHaveCount(1);
  expect(await plate.locator(".cs-line").count()).toBeGreaterThan(4);
  // Three plain lines about what she gets; none of them is a button or a link.
  const gets = page.getByRole("list", { name: "What Étoile does" });
  await expect(gets.getByRole("listitem")).toHaveCount(3);
  await expect(gets).toContainText("Book through the sites you know.");
  await expect(gets).toContainText("One page for the family.");
  await expect(gets).toContainText("The time and weather where everyone is.");
  await expect(gets.locator("a, button")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Create an account" })).toBeVisible();
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      body: getComputedStyle(document.body).fontFamily,
      moment: getComputedStyle(document.querySelector(".moment")!).fontFamily,
      loaded: [...document.fonts].filter((face) => face.status === "loaded").map((face) => face.family.replace(/"/g, "")),
    };
  });
  expect(fonts.body).toMatch(/^"?Figtree/);
  expect(fonts.moment).toMatch(/^"?Fraunces/);
  expect(fonts.loaded).toEqual(expect.arrayContaining(["Figtree", "Fraunces"]));
  // Nothing comes from another site: fonts included.
  const foreign: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).hostname !== "localhost") foreign.push(request.url());
  });

  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page.getByRole("heading", { name: "Create an account", level: 1 })).toBeVisible();
  // Every field has its label, and the button says what it does.
  for (const label of ["Name", "Email", "Password"]) await expect(page.getByLabel(label, { exact: true })).toBeVisible();
  const create = page.getByRole("button", { name: "Create account" });
  await expect(create).toBeVisible();
  // The main button is 56 tall; a field is 56 tall. Nothing to press is under 44.
  expect(Math.round((await create.boundingBox())!.height)).toBe(56);
  expect(Math.round((await page.getByLabel("Email", { exact: true }).boundingBox())!.height)).toBe(56);
  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  expect(foreign, foreign.join("\n")).toEqual([]);
});

test("a mistake is explained beside its field in a sentence, not by colour", async ({ page }) => {
  await page.goto("/sign-up");
  await submitSignUp(page, { name: "Short Password", email: "not-an-email", password: "short" });
  const email = emailField(page);
  await expect(email).toHaveAttribute("aria-invalid", "true");
  // The sentence is tied to the field for a screen reader, and spoken when it appears …
  const describedBy = await email.getAttribute("aria-describedby");
  expect(describedBy).toBeTruthy();
  await expect(page.locator(`[id="${describedBy}"]`)).toHaveText("Enter a valid email address.");
  await expect(page.locator(`[id="${describedBy}"]`)).toHaveAttribute("role", "alert");
  // … and the field's edge is ink, the same ink as the words: no red anywhere.
  const colours = await page.evaluate((id) => {
    const message = document.getElementById(id!)!;
    return { message: getComputedStyle(message).color, ink: getComputedStyle(document.body).color };
  }, describedBy);
  expect(colours.message).toBe(colours.ink);
});

test("the tabs reach every page of the signed-in app, on a phone and on a wide screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUpFreshAccount(page);
  await page.goto("/plans");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(page.getByRole("heading", { name: "Trips", level: 1 })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Trips", exact: true })).toHaveAttribute("aria-current", "page");
  // A phone: a bar along the bottom of the window.
  const bar = (await nav.boundingBox())!;
  expect(Math.round(bar.y + bar.height)).toBe(844);
  expect(bar.height).toBeGreaterThanOrEqual(84);

  // (Heads up is named with its count when something needs her: "Heads up 1 needs you".)
  const stops: [tab: string | RegExp, path: string, heading: string | RegExp][] = [
    [/^Heads up/, "/heads-up", "Heads up"],
    ["Plan something new", "/plans/new", "What would you like to plan?"],
    ["Trips", "/plans", "Trips"],
    ["Home", "/", HOME_TITLE],
  ];
  for (const [tab, path, heading] of stops) {
    await nav.getByRole("link", { name: tab, exact: true }).click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    // (New is written twice, once for the bar and once for the rail, and each width shows one.)
    await expect(nav.locator('[aria-current="page"]:visible')).toHaveCount(1);
    await expect(nav.getByRole("link", { name: tab, exact: true })).toHaveAttribute("aria-current", "page");
  }
  // Everything that says "needs you" counts the same set: the number on the tab and the
  // sentence on the page agree. (A new account starts with the example plan, which never
  // counts as hers, so there is usually none; the count itself belongs to the Home feature.)
  await page.goto("/heads-up");
  await expect(page.getByRole("heading", { name: "Heads up", level: 1 })).toBeVisible();
  // The page's sentence and the tab's badge each stream in on their own, so neither is read
  // once and trusted: the sentence is waited for, then the badge is expected to agree with it.
  // (While the example is her only plan nothing is hers yet: "Nothing of your own needs you yet." Decision 1.)
  const sentence = page.locator("main p").filter({ hasText: /^(Nothing needs you right now\.|Nothing of your own needs you yet\.|Just one thing needs you\.|\w+ things need you\.)/ });
  await expect(sentence).toBeVisible();
  const said = (await sentence.innerText()).trim();
  const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
  const count = said.startsWith("Nothing") ? 0 : said.startsWith("Just one") ? 1 : Math.max(WORDS.indexOf(said.split(" ")[0]), Number(said.split(" ")[0]) || 0);
  const badge = nav.getByLabel(/^\d+ needs? you$/);
  if (count === 0) await expect(badge, `the page says "${said}"`).toHaveCount(0);
  else await expect(badge, `the page says "${said}"`).toHaveText(String(count));
  // You: the person's own page, reached from the tab and from the initial in the top bar.
  await nav.getByRole("link", { name: "You", exact: true }).click();
  await expect(page).toHaveURL("/you");
  await expect(page.getByRole("heading", { name: "Lydia Hartley", level: 1 })).toBeVisible();
  await page.goto("/plans");
  await page.getByRole("link", { name: "You, Lydia" }).click();
  await expect(page).toHaveURL("/you");

  // A wide screen: the same five as a rail down the left, with the wordmark above them.
  await page.setViewportSize({ width: 1440, height: 900 });
  const rail = (await nav.boundingBox())!;
  expect(Math.round(rail.width)).toBe(264);
  expect(Math.round(rail.height)).toBe(900);
  await expect(nav.getByRole("link", { name: "Étoile, home" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Plan something new" })).toBeVisible();
  // Nothing scrolls sideways at either width.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("under You: light or dark can be chosen, and Sign out signs out", async ({ page }) => {
  await signUpFreshAccount(page);
  await page.goto("/you");
  const theme = page.getByRole("group", { name: "Light or dark" });
  await expect(theme.getByRole("button", { name: /^Match my phone/ })).toHaveAttribute("aria-pressed", "true");
  await theme.getByRole("button", { name: /^Dark/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(theme.getByRole("button", { name: /^Dark/ })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(7, 11, 26)");
  // The choice is applied before first paint on the next visit.
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await theme.getByRole("button", { name: /^Light/ }).click();
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(243, 245, 249)");
  await theme.getByRole("button", { name: /^Match my phone/ }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme");

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  expect(await hasSessionCookie(page)).toBe(false);
});

test("the design system's gallery shows every group and reports no errors", async ({ page }) => {
  // /dev/kit exists outside production only; `npm run e2e` tests a production build.
  test.skip(process.env.E2E_MODE !== "dev", "the gallery is not served in production");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/dev/kit");
  await expect(page.getByRole("heading", { name: "The kit", level: 1 })).toBeVisible();
  for (const group of ["Type and colour", "Brand", "Buttons", "Status", "Tiles", "Cards", "Cards of a shared page", "List rows", "A guided flow", "Sheet", "Top bar and tabs", "Inputs", "Chips and tags", "Toast", "Empty, loading, errors", "Time", "Headings"]) {
    await expect(page.getByRole("heading", { name: group, level: 2, exact: true })).toBeVisible();
  }
  // A sheet is a modal dialog: focus goes in, Escape closes it, focus comes back.
  const opener = page.getByRole("button", { name: "Open the sheet" });
  await opener.click();
  const sheet = page.getByRole("dialog", { name: "Did you book it?" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: /Yes, I booked it/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();
  // A guided flow stands alone and its steps say where you are.
  await page.goto("/dev/kit/flow");
  await expect(page.getByRole("heading", { name: "Ready to search for your minivan.", level: 1 })).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 2 of 3" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Change pick up" })).toBeVisible();
  expect(errors, errors.join("\n")).toEqual([]);
});

test("a guided flow stands alone: the tabs step aside, and come back afterwards", async ({ page, browser }) => {
  test.skip(process.env.E2E_MODE !== "dev", "the sample pages under /dev are not served in production");
  const tabsShown = (on: typeof page) =>
    on.evaluate(() => {
      const nav = document.querySelector("[data-shell-nav]");
      return !!nav && getComputedStyle(nav).display !== "none";
    });

  // Before the page's scripts have run, the server's own HTML already hides the tabs on a flow.
  // (The app's scripts are held back, not switched off: with scripts off altogether the page
  // shows its one sentence and nothing else, tabs included.)
  const plain = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await plain.route("**/_next/static/**/*.js", (route) => route.abort());
  const still = await plain.newPage();
  await still.goto("/dev/kit/shell/flow", { waitUntil: "domcontentloaded" });
  await expect(still.getByRole("heading", { name: "When do you need the car?", level: 1 })).toBeVisible();
  expect(await tabsShown(still)).toBe(false);
  await still.goto("/dev/kit/shell", { waitUntil: "domcontentloaded" });
  await expect(still.getByRole("heading", { name: "A screen with tabs", level: 1 })).toBeVisible();
  expect(await tabsShown(still)).toBe(true);
  // a list tool: no tab bar on a phone, from the first frame; the rail on a computer
  await still.goto("/dev/kit/shell/list", { waitUntil: "domcontentloaded" });
  await expect(still.getByRole("heading", { name: "Nine days, hour by hour.", level: 1 })).toBeVisible();
  expect(await tabsShown(still)).toBe(false);
  await still.setViewportSize({ width: 1280, height: 900 });
  expect(await tabsShown(still)).toBe(true);
  await plain.close();

  // Opened directly, a flow has no tabs, and its one main button is pinned to the foot of the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dev/kit/shell/flow");
  await expect(page.getByRole("heading", { name: "When do you need the car?", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  const main = (await page.getByRole("link", { name: "That’s right" }).boundingBox())!;
  expect(Math.round(main.height)).toBe(56);
  expect(main.y + main.height).toBeLessThanOrEqual(844);
  expect(main.y + main.height).toBeGreaterThan(800);

  // Close: back on a screen with tabs.
  await page.getByRole("link", { name: "Close" }).click();
  await expect(page.getByRole("heading", { name: "A screen with tabs", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  // Into the flow again, then the browser's own back and forward. (Next keeps the page you
  // came from mounted but hidden: a flow left behind must not go on hiding the tabs.)
  await page.getByRole("link", { name: "Find a minivan" }).click();
  await expect(page.getByRole("heading", { name: "When do you need the car?", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "A screen with tabs", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "When do you need the car?", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
});
