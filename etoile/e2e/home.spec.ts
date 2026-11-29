import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// Home, the first run and travel day, as a person meets them: in a phone-sized window, and
// once at 1440 wide.
//
// A fresh account starts with the example plan ("Hartley Family Christmas"). The example is a
// demonstration, never hers (decision 1): its Home says so in one sentence, the plate's one
// button is "Look around the example", nothing asks her to book anything, and the Heads up tab
// has no badge. Once she has a plan of her own, Home is about that plan: the plate, the
// sentence, the count, Travel day on its first day and Home again the day after. The made-up
// trip never takes the plate from it, and puts itself away when its own first day arrives.
//
// Time travel: outside production a cookie named etoile_now makes the server answer that
// moment for pages (src/lib/request.ts); the browser's own clock is moved to match.

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "America/Chicago", locale: "en-US" });

const DAY_MS = 86_400_000;
const DULUTH = { kind: "city", name: "Duluth", region: "Minnesota", countryCode: "US", lat: 46.78667, lon: -92.10049, tz: "America/Chicago" };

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

/** A day counted from today on the calendar at home (Chicago), as `YYYY-MM-DD`. */
function dayFromNow(days: number): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
  return new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Looks at the app as if it were this moment: the server through the cookie, the browser through its clock. */
async function pretendItIs(context: BrowserContext, page: Page, iso: string, baseURL: string) {
  await context.addCookies([{ name: "etoile_now", value: iso, url: baseURL }]);
  await page.clock.setFixedTime(new Date(iso));
}

/** Answers the place field's lookups from here, so the flow is the same on every run. */
async function answerPlaces(page: Page): Promise<void> {
  await page.route("**/api/places?**", async (route) => {
    const query = (new URL(route.request().url()).searchParams.get("q") ?? "").trim().toLowerCase();
    const found = [DULUTH].filter((place) => query.length >= 2 && place.name.toLowerCase().startsWith(query));
    await route.fulfill({
      json: { ok: true, stale: false, unavailable: false, source: "test", results: found.map((place) => ({ place, label: `${place.name}, ${place.region}, United States`, detail: `${place.region}, United States` })) },
    });
  });
}

