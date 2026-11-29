import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { enterpriseCar } from "../src/lib/booking/fixtures/confirmations";
import { signUpFreshAccount } from "./support/account";

// The booking flow, on a phone: plan it, open the seller with everything filled in, come back,
// say how it went, paste the confirmation, save, and take the next step. Car first (the
// example plan's one thing that needs her), then a flight recorded leg by leg through Flights,
// then the other two answers to "Did you book it?" and coming back the next day.
//
// No seller's site is ever loaded: every request to one is answered here with an empty page,
// and the specs only look at the address the new tab was asked for.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const SELLERS = /^https:\/\/([a-z0-9-]+\.)*(kayak|expedia|turo|google)\.com\//;

async function stubSellers(context: BrowserContext): Promise<void> {
  await context.route(SELLERS, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>A seller</title>" }));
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

/** The example plan's id, read from Trips. */
async function examplePlan(page: Page): Promise<string> {
  await page.goto("/plans");
  const href = await page.getByRole("link", { name: /Hartley Family Christmas/ }).first().getAttribute("href");
  expect(href).toMatch(/^\/plans\/[^/]+$/);
  return href!.split("/")[2];
}

/** "9 things left" on the trip's own screen, as a number. */
async function thingsLeft(page: Page, planId: string): Promise<number> {
  await page.goto(`/plans/${planId}`);
  const heading = page.getByRole("heading", { name: /\d+ things? left/ }).first();
  await expect(heading).toBeVisible();
  return Number((await heading.innerText()).match(/\d+/)![0]);
}

/**
 * Opens a tool's screen and waits until it is alive: a flow counts itself on <html> once its
 * scripts run, and a tap before that would be a tap on plain HTML (the link would open, but
 * nothing could put the visit on record).
 */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator("html")).toHaveAttribute("data-bare", /\d/);
}

/** One tap on a seller: a new tab is asked for. Its address is returned and the tab is closed. */
async function tapSeller(page: Page, name: string): Promise<string> {
  const link = page.getByRole("link", { name: new RegExp(`^${name}:`) });
  await expect(link).toHaveAttribute("target", "_blank");
  const opened = page.waitForEvent("popup");
  // The same tap puts the visit on record: wait for that too, as leaving the page at once would cut it off.
  const recorded = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.startsWith("/plans/"));
  await link.click();
  const popup = await opened;
  await recorded;
  await popup.waitForLoadState("domcontentloaded").catch(() => {});
  const url = popup.url();
  await popup.close();
  return url;
}

/** She comes back to this tab: it lost the focus when the seller's tab opened, and has it again. */
async function comeBack(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("focus"));
  });
}

const question = (page: Page) => page.getByRole("dialog").filter({ hasText: "Did you book it?" });

