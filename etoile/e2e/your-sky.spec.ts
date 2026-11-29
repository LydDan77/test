import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// Your sky and the keepsake, and the week after a trip, in a phone-sized window.
//
// A fresh account's example plan ("Hartley Family Christmas") starts 23 days out and lasts
// nine days. Before it is over, Your sky is waiting; 33 days on it is over, and it is kept
// there: its people as stars, every one of them lit, with the picture to send.
//
// Time travel: outside production a cookie named etoile_now makes the server answer that
// moment for pages (src/lib/request.ts); the browser's own clock is moved to match.

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "America/Chicago", locale: "en-US" });

const DAY_MS = 86_400_000;

function watchConsole(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error" || /hydrat/i.test(text)) seen.push(`${message.type()}: ${text.slice(0, 300)}`);
  });
  page.on("pageerror", (error) => seen.push(`uncaught: ${error.message.slice(0, 300)}`));
  return seen;
}

/** Looks at the app as if it were `days` days from now: the server through the cookie, the browser through its clock. */
async function daysFromNow(context: BrowserContext, page: Page, days: number, baseURL: string) {
  const at = new Date(Date.now() + days * DAY_MS);
  await context.addCookies([{ name: "etoile_now", value: at.toISOString(), url: baseURL }]);
  await page.clock.setFixedTime(at);
}

test("before the first trip is over, Your sky is waiting and says which trip will be the first", async ({ page }) => {
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  await page.goto("/you/sky");

  await expect(page.getByRole("heading", { level: 1, name: "Nothing here yet. It’s waiting." })).toBeVisible();
  await expect(page.getByText("When a trip is over, its constellation is kept here for good. Your first one is Hartley Family Christmas, 23 days away.")).toBeVisible();
  // It is a screen of its own: the tabs step aside.
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  // One button, to that trip; and the way back.
  await expect(page.getByRole("link", { name: "Open Hartley Family Christmas" })).toHaveAttribute("href", /^\/plans\/[^/]+$/);
  await expect(page.getByRole("link", { name: "Back to You" })).toHaveAttribute("href", "/you");
  // Nothing to send yet.
  await expect(page.getByRole("button", { name: /Send it|Save the picture|Share this picture|Save this picture/ })).toHaveCount(0);

  expect(complaints, complaints.join("\n")).toEqual([]);
});

test("33 days on, the example is kept in Your sky with every star lit, and its keepsake loads for its owner only", async ({ page, context, browser, baseURL }) => {
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");

  // Which plan it is, from the empty state's one button.
  await page.goto("/you/sky");
  const planHref = await page.getByRole("link", { name: "Open Hartley Family Christmas" }).getAttribute("href");
  expect(planHref).toMatch(/^\/plans\/[^/]+$/);
  const picture = `${planHref}/keepsake`;

  await daysFromNow(context, page, 33, baseURL!);
  await page.goto("/you/sky");

  // The morning after: welcome home, and the trip is in her sky.
  await expect(page.getByText("Welcome home, Lydia.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Hartley Family Christmas is in your sky." })).toBeVisible();

  // Kept as its people: one star for everyone who came, named, and every star that is drawn is lit.
  const figure = page.getByRole("img", { name: /The constellation of Hartley Family Christmas, kept/ });
  await expect(figure).toBeVisible();
  const said = (await figure.getAttribute("aria-label")) ?? (await figure.textContent()) ?? "";
  expect(said).toMatch(/Seven stars, all lit: /);
  expect(said).not.toMatch(/still dark/);
  for (const name of ["Lydia", "Rob", "Theo", "June", "Wes", "Ruth", "Walt"]) expect(said).toContain(name);
  // The two who never said yes are not kept.
  expect(said).not.toMatch(/\bDana\b|\bChris\b/);

  // Its name, its place and dates with the year, and one line of facts.
  await expect(page.getByText("Hartley Family Christmas", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Orlando, Florida · .+, 20\d\d$/)).toBeVisible();
  await expect(page.getByText(/Seven of us\./)).toBeVisible();
  await expect(page.getByText("Everyone gets this picture, with all seven names on it.")).toBeVisible();

  // The week after: what is left to wrap up, with one small link to Money.
  await expect(page.getByText(/payments? would settle the money\./)).toBeVisible();
  await expect(page.getByRole("link", { name: "Settle up" })).toHaveAttribute("href", `${planHref}/money`);

  // The picture is served to its owner: one SVG, 1080 by 1350, with the names of who came.
  const mine = await page.request.get(picture);
  expect(mine.status()).toBe(200);
  expect(mine.headers()["content-type"]).toContain("image/svg+xml");
  expect(mine.headers()["cache-control"]).toContain("no-store");
  const svg = await mine.text();
  expect(svg).toMatch(/^<svg [^>]*width="1080" height="1350"/);
  expect(svg).toContain(">Hartley Family Christmas</text>");
  expect(svg).toContain(">Lydia</text>");
  expect(svg).not.toMatch(/>(Dana|Chris)<\/text>/);

  // This browser cannot hand a picture to a share sheet, so the button says what it does
  // instead: it saves the picture, as a PNG; the other copies a line to go with it.
  const save = page.getByRole("button", { name: "Save the picture" });
  await expect(save).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
  expect(download.suggestedFilename()).toBe("hartley-family-christmas.png");
  await expect(page.getByRole("status").filter({ hasText: "Saved as hartley-family-christmas.png" })).toBeVisible();
  await page.getByRole("button", { name: "Copy the words" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Copied: “Hartley Family Christmas\. Orlando, Florida/ })).toBeVisible();

  // Somebody else, signed in to their own account, is told there is no such picture.
  const other = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const theirs = await other.newPage();
  await signUpFreshAccount(theirs, "Someone Else");
  const refused = await theirs.request.get(picture);
  expect(refused.status()).toBe(404);
  expect(await refused.text()).not.toContain("Hartley");
  await other.close();

  // And a visitor with no account never reaches it.
  const visitor = await browser.newContext();
  const answer = await visitor.request.get(`${baseURL}${picture}`, { maxRedirects: 0 });
  expect([302, 303, 307, 308, 401]).toContain(answer.status());
  await visitor.close();

  expect(complaints, complaints.join("\n")).toEqual([]);
});

