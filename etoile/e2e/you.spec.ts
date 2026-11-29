import { readFile } from "node:fs/promises";
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { hasSessionCookie, signUpFreshAccount, submitSignIn } from "./support/account";

// You (her own settings) and the world-clock screen, as a person meets them: in a phone-sized
// window. The world clock was her most specific request: a clock for each place, with the
// 24-hour "military" time smaller underneath the time.
//
// A fresh account starts with its home clock (Chicago here, from the browser's time zone) and
// the example plan's clock (Orlando). Time is held still where a test reads a clock: outside
// production a cookie named etoile_now makes the server answer that moment for pages, and the
// browser's own clock is set to match (src/lib/request.ts).
//
// The moment is the one the drawn screens are pinned to: Thu Nov 26, 2026, 2:41 PM in
// Chicago. It is 8:41 PM in London the same day, and 5:41 AM on Friday in Tokyo.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, timezoneId: "America/Chicago", locale: "en-US" });

const MOMENT = "2026-11-26T20:41:00Z";

const LONDON = { kind: "city", name: "London", region: "England", countryCode: "GB", lat: 51.50853, lon: -0.12574, tz: "Europe/London" };
const TOKYO = { kind: "city", name: "Tokyo", region: "Tokyo", countryCode: "JP", lat: 35.6895, lon: 139.69171, tz: "Asia/Tokyo" };
const DENVER = { kind: "city", name: "Denver", region: "Colorado", countryCode: "US", lat: 39.73915, lon: -104.9847, tz: "America/Denver" };
const KOLKATA = { kind: "city", name: "Kolkata", region: "West Bengal", countryCode: "IN", lat: 22.56263, lon: 88.36304, tz: "Asia/Kolkata" };
const CHICAGO = { kind: "city", name: "Chicago", region: "Illinois", countryCode: "US", lat: 41.85003, lon: -87.65005, tz: "America/Chicago" };

/** Answers the place lookups: London, Tokyo, Denver, Kolkata and Chicago by the start of their names, nothing else. */
async function answerPlaces(page: Page): Promise<void> {
  await page.route("**/api/places?**", async (route) => {
    const query = (new URL(route.request().url()).searchParams.get("q") ?? "").trim().toLowerCase();
    const found = [LONDON, TOKYO, DENVER, KOLKATA, CHICAGO].filter((place) => query.length >= 2 && place.name.toLowerCase().startsWith(query));
    await route.fulfill({
      json: { ok: true, stale: false, unavailable: false, source: "test", results: found.map((place) => ({ place, label: `${place.name}, ${place.region}`, detail: place.region })) },
    });
  });
}

/** Everything the page complains about while a test runs: errors, and anything about hydration. */
function complaints(page: Page): string[] {
  const heard: string[] = [];
  page.on("pageerror", (error) => heard.push(`page error: ${error.message}`));
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error" || /hydrat/i.test(text)) heard.push(`console ${message.type()}: ${text.slice(0, 300)}`);
  });
  return heard;
}

/** The server answers this moment for pages. (The browser's clock is set by each test: held still, or left to run.) */
async function serverSays(context: BrowserContext, iso: string, baseURL: string): Promise<void> {
  await context.addCookies([{ name: "etoile_now", value: iso, url: baseURL }]);
}

const places = (page: Page) => page.getByRole("list", { name: "Your places" });
const place = (page: Page, name: string) => places(page).getByRole("listitem", { name, exact: true });
/** The clock of a place: one picture with one sentence for a screen reader. */
const clockOf = (item: Locator) => item.getByRole("img", { name: /:/ }).first();
const placeNames = (page: Page) => places(page).getByRole("listitem").evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")));
/** Waits until the clocks stand in this order, home first. */
const expectPlaces = (page: Page, names: string[]) => expect.poll(() => placeNames(page)).toEqual(names);

/**
 * Adds a place on the world-clock screen: type the start of its name, choose its row. The
 * field is the same place field as everywhere else in the app: a combobox (finding A17).
 */
async function addPlace(page: Page, name: string, difference: string): Promise<void> {
  const field = page.getByRole("combobox", { name: "Add a place" });
  await field.fill(name.slice(0, 3));
  const row = page.getByRole("option", { name: new RegExp(name) });
  // Each match says how far it is from home before it is added.
  await expect(row).toContainText(difference);
  await row.click();
  await expect(page.getByText(`${name} is on your clocks now.`)).toBeVisible();
  await expect(place(page, name)).toBeVisible();
  // The field is empty again, ready for the next place.
  await expect(page.getByRole("combobox", { name: "Add a place" })).toHaveValue("");
}

