import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// Home, the first run and travel day, as a person meets them: in a phone-sized window, and
// once at 1440 wide.
//
// A fresh account starts with the example plan ("Hartley Family Christmas", 23 days out), so
// its Home is the drawn Home with real data: the greeting, the example's plate, the world
// clock, the six booking tiles, Heads up, the family's page, Your sky. Twenty-three days on,
// the same address is Travel day; the day after it is Home again. With the example removed
// and nothing else planned, it is the first run.
//
// Time travel: outside production a cookie named etoile_now makes the server answer that
// moment for pages (src/lib/request.ts); the browser's own clock is moved to match.

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "America/Chicago", locale: "en-US" });

const DAY_MS = 86_400_000;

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

/** The example's first day, as the app counts it: 23 days after today in Orlando. */
function exampleStart(): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const start = new Date(Date.parse(`${today}T00:00:00Z`) + 23 * DAY_MS);
  return start.toISOString().slice(0, 10);
}

/** Looks at the app as if it were this moment: the server through the cookie, the browser through its clock. */
async function pretendItIs(context: BrowserContext, page: Page, iso: string, baseURL: string) {
  await context.addCookies([{ name: "etoile_now", value: iso, url: baseURL }]);
  await page.clock.setFixedTime(new Date(iso));
}

const plate = (page: Page, name = "Hartley Family Christmas") => page.getByRole("region", { name });
const section = (page: Page, name: string | RegExp) => page.getByRole("region", { name });

test("a fresh account's Home: the greeting, the example on its plate, and the one button that opens the right tool", async ({ page }) => {
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  await page.goto("/");

  // The greeting, with her first name, and one sentence.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^(Good (morning|afternoon|evening)|Hello), Lydia\.$/);
  await expect(page.getByText("Here’s an example trip to look around.")).toBeVisible();

  // The example's plate: its name, that it is an example, what is left, and one button.
  const hero = plate(page);
  await expect(hero).toBeVisible();
  await expect(hero.getByRole("heading", { name: "Hartley Family Christmas" })).toBeVisible();
  await expect(hero.getByText(/Example · 9 people · 23 days to go/)).toBeVisible();
  await expect(hero.getByText("8 things left")).toBeVisible();
  // The constellation says what it shows, in words, and its gold tag is a link to the thing.
  await expect(hero.getByRole("link", { name: /Car.*needs you/i }).first()).toHaveAttribute("href", /\/plans\/[^/]+\/car$/);

  // The two ways on, for someone who has only the example.
  const ways = page.getByRole("heading", { name: "This trip is made up." }).locator("xpath=ancestor::div[2]");
  await expect(ways.getByRole("link", { name: "Plan something new" })).toHaveAttribute("href", "/plans/new");
  await expect(ways.getByRole("link", { name: "Look around the example" })).toHaveAttribute("href", /^\/plans\/[^/]+$/);

  // The live parts arrive by themselves, after the plate.
  await expect(section(page, "Heads up").getByText("Find the minivan.")).toBeVisible();
  await expect(section(page, "Your sky").getByText("Nothing here yet.")).toBeVisible();

  // Nothing scrolls sideways on a phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Home itself has nothing to complain about: no errors in the console, no hydration warning.
  expect(complaints, complaints.join("\n")).toEqual([]);

  // The one button opens the tool that holds the next thing: the car.
  const button = hero.getByRole("link", { name: "Find a minivan" });
  await expect(button).toHaveAttribute("href", /\/plans\/[^/]+\/car$/);
  await button.click();
  await expect(page).toHaveURL(/\/plans\/[^/]+\/car$/);

  expect(complaints.filter((line) => /hydrat/i.test(line)), complaints.join("\n")).toEqual([]);
});

