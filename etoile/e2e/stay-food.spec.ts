import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// Stay and Food, on a phone. On a new plan: record a stay by pasting its confirmation, see its
// address offered as where deliveries go, plan groceries for arrival night (the order waits
// until its window opens, and says when), book a table and see it on the trip. On the example
// plan: the Stay tile says what is booked, and its screen shows it with Change.
//
// No seller's site is ever loaded: every request to one is answered here with an empty page.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const SELLERS = /^https:\/\/([a-z0-9-]+\.)*(booking|airbnb|vrbo|hotels|expedia|instacart|doordash|ubereats|grubhub|google)\.com\//;
const ORLANDO = { kind: "city", name: "Orlando", region: "Florida", countryCode: "US", lat: 28.53834, lon: -81.37924, tz: "America/New_York" };

async function stubSellers(context: BrowserContext): Promise<void> {
  await context.route(SELLERS, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>A seller</title>" }));
}

/** Answers the place field's lookups with Orlando, so no outside service is asked. */
async function answerPlaces(page: Page): Promise<void> {
  await page.route("**/api/places?**", async (route) => {
    const query = (new URL(route.request().url()).searchParams.get("q") ?? "").trim().toLowerCase();
    const found = query.length >= 2 && ORLANDO.name.toLowerCase().startsWith(query) ? [ORLANDO] : [];
    await route.fulfill({ json: { ok: true, stale: false, unavailable: false, source: "test", results: found.map((place) => ({ place, label: `${place.name}, ${place.region}, United States`, detail: `${place.region}, United States` })) } });
  });
}

/** Fails the test on a page error or a hydration warning. */
function watch(page: Page): string[] {
  const seen: string[] = [];
  page.on("pageerror", (error) => seen.push(`page error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error" && /hydrat|did not match|Minified React error/i.test(message.text())) seen.push(message.text().slice(0, 300));
  });
  return seen;
}

/** Opens a tool's screen and waits until it is alive (a flow counts itself on <html> once its scripts run). */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator("html")).toHaveAttribute("data-bare", /\d/);
}

/** A local date some days from today, as the date fields take it. */
function daysFromNow(days: number): string {
  const at = new Date(Date.now() + days * 86_400_000);
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}-${String(at.getUTCDate()).padStart(2, "0")}`;
}
/** "Saturday, January 9, 2027": a date as a confirmation email prints it. */
const printed = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
/** "Sat Jan 9": a date as the app writes it (no comma). */
const written = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).replace(",", "");

const ADDRESS = "2218 Heron Cove Lane, Kissimmee, FL 34746";

function confirmation(start: string, end: string): string {
  return `Your reservation is confirmed

Lakefront Family House
Entire home hosted by Marisol

Check-In: ${printed(start)}
Check-in time: 4:00 PM
Check-Out: ${printed(end)}
Check-out time: 10:00 AM

Address
${ADDRESS}

Confirmation code
HMXQ4T9RPA

Total (USD)              $4,564.13`;
}

/** A new family get-together in Orlando, made through New. Returns its address. */
async function newGetTogether(page: Page, start: string, end: string): Promise<string> {
  await page.goto("/plans/new");
  await page.getByRole("link", { name: /^A family get-together/ }).click();
  await page.getByRole("combobox", { name: "Place" }).fill("Orl");
  await page.getByRole("option", { name: /Orlando/ }).click();
  await page.getByRole("button", { name: "Next: the dates" }).click();
  await page.getByLabel("First day").fill(start);
  await page.getByLabel("Last day").fill(end);
  await page.getByRole("button", { name: "Next: who’s coming" }).click();
  await page.getByRole("button", { name: "Next: its name" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Cousins in Orlando");
  await page.getByRole("button", { name: "Make this plan" }).click();
  await expect(page).toHaveURL(/\/plans\/(?!new)[a-z0-9]+$/);
  return new URL(page.url()).pathname;
}

test("a new plan: paste the stay's confirmation, plan groceries for arrival night, book a table", async ({ page, context }) => {
  test.setTimeout(240_000);
  const trouble = watch(page);
  await stubSellers(context);
  await answerPlaces(page);
  await signUpFreshAccount(page);
  // Far enough out that no delivery site takes the order yet.
  const start = daysFromNow(40);
  const end = daysFromNow(44);
  const plan = await newGetTogether(page, start, end);

  // --- Stay: the search is already filled in from the plan.
  await open(page, `${plan}/stay`);
  await expect(page.getByRole("heading", { level: 1, name: /^Ready to look for a place for \w+\.$/ })).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 2 of 3" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 2 of 3" })).toContainText("What you need");
  const look = page.getByRole("region", { name: "Here’s what we’ll look for" });
  await expect(look.getByText("4 nights")).toBeVisible();
  // The plan was made for six with one name on its list: the search and the sellers' links
  // carry six, and the screen says why (finding P1).
  await expect(look.getByText("6 people")).toBeVisible();
  await expect(look.getByText("You planned for 6: 5 not named yet")).toBeVisible();
  await expect(look.getByText("One house for everyone")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Vrbo:/ })).toHaveAttribute("href", new RegExp(`startDate=${start}&endDate=${end}&adults=6`));
  await expect(page.getByRole("link", { name: /^Booking\.com:/ })).toHaveAttribute("href", new RegExp(`checkin=${start}&checkout=${end}&group_adults=6`));
  // The card says what booking does, and promises no count.
  await expect(page.getByRole("link", { name: "This lights the stay’s star." })).toBeVisible();

  // What matters can be changed: hotel rooms puts the hotel sites first.
  await page.getByRole("button", { name: "Change what matters" }).click();
  const sheet = page.getByRole("dialog").filter({ hasText: "What kind of place?" });
  await sheet.getByRole("group").getByText("Hotel rooms", { exact: true }).click();
  // The sheet's button says what it does, and a quiet word says it was saved.
  await sheet.getByRole("button", { name: "Use this kind" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "Saved. The search is up to date." })).toBeVisible();
  await expect(look.getByText("Hotel rooms")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Booking\.com:/ })).toHaveAttribute("href", new RegExp(`checkin=${start}&checkout=${end}&group_adults=6`));

  // Already booked: paste the confirmation, check what was read, add how to get in, save.
  await page.getByRole("link", { name: "Paste confirmation" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Paste your confirmation." })).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 3 of 3" })).toBeVisible();
  await page.getByRole("textbox", { name: "Confirmation" }).fill(confirmation(start, end));
  await page.getByRole("button", { name: "Fill in the rest" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Check what we found." })).toBeVisible();
  await expect(page.getByLabel("Confirmation number")).toHaveValue("HMXQ4T9RPA");
  await expect(page.getByLabel("Name of the place")).toHaveValue("Lakefront Family House");
  await expect(page.getByLabel(/^Address/)).toHaveValue(ADDRESS);
  await expect(page.getByLabel("Check-in day")).toHaveValue(start);
  await expect(page.getByLabel("Check-in time")).toHaveValue("16:00");
  await expect(page.getByLabel("Check-out day")).toHaveValue(end);
  await expect(page.getByLabel("Check-out time")).toHaveValue("10:00");
  // A mistake is a sentence under its field, and nothing typed is lost.
  await page.getByLabel("Name of the place").fill("");
  await page.getByRole("button", { name: "Save the booking" }).click();
  await expect(page.getByText("Add the name of the place, like Lakeside house.").first()).toBeVisible();
  await expect(page.getByLabel(/^Address/)).toHaveValue(ADDRESS);
  await page.getByLabel("Name of the place").fill("Lakefront Family House");
  await page.getByLabel(/^Getting in/).fill("Door code 4471. The wifi password is on the fridge.");
  await page.getByRole("button", { name: "Save the booking" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Your place to stay is booked." })).toBeVisible();
  // The star is seen coming on, once, with the count said now that it is known; the way back
  // tells the trip which star to bloom. No toast repeats the title.
  await expect(page.getByRole("link", { name: /^The stay’s star is lit\. \d+ things left\.$/ })).toHaveAttribute("href", `${plan}?lit=stay`);
  await expect(page.getByRole("status").filter({ hasText: "Your place to stay is booked." })).toHaveCount(0);
  await expect(page.getByRole("list", { name: /^Step/ })).toHaveCount(0);
  await expect(page.getByText(ADDRESS)).toBeVisible();
  await expect(page.getByText(`${written(start)}, 4:00 PM`)).toBeVisible();
  await expect(page.getByText("Door code 4471. The wifi password is on the fridge.")).toBeVisible();
  await expect(page.getByText("Private: only you see this.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Who sleeps where" })).toBeVisible();

  // --- Food: the nights of the trip, arrival night first.
  await open(page, `${plan}/food`);
  await expect(page.getByRole("heading", { level: 1, name: "Which night are you planning?" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 1 of 3" })).toContainText("Night");
  const nights = page.getByRole("list", { name: "The nights of your trip" });
  await expect(nights.getByRole("listitem")).toHaveCount(4);
  await expect(nights.getByRole("listitem").first()).toContainText("Arrival night");
  await expect(nights.getByRole("listitem").first()).toContainText("Nothing planned yet");
  await page.getByRole("link", { name: "Plan arrival night" }).click();

  // The choices, and the stay's address offered as where deliveries go.
  await expect(page.getByRole("heading", { level: 1, name: "What’s for dinner on arrival night?" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 2 of 3" })).toContainText("From where");
  await expect(page.getByText(`Deliveries go to Lakefront Family House: ${ADDRESS}.`)).toBeVisible();
  for (const choice of ["A meal delivered", "Groceries delivered", "A table booked", "We’re cooking", "Someone’s bringing it"]) {
    await expect(page.getByRole("region", { name: "Where from" }).getByText(choice, { exact: true })).toBeVisible();
  }

  // Groceries: looking at them adds nothing to the trip (finding F34). One screen says what
  // would be planned, and one button plans it.
  await page.getByRole("link", { name: /^Groceries delivered/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Plan groceries for arrival night?" })).toBeVisible();
  await expect(page).toHaveURL(/\/food\?night=\d{4}-\d{2}-\d{2}&choose=groceries$/);
  await expect(page.getByRole("region", { name: "Here’s what we’d plan" }).getByText("Lakefront Family House", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Plan the groceries" }).click();
  // Going to the stay, waiting for the order window: it is planned, not "ready to order".
  await expect(page.getByRole("heading", { level: 1, name: "Groceries for arrival night are planned." })).toBeVisible();
  await expect(page).toHaveURL(/\/food\?for=b-/);
  await expect(look.getByText("Lakefront Family House", { exact: true })).toBeVisible();
  await expect(look.getByText(ADDRESS)).toBeVisible();
  await expect(look.getByText(/^Ordering\s+opens\s+\w{3}\s+\w{3}\s+\d+\.\s+Heads\s+up\s+will\s+say\s+when\.$/)).toBeVisible();
  await expect(page.getByRole("link", { name: /^Instacart:/ })).toHaveAttribute("target", "_blank");
  // What no delivery site takes in a link is there to copy.
  await expect(page.getByRole("button", { name: `Copy deliver to: ${ADDRESS}` })).toBeVisible();

  // Back on the nights it waits as planned, and says when it can be ordered.
  await page.getByRole("link", { name: /^Back to/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Arrival night is planned." })).toBeVisible();
  await expect(page.getByText(/^Ordering\s+opens\s+\w{3}\s+\w{3}\s+\d+\.\s+It\s+waits\s+as\s+planned\s+until\s+then,\s+and\s+Heads\s+up\s+will\s+say\s+when\.$/)).toBeVisible();
  await expect(nights.getByRole("listitem").first()).toContainText("Groceries (planned)");

  // A table for the second night: a short form, a mistake said under its field, then saved.
  await nights.getByRole("listitem").nth(1).getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: /^What’s for dinner on / })).toBeVisible();
  await page.getByRole("link", { name: /^A table booked/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Where’s the table?" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 3 of 3" })).toBeVisible();
  await page.getByRole("button", { name: "Save the table" }).click();
  await expect(page.getByText("Add the restaurant’s name, like Luigi’s Trattoria.")).toBeVisible();
  await page.getByLabel("Restaurant").fill("Luigi’s Trattoria");
  await page.getByLabel("Time of the table").fill("19:30");
  await page.getByRole("button", { name: "Save the table" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Your table is booked." })).toBeVisible();
  await expect(nights.getByRole("listitem").nth(1)).toContainText("Table at Luigi’s Trattoria");
  await expect(page.getByText("1 of 4 sorted")).toBeVisible();

  // Its own screen has the time both ways, and it can be changed.
  await nights.getByRole("listitem").nth(1).getByRole("link").click();
  await page.getByRole("link", { name: /^Table at Luigi’s Trattoria/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Table at Luigi’s Trattoria" })).toBeVisible();
  await expect(page.getByText("7:30 PM, 1930 in 24-hour time")).toHaveCount(1);
  // The plan was made for six: the table is for six, though only one name is on the list yet.
  await expect(page.getByRole("region", { name: "What’s booked" }).getByText("6 people", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Change the details" })).toBeVisible();

  // The trip agrees: Stay says what is booked, and Food says a meal is set.
  await page.goto(plan);
  const tiles = page.getByRole("region", { name: "Everything for this trip" });
  await expect(tiles.getByRole("link", { name: /^Stay/ })).toContainText("Booked: Lakefront Family House");
  await expect(tiles.getByRole("link", { name: /^Food/ })).toContainText("1 meal set");
  await expect(tiles.getByRole("link", { name: /^Food/ })).toContainText("1 more planned");

  expect(trouble, trouble.join("\n")).toEqual([]);
});

test("the example plan: the Stay tile says what is booked, and its screen shows it with Change", async ({ page }) => {
  test.setTimeout(120_000);
  const trouble = watch(page);
  await signUpFreshAccount(page);
  await page.goto("/plans");
  const href = await page.getByRole("link", { name: /Hartley Family Christmas/ }).first().getAttribute("href");
  expect(href).toMatch(/^\/plans\/[^/]+$/);
  await page.goto(href!);

  const tile = page.getByRole("region", { name: "Everything for this trip" }).getByRole("link", { name: /^Stay/ });
  await expect(tile).toContainText("Booked: Lakeside house");
  await tile.click();

  // What is booked, as rows, each with Change. No steps: there is nothing to ask.
  await expect(page.getByRole("heading", { level: 1, name: "Your place to stay is booked." })).toBeVisible();
  await expect(page.getByRole("list", { name: /^Step/ })).toHaveCount(0);
  const booked = page.getByRole("region", { name: "Lakeside house" });
  await expect(booked.getByText("Windermere", { exact: false })).toBeVisible();
  await expect(booked.getByText("8 nights")).toBeVisible();
  await expect(booked.getByText("All 9 of you")).toBeVisible();
  await expect(booked.getByText("Private: only you see this.")).toBeVisible();
  // One way to change it, not a pill on every row that all open the same form (finding D20), and one way to its own screen.
  await expect(booked.getByRole("link", { name: /^Change / })).toHaveCount(1);
  await expect(booked.getByRole("link", { name: "Change what’s booked" })).toHaveAttribute("href", /step=save&booking=/);
  await expect(booked.getByRole("link", { name: "Confirmation, calendar and more" })).toHaveAttribute("href", /\/stay\/[a-z0-9]+$/);
  // A list she opens every day carries no card promising a star.
  await expect(page.getByText(/star is lit|lights the stay/)).toHaveCount(0);
  // Who sleeps where, room by room.
  const sleeps = page.getByRole("list", { name: "Who sleeps where" });
  await expect(sleeps.getByRole("listitem")).toHaveCount(4);
  await expect(sleeps).toContainText("Lake room. Lakeside house, 8 nights");

  // Change opens what is recorded, already filled in.
  await booked.getByRole("link", { name: "Change what’s booked" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Change this booking." })).toBeVisible();
  await expect(page.getByLabel("Name of the place")).toHaveValue("Lakeside house");
  await expect(page.getByLabel(/^Getting in/)).toHaveValue(/Front door code/);
  await page.getByLabel("Check-out time").fill("11:30");
  // Who sleeps here is asked on the stay's own form, and can be changed there (finding F10):
  // Ruth and Walt are staying somewhere else after all.
  const sleepers = page.getByRole("group", { name: "Who’s sleeping here?" });
  await expect(sleepers.getByRole("checkbox")).toHaveCount(9);
  await sleepers.getByRole("checkbox", { name: "Ruth Hartley" }).uncheck({ force: true });
  await sleepers.getByRole("checkbox", { name: "Walt Hartley" }).uncheck({ force: true });
  await page.getByRole("button", { name: "Save the changes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your place to stay is booked." })).toBeVisible();
  // A change to something already booked is said quietly: no star is shown coming on again.
  await expect(page.getByRole("status").filter({ hasText: "Your changes are saved." })).toBeVisible();
  await expect(page.getByText(/star is lit/)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Lakeside house" }).getByText("11:30 AM", { exact: false })).toBeVisible();
  // The stay's own row, "Who sleeps where" and what is left all agree about it.
  await expect(booked.getByText("All 9 of you")).toHaveCount(0);
  await expect(booked.getByText("Chris, Dana, June, Lydia, Rob and 2 more")).toBeVisible();
  await expect(sleeps.getByRole("listitem").filter({ hasText: "Ruth and Walt" })).toContainText("Nowhere to stay yet");
  await expect(page.getByText(/^Ruth and Walt have nowhere to stay on the nights of /)).toBeVisible();

  // Food on the same plan: arrival night is already looked after, and every night is listed.
  await page.goto(`${href}/food`);
  await expect(page.getByRole("heading", { level: 1, name: "Arrival night is sorted." })).toBeVisible();
  await expect(page.getByRole("list", { name: "The nights of your trip" }).getByRole("listitem")).toHaveCount(8);
  await expect(page.getByText("9 people to feed: 1 nut allergy, 1 vegetarian.")).toBeVisible();

  expect(trouble, trouble.join("\n")).toEqual([]);
});
