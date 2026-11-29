import { expect, test, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// Trips, New, a trip and its settings, walked in a phone-sized window.
//
// Every test makes its own account through the real sign-up form; a fresh account starts with
// the example plan, "Hartley Family Christmas": a demonstration, never hers (decision 1). The
// place list is answered here, not by the outside place service, so the flow is the same on
// every run.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, timezoneId: "America/Chicago" });

const ORLANDO = { kind: "city", name: "Orlando", region: "Florida", countryCode: "US", lat: 28.53834, lon: -81.37924, tz: "America/New_York" };
const AUSTIN = { kind: "city", name: "Austin", region: "Texas", countryCode: "US", lat: 30.26715, lon: -97.74306, tz: "America/Chicago" };
const CHICAGO = { kind: "city", name: "Chicago", region: "Illinois", countryCode: "US", lat: 41.85003, lon: -87.65005, tz: "America/Chicago" };

/** Answers the place field's lookups: Orlando, Austin and Chicago by the start of their names, nothing else. */
async function answerPlaces(page: Page): Promise<void> {
  await page.route("**/api/places?**", async (route) => {
    const query = (new URL(route.request().url()).searchParams.get("q") ?? "").trim().toLowerCase();
    const found = [ORLANDO, AUSTIN, CHICAGO].filter((place) => query.length >= 2 && place.name.toLowerCase().startsWith(query));
    await route.fulfill({
      json: { ok: true, stale: false, unavailable: false, source: "test", results: found.map((place) => ({ place, label: `${place.name}, ${place.region}, United States`, detail: `${place.region}, United States` })) },
    });
  });
}

/** Everything the page complains about while a test runs: errors, and anything about hydration. */
function complaints(page: Page): string[] {
  const heard: string[] = [];
  page.on("pageerror", (error) => heard.push(`page error: ${error.message}`));
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error" || /hydrat/i.test(text)) heard.push(`console ${message.type()}: ${text}`);
  });
  return heard;
}

/** A date well in the future, the same on every run within a year: next year's June. */
const nextJune = (day: number) => `${new Date().getUTCFullYear() + 1}-06-${String(day).padStart(2, "0")}`;

const EXAMPLE = "Hartley Family Christmas";

const TOOLS: [name: RegExp, path: string][] = [
  [/^Flights/, "flights"],
  [/^Stay/, "stay"],
  [/^Car/, "car"],
  [/^Rides/, "rides"],
  [/^Food/, "food"],
  [/^Send ahead/, "send-ahead"],
  [/^Who.s coming/, "people"],
  [/^(Schedule|Agenda)/, "schedule"],
  [/^Money/, "money"],
  [/^Share page/, "page"],
];

/** A trip's row under "Coming up" on Trips. (The Your sky strip is a link that may name a trip too.) */
const tripRow = (page: Page, name: string | RegExp) => page.getByRole("region", { name: "Coming up" }).getByRole("link", { name });

/** Opens the example from Trips and answers its address: "/plans/<id>". */
async function openExample(page: Page): Promise<string> {
  await page.goto("/plans");
  await tripRow(page, /Hartley Family Christmas/).click();
  await expect(page.getByRole("heading", { level: 1, name: EXAMPLE })).toBeVisible();
  const path = new URL(page.url()).pathname;
  expect(path).toMatch(/^\/plans\/[a-z0-9]+$/);
  return path;
}

