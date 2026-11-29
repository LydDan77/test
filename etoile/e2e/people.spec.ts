import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// Who's coming, as a person meets it on a phone: add people by pasting names, send a household
// its private link, record a reply for someone, type in how people arrive, get a new link,
// remove a person. Then the example plan every account starts with: nine people, seven coming,
// two without a reply, and the arrivals in the order they land.

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "America/Chicago", locale: "en-US", permissions: ["clipboard-read", "clipboard-write"] });

// One development server is shared, and its live-reload channel reloads every open page whenever
// anyone's compile lands (it can loop for minutes). Nothing here tests live reload, so these pages
// take from that channel only what a page needs to start (React's own data, which is binary, and
// the two greetings) and never ask it for updates. A production build has no such channel.
async function keepOffLiveReload(context: BrowserContext): Promise<void> {
  await context.routeWebSocket(/\/_next\/(webpack-)?hmr/, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      if (typeof message === "string" && /"turbopack-subscribe"|"browser-logs"/.test(message)) return;
      server.send(message);
    });
    server.onMessage((message) => {
      if (typeof message === "string" && !/"type":"(sync|turbopack-connected)"/.test(message)) return;
      socket.send(message);
    });
  });
}
test.beforeEach(({ context }) => keepOffLiveReload(context));

/** Everything the page complains about: console errors (hydration mismatches among them) and uncaught errors. */
function watchConsole(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error" || /hydrat/i.test(text)) seen.push(`${message.type()}: ${text.slice(0, 300)}`);
  });
  page.on("pageerror", (error) => seen.push(`uncaught: ${error.message.slice(0, 300)}`));
  return seen;
}

const DAY_MS = 86_400_000;
const dayFromNow = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