test("the world clock: London and Tokyo, each with the 12-hour time and four 24-hour digits beneath, Tomorrow where it applies, and nothing moves when the minute turns", async ({ page, context, baseURL }) => {
  test.setTimeout(150_000);
  const heard = complaints(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  await answerPlaces(page);
  await serverSays(context, MOMENT, baseURL!);
  // The browser's clock runs on from twenty seconds past the same minute.
  await page.clock.install({ time: new Date("2026-11-26T20:41:20Z") });

  // From Home, every clock and "Change places" lead here.
  await page.goto("/");
  await page.getByRole("region", { name: "World clock" }).getByRole("link", { name: "Change places" }).click();
  await expect(page).toHaveURL(/\/clocks$/);
  await expect(page.getByRole("heading", { level: 1, name: "Your places" })).toBeVisible();
  await expect(page.getByText("Home comes first. The first four show on Home.")).toBeVisible();
  // It stands alone: back and close, and no tabs.
  await expect(page.getByRole("link", { name: "Back to Home" })).toHaveAttribute("href", "/");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();

  // Home is first, marked as home, with both times; the example trip's place says why it is there.
  await expectPlaces(page, ["Chicago", "Orlando"]);
  await expect(clockOf(place(page, "Chicago"))).toHaveAccessibleName(/^Chicago, home: 2:41 PM, 1441 in 24-hour time\./);
  // (who is there is the Home view's own line: the example says that it is the example)
  await expect(place(page, "Orlando")).toContainText(/The example trip, Dec \d+|All 9 of you, Dec \d+/);
  await expect(place(page, "Orlando")).toContainText("Here for Hartley Family Christmas, and for a week after.");
  await expect(place(page, "Orlando").getByText("+1 hr", { exact: true })).toBeVisible();

  // The screen opens on her places, with "Add a place" within reach: the field comes before the
  // first clock, and the way to reorder or remove is the last thing, quiet (finding D24).
  const top = async (target: Locator) => (await target.boundingBox())!.y;
  expect(await top(page.getByRole("combobox", { name: "Add a place" }))).toBeLessThan(await top(place(page, "Chicago")));
  await expect(page.getByRole("button", { name: /^Remove a place$/ })).toBeVisible();
  expect(await top(page.getByRole("button", { name: "Remove a place" }))).toBeGreaterThan(await top(place(page, "Orlando")));

  await addPlace(page, "London", "+6 hrs");
  await addPlace(page, "Tokyo", "+15 hrs");
  await expectPlaces(page, ["Chicago", "Orlando", "London", "Tokyo"]);
  // With more than one place the button is "Change the order", still at the foot.
  await expect(page.getByRole("button", { name: "Change the order", exact: true })).toBeVisible();
  expect(await top(page.getByRole("button", { name: "Change the order", exact: true }))).toBeGreaterThan(await top(place(page, "Tokyo")));

  // The field is a combobox, like every other place field: arrows move, Enter chooses (finding A17).
  const add = page.getByRole("combobox", { name: "Add a place" });
  await add.fill("Kol");
  // A place half an hour off the hour says hours and minutes, never a decimal (finding T37).
  await expect(page.getByRole("option", { name: /Kolkata/ })).toContainText("West Bengal · +11 hrs 30 min");
  await add.press("ArrowDown");
  await add.press("Enter");
  await expect(page.getByText("Kolkata is on your clocks now.")).toBeVisible();
  await expect(place(page, "Kolkata").getByText("+11 hrs 30 min", { exact: true })).toBeVisible();
  await expect(page.getByText(/\d\.\d+ hrs/)).toHaveCount(0);
  // Taken off again by the way at the foot, so the rest of this walk has the four it expects.
  await page.getByRole("button", { name: "Change the order", exact: true }).click();
  await page.getByRole("button", { name: "Remove Kolkata" }).click();
  await expect(page.getByText("Kolkata is off your clocks.")).toBeVisible();
  await page.getByRole("button", { name: "Back to the clocks" }).click();
  await expectPlaces(page, ["Chicago", "Orlando", "London", "Tokyo"]);

  // London: 8:41 PM over 2041, six hours ahead, the same day.
  const london = place(page, "London");
  await expect(clockOf(london)).toHaveAccessibleName(/^London: 8:41 PM, 2041 in 24-hour time\./);
  await expect(london.locator(".sk-lockup-12")).toHaveText(/^8:41\s*PM$/);
  await expect(london.locator(".sk-mil")).toHaveText("2041");
  await expect(london.getByText("+6 hrs", { exact: true })).toBeVisible();
  await expect(london.getByText("Tomorrow")).toHaveCount(0);

  // Tokyo: 5:41 AM over 0541, fifteen hours ahead, and already tomorrow.
  const tokyo = place(page, "Tokyo");
  await expect(clockOf(tokyo)).toHaveAccessibleName(/^Tokyo: 5:41 AM tomorrow, 0541 in 24-hour time\./);
  await expect(tokyo.locator(".sk-lockup-12")).toHaveText(/^5:41\s*AM$/);
  await expect(tokyo.locator(".sk-mil")).toHaveText("0541");
  await expect(tokyo.getByText("+15 hrs", { exact: true })).toBeVisible();
  await expect(tokyo.getByText("Tomorrow", { exact: true })).toBeVisible();

  // On every clock the four digits sit directly beneath the 12-hour time, smaller, left-aligned with it.
  for (const name of ["Chicago", "Orlando", "London", "Tokyo"]) {
    const item = place(page, name);
    const twelve = item.locator(".sk-t12");
    const military = item.locator(".sk-mil");
    await expect(military).toHaveText(/^\d{4}$/);
    const [top, under] = [(await twelve.boundingBox())!, (await military.boundingBox())!];
    expect(under.y, `${name}: the 24-hour time sits beneath the 12-hour time`).toBeGreaterThanOrEqual(top.y + top.height - 12);
    expect(Math.abs(under.x - top.x), `${name}: and starts where it starts`).toBeLessThanOrEqual(6);
    const size = (target: Locator) => target.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    expect(await size(military), `${name}: and is smaller, less than half its size`).toBeLessThan((await size(twelve)) / 2);
    // A full-width clock is wide enough for the one big time.
    expect((await item.locator(".sk-pane").boundingBox())!.width).toBeGreaterThanOrEqual(326);
  }

  // Who is there: Change asks one question with three answers.
  // Every row has a Change: each says which place it is for (finding T40).
  await expect(page.getByRole("button", { name: "Change who’s there", exact: true })).toHaveCount(0);
  await london.getByRole("button", { name: "Change who’s there in London" }).click();
  const sheet = page.getByRole("dialog", { name: "Why is London on your clocks?" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: /^Someone’s there/ })).toBeFocused();
  await expect(sheet.getByRole("link", { name: /^A trip of mine/ })).toHaveAttribute("href", "/plans/new");
  await expect(sheet.getByRole("button", { name: /^Just keep it/ })).toBeVisible();
  await sheet.getByRole("button", { name: /^Someone’s there/ }).click();
  const who = page.getByRole("dialog", { name: "Who’s in London?" });
  // No name is a mistake said under the field, not a save.
  await who.getByRole("button", { name: "Show them on the clock" }).click();
  await expect(who.getByText("Say who is there")).toBeVisible();
  await who.getByRole("textbox", { name: "Who’s there" }).fill("Megan · until June");
  await who.getByRole("textbox", { name: "Who’s there" }).press("Enter");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(london.getByRole("status")).toHaveText("Saved. The London clock now says Megan · until June.");
  await expect(clockOf(london)).toHaveAccessibleName(/^London: 8:41 PM, 2041 in 24-hour time\. Megan · until June\./);
  // The sheet gives the focus back to the button that opened it.
  await expect(london.getByRole("button", { name: "Change who’s there in London" })).toBeFocused();

  // A plan's place can be kept after the trip: "Just keep it".
  await place(page, "Orlando").getByRole("button", { name: "Change who’s there in Orlando" }).click();
  const why = page.getByRole("dialog", { name: "Why is Orlando on your clocks?" });
  await expect(why.getByText(/Right now it is here for Hartley Family Christmas/)).toBeVisible();
  await expect(why.getByRole("button", { name: /^A trip of mine/ })).toContainText("Hartley Family Christmas. It leaves a week after the trip");
  await why.getByRole("button", { name: /^Just keep it/ }).click();
  await expect(place(page, "Orlando").getByRole("status")).toHaveText("Saved. Orlando stays until you remove it.");
  await expect(place(page, "Orlando")).not.toContainText("for a week after");
  // And tied to the trip again: "A trip of mine" knows which trip goes there.
  await place(page, "Orlando").getByRole("button", { name: "Change who’s there in Orlando" }).click();
  await expect(why.getByText("Right now it is a place you keep.")).toBeVisible();
  await why.getByRole("button", { name: /^A trip of mine/ }).click();
  await expect(place(page, "Orlando").getByRole("status")).toHaveText("Saved. Orlando is here for Hartley Family Christmas, and leaves a week after it.");
  await expect(place(page, "Orlando")).toContainText("Here for Hartley Family Christmas, and for a week after.");

  // Nothing scrolls sideways on a phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // The clocks tick, and when the minute turns nothing on the screen moves.
  await page.reload();
  await expect(clockOf(place(page, "Tokyo"))).toHaveAccessibleName(/^Tokyo: 5:4\d AM tomorrow/);
  await page.waitForLoadState("load");
  await page.waitForTimeout(1500); // the weather, where there is any, has streamed in
  const boxes = () => places(page).getByRole("listitem").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON()));
  const before = await boxes();
  const shown = await clockOf(place(page, "Chicago")).getAttribute("aria-label");
  await page.evaluate(() => {
    const w = window as unknown as { shifted: number };
    w.shifted = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!entry.hadRecentInput) w.shifted += entry.value;
    }).observe({ type: "layout-shift" });
  });
  await page.clock.runFor(61_000);
  await expect(clockOf(place(page, "Chicago"))).not.toHaveAccessibleName(shown!);
  await expect(clockOf(place(page, "Chicago"))).toHaveAccessibleName(/^Chicago, home: 2:4\d PM, 144\d in 24-hour time\./);
  await page.waitForTimeout(400);
  expect(await boxes(), "no clock or row changed its place or size when the minute turned").toEqual(before);
  expect(await page.evaluate(() => (window as unknown as { shifted: number }).shifted), "no layout shift was reported").toBe(0);

  // No errors in the console, and no hydration warning: the server's clocks and the browser's agree.
  expect(heard, heard.join("\n")).toEqual([]);
});