test("the week after a trip, Heads up says it is in her sky and what is left to wrap up", async ({ page, context, baseURL }) => {
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  await daysFromNow(context, page, 33, baseURL!);

  await page.goto("/heads-up");
  const good = page.getByRole("region", { name: "Good to know", exact: true });
  await expect(good).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Nothing needs you right now. Here’s what is good to know.")).toBeVisible();
  // Nothing needs her any more: no "Needs you" group, and no count on the tab.
  await expect(page.getByRole("region", { name: "Needs you", exact: true })).toHaveCount(0);

  // The trip joined her sky, and its picture can be sent from there.
  const kept = good.getByRole("article").filter({ has: page.getByRole("heading", { name: "Hartley Family Christmas is in your sky." }) });
  await expect(kept).toBeVisible();
  await expect(kept.getByText(/Seven of you came, and every star is lit\./)).toBeVisible();
  await expect(kept.getByRole("link", { name: "See it in your sky" })).toHaveAttribute("href", "/you/sky");

  // What is left to wrap up: the money, with a link to Money, and when the page comes down.
  const wrapUp = good.getByRole("article").filter({ has: page.getByRole("heading", { name: /Hartley Family Christmas is over\./ }) });
  await expect(wrapUp).toBeVisible();
  await expect(wrapUp.getByRole("link", { name: "Settle up" })).toHaveAttribute("href", /^\/plans\/[^/]+\/money$/);

  // The note's button goes to Your sky, where the trip is.
  await kept.getByRole("link", { name: "See it in your sky" }).click();
  await expect(page).toHaveURL(/\/you\/sky$/);
  await expect(page.getByRole("heading", { level: 1, name: "Hartley Family Christmas is in your sky." })).toBeVisible();

  expect(complaints, complaints.join("\n")).toEqual([]);
});

test("on a phone that can share a picture, one press hands the keepsake to the share sheet, and its Heads up note is put away", async ({ page, context, baseURL }) => {
  const complaints = watchConsole(page);
  // A stand-in for the phone's share sheet: it remembers what it was handed.
  await page.addInitScript(() => {
    const seen = window as unknown as { __shared?: { title?: string; text?: string; files: { name: string; type: string; size: number }[] } };
    Object.defineProperty(navigator, "canShare", { configurable: true, value: (data?: ShareData) => !!data?.files?.length });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data: ShareData) => {
        seen.__shared = { title: data.title, text: data.text, files: (data.files ?? []).map((file) => ({ name: file.name, type: file.type, size: file.size })) };
      },
    });
  });
  await signUpFreshAccount(page, "Lydia Hartley");
  await context.addCookies([{ name: "etoile_now", value: new Date(Date.now() + 33 * DAY_MS).toISOString(), url: baseURL! }]);
  await page.goto("/you/sky");

  // The one white button says who it goes to, and there is nothing about saving or copying.
  const send = page.getByRole("button", { name: "Send it to the family" });
  await expect(send).toBeVisible();
  await expect(page.getByRole("button", { name: "Save the picture" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Share this picture" })).toBeVisible();

  await send.click();
  await expect(page.getByRole("status").filter({ hasText: "Done. You can send it again any time." })).toBeVisible({ timeout: 15_000 });
  const shared = await page.evaluate(() => (window as unknown as { __shared?: { title?: string; text?: string; files: { name: string; type: string; size: number }[] } }).__shared);
  expect(shared?.title).toBe("Hartley Family Christmas");
  expect(shared?.text).toMatch(/^Hartley Family Christmas\. Orlando, Florida · .+\. Seven of us\.$/);
  expect(shared?.files).toHaveLength(1);
  expect(shared?.files[0]).toMatchObject({ name: "hartley-family-christmas.png", type: "image/png" });
  // a real picture, not an empty file: 1080 by 1350 of night sky is well over a few kilobytes
  expect(shared!.files[0].size).toBeGreaterThan(20_000);

  // She has sent it: the note that said she could is put away in Heads up (and can be brought back).
  await page.goto("/heads-up");
  const good = page.getByRole("region", { name: "Good to know", exact: true });
  await expect(good).toBeVisible({ timeout: 30_000 });
  await expect(good.getByRole("heading", { name: "Hartley Family Christmas is in your sky." })).toHaveCount(0);
  await page.getByText(/^What you put away \(1\)$/).click();
  await expect(page.getByRole("list", { name: "What you put away" }).getByText("Hartley Family Christmas is in your sky.")).toBeVisible();

  expect(complaints, complaints.join("\n")).toEqual([]);
});