/** A family get-together of her own in Duluth, made through New. Returns its address. */
async function planGetTogether(page: Page, title: string, start: string, end: string): Promise<string> {
  await page.goto("/plans/new?template=family_event");
  await page.getByRole("combobox", { name: "Place" }).fill("Dul");
  await page.getByRole("option", { name: /Duluth/ }).click();
  await page.getByRole("button", { name: "Next: the dates" }).click();
  await page.getByLabel("First day").fill(start);
  await page.getByLabel("Last day").fill(end);
  await page.getByRole("button", { name: "Next: who’s coming" }).click();
  await page.getByRole("button", { name: "Next: its name" }).click();
  await page.getByLabel("Name", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Make this plan" }).click();
  await expect(page).toHaveURL(/\/plans\/(?!new)[a-z0-9]+$/);
  return new URL(page.url()).pathname;
}

const EXAMPLE = "Hartley Family Christmas";
const plate = (page: Page, name = EXAMPLE) => page.getByRole("region", { name });
const section = (page: Page, name: string | RegExp) => page.getByRole("region", { name });
/** The count on the Heads up tab. It is not drawn at all at zero. */
const badge = (page: Page) => page.getByRole("navigation", { name: "Main" }).getByLabel(/^\d+ needs? you$/);

test("a fresh account's Home: one sentence, the example on its plate, and one button that looks around it (D1)", async ({ page }) => {
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  await page.goto("/");

  // The greeting, with her first name, and one sentence that says what this is.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^(Good (morning|afternoon|evening)|Hello), Lydia\.$/);
  await expect(page.getByText("Here’s an example to look around. Nothing in it is real.")).toBeVisible();

  // The example's plate: its name, that it is an example, and how it stands: three things left, as drawn.
  const hero = plate(page);
  await expect(hero).toBeVisible();
  await expect(hero.getByRole("heading", { name: EXAMPLE })).toBeVisible();
  await expect(hero.getByText(/^Example · 9 people · \d+ days to go$/)).toBeVisible();
  await expect(hero.getByText("3 things left")).toBeVisible();
  // Most of the figure is lit, and it is only to look at: no gold tag, nothing that asks her to book.
  await expect(hero.getByRole("group", { name: /as a constellation\. Seven stars are lit/ })).toBeVisible();
  await expect(hero.getByText(/needs you/i)).toHaveCount(0);
  await expect(hero.getByRole("link", { name: /minivan/i })).toHaveCount(0);

  // The one filled button agrees with the sentence; the other way on stands directly under the plate.
  const look = hero.getByRole("link", { name: "Look around the example" });
  await expect(look).toHaveAttribute("href", /^\/plans\/[^/]+$/);
  const own = page.getByRole("main").getByRole("link", { name: "Plan something new" });
  await expect(own).toHaveAttribute("href", "/plans/new");
  const [heroBox, ownBox, clockBox] = [(await hero.boundingBox())!, (await own.boundingBox())!, (await section(page, "World clock").boundingBox())!];
  expect(ownBox.y).toBeGreaterThanOrEqual(heroBox.y + heroBox.height);
  expect(ownBox.y).toBeLessThan(clockBox.y);

  // "Example" is said once on the plate, and nothing made up is counted or listed as hers:
  // no badge on the Heads up tab, no Heads up notes on Home, no ringed "Needs you" on a tile.
  await expect(hero.getByText(/Example/)).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "This trip is made up." })).toHaveCount(0);
  await expect(badge(page)).toHaveCount(0);
  await expect(section(page, "Heads up")).toHaveCount(0);
  await expect(section(page, /^Bookings for/).getByText("Needs you")).toHaveCount(0);
  await expect(page.getByRole("main").getByText(/minivan/i)).toHaveCount(0);
  // A made-up trip is never kept: it will not be "the first" in her sky.
  await expect(section(page, "Your sky").getByText("Nothing here yet.")).toBeVisible();
  await expect(section(page, "Your sky")).not.toContainText("Hartley");

  // Nothing scrolls sideways on a phone, and Home has nothing to complain about.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(complaints, complaints.join("\n")).toEqual([]);

  // The one button opens the example itself, which stands as drawn.
  await look.click();
  await expect(page).toHaveURL(/\/plans\/[^/]+$/);
  await expect(page.getByRole("heading", { level: 1, name: EXAMPLE })).toBeVisible();
  await expect(page.getByRole("heading", { name: "3 things left" })).toBeVisible();

  expect(complaints.filter((line) => /hydrat/i.test(line)), complaints.join("\n")).toEqual([]);
});

test("the world clock: four or fewer clocks, each with the 12-hour time and four 24-hour digits beneath it", async ({ page }) => {
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  await page.goto("/");

  const clocks = section(page, "World clock");
  const panes = clocks.getByRole("link", { name: /in 24-hour time/ });
  await expect(panes.first()).toBeVisible();
  const count = await panes.count();
  expect(count).toBeGreaterThanOrEqual(2);
  expect(count).toBeLessThanOrEqual(4);
  for (const pane of await panes.all()) {
    // (late in the evening a clock further east also says "Tomorrow" beside its 24-hour time)
    await expect(pane.locator(".sk-lockup-24")).toHaveText(/^\d{4}(Tomorrow|Yesterday)?$/);
    await expect(pane).toHaveAttribute("href", "/clocks");
  }
  // The example's clock says what it is for, and never calls made-up people hers.
  await expect(clocks.getByText(/^The example trip, /)).toBeVisible();
  await expect(clocks.getByText(/All 9 of you/)).toHaveCount(0);

  // The clocks tick in the browser: the page says nothing about a mismatch when they take over.
  await page.waitForTimeout(500);
  expect(complaints.filter((line) => /hydrat/i.test(line)), complaints.join("\n")).toEqual([]);
});