test("putting the places in order and removing one, by keyboard alone", async ({ page, context, baseURL }) => {
  test.setTimeout(120_000);
  await signUpFreshAccount(page, "Lydia Hartley");
  await answerPlaces(page);
  await serverSays(context, MOMENT, baseURL!);
  await page.clock.setFixedTime(new Date(MOMENT));
  await page.goto("/clocks");
  await addPlace(page, "London", "+6 hrs");
  await addPlace(page, "Tokyo", "+15 hrs");

  // One button turns the clocks into rows, and stays under the keyboard as it does.
  await page.getByRole("button", { name: "Change the order", exact: true }).focus();
  await page.keyboard.press("Enter");
  const rows = page.getByRole("list", { name: "Your places, in order" });
  await expect(rows).toBeVisible();
  await expect(page.getByRole("button", { name: "Back to the clocks" })).toBeFocused();
  const order = () => rows.getByRole("listitem").locator("b").allInnerTexts();
  expect(await order()).toEqual(["Chicago", "Orlando", "London", "Tokyo"]);
  // Home has no buttons: it always comes first and cannot be removed.
  await expect(rows.getByRole("listitem").first()).toContainText("Home. Always first.");
  await expect(rows.getByRole("listitem").first().getByRole("button")).toHaveCount(0);

  // Tab goes down the rows. The first place cannot go up: its button says so and stays put.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Move Orlando up" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Move Orlando up" })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Enter");
  expect(await order()).toEqual(["Chicago", "Orlando", "London", "Tokyo"]);

  // Down moves it, says so in words, and the same button keeps the focus.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Move Orlando down" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Orlando moved down: it is 3rd now. Saved.")).toBeVisible();
  expect(await order()).toEqual(["Chicago", "London", "Orlando", "Tokyo"]);
  await expect(page.getByRole("button", { name: "Move Orlando down" })).toBeFocused();

  // On to Tokyo's Remove.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Remove Orlando" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Move Tokyo down" })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Remove Tokyo" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.getByText("Tokyo is off your clocks.")).toBeVisible();
  expect(await order()).toEqual(["Chicago", "London", "Orlando"]);
  // The focus goes to the row that is there now, not to the top of the page.
  await expect(page.getByRole("button", { name: "Move Orlando up" })).toBeFocused();

  // Back to the clocks, in the new order; and it was stored, not only shown.
  await page.getByRole("button", { name: "Back to the clocks" }).press("Enter");
  await expectPlaces(page, ["Chicago", "London", "Orlando"]);
  await page.reload();
  await expectPlaces(page, ["Chicago", "London", "Orlando"]);

  // Home shows the same clocks in the same order.
  await page.goto("/");
  const onHome = page.getByRole("region", { name: "World clock" }).getByRole("link", { name: /in 24-hour time/ });
  await expect(onHome).toHaveCount(3);
  await expect(onHome.nth(0)).toHaveAccessibleName(/^Chicago, home: /);
  await expect(onHome.nth(1)).toHaveAccessibleName(/^London: /);
  await expect(onHome.nth(2)).toHaveAccessibleName(/^Orlando: /);
});