/** Makes a family get-together through the real new-plan flow and returns its address ("/plans/<id>"). */
async function makeNewPlan(page: Page): Promise<string> {
  await page.goto("/plans/new?template=family_event");
  const form = page.locator("form#new-plan");
  const next = form.locator('button[type="submit"]');
  /** Presses the step's button until the next question shows (the first press can land before the page's scripts have). */
  const goTo = (step: number) =>
    expect(async () => {
      // A place typed and not chosen from the list: when the place search answers, the flow
      // asks "Which one?" before it goes on. As typed is enough for these tests.
      const asTyped = page.getByRole("button", { name: /^Use “.+” as typed/ });
      if (await asTyped.isVisible()) await asTyped.click();
      else await next.click();
      await expect(form.locator(`[data-step="${step}"]`)).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
  // Where: typed as it is, without choosing from the list (the place search is an outside service).
  await form.getByRole("combobox").first().fill("Orlando");
  await goTo(2);
  // When.
  await form.locator('input[name="startDate"]').fill(dayFromNow(40));
  await form.locator('input[name="endDate"]').fill(dayFromNow(44));
  await goTo(3);
  // Who: nobody named here; they are added in Who's coming. Then its name, and make it.
  await goTo(4);
  await next.click();
  await page.waitForURL(/\/plans\/[0-9a-z]{12}$/);
  return new URL(page.url()).pathname;
}

/** The address of the example plan a fresh account starts with. */
async function examplePlan(page: Page): Promise<string> {
  await page.goto("/plans");
  const link = page.getByRole("main").getByRole("link", { name: /Hartley Family Christmas/ }).first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  if (!href) throw new Error("The example plan has no address");
  return href;
}

/** Presses "Copy" for a household's message and gives back the link the message ends with. */
async function copyLinkFor(page: Page, who: string | RegExp): Promise<string> {
  await page.getByRole("button", { name: typeof who === "string" ? `Copy the message for ${who}` : who }).click();
  await expect(page.getByText("Copied", { exact: true }).first()).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  const link = text.trim().split("\n").pop() ?? "";
  expect(link).toMatch(/^http:\/\/localhost:\d+\/[a-z0-9-]+\/g\/[A-Za-z0-9_-]{43}$/);
  return link;
}

/** Opens an address as someone who is not signed in, in a browser of their own, and says how it answered. */
// `gone` is what a visitor is told, not the status line: the page's shell is sent before the
// link is looked up, so a link that no longer works answers 200 and then says so on the screen.
async function openSignedOut(browser: Browser, url: string): Promise<{ status: number; path: string; errors: string[]; gone: boolean }> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await keepOffLiveReload(context);
  const visitor = await context.newPage();
  const errors: string[] = [];
  visitor.on("pageerror", (error) => errors.push(error.message));
  const response = await visitor.goto(url);
  await visitor.waitForLoadState("load");
  const status = response?.status() ?? 0;
  // Either screen ends in a heading: the invitation's, or "This page isn’t available."
  const heading = visitor.getByRole("heading", { level: 1 }).first();
  if (status < 400) await expect(heading).toBeVisible({ timeout: 30_000 });
  const gone = status === 404 || /isn’t available/.test(status < 400 ? await heading.innerText() : "");
  const result = { status, path: new URL(visitor.url()).pathname, errors, gone };
  await context.close();
  return result;
}

const title = (page: Page) => page.getByRole("heading", { level: 1 });
const arrivals = (page: Page) => page.getByRole("region", { name: /^How (everyone arrives|you’re getting there)$/ });

test("a new plan: add two households by pasting names, send a link, record a reply, add arrivals, get a new link, remove a person", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  const plan = await makeNewPlan(page);

  // It starts with her alone, and one button.
  await page.goto(`${plan}/people`);
  await expect(title(page)).toHaveText("It’s just you so far.");
  await page.getByRole("link", { name: "Add people" }).first().click();
  await page.waitForURL(`**${plan}/people/add`);
  await expect(title(page)).toHaveText("Who are you inviting?");

  // A household at a time: one name per line. The button says what will be made.
  const names = page.getByRole("textbox", { name: "Names" });
  await names.fill("Ruth Vance\nWalt Vance");
  await page.getByRole("button", { name: "Add these 2 as one household" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Ruth and Walt are on the list." })).toBeVisible();
  // The next household is typed where the last one was: the keyboard is back in Names (A6).
  await expect(names).toBeFocused();
  await expect(names).toHaveValue("");
  // … or two whole names pasted on one line.
  await names.fill("Dana Cole, Chris Okafor");
  await page.getByRole("button", { name: "Add these 2 as one household" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Dana and Chris are on the list." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Vance household" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Dana and Chris" })).toBeVisible();

  // Step 2, while the page is not published: one filled button, and no link is offered to send (D28).
  await page.getByRole("link", { name: "Next: send the page" }).click();
  await page.waitForURL(`**${plan}/people/send`);
  await expect(title(page)).toHaveText("Publish the page, then send the links.");
  await expect(page.getByRole("heading", { name: "Vance household" })).toBeVisible();
  await expect(page.getByRole("blockquote")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Share|Copy)/ })).toHaveCount(0);
  await page.getByRole("link", { name: "Publish the page first" }).click();
  await page.waitForURL(`**${plan}/page/look`);
  await page.getByRole("button", { name: "Put the page up" }).click();
  await expect(title(page)).toHaveText("The page is up.");

  // Published: each household's link, with the words already written. The next one to send is the one filled button.
  await page.goto(`${plan}/people/send`);
  await expect(title(page)).toHaveText("Send each household its link.");
  await expect(page.getByRole("blockquote", { name: "The words to send Ruth and Walt" })).toContainText("Hi Ruth and Walt, here’s our page for");
  await expect(page.getByRole("button", { name: "Share with Ruth and Walt" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Share with / })).toHaveCount(1);
  const firstLink = await copyLinkFor(page, "Ruth and Walt");
  // Copying it counts as sending it: the card says so, and keeps the words she copied.
  await expect(page.getByRole("link", { name: /^Vance household Sent\. No reply yet\./ })).toBeVisible();
  await expect(page.getByText("1 still to send")).toBeVisible();
  await expect(page.getByRole("blockquote", { name: "The words to send Ruth and Walt" })).toContainText("Hi Ruth and Walt, here’s our page for");

  // Someone who is not signed in opens it: the plan's page, or its not-ready notice. Never an error, never the sign-in page.
  const first = await openSignedOut(browser, firstLink);
  expect(first.status, "the household's link should answer without a server error").toBeLessThan(500);
  expect(first.path).not.toMatch(/^\/sign-in/);
  expect(first.errors).toEqual([]);

  // A reply recorded on someone's behalf changes the sentence.
  await page.goto(`${plan}/people`);
  await expect(title(page)).toHaveText("1 of 5 is coming.");
  await page.getByRole("link", { name: /Ruth Vance/ }).click();
  await expect(title(page)).toHaveText("Ruth Vance");
  await page.getByRole("button", { name: "Change Ruth’s reply" }).click();
  const sheet = page.getByRole("dialog", { name: "Is Ruth coming?" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: /Yes, Ruth is coming/ }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText("You recorded this")).toBeVisible();
  await page.goto(`${plan}/people`);
  await expect(title(page)).toHaveText("2 of 5 are coming.");

  // Arrivals typed in by hand, the later one first: they are listed in the order they happen.
  await page.getByRole("link", { name: "Add how Ruth and Walt arrive" }).click();
  await expect(title(page)).toHaveText("How are Ruth and Walt getting there?");
  await page.getByRole("radio", { name: /Driving/ }).check({ force: true });
  await page.getByLabel(/^About what time\?/).fill("16:00");
  await page.getByRole("textbox", { name: /^Coming from/ }).fill("Atlanta");
  await page.getByRole("button", { name: "Save how they arrive" }).click();
  await page.waitForURL(`**${plan}/people#arrivals`);
  await expect(arrivals(page).getByRole("link", { name: /Vance household/ })).toContainText("Driving from Atlanta");

  await arrivals(page).getByRole("link", { name: /^Add how (Dana and Chris|Chris and Dana) arrive$/ }).click();
  await page.getByRole("radio", { name: /Flying/ }).check({ force: true });
  await page.getByLabel(/^What time do they land\?/).fill("14:05");
  await page.getByRole("textbox", { name: /^Flight number/ }).fill("dl 1482");
  await page.getByRole("radio", { name: "Yes" }).check({ force: true });
  await page.getByRole("button", { name: "Save how they arrive" }).click();
  await page.waitForURL(`**${plan}/people#arrivals`);
  // (toHaveText waits for the list to settle and checks the order.)
  await expect(arrivals(page).getByRole("link").filter({ hasText: /\(2\)/ })).toHaveText([/Dana and Chris \(2\)/, /Vance household \(2\)/]);
  await expect(arrivals(page).getByRole("link", { name: /Dana and Chris/ })).toContainText("DL 1482");
  await expect(arrivals(page).getByRole("link", { name: /Dana and Chris/ })).toContainText("Needs a ride");

  // A new link: the old one stops working, and the screen says so before and after.
  await page.getByRole("link", { name: /^Vance household/ }).first().click();
  await expect(title(page)).toHaveText("Vance household");
  await page.getByRole("button", { name: "Get a new link" }).click();
  const renew = page.getByRole("dialog", { name: /Get a new link for/ });
  await expect(renew).toContainText("stops working straight away");
  await renew.getByRole("button", { name: /Get a new link/ }).click();
  await expect(renew).toBeHidden();
  await expect(page.getByText("The old one has stopped working")).toBeVisible();
  await expect(page.getByRole("blockquote", { name: /The words to send/ })).not.toContainText(firstLink);
  const secondLink = await copyLinkFor(page, "Ruth and Walt");
  expect(secondLink).not.toBe(firstLink);
  const old = await openSignedOut(browser, firstLink);
  const fresh = await openSignedOut(browser, secondLink);
  expect(fresh.status).toBeLessThan(500);
  expect(first.gone, "the page is up, so the household's link opens it").toBe(false);
  expect(old.gone, "the old link must stop working").toBe(true);
  expect(fresh.gone).toBe(false);

  // Remove a person, behind a sheet that says what goes with them.
  await page.getByRole("link", { name: /Walt Vance/ }).click();
  await expect(title(page)).toHaveText("Walt Vance");
  await page.getByRole("button", { name: "Remove Walt from this plan" }).click();
  const remove = page.getByRole("dialog", { name: "Remove Walt?" });
  await expect(remove).toContainText("Their reply and everything you noted about them.");
  await remove.getByRole("button", { name: /Yes, remove Walt/ }).click();
  await page.waitForURL(`**${plan}/people`);
  await expect(title(page)).toHaveText("2 of 4 are coming.");
  await expect(page.getByRole("link", { name: /Walt Vance/ })).toHaveCount(0);

  expect(complaints).toEqual([]);
});

test("the example plan: 9 people, 7 coming, 2 without a reply, arrivals in order, and a new link ends the old one", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  const plan = await examplePlan(page);

  await page.goto(`${plan}/people`);
  await expect(title(page)).toHaveText("7 of 9 are coming.");
  await expect(page.getByText(/^(Chris and Dana|Dana and Chris) haven’t replied\.$/)).toBeVisible();

  // On a computer the list keeps the rail and the wide column; adding people is a guided step (D13).
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator("main").filter({ visible: true })).toHaveAttribute("data-layout", "list");
  await expect(page.locator("nav[data-shell-nav]")).toBeVisible();
  expect(Math.round((await page.locator("main [class*=rounded-card]").first().boundingBox())!.width)).toBe(720);
  await page.goto(`${plan}/people/add`);
  await expect(title(page)).toHaveText("Who are you inviting?");
  await expect(page.locator("main").filter({ visible: true })).toHaveAttribute("data-layout", "step");
  await expect(page.locator("nav[data-shell-nav]")).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${plan}/people`);
  await expect(title(page)).toHaveText("7 of 9 are coming.");

  // Nine people in three households, each with a word and a shape.
  const households = page.getByRole("region", { name: "Households" });
  for (const name of ["The Minneapolis Hartleys", "The Seattle Hartleys", "Dana and Chris"]) await expect(households.getByRole("heading", { name })).toBeVisible();
  const people = households.getByRole("listitem");
  await expect(people).toHaveCount(9);
  await expect(people.filter({ hasText: "Coming" })).toHaveCount(7);
  await expect(people.filter({ hasText: "No reply yet" })).toHaveCount(2);
  await expect(households.getByRole("link", { name: /Lydia Hartley \(you\)/ })).toBeVisible();

  // How everyone arrives: from the flights on record, earliest first, each with its ride.
  const board = arrivals(page);
  await expect(board.getByText("9 arriving")).toBeVisible();
  await expect(board.getByRole("link").filter({ hasText: /\(\d\)/ })).toHaveText([
    /The Minneapolis Hartleys \(5\).*DL 1482 from MSP/,
    /Dana and Chris \(2\).*changing at DEN/,
    /The Seattle Hartleys \(2\).*AS 1054 from SEA/,
  ]);
  // Every arrival has its ride (Rob drives the one airport run), so the way to Rides is the quiet link beside the heading.
  await expect(board.getByText(/9 have rides/)).toBeVisible();
  await expect(board.getByRole("link", { name: "Rides", exact: true })).toHaveAttribute("href", `${plan}/rides`);
  await expect(board.getByRole("button", { name: "Share who lands when" })).toBeVisible();
  await expect(page.getByRole("region", { name: "The way home" }).getByRole("link").filter({ hasText: /\(\d\)/ })).toHaveCount(3);

  // The nudge, written for her to copy or share. Nothing says the app sends anything.
  await page.getByRole("link", { name: /^Nudge / }).click();
  await page.waitForURL(`**${plan}/people/send`);
  await expect(page.getByRole("blockquote", { name: /The words to send/ })).toContainText("a quick nudge about Hartley Family Christmas");
  await expect(page.getByRole("button", { name: /^Share with (Chris and Dana|Dana and Chris)$/ })).toBeVisible();
  await expect(page.getByText(/send (an )?(email|text)/i)).toHaveCount(0);

  // The example's page is published: a household's link opens it. After "Get a new link" the old one does not.
  const before = await copyLinkFor(page, /^Copy the message for/);
  const opened = await openSignedOut(browser, before);
  expect(opened.status).toBeLessThan(500);
  expect(opened.errors).toEqual([]);
  await page.getByRole("link", { name: /^Dana and Chris/ }).click();
  await expect(title(page)).toHaveText("Dana and Chris");
  await page.getByRole("button", { name: "Get a new link" }).click();
  await page.getByRole("dialog", { name: /Get a new link for/ }).getByRole("button", { name: /Get a new link/ }).click();
  await expect(page.getByText("The old one has stopped working")).toBeVisible();
  await expect(page.getByRole("blockquote", { name: /The words to send/ })).not.toContainText(before);
  const after = await copyLinkFor(page, /^Copy the message for/);
  expect(after).not.toBe(before);
  expect(opened.gone, "the example's page is up, so the household's link opens it").toBe(false);
  expect((await openSignedOut(browser, before)).gone, "the old link must stop working").toBe(true);
  expect((await openSignedOut(browser, after)).gone).toBe(false);

  expect(complaints).toEqual([]);
});

test("a plan for one says so, and on the day a household is marked as landed", async ({ page, context, baseURL }) => {
  test.setTimeout(120_000);
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");

  // A new plan with nobody else on it: one tap says it is only her, and nothing is asked for.
  const plan = await makeNewPlan(page);
  await page.goto(`${plan}/people`);
  await expect(title(page)).toHaveText("It’s just you so far.");
  await page.getByRole("button", { name: "It’s just me" }).click();
  await expect(title(page)).toHaveText("It’s just you.");
  await expect(page.getByRole("button", { name: "It’s just me" })).toHaveCount(0);
  await expect(arrivals(page).getByRole("heading", { level: 2 })).toHaveText("How you’re getting there");

  // The example's travel day, 23 days on: the board says where everyone is, and she marks one household as landed.
  const example = await examplePlan(page);
  const travelDay = new Date(Date.now() + 23 * DAY_MS).toISOString();
  await context.addCookies([{ name: "etoile_now", value: travelDay, url: baseURL! }]);
  await page.goto(`${example}/people`);
  const board = arrivals(page);
  await expect(board.getByRole("list", { name: "Where everyone is" })).toBeVisible();
  await expect(board.getByText(/^\d of 9 (is|are) here\./)).toBeVisible();
  await expect(board.getByText("Today", { exact: true })).toBeVisible();
  await board.getByRole("link", { name: /The Seattle Hartleys \(2\)/ }).click();
  await expect(title(page)).toHaveText("How are Ruth and Walt getting there?");
  await page.getByRole("button", { name: "Landed" }).click();
  await expect(page.getByRole("button", { name: "Landed" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "Back to how everyone arrives" }).click();
  await expect(arrivals(page).getByRole("link", { name: /The Seattle Hartleys \(2\)/ })).toContainText(/Landed \d{1,2}:\d{2}\s[AP]M/);

  expect(complaints).toEqual([]);
});

test("a work event: a pasted list is one person per line, each on their own; a far-off arrival day is questioned; a failed save keeps its day", async ({ page }) => {
  test.setTimeout(180_000);
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");

  // A work event, through the real flow.
  await page.goto("/plans/new?template=work&mode=event");
  const form = page.locator("form#new-plan");
  const next = form.locator('button[type="submit"]');
  const goTo = (step: number) =>
    expect(async () => {
      // A place typed and not chosen from the list: when the place search answers, the flow
      // asks "Which one?" before it goes on. As typed is enough for these tests.
      const asTyped = page.getByRole("button", { name: /^Use “.+” as typed/ });
      if (await asTyped.isVisible()) await asTyped.click();
      else await next.click();
      await expect(form.locator(`[data-step="${step}"]`)).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
  await form.getByRole("combobox").first().fill("Austin");
  await goTo(2);
  const start = dayFromNow(40);
  await form.locator('input[name="startDate"]').fill(start);
  await form.locator('input[name="endDate"]').fill(dayFromNow(43));
  await goTo(3);
  await goTo(4);
  await next.click();
  await page.waitForURL(/\/plans\/[0-9a-z]{12}$/);
  const plan = new URL(page.url()).pathname;

  // Paste five attendees, one of them "Last, First", one with a semicolon in the line (T9, T10).
  await page.goto(`${plan}/people/add`);
  const names = page.getByRole("textbox", { name: "Names" });
  await names.fill("محمد بن عبد الله الهاشمي\nPriya Shah\nLee, Marcus\nDana Okafor; Sales\nJohn Smith, Jr.");
  await expect(page.getByRole("switch", { name: /They travel together/ })).not.toBeChecked();
  await page.getByRole("button", { name: "Add these 5, each on their own" }).click();
  await expect(page.getByRole("status").filter({ hasText: /5 people are on the list, each with their own link\./ })).toBeVisible();

  // Five people, each their own row; never one team named after the first.
  await page.goto(`${plan}/people`);
  const list = page.getByRole("main");
  for (const name of ["محمد بن عبد الله الهاشمي", "Priya Shah", "Marcus Lee", "Dana Okafor; Sales", "John Smith Jr."]) await expect(list.getByRole("link", { name: new RegExp(name.replace(/[.;]/g, ".")) }).first()).toBeVisible();
  await expect(list.getByText(/’s team/)).toHaveCount(0);

  // Each has an arrival of their own to add. A day seven weeks early is questioned, not saved (F17) …
  await page.getByRole("link", { name: /^Add how Priya arrives$/ }).click();
  await expect(title(page)).toHaveText("How is Priya getting there?");
  // … and a save with nothing chosen keeps the day the form opened with, and its mistake goes once she chooses (F18).
  const day = page.locator('input[name="date"]');
  await page.getByRole("button", { name: "Save how they arrive" }).click();
  await expect(page.getByText("Choose how they are travelling").filter({ visible: true }).first()).toBeVisible();
  await page.getByRole("radio", { name: /Flying/ }).check({ force: true });
  await expect(page.getByText("Choose how they are travelling").filter({ visible: true })).toHaveCount(0);
  await expect(day).toHaveValue(start);
  await day.fill(dayFromNow(-9));
  await page.getByRole("button", { name: "Save how they arrive" }).click();
  await expect(page.getByText(/That’s a long way from the trip/).filter({ visible: true }).first()).toBeVisible();
  await day.fill(start);
  await page.getByLabel(/^What time do they land\?/).fill("15:40");
  await page.getByRole("button", { name: "Save how they arrive" }).click();
  await page.waitForURL(`**${plan}/people#arrivals`);
  await expect(arrivals(page).getByRole("link", { name: /Priya/ }).first()).toBeVisible();

  expect(complaints).toEqual([]);
});