test("the world clock: four or fewer clocks, each with the 12-hour time and four 24-hour digits beneath it", async ({ page }) => {
  const complaints = watchConsole(page);
  await signUpFreshAccount(page);
  await page.goto("/");

  const clocks = section(page, "World clock");
  await expect(clocks.getByRole("link", { name: "Change places" })).toHaveAttribute("href", "/clocks");
  const panes = clocks.getByRole("link", { name: /in 24-hour time/ });
  await expect(panes.first()).toBeVisible();
  const count = await panes.count();
  expect(count).toBeGreaterThanOrEqual(1);
  expect(count).toBeLessThanOrEqual(4);

  for (let index = 0; index < count; index++) {
    const pane = panes.nth(index);
    // One sentence for a screen reader: the place, the time both ways.
    await expect(pane).toHaveAccessibleName(/^.+: \d{1,2}:\d{2} (AM|PM)( tomorrow| yesterday)?, \d{4} in 24-hour time\./);
    // And on the face: the 12-hour time, AM or PM, and the four digits directly beneath, left-aligned with it.
    const twelve = pane.locator(".sk-lockup-12");
    const military = pane.locator(".sk-lockup-24");
    await expect(twelve).toHaveText(/^\d{1,2}:\d{2}\s*(AM|PM)$/);
    await expect(military).toHaveText(/^\d{4}/);
    const [top, under] = [(await twelve.boundingBox())!, (await military.boundingBox())!];
    expect(under.y, "the 24-hour time sits beneath the 12-hour time").toBeGreaterThanOrEqual(top.y + top.height - 2);
    expect(Math.abs(under.x - top.x), "and starts where it starts").toBeLessThanOrEqual(2);
    // The whole clock is one link to the world-clock screen.
    await expect(pane).toHaveAttribute("href", "/clocks");
  }
  // Home's own clock is first, and says so.
  await expect(panes.first()).toHaveAccessibleName(/, home: /);

  // The clocks tick in the browser: the page says nothing about a mismatch when they take over.
  await page.waitForTimeout(500);
  expect(complaints.filter((line) => /hydrat/i.test(line)), complaints.join("\n")).toEqual([]);
});