test("her home city: the home clock, and every other clock's difference from home, follow it", async ({ page, context, baseURL }) => {
  test.setTimeout(120_000);
  await signUpFreshAccount(page, "Lydia Hartley");
  await answerPlaces(page);
  await serverSays(context, MOMENT, baseURL!);
  await page.clock.setFixedTime(new Date(MOMENT));

  await page.goto("/clocks");
  await expect(clockOf(place(page, "Chicago"))).toHaveAccessibleName(/^Chicago, home: 2:41 PM, 1441/);
  await expect(place(page, "Orlando").getByText("+1 hr", { exact: true })).toBeVisible();

  // Her home is only a guess from her phone's clock so far: her own clock asks, and "Change"
  // under it goes to the one question about home, with the guess typed in and its matches open.
  await expect(clockOf(place(page, "Chicago"))).toHaveAccessibleName(/Is this home\?$/);
  await expect(place(page, "Chicago").getByRole("heading", { name: "Is Chicago home?" })).toBeVisible();
  await place(page, "Chicago").getByRole("link", { name: "Change your home city" }).click();
  await expect(page).toHaveURL(/\/you\/home$/);
  await expect(page.getByRole("heading", { level: 1, name: "Where’s home?" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Home city" })).toHaveValue("Chicago");
  await expect(page.getByRole("option", { name: /Chicago/ })).toBeVisible();
  // Typed words are not a place: saving before choosing is a mistake said under the field.
  await page.getByRole("button", { name: "Save my home city" }).click();
  await expect(page.getByText("Choose your home city from the list.")).toBeVisible();
  await page.getByRole("combobox", { name: "Home city" }).fill("Den");
  await page.getByRole("option", { name: /Denver/ }).click();
  await page.getByRole("button", { name: "Save my home city" }).click();

  // Back on You, the row has the new city and a sentence beside it says what was saved.
  await expect(page).toHaveURL(/\/you\?saved=home$/);
  const about = page.getByRole("region", { name: "About you" });
  await expect(about.getByRole("status")).toHaveText(/^Saved\. Home is Denver now, and your home clock moved with it\. Flight searches start from .+ \(DEN\)\.$/);
  await expect(about).toContainText("Denver, Colorado");
  await expect(about).toContainText("(DEN)");

  // The home clock is Denver's now, an hour behind Chicago; Orlando is two hours ahead of it.
  await page.goto("/clocks");
  await expectPlaces(page, ["Denver", "Orlando"]);
  await expect(clockOf(place(page, "Denver"))).toHaveAccessibleName(/^Denver, home: 1:41 PM, 1341 in 24-hour time\./);
  await expect(place(page, "Orlando").getByText("+2 hrs", { exact: true })).toBeVisible();
  // A new place counts its hours from the new home.
  await addPlace(page, "London", "+7 hrs");
  await expect(place(page, "London").getByText("+7 hrs", { exact: true })).toBeVisible();
  // And Home's own clocks agree.
  await page.goto("/");
  await expect(page.getByRole("region", { name: "World clock" }).getByRole("link", { name: /^Denver, home: 1:41 PM, 1341/ })).toBeVisible();

  // Her name and her phone number are changed the same way: one question each.
  await page.goto("/you");
  await page.getByRole("link", { name: "Change phone" }).click();
  await page.getByRole("textbox", { name: /^Phone number/ }).fill("call me");
  await page.getByRole("button", { name: "Save my number" }).click();
  await expect(page.getByText("Use digits, like 612 555 0142. A plus sign at the start is fine.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: /^Phone number/ })).toHaveValue("call me");
  await page.getByRole("textbox", { name: /^Phone number/ }).fill("612 555 0142");
  await page.getByRole("button", { name: "Save my number" }).click();
  await expect(page.getByRole("region", { name: "About you" }).getByRole("status")).toHaveText("Saved. Your number is 612 555 0142.");

  await page.getByRole("link", { name: "Change name" }).click();
  await page.getByRole("textbox", { name: "Your name" }).fill("Lydia H.");
  await page.getByRole("button", { name: "Save my name" }).click();
  await expect(page.getByRole("region", { name: "About you" }).getByRole("status")).toHaveText("Saved. You are Lydia H. here now.");
  await expect(page.getByRole("heading", { level: 1, name: "Lydia H." })).toBeVisible();
});

test("You: 24-hour time everywhere changes Home's clocks; the theme survives a reload; her data downloads; and she can sign out", async ({ page, context, baseURL }) => {
  test.setTimeout(150_000);
  const heard = complaints(page);
  const account = await signUpFreshAccount(page, "Lydia Hartley");
  await serverSays(context, MOMENT, baseURL!);
  await page.clock.setFixedTime(new Date(MOMENT));

  // As she starts: the 12-hour time with the 24-hour time beneath, which is what she asked for.
  await page.goto("/");
  const onHome = page.getByRole("region", { name: "World clock" });
  await expect(onHome.getByRole("link", { name: /^Chicago, home: 2:41 PM, 1441 in 24-hour time\./ })).toBeVisible();

  await page.goto("/you");
  await expect(page.getByRole("heading", { level: 1, name: "Lydia Hartley" })).toBeVisible();
  const times = page.getByRole("group", { name: "How times are shown" });
  await expect(times.getByRole("button", { name: /^12-hour, with 24-hour beneath/ })).toHaveAttribute("aria-pressed", "true");

  // One tap, saved, and said in words beside it.
  await times.getByRole("button", { name: /^24-hour everywhere/ }).click();
  const timesSection = page.getByRole("region", { name: "How times are shown" });
  await expect(timesSection.getByRole("status")).toHaveText("Saved. Every time shows as 14:41 now.");
  await expect(times.getByRole("button", { name: /^24-hour everywhere/ })).toHaveAttribute("aria-pressed", "true");
  await expect(times.getByRole("button", { name: /^12-hour, with 24-hour beneath/ })).toHaveAttribute("aria-pressed", "false");

  // Home's clocks follow: 14:41 and 15:41, with no AM or PM and no second line.
  await page.goto("/");
  await expect(onHome.getByRole("link", { name: /^Chicago, home: 14:41\./ })).toBeVisible();
  await expect(onHome.getByRole("link", { name: /^Orlando: 15:41\./ })).toBeVisible();
  // And so does the world-clock screen.
  await page.goto("/clocks");
  await expect(clockOf(place(page, "Chicago"))).toHaveAccessibleName(/^Chicago, home: 14:41\./);

  // Back to her own style: the finer points are folded away under it.
  await page.goto("/you");
  await times.getByRole("button", { name: /^12-hour, with 24-hour beneath/ }).click();
  await expect(timesSection.getByRole("status")).toHaveText("Saved. A time shows as 2:41 PM, with 1441 beneath it.");
  await timesSection.getByText("More about times").click();
  // (These are real radio buttons and switches drawn as pills: a person presses the words.)
  await timesSection.getByText("14:41", { exact: true }).click();
  await expect(timesSection.getByRole("radio", { name: "14:41" })).toBeChecked();
  await expect(timesSection.getByRole("status")).toHaveText("Saved. The 24-hour time is written 14:41.");
  await page.goto("/");
  await expect(onHome.getByRole("link", { name: /^Chicago, home: 2:41 PM, 14:41 in 24-hour time\./ })).toBeVisible();

  // The weather on her clocks, and which news Heads up reads: a switch each, saved as it is flipped.
  await page.goto("/you");
  const weather = page.getByRole("region", { name: "Clocks and weather" });
  await expect(weather.getByRole("link", { name: "Change world clock" })).toHaveAttribute("href", "/clocks");
  await expect(weather.getByRole("switch", { name: /^Weather on your clocks/ })).toBeChecked();
  await weather.getByText("Weather on your clocks").click();
  await expect(weather.getByRole("status")).toHaveText("Saved. Your clocks show a plain sky, with no weather.");
  await weather.getByText("°C and kilometers").click();
  await expect(weather.getByRole("status")).toHaveText("Saved. Weather and distances are in °C and kilometers.");
  const news = page.getByRole("region", { name: "Heads up reads" });
  await expect(news.getByRole("switch")).toHaveCount(3);
  await expect(news.getByRole("switch", { name: /^Skift/ })).toBeChecked();
  await news.getByText("Skift", { exact: true }).click();
  await expect(news.getByRole("status")).toHaveText("Saved. Heads up no longer reads Skift.");

  // The theme: three choices, the current one ticked. A choice is applied at once and survives a reload.
  const theme = page.getByRole("group", { name: "Light or dark" });
  await expect(theme.getByRole("button", { name: /^Match my phone/ })).toHaveAttribute("aria-pressed", "true");
  await theme.getByRole("button", { name: /^Dark/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("region", { name: "Light or dark" }).getByRole("status").first()).toHaveText("Saved. It stays dark.");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(theme.getByRole("button", { name: /^Dark/ })).toHaveAttribute("aria-pressed", "true");
  // What was switched is still switched after the reload: it was stored, not only shown.
  await expect(news.getByRole("switch", { name: /^Skift/ })).not.toBeChecked();
  await expect(news.getByRole("switch", { name: /^BBC News/ })).toBeChecked();
  await expect(weather.getByRole("switch", { name: /^Weather on your clocks/ })).not.toBeChecked();
  await expect(weather.getByRole("radio", { name: "°C and kilometers" })).toBeChecked();
  // Heads up still opens with a source turned off.
  await page.goto("/heads-up");
  await expect(page.getByRole("heading", { level: 1, name: "Heads up" })).toBeVisible();

  // The Your sky strip, exactly as on Home.
  await page.goto("/you");
  await expect(page.getByRole("region", { name: "Your sky" }).getByRole("link").first()).toHaveAttribute("href", "/you/sky");
  // Nothing scrolls sideways on a phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Download my data: one file, hers, with nothing in it that opens anything.
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download my data" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^etoile-export-\d{4}-\d{2}-\d{2}\.json$/);
  const file = JSON.parse(await readFile((await download.path())!, "utf8")) as { format: string; account: Record<string, unknown>; clocks: unknown[]; plans: { plan: { title: string } }[] };
  expect(file.format).toBe("etoile-export");
  expect(file.account.email).toBe(account.email);
  expect(file.account).toMatchObject({ timeStyle: "12h_with_24h", militaryStyle: "14:41", units: "metric", theme: "dark", clockShowsWeather: false });
  expect(file.account).not.toHaveProperty("passwordHash");
  expect(file.clocks).toHaveLength(2);
  expect(file.plans.map((entry) => entry.plan.title)).toEqual(["Hartley Family Christmas"]);
  await expect(page.getByRole("region", { name: "Your account" }).getByText(/^Done\. Look in your downloads for etoile-export-/)).toBeVisible();

  expect(heard, heard.join("\n")).toEqual([]);

  // Sign out: a soft button at the foot of the screen.
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect.poll(() => hasSessionCookie(page)).toBe(false);
  await expect(page).toHaveURL(/\/$/);
  // And You asks her to sign in again.
  await page.goto("/you");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fyou$/);
});

test("deleting the account asks first, says what would go, and needs a typed word and her password", async ({ page }) => {
  test.setTimeout(120_000);
  const account = await signUpFreshAccount(page, "Lydia Hartley");
  await page.goto("/you");
  await page.getByRole("button", { name: "Delete my account" }).click();
  const sheet = page.getByRole("dialog", { name: "Delete your account for good?" });
  await expect(sheet).toBeVisible();
  // What would go, counted from what the account really holds.
  await expect(sheet).toContainText("This removes your 1 plan with everyone and everything in it, the 1 page you made to share");
  await expect(sheet).toContainText("your 2 clocks and everything kept in your sky.");
  await expect(sheet).toContainText("It cannot be undone.");

  // Nothing happens without the word, or with the wrong password.
  await sheet.getByRole("button", { name: "Delete my account for good" }).click();
  await expect(sheet.getByText("Type the word delete to go on.")).toBeVisible();
  await sheet.getByRole("textbox", { name: "Type the word delete to go on" }).fill("delete");
  await sheet.getByLabel("Your password").fill("not her password");
  await sheet.getByRole("button", { name: "Delete my account for good" }).click();
  await expect(sheet.getByText("That password is not right.")).toBeVisible();
  // The word stays; the password is never sent back.
  await expect(sheet.getByRole("textbox", { name: "Type the word delete to go on" })).toHaveValue("delete");
  await expect(sheet.getByLabel("Your password")).toHaveValue("");

  // "Keep my account" closes the sheet and changes nothing.
  await sheet.getByRole("button", { name: "Keep my account" }).click();
  await expect(sheet).toBeHidden();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Lydia Hartley" })).toBeVisible();

  // With the word and her password, it is gone: she is signed out, and cannot sign in again.
  await page.getByRole("button", { name: "Delete my account" }).click();
  await sheet.getByRole("textbox", { name: "Type the word delete to go on" }).fill("delete");
  await sheet.getByLabel("Your password").fill(account.password);
  await sheet.getByRole("button", { name: "Delete my account for good" }).click();
  await expect.poll(() => hasSessionCookie(page)).toBe(false);
  await page.goto("/sign-in");
  await submitSignIn(page, account);
  await expect.poll(() => hasSessionCookie(page), { timeout: 4_000 }).toBe(false);
  await expect(page).toHaveURL(/\/sign-in/);
});

test("a change that cannot be stored says so beside the control, and the control goes back", async ({ page }) => {
  test.setTimeout(120_000);
  await signUpFreshAccount(page, "Lydia Hartley");
  await answerPlaces(page);
  await page.goto("/clocks");
  await addPlace(page, "London", "+6 hrs");

  // From here on, nothing she changes reaches the server: as on a train with no signal.
  await page.route("**/*", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));

  // The order: the row moves under her thumb, then goes back, and a sentence says why.
  await page.getByRole("button", { name: "Change the order", exact: true }).click();
  const rows = page.getByRole("list", { name: "Your places, in order" });
  await page.getByRole("button", { name: "Move Orlando down" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "We couldn’t save that just now. Nothing changed. Try again in a moment." })).toBeVisible();
  await expect.poll(() => rows.getByRole("listitem").locator("b").allInnerTexts()).toEqual(["Chicago", "Orlando", "London"]);

  // A switch on You: the same.
  await page.goto("/you");
  const news = page.getByRole("region", { name: "Heads up reads" });
  await news.getByText("Skift", { exact: true }).click();
  await expect(news.getByRole("alert")).toHaveText("We couldn’t save that just now. Nothing changed. Try again in a moment.");
  await expect(news.getByRole("switch", { name: /^Skift/ })).toBeChecked();
  await expect(news.getByRole("status")).toHaveText("");
});

test("her home is asked, never assumed: her own clock asks once, Yes makes it home, and the clock then has its weather line", async ({ page, context, baseURL }) => {
  test.setTimeout(150_000);
  await signUpFreshAccount(page, "Lydia Hartley");
  await answerPlaces(page);
  await serverSays(context, MOMENT, baseURL!);
  await page.clock.setFixedTime(new Date(MOMENT));

  // Home: her own clock is never the empty one. While home is a guess it asks; under the
  // clocks, on paper, the question with its two answers (decision 12, finding D9).
  await page.goto("/");
  const onHome = page.getByRole("region", { name: "World clock" });
  await expect(onHome.getByRole("link", { name: /^Chicago, home: 2:41 PM, 1441 in 24-hour time\. Is this home\?$/ })).toBeVisible();
  await expect(onHome.getByRole("heading", { name: "Is Chicago home?" })).toBeVisible();
  await expect(onHome.getByRole("link", { name: "Change your home city" })).toHaveAttribute("href", "/you/home");
  // You says it is a guess, too.
  await page.goto("/you");
  await expect(page.getByRole("region", { name: "About you" })).toContainText("Chicago, as a guess");

  // Yes: the city is looked up and saved as her home. (When the place service cannot find it
  // for certain she lands on "Where's home?" with the guess typed in, and chooses it there.)
  await page.goto("/");
  await onHome.getByRole("button", { name: "Yes, Chicago is home" }).click();
  await expect
    .poll(async () => (new URL(page.url()).pathname === "/you/home" ? "asked" : (await onHome.getByRole("heading", { name: "Is Chicago home?" }).count()) === 0 ? "saved" : "waiting"), { timeout: 30_000 })
    .not.toBe("waiting");
  if (new URL(page.url()).pathname === "/you/home") {
    await expect(page.getByRole("combobox", { name: "Home city" })).toHaveValue("Chicago");
    await page.getByRole("option", { name: /Chicago/ }).click();
    await page.getByRole("button", { name: "Save my home city" }).click();
    await expect(page).toHaveURL(/\/you\?saved=home$/);
    await page.goto("/");
  }

  // Her home is known now: the question is gone for good, and her clock says she is here.
  await expect(onHome.getByRole("heading", { name: "Is Chicago home?" })).toHaveCount(0);
  await expect(onHome.getByRole("link", { name: /^Chicago, home: 2:41 PM, 1441 in 24-hour time\. You’re here\./ })).toBeVisible();
  await page.goto("/you");
  const about = page.getByRole("region", { name: "About you" });
  await expect(about).toContainText("Chicago, Illinois");
  await expect(about).not.toContainText("as a guess");
  await expect(about).toContainText("(ORD)");
  // On the world clock her row is the plain one again, with its Change.
  await page.goto("/clocks");
  await expect(place(page, "Chicago").getByRole("heading", { name: "Is Chicago home?" })).toHaveCount(0);
  await expect(place(page, "Chicago").getByRole("link", { name: "Change your home city" })).toHaveAttribute("href", "/you/home");
  await expect(place(page, "Chicago")).toContainText("You’re here");
});

test("You: she can change her password, keep the sky still, and sign out everywhere", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const heard = complaints(page);
  const account = await signUpFreshAccount(page, "Lydia Hartley");
  const NEW_PASSWORD = "three quiet lanterns drifting";

  // A second device, signed in to the same account.
  const other = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const phone = await other.newPage();
  await phone.goto("/sign-in");
  await submitSignIn(phone, account);
  await expect.poll(() => hasSessionCookie(phone)).toBe(true);

  await page.goto("/you");
  const mine = page.getByRole("region", { name: "Your account" });

  // Keep the sky still: one switch beside light or dark, applied at once and kept on this device (finding A24).
  const look = page.getByRole("region", { name: "Light or dark" });
  await expect(page.locator("html")).toHaveClass(/\bmotion\b/);
  await look.getByText("Keep the sky still", { exact: true }).click();
  await expect(page.locator("html")).not.toHaveClass(/\bmotion\b/);
  await expect(look.getByRole("status").filter({ hasText: "Saved. The sky stays still on this device." })).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).not.toHaveClass(/\bmotion\b/);
  await expect(look.getByRole("switch", { name: /^Keep the sky still/ })).toBeChecked();
  // Nothing on Home is moving either: no animation is running on a sky.
  await page.goto("/");
  await page.waitForLoadState("load");
  expect(await page.evaluate(() => document.getAnimations().filter((animation) => animation.playState === "running").length)).toBe(0);
  await page.goto("/you");
  await look.getByText("Keep the sky still", { exact: true }).click();
  await expect(page.locator("html")).toHaveClass(/\bmotion\b/);

  // Change my password (finding T35): the wrong current password is said under its field…
  await mine.getByRole("button", { name: "Change my password" }).click();
  const sheet = page.getByRole("dialog", { name: "Choose a new password." });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel("The password you have now").fill("not her password");
  await sheet.getByLabel("Your new password").fill(NEW_PASSWORD);
  await sheet.getByRole("button", { name: "Change my password" }).click();
  await expect(sheet.getByText("That is not your current password.")).toBeVisible();
  // …a password that is too short is said under the other, and neither is ever sent back.
  await expect(sheet.getByLabel("The password you have now")).toHaveValue("");
  await sheet.getByLabel("The password you have now").fill(account.password);
  await sheet.getByLabel("Your new password").fill("short");
  await sheet.getByRole("button", { name: "Change my password" }).click();
  await expect(sheet.getByText(/^Use at least \d+ characters\.$/)).toBeVisible();
  // With both right it is changed, and said in words beside the button.
  await sheet.getByLabel("The password you have now").fill(account.password);
  await sheet.getByLabel("Your new password").fill(NEW_PASSWORD);
  await sheet.getByRole("button", { name: "Change my password" }).click();
  await expect(sheet).toBeHidden();
  await expect(mine.getByRole("status").filter({ hasText: "Saved. Your password is changed, and every other device is signed out." })).toBeVisible();
  // This device stays signed in; the other one is out.
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Lydia Hartley" })).toBeVisible();
  await phone.goto("/you");
  await expect(phone).toHaveURL(/\/sign-in(\?next=%2Fyou)?$/);
  // The old password no longer opens the account; the new one does. (The browser may still
  // hold the cookie of the session that was ended: drop it, so the cookie says who is signed in.)
  await other.clearCookies();
  await phone.goto("/sign-in");
  await submitSignIn(phone, account);
  await expect.poll(() => hasSessionCookie(phone), { timeout: 4_000 }).toBe(false);
  await phone.goto("/sign-in");
  await submitSignIn(phone, { email: account.email, password: NEW_PASSWORD });
  await expect.poll(() => hasSessionCookie(phone)).toBe(true);

  expect(heard, heard.join("\n")).toEqual([]);

  // Sign out everywhere: it asks first, and "Stay signed in" changes nothing.
  await mine.getByRole("button", { name: "Sign out everywhere" }).click();
  const ask = page.getByRole("dialog", { name: "Sign out on every device?" });
  await expect(ask).toContainText("this one too");
  await ask.getByRole("button", { name: "Stay signed in" }).click();
  await expect(ask).toBeHidden();
  expect(await hasSessionCookie(page)).toBe(true);
  // Yes: this device is signed out, and so is the other.
  await mine.getByRole("button", { name: "Sign out everywhere" }).click();
  await ask.getByRole("button", { name: "Yes, sign out everywhere" }).click();
  await expect.poll(() => hasSessionCookie(page)).toBe(false);
  await phone.goto("/you");
  await expect(phone).toHaveURL(/\/sign-in(\?next=%2Fyou)?$/);
  await other.close();
});