test("the six booking tiles link to their tools, and Share copies the page's real address", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signUpFreshAccount(page);
  await page.goto("/");

  const tiles = section(page, /^Bookings for/);
  const expected: [RegExp, string][] = [
    [/^Flights/, "flights"],
    [/^Stay/, "stay"],
    [/^Car/, "car"],
    [/^Rides/, "rides"],
    [/^Food/, "food"],
    [/^Send ahead/, "send-ahead"],
  ];
  for (const [name, tool] of expected) {
    await expect(tiles.getByRole("link", { name }), tool).toHaveAttribute("href", new RegExp(`^/plans/[^/]+/${tool}$`));
  }
  // The example's tiles say where each tool stands, in words; none of them asks.
  await expect(tiles.getByRole("link", { name: /^Car/ })).toContainText("Not started");
  await expect(tiles.getByRole("link", { name: /^Rides/ })).toContainText("3 rides set");
  await expect(tiles.getByRole("link", { name: "See everything for this trip" })).toHaveAttribute("href", /^\/plans\/[^/]+$/);

  // The family's page: its address as the app is really being reached, with a tail nobody can
  // guess (never the bare, well-known "hartley-christmas"), how many have replied, and Share.
  const host = new URL(baseURL!).host;
  const site = section(page, "The family’s page");
  await expect(site.getByText(new RegExp(`^${host.replace(/[.]/g, "\\.")}/hartley-christmas-[a-z0-9]{6}$`))).toBeVisible();
  await expect(site.getByText("etoile.app", { exact: false })).toHaveCount(0);
  await expect(site.getByText("7 of 9 have replied")).toBeVisible();
  const share = site.getByRole("button", { name: "Share" });
  await share.focus();
  await page.keyboard.press("Enter"); // by keyboard, as well as by touch
  // No share sheet in this browser: the address is copied, and the button says so.
  await expect(site.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(new RegExp(`^${baseURL}/hartley-christmas-[a-z0-9]{6}$`));
});

