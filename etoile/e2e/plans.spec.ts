import { expect, test, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// Trips, New, a trip and its settings, walked in a phone-sized window.
//
// Every test makes its own account through the real sign-up form; a fresh account starts with
// the example plan, "Hartley Family Christmas". The place list is answered here, not by the
// outside place service, so the flow is the same on every run.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const ORLANDO = { kind: "city", name: "Orlando", region: "Florida", countryCode: "US", lat: 28.53834, lon: -81.37924, tz: "America/New_York" };
const AUSTIN = { kind: "city", name: "Austin", region: "Texas", countryCode: "US", lat: 30.26715, lon: -97.74306, tz: "America/Chicago" };

/** Answers the place field's lookups: Orlando and Austin by the start of their names, nothing else. */
async function answerPlaces(page: Page): Promise<void> {
  await page.route("**/api/places?**", async (route) => {
    const query = (new URL(route.request().url()).searchParams.get("q") ?? "").trim().toLowerCase();
    const found = [ORLANDO, AUSTIN].filter((place) => query.length >= 2 && place.name.toLowerCase().startsWith(query));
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
  await expect(page.getByRole("heading", { level: 1, name: "Hartley Family Christmas" })).toBeVisible();
  const path = new URL(page.url()).pathname;
  expect(path).toMatch(/^\/plans\/[a-z0-9]+$/);
  return path;
}

test("a fresh account sees the example on Trips, opens it, and every tile goes to its tool", async ({ page }) => {
  const heard = complaints(page);
  await signUpFreshAccount(page);

  await page.goto("/plans");
  await expect(page.getByRole("heading", { level: 1, name: "Trips" })).toBeVisible();
  await expect(page.getByText("One coming up.")).toBeVisible();
  const row = tripRow(page, /Hartley Family Christmas/);
  await expect(row).toContainText("Orlando, Florida");
  await expect(row).toContainText("Find the minivan.");
  await expect(row).toContainText("Example");
  await expect(page.getByRole("heading", { name: "Your sky" })).toBeVisible();

  const plan = await openExample(page);
  await expect(page.getByText("A made-up plan, so you can look around.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "8 things left" })).toBeVisible();
  await expect(page.getByText("23 days to go")).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to Trips" })).toHaveAttribute("href", "/plans");
  await expect(page.getByRole("link", { name: "Share this trip" })).toHaveAttribute("href", `${plan}/page`);

  // The one thing that needs her: the gold tag on the cover, its card with its own button, and its tool's tile.
  await expect(page.getByRole("link", { name: "Car, needs you" })).toHaveAttribute("href", `${plan}/car`);
  const left = page.getByRole("region", { name: "8 things left" });
  await expect(left.getByText("Car · needs you")).toBeVisible();
  await expect(left.getByRole("heading", { name: "Find the minivan." })).toBeVisible();
  await expect(left.getByRole("link", { name: "Find a minivan" })).toHaveAttribute("href", `${plan}/car`);
  // A long list opens short, and the rest is one press away.
  // (The box that is on its way is settled: a tick on its tile, not one of the things left.)
  await expect(left.getByRole("heading", { name: /^The groceries can be ordered from / })).toBeHidden();
  await left.getByText("See the other 5").click();
  await expect(left.getByRole("heading", { name: /^The groceries can be ordered from / })).toBeVisible();
  await expect(left.getByRole("link", { name: "See the plan" })).toHaveAttribute("href", `${plan}/food`);
  await expect(left.getByRole("heading", { name: /box is on its way/ })).toHaveCount(0);

  // All ten tools, each a link to its own address, in the order tools always appear.
  const tiles = page.getByRole("region", { name: "Everything for this trip" }).getByRole("link");
  await expect(tiles).toHaveCount(10);
  for (const [index, [name, path]] of TOOLS.entries()) {
    await expect(tiles.nth(index)).toHaveAccessibleName(name);
    await expect(tiles.nth(index)).toHaveAttribute("href", `${plan}/${path}`);
  }
  await expect(tiles.nth(2)).toContainText("Needs you");
  await expect(tiles.nth(0)).toContainText("All 9 booked");

  // Who's coming, this trip's Heads up (loaded by itself) and the family's page.
  const who = page.getByRole("region", { name: /Who.s coming/ });
  await expect(who.getByText("7 of 9")).toBeVisible();
  await expect(who.getByRole("listitem")).toHaveCount(9);
  await expect(who.getByText("No reply yet")).toHaveCount(2);
  await expect(page.getByRole("region", { name: "Heads up" }).getByRole("link", { name: "See all" })).toHaveAttribute("href", "/heads-up");
  await expect(page.getByRole("region", { name: "The family’s page" }).getByText("7 of 9 have replied")).toBeVisible();
  await expect(page.getByRole("link", { name: "Trip settings" })).toHaveAttribute("href", `${plan}/settings`);

  expect(heard, heard.join("\n")).toEqual([]);
});

test("a to-do on the trip is ticked off where it stands", async ({ page }) => {
  await signUpFreshAccount(page);
  await openExample(page);

  const card = page.getByRole("listitem").filter({ hasText: "Arrange airport pickups." });
  await card.getByRole("button", { name: "Mark done" }).click();
  await expect(page.getByRole("heading", { name: "7 things left" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Done. 7 things left." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Arrange airport pickups." })).toHaveCount(0);
});

test("plan a family get-together through New and land on its trip", async ({ page }) => {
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
  await page.getByRole("combobox", { name: "Place" }).fill("Orl");
  await page.getByRole("option", { name: /Orlando/ }).click();
  await expect(page.getByRole("combobox", { name: "Place" })).toHaveValue("Orlando, Florida, United States");
  await page.getByRole("button", { name: "Next: the dates" }).click();

  // When: a mistake is a sentence under its field.
  await expect(page.getByRole("heading", { level: 1, name: "When is it?" })).toBeVisible();
  await page.getByRole("button", { name: "Next: who’s coming" }).click();
  await expect(page.getByText("Choose the first day, or tick “Not sure yet”.")).toBeVisible();
  await page.getByLabel("First day").fill(nextJune(12));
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

  // Going back keeps what was typed: with the browser's own back button, and with the bar's.
  await page.goBack();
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
  await expect(told).toContainText("Jun 12–19");
  await expect(told).toContainText("6 people, counting you");
  await page.getByLabel("Name", { exact: true }).fill("Summer at the lake");
  await page.getByRole("button", { name: "Make this plan" }).click();

  // The new trip, with its first things to do.
  await expect(page).toHaveURL(/\/plans\/(?!new)[a-z0-9]+$/);
  const plan = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { level: 1, name: "Summer at the lake" })).toBeVisible();
  await expect(page.getByText("Orlando, Florida · Jun 12–19")).toBeVisible();
  await expect(page.getByRole("heading", { name: /^\d+ things left$/ })).toBeVisible();
  await expect(page.getByText("Do these and Summer at the lake is all set.")).toBeVisible();
  // The first thing to do: the gold tag on the cover's ringed star, and the same thing as a card with its button.
  await expect(page.getByRole("link", { name: "Flights, needs you" })).toHaveAttribute("href", `${plan}/flights`);
  const left = page.getByRole("region", { name: /^\d+ things left$/ });
  await expect(left.getByText("Flights · needs you")).toBeVisible();
  await expect(left.getByRole("link", { name: "Find flights" })).toHaveAttribute("href", `${plan}/flights`);
  await expect(page.getByRole("region", { name: "Everything for this trip" }).getByRole("link")).toHaveCount(10);
  const who = page.getByRole("region", { name: /Who.s coming/ });
  await expect(who.getByRole("listitem")).toHaveCount(4);
  for (const name of ["Megan", "Tom", "Ben"]) await expect(who.getByText(name, { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByText("Example", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove the example" })).toHaveCount(0);

  // And it is on Trips, after the example (which is sooner).
  await page.goto("/plans");
  await expect(page.getByText("Two coming up.")).toBeVisible();
  await expect(tripRow(page, /Summer at the lake/)).toHaveAttribute("href", plan);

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

test("change a plan's name and its dates from its settings, one thing at a time", async ({ page }) => {
  const heard = complaints(page);
  await signUpFreshAccount(page);
  const plan = await openExample(page);

  await page.getByRole("link", { name: "Trip settings" }).click();
  await expect(page).toHaveURL(`${plan}/settings`);
  await expect(page.getByRole("heading", { level: 1, name: "About this trip" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  const basics = page.getByRole("region", { name: "The basics" });
  await expect(basics).toContainText("Hartley Family Christmas");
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
  await expect(moves).toContainText(/\d+ bookings and 5 things on the schedule keep the dates they have\./);
  await page.getByLabel("First day").fill(nextJune(10));
  await page.getByLabel("Last day").fill(nextJune(14));
  await page.getByRole("button", { name: "Save the dates" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved. The dates are Jun 10–14 now." })).toBeVisible();
  await expect(page.getByRole("region", { name: "The basics" })).toContainText("Jun 10–14");

  // Back on the trip, the cover and the countdown follow.
  await page.getByRole("link", { name: "Close the settings" }).click();
  await expect(page).toHaveURL(plan);
  await expect(page.getByRole("heading", { level: 1, name: "Christmas at the lake" })).toBeVisible();
  await expect(page.getByText("Orlando, Florida · Jun 10–14")).toBeVisible();
  await expect(page.getByText(/^\d+ days to go$/)).toBeVisible();
  await expect(page.getByText("23 days to go")).toHaveCount(0);

  expect(heard, heard.join("\n")).toEqual([]);
});

test("put a plan away, find it behind the quiet link on Trips, and bring it back", async ({ page }) => {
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
  await expect(away.getByRole("heading", { name: "Hartley Family Christmas" })).toBeVisible();

  // Its own screen says so too, and both places can bring it back.
  await away.getByRole("link", { name: "Open Hartley Family Christmas" }).click();
  await expect(page.getByRole("heading", { name: "This trip is put away." })).toBeVisible();
  await expect(page.getByRole("main").getByText("Put away", { exact: true })).toBeVisible();
  await page.goBack();
  await page.getByRole("region", { name: "Put away" }).getByRole("button", { name: "Bring it back" }).click();
  await expect(page.getByRole("heading", { name: "Nothing here yet." })).toBeVisible();

  await page.getByRole("link", { name: "Back to Trips" }).click();
  await expect(page.getByText("One coming up.")).toBeVisible();
  await expect(tripRow(page, /Hartley Family Christmas/)).toHaveAttribute("href", plan);
});

test("make a copy to do it again, then delete the copy behind a sheet that says what goes", async ({ page }) => {
  await signUpFreshAccount(page);
  const plan = await openExample(page);

  // A copy keeps the people and the to-dos, and starts with no dates.
  await page.goto(`${plan}/settings`);
  await page.getByRole("button", { name: "Make a copy" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Hartley Family Christmas copy" })).toBeVisible();
  const copy = new URL(page.url()).pathname;
  expect(copy).not.toBe(plan);
  await expect(page.getByRole("main").getByText("No dates yet", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: /Who.s coming/ }).getByRole("listitem")).toHaveCount(9);
  await expect(page.getByRole("main").getByText("Example", { exact: true })).toHaveCount(0);
  // Without dates, the first thing it asks for is the dates.
  await expect(page.getByRole("link", { name: "Add the dates" })).toHaveAttribute("href", `${copy}/settings?change=dates`);

  // Deleting asks first, and says exactly what would go.
  await page.getByRole("link", { name: "Trip settings" }).click();
  await page.getByRole("button", { name: "Delete this plan" }).click();
  const sheet = page.getByRole("dialog", { name: "Delete this plan for good?" });
  await expect(sheet).toContainText("9 guests and their replies");
  await expect(sheet).toContainText("to-dos");
  await expect(sheet).toContainText("its page at ");
  await expect(sheet).toContainText("It cannot be undone.");
  await sheet.getByRole("button", { name: /Keep it/ }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("button", { name: "Delete this plan" }).click();
  await page.getByRole("dialog", { name: "Delete this plan for good?" }).getByRole("button", { name: /Yes, delete it/ }).click();

  // Back on Trips: the copy is gone, the example is untouched.
  await expect(page).toHaveURL("/plans");
  await expect(page.getByText("One coming up.")).toBeVisible();
  await expect(tripRow(page, /Hartley Family Christmas copy/)).toHaveCount(0);
  await expect(tripRow(page, /Hartley Family Christmas/)).toHaveAttribute("href", plan);
  await page.goto(copy);
  await expect(page.getByRole("heading", { level: 1, name: "We can’t find that trip." })).toBeVisible();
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
  await expect(page.getByRole("heading", { level: 1, name: "Hartley Family Christmas" })).toBeVisible();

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
  await expect(page.getByRole("heading", { level: 1, name: "Hartley Family Christmas" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "8 things left" })).toBeVisible();
  expect(new URL(page.url()).pathname).not.toBe(plan);

  await page.goto("/plans");
  await expect(tripRow(page, /Hartley Family Christmas/)).toContainText("Example");
});

test("another account cannot open the plan, its settings or its keepsake", async ({ page, context }) => {
  await signUpFreshAccount(page);
  const plan = await openExample(page);

  // Somebody else, in the same browser.
  await context.clearCookies();
  await signUpFreshAccount(page, "Mallory Quill");
  for (const path of [plan, `${plan}/settings`, `${plan}/settings?change=dates`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: "We can’t find that trip." }), path).toBeVisible();
    await expect(page.getByText("Hartley Family Christmas"), path).toHaveCount(0);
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