test("the six booking tiles link to their tools, and Share copies the page's address", async ({ page, context, baseURL }) => {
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
  // The one tile that needs her says so in words, not by colour alone.
  await expect(tiles.getByRole("link", { name: /^Car/ })).toContainText("Needs you");
  await expect(tiles.getByRole("link", { name: "See everything for this trip" })).toHaveAttribute("href", /^\/plans\/[^/]+$/);

  // The family's page: its address, how many have replied, and Share.
  const site = section(page, "The family’s page");
  await expect(site.getByText(/^etoile\.app\/hartley-christmas/)).toBeVisible();
  await expect(site.getByText("7 of 9 have replied")).toBeVisible();
  const share = site.getByRole("button", { name: "Share" });
  await share.focus();
  await page.keyboard.press("Enter"); // by keyboard, as well as by touch
  // No share sheet in this browser: the address is copied, and the button says so.
  await expect(site.getByRole("button", { name: "Copied" })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(new RegExp(`^${baseURL}/hartley-christmas[a-z0-9-]*$`));
});

test("23 days on, Home is Travel day; the day after, it is Home again", async ({ page, context, baseURL }) => {
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  const start = exampleStart();

  // 6:12 in the morning at home, on the day the example starts: before it is time to leave.
  await pretendItIs(context, page, `${start}T12:12:00Z`, baseURL!);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Travel day, Lydia.");
  await expect(page.getByText("Here’s how today goes.")).toBeVisible();

  // "Leave home by": the time both ways, how long from now, the reason, one button.
  const leave = plate(page, "Leave home by");
  await expect(leave).toBeVisible();
  await expect(leave.locator("time")).toHaveText(/\d{1,2}:\d{2} AM, \d{4} in 24-hour time/);
  await expect(leave.locator(".sk-lockup-24")).toHaveText(/^\d{4}$/);
  await expect(leave.getByText(/\d+ (hr|min).* from now$/)).toBeVisible();
  await expect(leave.getByText(/^For your 11:45 AM flight: .+ at the airport, .+ drive\.$/)).toBeVisible();
  await expect(leave.getByRole("button", { name: /^Tell everyone: \d{1,2}:\d{2}$/ })).toBeVisible();

  // Today's stops in order, with the line for now; a flight opens its live status, the rest their tools.
  const today = section(page, "Today");
  // (a time and its AM or PM are joined with a non-breaking space, so they never part: \s matches it)
  await expect(today.locator("p").filter({ hasText: /^Now\s+6:12\sAM\.\s+You’re at home\.$/ })).toBeVisible();
  const fly = today.getByRole("link", { name: /Fly to Orlando/ });
  await expect(fly).toHaveAttribute("href", /^https:\/\/www\.flightaware\.com\/live\/flight\/DAL1482$/);
  await expect(fly).toHaveAttribute("target", "_blank");
  await expect(fly.locator("time")).toHaveText(/11:45 AM, 1145 in 24-hour time/);
  await expect(today.getByRole("link", { name: /Land in Orlando/ })).toHaveAttribute("href", /^\/plans\/[^/]+\/flights$/);
  await expect(today.getByRole("link", { name: /Land in Orlando/ })).toContainText("Orlando time from here on");
  await expect(today.getByRole("link", { name: /Lakeside house/ })).toHaveAttribute("href", /^\/plans\/[^/]+\/stay$/);
  const titles = await today.getByRole("link").locator("b").allTextContents();
  expect(titles.slice(0, 3)).toEqual(["Fly to Orlando", "Land in Orlando", "Lakeside house"]);

  // Who's where, from booked times; and tonight.
  const who = section(page, "Who’s where");
  await expect(who.getByText("9 coming")).toBeVisible();
  await expect(who.getByText(/^You, Rob, Theo, June and Wes$/)).toBeVisible();
  await expect(who.getByText(/^At home\. Leaving \d{1,2}:\d{2}\sAM$/)).toBeVisible();
  await expect(who.getByText("Flies from Seattle at 10:25 AM")).toBeVisible();
  await expect(section(page, "Tonight").getByRole("heading", { name: "Pizza night, 8:00 PM" })).toBeVisible();
  await expect(section(page, "Tonight").getByRole("link", { name: "See the order" })).toHaveAttribute("href", /^\/plans\/[^/]+\/food$/);
  await expect(page.getByRole("link", { name: "See everything for this trip" })).toHaveAttribute("href", /^\/plans\/[^/]+$/);
  // Heads up streams in under it, without saying the leave-by time a second time.
  await expect(section(page, "Heads up").getByText("Find the minivan.")).toBeVisible();
  await expect(section(page, "Heads up").getByText(/^Leave by about/)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // Travel day has nothing to complain about either.
  expect(complaints, complaints.join("\n")).toEqual([]);

  // The day after: Home is Home again, with the trip under way.
  const next = new Date(Date.parse(`${start}T15:00:00Z`) + DAY_MS).toISOString();
  await pretendItIs(context, page, next, baseURL!);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^(Good (morning|afternoon|evening)|Hello), Lydia\.$/);
  await expect(plate(page).getByText(/Happening now/)).toBeVisible();
  await expect(section(page, "World clock")).toBeVisible();

  expect(complaints.filter((line) => /hydrat/i.test(line)), complaints.join("\n")).toEqual([]);
});

test("with no plans at all, Home is the first run; the example can be looked around again", async ({ page }) => {
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  await page.goto("/");

  // Remove the example, from its own screen.
  const tripHref = await plate(page).getByRole("link", { name: "Hartley Family Christmas" }).first().getAttribute("href");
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
  await expect(page.getByText("8 things left")).toHaveCount(0);

  // The other way on: look around the example. One press brings it back and opens it.
  await page.getByRole("button", { name: "Look around the example" }).click();
  await expect(page).toHaveURL(/\/plans\/[^/]+$/);
  await page.goto("/");
  await expect(plate(page).getByText("8 things left")).toBeVisible();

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
    await expect(hero.getByText("8 things left")).toBeVisible();
    await expect(hero.getByRole("link", { name: "Find a minivan" })).toHaveAttribute("href", /\/plans\/[^/]+\/car$/);
    // The figure says, in words, what is lit and what is not; its gold tag is the link to the thing.
    await expect(hero.getByRole("group", { name: /as a constellation\. Four stars are lit: .+ Eight are still dark: Car, / })).toBeVisible();
    await expect(hero.getByRole("link", { name: "Car, needs you" }).first()).toHaveAttribute("href", /\/plans\/[^/]+\/car$/);

    const clocks = section(page, "World clock");
    const panes = clocks.getByRole("link", { name: /in 24-hour time/ });
    await expect(panes.first()).toBeVisible();
    expect(await panes.count()).toBeLessThanOrEqual(4);

    // The plate stands beside the clocks; the bookings beside Heads up.
    const [plateBox, clockBox] = [(await hero.boundingBox())!, (await clocks.boundingBox())!];
    expect(clockBox.x).toBeGreaterThan(plateBox.x + plateBox.width);
    expect(clockBox.y).toBeLessThan(plateBox.y + plateBox.height);
    const [tilesBox, headsBox] = [(await section(page, /^Bookings for/).boundingBox())!, (await section(page, "Heads up").boundingBox())!];
    expect(headsBox.x).toBeGreaterThan(tilesBox.x + tilesBox.width);
    expect(Math.abs(headsBox.y - tilesBox.y)).toBeLessThan(140);
    await expect(section(page, "Heads up").getByText("Find the minivan.")).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(complaints.filter((line) => /hydrat/i.test(line)), complaints.join("\n")).toEqual([]);
  });
});