test("with a plan of her own, Home is hers: the plate, the sentence, the count, Travel day and the day after; the example never takes over (decision 1)", async ({ page, context, baseURL }) => {
  test.setTimeout(180_000);
  const complaints = watchConsole(page);
  await answerPlaces(page);
  await signUpFreshAccount(page, "Zoë Lindqvist");

  // Her own get-together, sooner than the example or not: it is hers, so it comes first.
  const start = dayFromNow(12);
  const mine = await planGetTogether(page, "Grandma June’s 80th", start, dayFromNow(17));

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^(Good (morning|afternoon|evening)|Hello), Zoë\.$/);
  // The plate is her plan's, with its own next thing on its one button.
  const hero = plate(page, "Grandma June’s 80th");
  await expect(hero).toBeVisible();
  await expect(hero.getByText(/^\d+ things left$/)).toBeVisible();
  await expect(plate(page)).toHaveCount(0);
  // One thing needs her, and it is hers: the sentence, the button and the badge agree.
  const sentence = page.getByRole("main").locator("p").filter({ hasText: /^Just one thing needs you: / });
  await expect(sentence).toBeVisible();
  await expect(sentence).not.toContainText(/minivan|Hartley/i);
  await expect(badge(page)).toHaveText("1");
  await expect(hero.getByRole("link").last()).toHaveAttribute("href", new RegExp(`^${mine}/`));
  // The example is still there to look around: one quiet row, marked, with no ringed star.
  const also = section(page, "Also coming up");
  const row = also.getByRole("link", { name: /Hartley Family Christmas/ });
  await expect(row).toContainText("Example");
  await expect(row).toContainText("3 things left");
  await expect(row).not.toContainText(/minivan/i);
  // Home's Heads up is about her plan: nothing made up is listed there.
  const headsUp = section(page, "Heads up");
  await expect(headsUp.getByRole("link").first()).toBeVisible();
  await expect(headsUp).not.toContainText(/minivan|Marisol|Chris and Dana/i);
  expect(complaints, complaints.join("\n")).toEqual([]);

  // Her first day: Home becomes Travel day, and it is about her get-together.
  await pretendItIs(context, page, `${start}T15:12:00Z`, baseURL!);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Travel day, Zoë.");
  // The day is not for chores: the sentence does not count what is still open (D17).
  await expect(page.getByText("Here’s how today goes.")).toBeVisible();
  await expect(page.getByRole("main").getByText(/still open for this trip/)).toHaveCount(0);
  const travel = plate(page, "Grandma June’s 80th");
  await expect(travel.getByText(/Today/)).toBeVisible();
  // The plate asks for nothing today: no gold tag, and its button opens the trip.
  await expect(travel.getByText(/needs you/i)).toHaveCount(0);
  await expect(travel.getByRole("link", { name: "Open the trip" })).toHaveAttribute("href", mine);
  await expect(section(page, "Today")).toBeVisible();
  await expect(page.getByRole("link", { name: "See everything for this trip" })).toHaveAttribute("href", mine);
  await expect(page.getByRole("main").getByText(EXAMPLE)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(complaints, complaints.join("\n")).toEqual([]);

  // The day after: Home is Home again, with her trip under way and one button for today.
  await pretendItIs(context, page, new Date(Date.parse(`${start}T18:00:00Z`) + DAY_MS).toISOString(), baseURL!);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^(Good (morning|afternoon|evening)|Hello), Zoë\.$/);
  const during = plate(page, "Grandma June’s 80th");
  await expect(during.getByText(/Happening now/)).toBeVisible();
  await expect(during.getByRole("link", { name: "Open today" })).toHaveAttribute("href", mine);
  await expect(section(page, "World clock")).toBeVisible();

  // The trip itself opens with today, not with a list of chores (D7).
  await during.getByRole("link", { name: "Open today" }).click();
  await expect(page).toHaveURL(mine);
  await expect(page.getByRole("heading", { name: "Today", exact: true })).toBeVisible();
  await expect(page.getByText(/^Day 2 of 6\. /)).toBeVisible();
  await expect(page.getByRole("main").getByText(/needs you/i)).toHaveCount(0);
  await expect(page.getByRole("main").getByText(/Do these and/)).toHaveCount(0);
  // What is still open is folded away under one quiet pill.
  const open = page.getByText(/^Still open \(\d+\)$/);
  await expect(open).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark done" }).first()).toBeHidden();
  await open.click();
  await expect(page.getByRole("region", { name: "Still open" }).getByRole("listitem").first()).toBeVisible();

  // Months later, when the made-up trip's own days have come and gone: it never was Travel day,
  // it is not "under way" or "finished" anywhere, and nothing of it is kept in her sky.
  await pretendItIs(context, page, new Date(Date.now() + 400 * DAY_MS).toISOString(), baseURL!);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(/Travel day/);
  await expect(page.getByRole("main").getByText(EXAMPLE)).toHaveCount(0);
  await expect(section(page, "Your sky")).toBeVisible();
  await expect(section(page, "Your sky")).not.toContainText("Hartley");
  await page.goto("/plans");
  await expect(page.getByRole("region", { name: "Coming up" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Bring back the example" })).toBeVisible();

  expect(complaints.filter((line) => /hydrat/i.test(line)), complaints.join("\n")).toEqual([]);
});

test("with no plans at all, Home is the first run; the example can be looked around again", async ({ page }) => {
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  await page.goto("/");

  // Remove the example, from its own screen.
  const tripHref = await plate(page).getByRole("link", { name: "Look around the example" }).getAttribute("href");
  await page.goto(tripHref!);
  await page.getByRole("button", { name: "Remove the example" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Yes, remove it/ }).click();
  await expect(page).not.toHaveURL(new RegExp(`${tripHref}$`));

  // Nothing planned: the welcome, the first plate, the three kinds of plan, her home clock and a place to add.
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Welcome, Lydia.");
  await expect(page.getByText("Nothing planned yet.")).toBeVisible();
  await expect(page.getByText("What would you like to plan?")).toBeVisible();
  await expect(page.getByRole("region", { name: "Your first constellation" })).toContainText("Every plan starts as a few stars.");
  for (const [name, template] of [
    ["A trip", "trip"],
    ["A family get-together", "family_event"],
    ["Work travel", "work"],
  ] as const) {
    await expect(page.getByRole("link", { name: new RegExp(`^${name}`) })).toHaveAttribute("href", `/plans/new?template=${template}`);
  }
  const clocks = section(page, "World clock");
  await expect(clocks.getByRole("link", { name: /, home: .*in 24-hour time/ })).toHaveCount(1);
  await expect(clocks.getByRole("link", { name: /Add a place/ })).toHaveAttribute("href", "/clocks");
  // No plate of a trip, no tiles, no Heads up: there is nothing for them to be about.
  await expect(page.getByRole("region", { name: /^Bookings for/ })).toHaveCount(0);
  await expect(page.getByText("3 things left")).toHaveCount(0);

  // The other way on: look around the example. One press brings it back and opens it.
  await page.getByRole("button", { name: "Look around the example" }).click();
  await expect(page).toHaveURL(/\/plans\/[^/]+$/);
  await page.goto("/");
  await expect(plate(page).getByText("3 things left")).toBeVisible();

  expect(complaints.filter((line) => /hydrat/i.test(line)), complaints.join("\n")).toEqual([]);
});

test.describe("at 1440 wide", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Home runs in two columns: the plate beside the clocks, nothing cut, no sideways scroll", async ({ page }) => {
    const complaints = watchConsole(page);
    await signUpFreshAccount(page, "Lydia Hartley");
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^(Good (morning|afternoon|evening)|Hello), Lydia\.$/);
    const hero = plate(page);
    await expect(hero.getByText("3 things left")).toBeVisible();
    await expect(hero.getByRole("link", { name: "Look around the example" })).toHaveAttribute("href", /^\/plans\/[^/]+$/);
    // The figure says, in words, what is lit and what is not.
    await expect(hero.getByRole("group", { name: /as a constellation\. Seven stars are lit\. Three are still dark\./ })).toBeVisible();

    const clocks = section(page, "World clock");
    const panes = clocks.getByRole("link", { name: /in 24-hour time/ });
    await expect(panes.first()).toBeVisible();
    expect(await panes.count()).toBeLessThanOrEqual(4);

    // The plate stands beside the clocks, with the other way on directly under it; the bookings beside the page.
    const [plateBox, clockBox] = [(await hero.boundingBox())!, (await clocks.boundingBox())!];
    expect(clockBox.x).toBeGreaterThan(plateBox.x + plateBox.width);
    expect(clockBox.y).toBeLessThan(plateBox.y + plateBox.height);
    const ownBox = (await page.getByRole("main").getByRole("link", { name: "Plan something new" }).boundingBox())!;
    expect(ownBox.y).toBeGreaterThanOrEqual(plateBox.y + plateBox.height);
    expect(Math.abs(ownBox.x - plateBox.x)).toBeLessThan(2);
    const [tilesBox, pageBox] = [(await section(page, /^Bookings for/).boundingBox())!, (await section(page, "The family’s page").boundingBox())!];
    expect(pageBox.x).toBeGreaterThan(tilesBox.x + tilesBox.width);
    expect(Math.abs(pageBox.y - tilesBox.y)).toBeLessThan(140);

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(complaints.filter((line) => /hydrat/i.test(line)), complaints.join("\n")).toEqual([]);
  });
});