test("a fresh account sees the example on Trips, opens it as it is drawn, and every tile goes to its tool", async ({ page, baseURL }) => {
  const heard = complaints(page);
  await signUpFreshAccount(page);

  // Trips: the example is listed and marked, and it is not counted or said to need her.
  await page.goto("/plans");
  await expect(page.getByRole("heading", { level: 1, name: "Trips" })).toBeVisible();
  await expect(page.getByText("Nothing of your own yet. The example is here to look around.")).toBeVisible();
  const row = tripRow(page, /Hartley Family Christmas/);
  await expect(row).toContainText("Orlando, Florida");
  await expect(row).toContainText("3 things left");
  await expect(row).toContainText("Example");
  await expect(row).not.toContainText(/minivan/i);
  await expect(page.getByRole("heading", { name: "Your sky" })).toBeVisible();

  const plan = await openExample(page);
  // The browser's tab is named after the trip.
  await expect(page).toHaveTitle(/^Hartley Family Christmas · /);
  await expect(page.getByText("A made-up plan, so you can look around.")).toBeVisible();
  // As drawn: three things left (finding D2).
  await expect(page.getByRole("heading", { name: "3 things left" })).toBeVisible();
  await expect(page.getByText("days to go")).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to Trips" })).toHaveAttribute("href", "/plans");
  await expect(page.getByRole("link", { name: "Share this trip" })).toHaveAttribute("href", `${plan}/page`);

  // The one thing that needs doing: the gold tag on the cover, its card with its own button, and its tool's tile.
  await expect(page.getByRole("link", { name: "Car, needs you" })).toHaveAttribute("href", `${plan}/car`);
  const left = page.getByRole("region", { name: "3 things left" });
  await expect(left.getByText("Car · needs you")).toBeVisible();
  await expect(left.getByRole("heading", { name: "Find the minivan." })).toBeVisible();
  await expect(left.getByRole("link", { name: "Find a minivan" })).toHaveAttribute("href", `${plan}/car`);
  // "Do these" is said about the two she can do now; the groceries, which only wait for their
  // order window, stand under their own quiet line (finding D12). Nothing is folded away.
  await expect(left.getByText("Do these and the get-together is all set.")).toBeVisible();
  await expect(left.getByRole("heading", { name: "Chris and Dana have not replied." })).toBeVisible();
  await expect(left.getByText("Nothing to do for this one yet:")).toBeVisible();
  await expect(left.getByRole("heading", { name: /^The groceries can be ordered from / })).toBeVisible();
  await expect(left.getByRole("link", { name: "See the plan" })).toHaveAttribute("href", `${plan}/food`);
  await expect(left.getByRole("listitem")).toHaveCount(3);
  // No chore is among them, and nothing reads as overdue.
  await expect(left.getByRole("button", { name: "Mark done" })).toHaveCount(0);
  await expect(page.getByRole("main").getByText(/was due|overdue/i)).toHaveCount(0);

  // All ten tools, each a link to its own address, in the order tools always appear.
  const tiles = page.getByRole("region", { name: "Everything for this trip" }).getByRole("link");
  await expect(tiles).toHaveCount(10);
  for (const [index, [name, path]] of TOOLS.entries()) {
    await expect(tiles.nth(index)).toHaveAccessibleName(name);
    await expect(tiles.nth(index)).toHaveAttribute("href", `${plan}/${path}`);
  }
  // One short fact on each tile (finding D34).
  await expect(tiles.nth(0)).toContainText("All 9 booked");
  await expect(tiles.nth(2)).toContainText("Needs you");
  await expect(tiles.nth(3)).toContainText("3 rides set");
  await expect(tiles.nth(4)).toContainText("2 deliveries set");
  await expect(tiles.nth(5)).toContainText("1 box on its way");
  await expect(tiles.nth(6)).toContainText("7 of 9 have replied");
  await expect(tiles.nth(7)).toContainText("5 things planned");
  await expect(tiles.nth(9)).toContainText("Live");
  for (const tile of await tiles.all()) {
    // (the tile's text is its name, then its status)
    const words = (await tile.innerText()).split("\n").slice(1).join(" ").trim();
    expect(words.length, words).toBeLessThanOrEqual(26);
  }

  // Who's coming, this trip's Heads up (loaded by itself) and the family's page.
  const who = page.getByRole("region", { name: /Who.s coming/ });
  await expect(who.getByText("7 of 9")).toBeVisible();
  await expect(who.getByRole("listitem")).toHaveCount(9);
  await expect(who.getByText("No reply yet")).toHaveCount(2);
  const headsUp = page.getByRole("region", { name: "Heads up" });
  await expect(headsUp.getByRole("link", { name: /^See all/ })).toHaveAttribute("href", "/heads-up");
  // A thing that is already a card at the top is not said again as a note.
  await expect(headsUp.getByText("Find the minivan.")).toHaveCount(0);
  // The page's address is the real one, with a tail nobody can guess (findings P22 and S6).
  const site = page.getByRole("region", { name: "The family’s page" });
  await expect(site.getByText("7 of 9 have replied")).toBeVisible();
  await expect(site.getByText(new RegExp(`^${new URL(baseURL!).host.replace(/[.]/g, "\\.")}/hartley-christmas-[a-z0-9]{6}$`))).toBeVisible();
  await expect(page.getByRole("link", { name: "Trip settings" })).toHaveAttribute("href", `${plan}/settings`);

  expect(heard, heard.join("\n")).toEqual([]);
});

test("coming back from booking, the star that was lit blooms on the cover and its tile (decision 5)", async ({ page }) => {
  await signUpFreshAccount(page);
  const plan = await openExample(page);
  // Flights are settled in the example: arrive as the booking flow does, with the star in the address.
  await page.goto(`${plan}?lit=flights`);
  await expect(page.getByRole("heading", { level: 1, name: EXAMPLE })).toBeVisible();
  const tiles = page.getByRole("region", { name: "Everything for this trip" });
  await expect(tiles.getByRole("link", { name: /^Flights/ })).toHaveClass(/animate-glow/);
  await expect(tiles.getByRole("link", { name: /^Stay/ })).not.toHaveClass(/animate-glow/);
  // A star that is not lit is not said to have been: the car is still to book.
  await page.goto(`${plan}?lit=car`);
  await expect(tiles.getByRole("link", { name: /^Car/ })).not.toHaveClass(/animate-glow/);
  // And junk in the address is nobody's star.
  await page.goto(`${plan}?lit=%3Cscript%3E`);
  await expect(page.getByRole("heading", { name: "3 things left" })).toBeVisible();
});