test("books the car: change a time, open the seller, come back, paste the confirmation, save, take the next step", async ({ page, context }) => {
  test.setTimeout(180_000);
  const trouble = watch(page);
  await stubSellers(context);
  await signUpFreshAccount(page);
  const planId = await examplePlan(page);
  const before = await thingsLeft(page, planId);

  // The step that matters, already filled in.
  await open(page, `/plans/${planId}/car`);
  await expect(page.getByRole("heading", { level: 1, name: "Ready to search for your minivan." })).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 2 of 3" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Here’s what we’ll look for" })).toBeVisible();
  await expect(page.getByText(/after you land at/)).toBeVisible();
  await expect(page.getByText(/^Book by /)).toBeVisible();
  const expedia = page.getByRole("link", { name: /^Expedia:/ });
  await expect(expedia).toHaveAttribute("href", /time1=0500PM/);
  // What a link cannot carry is on the screen before she goes, each with a copy button.
  await expect(page.getByRole("button", { name: "Copy pick-up time: 5:00 PM" })).toBeVisible();

  // Change the pick-up time: the search, its reason and the seller's link follow.
  await page.getByRole("button", { name: "Change pick up" }).click();
  const sheet = page.getByRole("dialog").filter({ hasText: "Where and when will you pick it up?" });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel("Time", { exact: true }).fill("18:30");
  await sheet.getByRole("button", { name: "Save this" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText(/6:30 PM/).first()).toBeVisible();
  await expect(expedia).toHaveAttribute("href", /time1=0630PM/);
  await expect(page.getByRole("button", { name: "Copy pick-up time: 6:30 PM" })).toBeVisible();
  await expect(page.getByText(/after you land at/)).toBeHidden();

  // One tap: a new tab is asked for, with the search in its address.
  const url = await tapSeller(page, "Kayak");
  expect(url).toMatch(/^https:\/\/www\.kayak\.com\/cars\/MCO\/\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}\?/);

  // Back in this tab: the one question, the likely answer first.
  await comeBack(page);
  await expect(question(page)).toBeVisible();
  await expect(question(page).getByText("Welcome back from Kayak")).toBeVisible();
  await expect(question(page).getByRole("button").first()).toContainText("Yes, I booked it");
  await question(page).getByRole("button", { name: /Yes, I booked it/ }).click();

  // Save it: a pasted confirmation is read, and what it found is there to check.
  await expect(page.getByRole("heading", { level: 1, name: "Paste your confirmation." })).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 3 of 3" })).toBeVisible();
  // A mistake is a sentence under its field.
  await page.getByRole("textbox", { name: "Confirmation" }).fill("Thanks for booking with us!");
  await page.getByRole("button", { name: "Fill in the rest" }).click();
  await expect(page.getByText(/We couldn’t find a confirmation number in that/)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Confirmation" })).toHaveValue("Thanks for booking with us!");
  await page.getByRole("textbox", { name: "Confirmation" }).fill(enterpriseCar);
  await page.getByRole("button", { name: "Fill in the rest" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Check what we found." })).toBeVisible();
  await expect(page.getByLabel("Confirmation number")).toHaveValue("1846302957COUNT");
  await expect(page.getByLabel("Rental company")).toHaveValue("Enterprise");
  await expect(page.getByLabel("Pick-up day")).toHaveValue("2026-12-19");
  await expect(page.getByLabel("Pick-up time")).toHaveValue("17:30");
  await expect(page.getByLabel("Drop-off day")).toHaveValue("2026-12-27");
  await expect(page.getByLabel("Drop-off time")).toHaveValue("07:30");
  await expect(page.getByLabel("What did it cost?")).toHaveValue("1096.18");

  await page.getByRole("button", { name: "Save the booking" }).click();

  // Booked: a quiet word, one thing fewer left, and what to do next, already filled in.
  await expect(page.getByRole("heading", { level: 1, name: "Your minivan is booked." })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Your minivan is booked." })).toBeVisible();
  await expect(page.getByText(`${before - 1} things left for the get-together.`)).toBeVisible();
  await expect(page.getByText("Sat, Dec 19, 5:30 PM")).toBeVisible();
  const next = page.getByRole("region", { name: "What’s next" });
  const reminders = next.getByRole("button", { name: "Remind me" });
  const offered = await reminders.count();
  expect(offered).toBeGreaterThan(0);
  await expect(next.getByRole("heading", { level: 3 }).first()).toContainText(/Check in for/);
  await expect(next.getByRole("button", { name: /^Not needed/ })).toHaveCount(offered);
  // Take the first one: it is a reminder, so it goes on the list and leaves the screen.
  const firstStep = await next.getByRole("heading", { level: 3 }).first().innerText();
  await reminders.first().click();
  await expect(next.getByText("It’s on your list for this trip. We’ll remind you.")).toBeVisible();
  await expect(next.getByRole("heading", { level: 3, name: firstStep })).toHaveCount(0);

  // The trip agrees: its count went down by one.
  expect(await thingsLeft(page, planId)).toBe(before - 1);

  // The booking's own screen: the code to copy, both times, and a calendar file only she can fetch.
  await open(page, `/plans/${planId}/car`);
  await page.getByRole("link", { name: "Confirmation, calendar and more" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Enterprise minivan" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy confirmation: 1846302957COUNT" })).toBeVisible();
  await expect(page.getByText("Booked with Kayak")).toBeVisible();
  const file = page.getByRole("link", { name: /Apple Calendar/ });
  const calendar = await page.request.get((await file.getAttribute("href"))!);
  expect(calendar.status()).toBe(200);
  expect(calendar.headers()["content-type"]).toContain("text/calendar");
  const ics = await calendar.text();
  expect(ics).toContain("BEGIN:VEVENT");
  expect(ics).not.toContain("1846302957COUNT");
  await expect(page.getByRole("link", { name: /Add to Google Calendar: Pick up the car/ })).toHaveAttribute("href", /^https:\/\/calendar\.google\.com\//);
  await expect(page.getByRole("link", { name: "Directions in Google Maps" })).toHaveAttribute("href", /^https:\/\/www\.google\.com\/maps\//);

  expect(trouble, trouble.join("\n")).toEqual([]);
});

test("records a flight with two legs for a household through Flights", async ({ page, context }) => {
  test.setTimeout(180_000);
  const trouble = watch(page);
  await stubSellers(context);
  await signUpFreshAccount(page);
  const planId = await examplePlan(page);

  // Everyone's flights are booked in the example: the tool has nothing to ask.
  await open(page, `/plans/${planId}/flights`);
  await expect(page.getByRole("heading", { level: 1, name: "Your flights are booked." })).toBeVisible();
  await expect(page.getByRole("list", { name: /^Step/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /UA 1722 PDX to MCO/ })).toBeVisible();

  // Dana and Chris changed their flights: record the new booking, leg by leg.
  await page.getByRole("link", { name: "Paste confirmation" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Paste your confirmation." })).toBeVisible();
  await page.getByRole("button", { name: "Type it in instead" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Tell us what you booked." })).toBeVisible();

  // Saving with nothing filled in says what is missing, under each field.
  await page.getByRole("button", { name: "Save the booking" }).click();
  await expect(page.getByText("Enter the confirmation code, or tick No code.").first()).toBeVisible();
  await expect(page.getByText("Tick who’s on this booking.")).toBeVisible();

  await page.getByLabel("Confirmation code").fill("H7TQ2M");
  await page.getByRole("checkbox", { name: "Dana Hartley" }).check({ force: true });
  await page.getByRole("checkbox", { name: "Chris Okafor" }).check({ force: true });

  const leg = (number: number) => page.getByRole("region", { name: `Flight ${number}` });
  async function airport(number: number, label: string, code: string, name: RegExp) {
    const field = leg(number).getByRole("combobox", { name: label });
    await field.fill(code);
    await page.getByRole("option", { name }).first().click();
    await expect(field).toHaveValue(name);
  }
  // The plan's own days: the leg home is eight days after the leg there.
  const there = await page.evaluate(() => new Date(Date.now() + 23 * 86_400_000).toISOString().slice(0, 10));
  const back = await page.evaluate(() => new Date(Date.now() + 31 * 86_400_000).toISOString().slice(0, 10));

  await leg(1).getByLabel("Flight number").fill("dl 1423");
  await airport(1, "From", "PDX", /Portland.*\(PDX\)/);
  await airport(1, "To", "MCO", /Orlando.*\(MCO\)/);
  await leg(1).getByLabel("Leaves", { exact: true }).fill(there);
  await leg(1).getByLabel("Leaves at").fill("06:15");
  await leg(1).getByLabel("Lands", { exact: true }).fill(there);
  await leg(1).getByLabel("Lands at").fill("16:55");

  await page.getByRole("button", { name: "Add another flight" }).click();
  await leg(2).getByLabel("Flight number").fill("DL 1876");
  await airport(2, "From", "MCO", /Orlando.*\(MCO\)/);
  await airport(2, "To", "PDX", /Portland.*\(PDX\)/);
  await leg(2).getByLabel("Leaves", { exact: true }).fill(back);
  await leg(2).getByLabel("Leaves at").fill("11:05");
  // The landing day is left empty: it is taken to be the day it leaves.
  await leg(2).getByLabel("Lands at").fill("16:32");

  await page.getByRole("button", { name: "Save the booking" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your flights are booked." })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Your flights are booked." })).toBeVisible();

  // Its own screen has every leg, each time in the time of its own airport.
  await page.getByRole("link", { name: /DL 1423 PDX to MCO/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "DL 1423 PDX to MCO" })).toBeVisible();
  await expect(page.getByText("DL 1423 · PDX to MCO")).toBeVisible();
  await expect(page.getByText("DL 1876 · MCO to PDX")).toBeVisible();
  await expect(page.getByText("lands 4:55 PM")).toBeVisible();
  await expect(page.getByText("lands 4:32 PM")).toBeVisible();
  await expect(page.getByText(/^(Chris and Dana|Dana and Chris)$/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy confirmation: H7TQ2M" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Track DL 1423 on FlightAware" })).toBeVisible();

  expect(trouble, trouble.join("\n")).toEqual([]);
});

test("holds what she typed when the save fails, and saves it on the second try", async ({ page, context }) => {
  test.setTimeout(120_000);
  await stubSellers(context);
  await signUpFreshAccount(page);
  const planId = await examplePlan(page);

  // "Already booked it?" goes straight to Save it.
  await open(page, `/plans/${planId}/car`);
  await page.getByRole("link", { name: "Paste confirmation" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Paste your confirmation." })).toBeVisible();
  await page.getByRole("textbox", { name: "Confirmation" }).fill(enterpriseCar);
  await page.getByRole("button", { name: "Fill in the rest" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Check what we found." })).toBeVisible();
  await page.getByLabel("Rental company").fill("Enterprise at the airport");

  // The connection drops as she saves: the screen says so and holds everything.
  await context.setOffline(true);
  await page.getByRole("button", { name: "Save the booking" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "We couldn’t save your booking just now." })).toBeVisible();
  const held = page.getByRole("region", { name: "What we’re holding for you" });
  await expect(held).toContainText("1846302957COUNT");
  await expect(held).toContainText("Enterprise at the airport");
  await expect(held).toContainText("Sat, Dec 19");
  await expect(held).toContainText("5:30 PM");
  // Going back shows the form with what she typed still in it.
  await page.getByRole("button", { name: "Go back and check it" }).click();
  await expect(page.getByLabel("Rental company")).toHaveValue("Enterprise at the airport");
  await expect(page.getByLabel("Confirmation number")).toHaveValue("1846302957COUNT");
  await page.getByRole("button", { name: "Save the booking" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "We couldn’t save your booking just now." })).toBeVisible();

  // Back on line: "Try again" saves what was held.
  await context.setOffline(false);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your minivan is booked." })).toBeVisible();
  await expect(page.getByText("Enterprise at the airport · 1 child seat")).toBeVisible();
});

test("still looking, not this one, and coming back the next day asks once and only once", async ({ page, context }) => {
  test.setTimeout(180_000);
  const trouble = watch(page);
  await stubSellers(context);
  await signUpFreshAccount(page);
  const planId = await examplePlan(page);
  await open(page, `/plans/${planId}/car`);
  await expect(page.getByRole("heading", { level: 1, name: "Ready to search for your minivan." })).toBeVisible();

  // Still looking: it stays as still looking, and where she looked is remembered.
  expect(await tapSeller(page, "Expedia")).toMatch(/^https:\/\/www\.expedia\.com\/carsearch\?/);
  await comeBack(page);
  await expect(question(page).getByText("Welcome back from Expedia")).toBeVisible();
  await question(page).getByRole("button", { name: /Still looking/ }).click();
  await expect(question(page)).toBeHidden();
  await expect(page.getByText("Still looking. You last looked on Expedia.")).toBeVisible();
  // Answered: coming back again does not ask again.
  await comeBack(page);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-bare", /\d/);
  await expect(page.getByText("Still looking. You last looked on Expedia.")).toBeVisible();
  await expect(question(page)).toBeHidden();

  // Not this one: back to the choices, all three still there.
  expect(await tapSeller(page, "Turo")).toMatch(/^https:\/\/turo\.com\//);
  await comeBack(page);
  await expect(question(page).getByText("Welcome back from Turo")).toBeVisible();
  await expect(question(page).getByText("Try Kayak or Expedia instead")).toBeVisible();
  await question(page).getByRole("button", { name: /Not this one/ }).click();
  await expect(question(page)).toBeHidden();
  for (const name of ["Kayak", "Expedia", "Turo"]) await expect(page.getByRole("link", { name: new RegExp(`^${name}:`) })).toBeVisible();

  // She goes to Kayak, closes this tab without answering, and comes back the next day:
  // the hand-off is on record, so the question is waiting. Once.
  await tapSeller(page, "Kayak");
  await expect(page.getByText("Kayak can’t take these in a link. Copy them here.")).toBeVisible();
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
  await context.addCookies([{ name: "etoile_now", value: encodeURIComponent(tomorrow), url: new URL(page.url()).origin }]);
  await open(page, `/plans/${planId}/car`);
  await expect(question(page).getByText("Welcome back from Kayak")).toBeVisible();
  await question(page).getByRole("button", { name: /Still looking/ }).click();
  await expect(question(page)).toBeHidden();
  await expect(page.getByText("Still looking. You last looked on Kayak.")).toBeVisible();
  // What the link could not carry is still on the screen.
  await expect(page.getByRole("button", { name: /^Copy pick-up time:/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Ready to search for your minivan." })).toBeVisible();
  await expect(page.getByText("Still looking. You last looked on Kayak.")).toBeVisible();
  await expect(question(page)).toBeHidden();
  await comeBack(page);
  await expect(question(page)).toBeHidden();

  expect(trouble, trouble.join("\n")).toEqual([]);
});