test("plan a family get-together through New: by keyboard, across a reload, with a name, and land on its trip", async ({ page }) => {
  test.setTimeout(180_000);
  const heard = complaints(page);
  await answerPlaces(page);
  await signUpFreshAccount(page);

  await page.goto("/plans/new");
  await expect(page.getByRole("heading", { level: 1, name: "What would you like to plan?" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^A trip/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Work travel/ })).toBeVisible();
  await page.getByRole("link", { name: /^A family get-together/ }).click();

  // Where: one question, and nothing moves on without an answer.
  await expect(page.getByRole("heading", { level: 1, name: "Where is everyone getting together?" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await page.getByRole("button", { name: "Next: the dates" }).click();
  await expect(page.getByText("Say where it is. A city is enough.")).toBeVisible();
  // The mistake stops being said as soon as she types (finding F28).
  await page.getByRole("combobox", { name: "Place" }).fill("Orl");
  await expect(page.getByText("Say where it is. A city is enough.")).toHaveCount(0);
  await page.getByRole("option", { name: /Orlando/ }).click();
  await expect(page.getByRole("combobox", { name: "Place" })).toHaveValue("Orlando, Florida, United States");

  // Her home is only a guess so far: the flow asks where she is starting from, once, and offers the guess (decision 12).
  const from = page.getByRole("combobox", { name: /^Where are you starting from\?/ });
  await expect(from).toBeVisible();
  await expect(page.getByText(/From your phone’s clock we’d guess Chicago/)).toBeVisible();
  await page.getByRole("button", { name: /^Chicago/ }).click();
  await expect(from).toHaveValue("Chicago, Illinois, United States");
  await expect(page.getByText("We’ll remember this as your home. You can change it under You.")).toBeVisible();
  await page.getByRole("button", { name: "Next: the dates" }).click();

  // When: typed on a keyboard, one digit of the year at a time. Nothing crashes on the way (finding A1).
  await expect(page.getByRole("heading", { level: 1, name: "When is it?" })).toBeVisible();
  await page.getByRole("button", { name: "Next: who’s coming" }).click();
  await expect(page.getByText("Choose the first day, or tick “Not sure yet”.")).toBeVisible();
  const first = page.getByLabel("First day");
  const year = nextJune(12).slice(0, 4);
  await first.focus();
  await page.keyboard.type("0612");
  for (const digit of year) {
    await page.keyboard.type(digit);
    // The question is still on screen after every keystroke: the app has not been replaced by an error.
    await expect(page.getByRole("heading", { level: 1, name: "When is it?" })).toBeVisible();
  }
  await expect(first).toHaveValue(nextJune(12));
  // A year left half typed is a mistake said under the field, not a plan in the year 202.
  await first.fill("0202-06-12");
  await page.getByRole("button", { name: "Next: who’s coming" }).click();
  await expect(page.getByText("Check the first day. The year looks unfinished.")).toBeVisible();
  await first.fill(nextJune(12));
  await page.getByLabel("Last day").fill(nextJune(10));
  await page.getByRole("button", { name: "Next: who’s coming" }).click();
  await expect(page.getByText("The last day cannot be before the first.")).toBeVisible();
  await page.getByLabel("Last day").fill(nextJune(19));
  await expect(page.getByText(/^7 nights, /)).toBeVisible();
  await page.getByRole("button", { name: "Next: who’s coming" }).click();

  // Who: a number, or names one per line.
  await expect(page.getByRole("heading", { level: 1, name: "Who’s coming?" })).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: "How many, counting you" })).toHaveValue("6");
  await page.getByLabel(/Their names/).fill("Megan Hartley\nTom Hartley\nBen Okafor <ben@example.com>");
  await expect(page.getByText("3 names so far: Megan Hartley, Tom Hartley and Ben Okafor.")).toBeVisible();

  // A reload in the middle keeps every answer, at the step the address names (findings F26 and T32).
  await expect(page).toHaveURL(/step=3$/);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Who’s coming?" })).toBeVisible();
  await expect(page).toHaveURL(/step=3$/);
  await expect(page.getByLabel(/Their names/)).toHaveValue("Megan Hartley\nTom Hartley\nBen Okafor <ben@example.com>");

  // Going back keeps what was typed: with the browser's own back button, and with the bar's.
  await page.getByRole("link", { name: "Back one step" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "When is it?" })).toBeVisible();
  await expect(page.getByLabel("First day")).toHaveValue(nextJune(12));
  await expect(page.getByLabel("Last day")).toHaveValue(nextJune(19));
  await page.getByRole("link", { name: "Back one step" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Where is everyone getting together?" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Place" })).toHaveValue("Orlando, Florida, United States");
  await page.getByRole("button", { name: "Next: the dates" }).click();
  await page.getByRole("button", { name: "Next: who’s coming" }).click();
  await expect(page.getByLabel(/Their names/)).toHaveValue("Megan Hartley\nTom Hartley\nBen Okafor <ben@example.com>");
  await page.getByRole("button", { name: "Next: its name" }).click();

  // Its name: suggested, changeable, with everything that was said to look over.
  await expect(page.getByRole("heading", { level: 1, name: "What should we call it?" })).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(/ in Orlando$/);
  const told = page.getByRole("region", { name: "Here’s what you told us" });
  await expect(told).toContainText("Orlando, Florida");
  await expect(told).toContainText("Starting from Chicago, Illinois");
  await expect(told).toContainText("Jun 12–19");
  await expect(told).toContainText("6 people, counting you");
  // An empty name is asked for, not quietly replaced by the suggestion (finding F27).
  await page.getByLabel("Name", { exact: true }).fill("");
  await page.getByRole("button", { name: "Make this plan" }).click();
  await expect(page.getByText("Give the plan a name.")).toBeVisible();
  await expect(page).toHaveURL(/\/plans\/new/);
  await page.getByLabel("Name", { exact: true }).fill("Summer at the lake");
  await page.getByRole("button", { name: "Make this plan" }).click();

  // The new trip, with its first things to do.
  await expect(page).toHaveURL(/\/plans\/(?!new)[a-z0-9]+$/);
  const plan = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { level: 1, name: "Summer at the lake" })).toBeVisible();
  await expect(page).toHaveTitle(/^Summer at the lake · /);
  await expect(page.getByText("Orlando, Florida · Jun 12–19")).toBeVisible();
  await expect(page.getByRole("heading", { name: /^\d+ things left$/ })).toBeVisible();
  await expect(page.getByText("Do these and Summer at the lake is all set.")).toBeVisible();
  // The first thing to do: the gold tag on the cover's ringed star, and the same thing as a card with its button.
  await expect(page.getByRole("link", { name: "Flights, needs you" })).toHaveAttribute("href", `${plan}/flights`);
  const left = page.getByRole("region", { name: /^\d+ things left$/ });
  await expect(left.getByText("Flights · needs you")).toBeVisible();
  await expect(left.getByRole("link", { name: "Find flights" })).toHaveAttribute("href", `${plan}/flights`);
  // Nothing new is overdue.
  await expect(page.getByRole("main").getByText(/was due|overdue/i)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Everything for this trip" }).getByRole("link")).toHaveCount(10);
  const who = page.getByRole("region", { name: /Who.s coming/ });
  await expect(who.getByRole("listitem")).toHaveCount(4);
  // Counted against the six she said, not the four names so far.
  await expect(who.getByText("1 of 6")).toBeVisible();
  for (const name of ["Megan", "Tom", "Ben"]) await expect(who.getByText(name, { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByText("Example", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove the example" })).toHaveCount(0);

  // A to-do among the things left is ticked off where it stands.
  const count = Number(((await page.getByRole("heading", { name: /^\d+ things left$/ }).textContent()) ?? "").split(" ")[0]);
  await left.getByText(/^See the other \d+$/).click();
  await left.getByRole("button", { name: "Mark done" }).first().click();
  await expect(page.getByRole("heading", { name: `${count - 1} things left` })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: `Done. ${count - 1} things left.` })).toBeVisible();

  // Her answer became her home: You says so, and no plan will ask again.
  await page.goto("/you");
  await expect(page.getByRole("main")).toContainText("Chicago, Illinois");
  await page.goto("/plans/new?template=trip");
  await expect(page.getByRole("combobox", { name: "Place" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: /^Where are you starting from\?/ })).toHaveCount(0);

  // On Trips her own plan is counted and comes first; the example follows it, marked.
  await page.goto("/plans");
  await expect(page.getByText("One coming up.")).toBeVisible();
  const rows = page.getByRole("region", { name: "Coming up" }).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Summer at the lake");
  await expect(rows.nth(1)).toContainText(EXAMPLE);
  await expect(tripRow(page, /Summer at the lake/)).toHaveAttribute("href", plan);

  // Removing the example with a trip of her own in place: Trips still offers it back (findings F47 and T34).
  await tripRow(page, /Hartley Family Christmas/).click();
  await page.getByRole("button", { name: "Remove the example" }).click();
  await page.getByRole("dialog", { name: "Remove the example?" }).getByRole("button", { name: /Yes, remove it/ }).click();
  await expect(page).toHaveURL("/plans");
  await expect(tripRow(page, /Hartley Family Christmas/)).toHaveCount(0);
  await expect(tripRow(page, /Summer at the lake/)).toBeVisible();
  await page.getByRole("button", { name: "Bring back the example" }).click();
  await expect(page).toHaveURL(/\/plans\/[a-z0-9]+$/);
  await expect(page.getByRole("heading", { level: 1, name: EXAMPLE })).toBeVisible();

  expect(heard, heard.join("\n")).toEqual([]);
});

test("plan an event at work and see work words, with no family language", async ({ page }) => {
  await answerPlaces(page);
  await signUpFreshAccount(page);

  await page.goto("/plans/new");
  await page.getByRole("link", { name: /^Work travel/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Are you traveling, or hosting?" })).toBeVisible();
  await page.getByRole("link", { name: /^I.m hosting/ }).click();

  // Typed, and not chosen from the list: the flow asks which one before it goes on.
  await expect(page.getByRole("heading", { level: 1, name: "Where is it happening?" })).toBeVisible();
  await page.getByRole("combobox", { name: "Place" }).fill("Austin");
  await page.getByRole("combobox", { name: "Place" }).press("Escape");
  await page.getByRole("button", { name: "Next: the dates" }).click();
  await expect(page.getByRole("heading", { name: "Which one?" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Use “Austin” as typed/ })).toBeVisible();
  await page.getByRole("button", { name: /^Austin/ }).click();

  await expect(page.getByRole("heading", { level: 1, name: "When is it?" })).toBeVisible();
  await page.getByLabel("First day").fill(nextJune(8));
  await page.getByLabel("Last day").fill(nextJune(10));
  await page.getByRole("button", { name: "Next: who’s coming" }).click();
  await expect(page.getByRole("spinbutton", { name: "How many, counting you" })).toHaveValue("10");
  await page.getByRole("button", { name: "One more person" }).click();
  await page.getByRole("button", { name: "Next: its name" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Work event in Austin");
  await page.getByLabel("Name", { exact: true }).fill("Q1 Sales Kickoff");
  await page.getByRole("button", { name: "Make this plan" }).click();

  await expect(page).toHaveURL(/\/plans\/(?!new)[a-z0-9]+$/);
  await expect(page.getByRole("heading", { level: 1, name: "Q1 Sales Kickoff" })).toBeVisible();
  await expect(page.getByText("Austin, Texas · Jun 8–10 · 11 attendees")).toBeVisible();
  await expect(page.getByText("Do these and Q1 Sales Kickoff is all set.")).toBeVisible();
  const tiles = page.getByRole("region", { name: "Everything for this trip" });
  await expect(tiles.getByRole("link", { name: /^Agenda/ })).toBeVisible();
  // A car is only offered for work: its tile says so in words, with no ring and no star.
  await expect(tiles.getByRole("link", { name: /^Car/ })).toContainText("Not planned");
  await expect(page.getByRole("heading", { name: "The team’s page" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove the example" })).toHaveCount(0);
  // Nothing on a work plan's own screen speaks of family.
  await expect(page.getByRole("main")).not.toContainText(/famil|household|guest|get-together/i);

  await page.getByRole("link", { name: "Trip settings" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "About this trip" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("A work event");
  await expect(page.getByRole("main")).not.toContainText(/famil|household|guest|get-together/i);
});

test("a name typed for a place that is in no list is used as typed, and a trip for two starts without a page to publish", async ({ page }) => {
  await answerPlaces(page);
  await signUpFreshAccount(page);
  await page.goto("/plans/new?template=trip");
  await expect(page.getByRole("heading", { level: 1, name: "Where are you going?" })).toBeVisible();
  // The field says what happens with a name of her own, in the same words as the question above it (finding F28).
  await expect(page.getByText("Not in the list? Type its name and press Next: we’ll use it as you typed it.")).toBeVisible();
  await page.getByRole("combobox", { name: "Place" }).fill("Grandma June’s house");
  await page.getByRole("combobox", { name: "Place" }).press("Escape");
  await page.getByRole("button", { name: "Next: the dates" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "When are you going?" })).toBeVisible();
  await page.getByLabel("First day").fill(nextJune(3));
  await page.getByLabel("Last day").fill(nextJune(6));
  // The button says what the next question asks (D21): "Who's going?"
  await page.getByRole("button", { name: "Next: who’s going" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Who’s going?" })).toBeVisible();
  await page.getByRole("button", { name: "Next: its name" }).click();
  await expect(page.getByRole("region", { name: "Here’s what you told us" })).toContainText("Grandma June’s house");
  await page.getByRole("button", { name: "Make this plan" }).click();
  await expect(page).toHaveURL(/\/plans\/(?!new)[a-z0-9]+$/);
  // A small trip of her own has no page to publish: its tile says so, and no card asks her to set one up (D18).
  const tiles = page.getByRole("region", { name: "Everything for this trip" });
  await expect(tiles.getByRole("link", { name: /^Share page/ })).toContainText("Not needed");
  await expect(page.getByRole("heading", { name: /page$/ })).toHaveCount(0);
  await expect(page.getByRole("main").getByText(/Publish your page/)).toHaveCount(0);
});

test("change a plan's name and its dates from its settings; what was booked for the old days stops reading as settled", async ({ page }) => {
  test.setTimeout(120_000);
  const heard = complaints(page);
  await signUpFreshAccount(page);
  const plan = await openExample(page);

  await page.getByRole("link", { name: "Trip settings" }).click();
  await expect(page).toHaveURL(`${plan}/settings`);
  await expect(page.getByRole("heading", { level: 1, name: "About this trip" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  const basics = page.getByRole("region", { name: "The basics" });
  await expect(basics).toContainText(EXAMPLE);
  await expect(basics).toContainText("Orlando, Florida");
  await expect(basics).toContainText("A family get-together");
  await expect(basics).toContainText("$6,500");

  // The name.
  await basics.getByRole("link", { name: "Change name" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "What should we call it?" })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("");
  await page.getByRole("button", { name: "Save the name" }).click();
  await expect(page.getByText("Give the plan a name")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Christmas at the lake");
  await page.getByRole("button", { name: "Save the name" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved. It is called Christmas at the lake now." })).toBeVisible();
  await expect(page.getByRole("region", { name: "The basics" })).toContainText("Christmas at the lake");

  // The dates: the screen says what moves with them, and what does not.
  await page.getByRole("link", { name: "Change dates" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "When is it?" })).toBeVisible();
  const moves = page.getByRole("region", { name: "What moves with the dates" });
  await expect(moves).toContainText("The book-by dates, the to-do dates, the reply-by date and the day the page comes down.");
  await expect(moves).toContainText(/\d+ bookings keep the dates they have\. Change those in their own tools\. Afterwards the trip says which ones no longer fit\./);
  await page.getByLabel("First day").fill(nextJune(10));
  await page.getByLabel("Last day").fill(nextJune(14));
  // Her own schedule can move with the first day, and does unless she says otherwise (finding F13).
  const move = page.getByRole("checkbox", { name: /^Move the 5 things on the schedule too/ });
  await expect(move).toBeChecked();
  await page.getByRole("button", { name: "Save the dates" }).click();
  const saved = page.getByRole("status").filter({ hasText: "Saved. The dates are Jun 10–14 now." });
  await expect(saved).toBeVisible();
  // The flights, the house and the food stay booked for December, and the screen says the trip will show which.
  await expect(saved).toContainText(/4 bookings no longer fit: the trip says which\./);
  await expect(page.getByRole("region", { name: "The basics" })).toContainText("Jun 10–14");

  // Back on the trip, the cover and the countdown follow ...
  await page.getByRole("link", { name: "Close the settings" }).click();
  await expect(page).toHaveURL(plan);
  await expect(page.getByRole("heading", { level: 1, name: "Christmas at the lake" })).toBeVisible();
  await expect(page.getByText("Orlando, Florida · Jun 10–14")).toBeVisible();
  // ... and it says plainly what no longer fits, first, with a way to each (findings F13, T6, P18).
  const left = page.getByRole("region", { name: /^\d+ things left$/ });
  const flights = left.getByRole("listitem").first();
  await expect(flights).toContainText("Flights · needs you");
  await expect(flights.getByRole("heading")).toHaveText(/^3 flight bookings are outside the trip’s dates\.$/);
  await expect(flights).toContainText("The trip is Jun 10–14 now. Change the flights, or put the trip’s dates back.");
  await expect(flights.getByRole("link", { name: "Look at the flights" })).toHaveAttribute("href", `${plan}/flights`);
  await expect(left.getByRole("heading", { name: /^Your stay is for Dec \d+–\d+, outside the trip’s dates\.$/ })).toBeVisible();
  // Neither tile shows a tick any more.
  const tiles = page.getByRole("region", { name: "Everything for this trip" });
  await expect(tiles.getByRole("link", { name: /^Flights/ })).toContainText("Booked for other dates");
  await expect(tiles.getByRole("link", { name: /^Stay/ })).toContainText("Booked for other dates");
  // Her schedule moved with the dates: the five moments are in June now.
  await page.goto(`${plan}/schedule`);
  await expect(page.getByRole("main").getByText("Christmas Eve dinner").first()).toBeVisible();
  // (a date's month and day are joined with a space that does not break: \s matches it)
  const june = page.locator('section[id^="d-"][id*="-06-1"]').filter({ visible: true });
  await expect(june.filter({ hasText: "Christmas Eve dinner" })).toHaveCount(1);
  await expect(june.filter({ hasText: "Christmas morning brunch" })).toHaveCount(1);
  await expect(page.locator('section[id^="d-"][id*="-12-"]').filter({ visible: true }).filter({ hasText: "Christmas morning brunch" })).toHaveCount(0);

  expect(heard, heard.join("\n")).toEqual([]);
});

test("put a plan away: one button to bring it back, nothing glows, and it waits behind the quiet link on Trips", async ({ page }) => {
  await signUpFreshAccount(page);
  const plan = await openExample(page);

  await page.goto(`${plan}/settings`);
  await page.getByRole("button", { name: "Put it away" }).click();
  await expect(page.getByRole("heading", { name: "This trip is put away" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Bring it back" })).toBeVisible();

  // It has left Trips; one quiet link leads to it.
  await page.goto("/plans");
  await expect(page.getByText("Nothing coming up.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Coming up" })).toHaveCount(0);
  await page.getByRole("link", { name: "1 put away" }).click();
  await expect(page).toHaveURL("/plans?show=away");
  await expect(page.getByRole("heading", { level: 1, name: "Finished and put away" })).toBeVisible();
  const away = page.getByRole("region", { name: "Put away" });
  await expect(away.getByRole("heading", { name: EXAMPLE })).toBeVisible();

  // Its own screen is quiet (finding D26): one filled button, no list of things to do, no gold.
  await away.getByRole("link", { name: "Open Hartley Family Christmas" }).click();
  await expect(page.getByRole("heading", { name: "This trip is put away." })).toBeVisible();
  await expect(page.getByRole("main").getByText("Put away", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Bring it back" })).toBeVisible();
  await expect(page.getByRole("main").getByText(/needs you/i)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /things left$/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Find a minivan" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Everything for this trip" }).getByRole("link")).toHaveCount(10);
  await expect(page.getByRole("region", { name: "Everything for this trip" }).getByRole("link", { name: /^Car/ })).toContainText("Not started");

  await page.goBack();
  await page.getByRole("region", { name: "Put away" }).getByRole("button", { name: "Bring it back" }).click();
  await expect(page.getByRole("heading", { name: "Nothing here yet." })).toBeVisible();

  await page.getByRole("link", { name: "Back to Trips" }).click();
  await expect(tripRow(page, /Hartley Family Christmas/)).toHaveAttribute("href", plan);
});

test("make a copy to do it again: it asks for its name first; then delete the copy behind a sheet that says what goes", async ({ page }) => {
  await signUpFreshAccount(page);
  const plan = await openExample(page);

  // A copy opens on the question of what to call it, named for next time, never "… copy" (finding F49).
  await page.goto(`${plan}/settings`);
  await page.getByRole("button", { name: "Make a copy" }).click();
  await expect(page).toHaveURL(/\/plans\/[a-z0-9]+\/settings\?change=name$/);
  const copy = new URL(page.url()).pathname.replace(/\/settings$/, "");
  expect(copy).not.toBe(plan);
  await expect(page.getByRole("heading", { level: 1, name: "What should we call it?" })).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Hartley Family Christmas, next time");
  await page.getByLabel("Name", { exact: true }).fill("Christmas next year");
  await page.getByRole("button", { name: "Save the name" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved. It is called Christmas next year now." })).toBeVisible();

  // It keeps the people and the to-dos, and starts with no dates.
  await page.getByRole("link", { name: "Close the settings" }).click();
  await expect(page).toHaveURL(copy);
  await expect(page.getByRole("heading", { level: 1, name: "Christmas next year" })).toBeVisible();
  await expect(page.getByRole("main").getByText("No dates yet", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: /Who.s coming/ }).getByRole("listitem")).toHaveCount(9);
  await expect(page.getByRole("main").getByText("Example", { exact: true })).toHaveCount(0);
  // Without dates, the first thing it asks for is the dates.
  await expect(page.getByRole("link", { name: "Add the dates" })).toHaveAttribute("href", `${copy}/settings?change=dates`);

  // Deleting asks first, and says exactly what would go: with the page's real address, which followed the new name.
  await page.getByRole("link", { name: "Trip settings" }).click();
  await page.getByRole("button", { name: "Delete this plan" }).click();
  const sheet = page.getByRole("dialog", { name: "Delete this plan for good?" });
  await expect(sheet).toContainText("9 guests and their replies");
  await expect(sheet).toContainText("to-dos");
  await expect(sheet).toContainText(/its page at localhost:\d+\/christmas-next-year/);
  await expect(sheet).toContainText("It cannot be undone.");
  await sheet.getByRole("button", { name: /Keep it/ }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("button", { name: "Delete this plan" }).click();
  await page.getByRole("dialog", { name: "Delete this plan for good?" }).getByRole("button", { name: /Yes, delete it/ }).click();

  // Back on Trips: the copy is gone, the example is untouched.
  await expect(page).toHaveURL("/plans");
  await expect(tripRow(page, /Christmas next year/)).toHaveCount(0);
  await expect(tripRow(page, /Hartley Family Christmas/)).toHaveAttribute("href", plan);
  await page.goto(copy);
  await expect(page.getByRole("heading", { level: 1, name: "We can’t find that trip." })).toBeVisible();
  await expect(page).toHaveTitle(/^Trip not found/);
});

test("remove the example with one confirmation, and bring it back from Trips", async ({ page }) => {
  await signUpFreshAccount(page);
  const plan = await openExample(page);

  // One question first; "Keep it" changes nothing.
  await page.getByRole("button", { name: "Remove the example" }).click();
  const sheet = page.getByRole("dialog", { name: "Remove the example?" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: /Keep it/ }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: EXAMPLE })).toBeVisible();

  await page.getByRole("button", { name: "Remove the example" }).click();
  await page.getByRole("dialog", { name: "Remove the example?" }).getByRole("button", { name: /Yes, remove it/ }).click();
  await expect(page).toHaveURL("/plans");
  await expect(page.getByRole("heading", { name: "Nothing planned yet." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Plan something new" }).first()).toHaveAttribute("href", "/plans/new");

  // Its old address is gone, and Trips offers the example again.
  await page.goto(plan);
  await expect(page.getByRole("heading", { level: 1, name: "We can’t find that trip." })).toBeVisible();
  await page.getByRole("link", { name: "Back to Trips" }).click();
  await page.getByRole("button", { name: "Bring back the example" }).click();
  await expect(page).toHaveURL(/\/plans\/[a-z0-9]+$/);
  await expect(page.getByRole("heading", { level: 1, name: EXAMPLE })).toBeVisible();
  await expect(page.getByRole("heading", { name: "3 things left" })).toBeVisible();
  expect(new URL(page.url()).pathname).not.toBe(plan);

  await page.goto("/plans");
  await expect(tripRow(page, /Hartley Family Christmas/)).toContainText("Example");
});

test("the example puts itself away when its first day arrives: never under way, never finished (decision 1)", async ({ page, context, baseURL }) => {
  await signUpFreshAccount(page);
  const plan = await openExample(page);
  // Its first day, read off its own settings ("8 nights, Tue Dec 22 to Wed Dec 30, 2026").
  await page.goto(`${plan}/settings?change=dates`);
  const start = await page.getByLabel("First day").inputValue();
  expect(start).toMatch(/^\d{4}-12-(19|2[0-3])$/);
  // Christmas Eve and Christmas Day are inside it, on their own dates (findings P5 and A20).
  await page.goto(`${plan}/schedule`);
  const dayOf = (monthDay: string) => page.locator(`section[id^="d-"][id$="-${monthDay}"]`).filter({ visible: true });
  await expect(dayOf("12-24")).toContainText("Christmas Eve dinner");
  await expect(dayOf("12-25")).toContainText("Christmas morning brunch");

  for (const [moment, label] of [
    [`${start}T17:00:00Z`, "its first day"],
    [new Date(Date.parse(`${start}T17:00:00Z`) + 4 * 86_400_000).toISOString(), "day 5"],
    [new Date(Date.parse(`${start}T17:00:00Z`) + 20 * 86_400_000).toISOString(), "after it"],
  ] as const) {
    await context.addCookies([{ name: "etoile_now", value: moment, url: baseURL! }]);
    // Home is not its Travel day, and does not show it at all.
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 }), label).not.toHaveText(/Travel day/);
    await expect(page.getByRole("main").getByText(EXAMPLE), label).toHaveCount(0);
    // Trips has nothing coming up, and offers the example back.
    await page.goto("/plans");
    await expect(page.getByRole("region", { name: "Coming up" }), label).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Bring back the example" }), label).toBeVisible();
    // Its own screen says what happened, with one button; it is neither "Day 3" nor "Finished".
    await page.goto(plan);
    await expect(page.getByRole("heading", { name: "This example has had its day." }), label).toBeVisible();
    await expect(page.getByRole("button", { name: "Bring back the example" }), label).toBeVisible();
    await expect(page.getByRole("main").getByText(/^(Day \d+|Finished|Today)$/), label).toHaveCount(0);
    await expect(page.getByRole("main").getByText(/needs you|is in your sky/i), label).toHaveCount(0);
  }
  // Nothing of it is ever kept in her sky.
  await page.goto("/you/sky");
  await expect(page.getByRole("main").getByText(EXAMPLE)).toHaveCount(0);
});

test("another account cannot open the plan, its settings or its keepsake", async ({ page, context }) => {
  await signUpFreshAccount(page);
  const plan = await openExample(page);

  // Somebody else, in the same browser.
  await context.clearCookies();
  await signUpFreshAccount(page, "Mallory Quill");
  for (const path of [plan, `${plan}/settings`, `${plan}/settings?change=dates`, `${plan}?lit=car`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: "We can’t find that trip." }), path).toBeVisible();
    await expect(page.getByText(EXAMPLE), path).toHaveCount(0);
  }
  expect((await page.request.get(`${plan}/keepsake`)).status()).toBe(404);
  // Her own example is there, at an address of its own.
  const own = await openExample(page);
  expect(own).not.toBe(plan);

  // And nobody at all: sign-in, then back to the plan's address.
  await context.clearCookies();
  await page.goto(plan);
  await expect(page).toHaveURL(/\/sign-in/);
});
