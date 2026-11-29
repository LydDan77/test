import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { enterpriseCar, unitedReceipt } from "../src/lib/booking/fixtures/confirmations";
import { signUpFreshAccount } from "./support/account";

// The booking flow, on a phone: plan it, open the seller with everything filled in, come back,
// say how it went, paste the confirmation, save, and see the star come on. Car first (the
// example plan's one thing that needs her), then a flight recorded leg by leg through Flights,
// then the other two answers to "Did you book it?" and coming back the next day; then a new
// plan of her own: Flights' one first question, an airline's own receipt, "we don't need a
// car", and a booking removed with its cost.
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

const plusDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The example plan's first day, read off the Car search: its pick-up day is the day the hosts land. */
async function planStart(page: Page, planId: string): Promise<string> {
  await open(page, `/plans/${planId}/car`);
  await page.getByRole("button", { name: "Change pick up" }).click();
  const sheet = page.getByRole("dialog").filter({ hasText: "Where and when will you pick it up?" });
  const day = await sheet.getByLabel("Day", { exact: true }).inputValue();
  expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
  return day;
}

/** A plan of her own, made through New: a family get-together in Duluth for seven, five of them named. */
async function makeFamilyPlan(page: Page): Promise<string> {
  await page.goto("/plans/new?template=family_event");
  // New asks where she is starting from when home is only a guess: any step it adds is answered as it comes.
  for (let step = 0; step < 8; step += 1) {
    const heading = (await page.getByRole("heading", { level: 1 }).first().innerText()).trim();
    if (/starting from/i.test(heading)) {
      const from = page.getByRole("combobox").first();
      if (!(await from.inputValue())) {
        await from.fill("Chicago");
        await page.getByRole("option").first().click();
      }
      await page.getByRole("button", { name: /^Next/ }).click();
    } else if (await page.getByRole("combobox", { name: "Place" }).isVisible()) {
      await page.getByRole("combobox", { name: "Place" }).fill("Duluth");
      await page.getByRole("option", { name: /Duluth/ }).first().click();
      await page.getByRole("button", { name: /^Next/ }).click();
    } else if (await page.getByLabel("First day").isVisible()) {
      await page.getByLabel("First day").fill("2026-12-19");
      await page.getByLabel("Last day").fill("2026-12-24");
      await page.getByRole("button", { name: /^Next/ }).click();
    } else if (await page.getByRole("spinbutton", { name: /How many/ }).isVisible()) {
      await page.getByRole("spinbutton", { name: /How many/ }).fill("7");
      await page.getByLabel(/Their names/).fill("Mia OBrien\nSam OBrien\nPaul Alvarez\nRenee Alvarez");
      await page.getByRole("button", { name: /^Next/ }).click();
    } else if (await page.getByRole("button", { name: "Make this plan" }).isVisible()) {
      await page.getByRole("button", { name: "Make this plan" }).click();
      await page.waitForURL((url) => /^\/plans\/(?!new)[^/]+$/.test(url.pathname));
      break;
    }
    await expect(page.getByRole("heading", { level: 1 }).first()).not.toHaveText(heading);
  }
  return new URL(page.url()).pathname.split("/")[2];
}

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

  // The step says what it is for in one fixed line, and makes no promise about the count (decision 5).
  await expect(page.getByRole("link", { name: /^This lights the car’s star\./ })).toBeVisible();
  await expect(page.getByText(/That leaves|comes on/)).toHaveCount(0);

  // Change the pick-up time: the search, its reason and the seller's link follow.
  await page.getByRole("button", { name: "Change pick up" }).click();
  const sheet = page.getByRole("dialog").filter({ hasText: "Where and when will you pick it up?" });
  await expect(sheet).toBeVisible();
  // The plan's own first day (the example's dates move with the calendar).
  const start = await sheet.getByLabel("Day", { exact: true }).inputValue();
  await sheet.getByLabel("Time", { exact: true }).fill("18:30");
  // The sheet's button says what it does, and a quiet word says it was saved.
  await sheet.getByRole("button", { name: "Use this pick-up" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "Saved. The search is up to date." })).toBeVisible();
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
  // The confirmation is a made-up one with its own days: she corrects them to the trip's.
  await page.getByLabel("Pick-up day").fill(start);
  await page.getByLabel("Drop-off day").fill(plusDays(start, 8));

  // A reload does not throw the paste and her corrections away (finding F25).
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Check what we found." })).toBeVisible();
  await expect(page.getByLabel("Confirmation number")).toHaveValue("1846302957COUNT");
  await expect(page.getByLabel("Pick-up day")).toHaveValue(start);
  await expect(page.locator("html")).toHaveAttribute("data-bare", /\d/);

  await page.getByRole("button", { name: "Save the booking" }).click();

  // Booked: the star she was promised is seen coming on, once, with the count now that it is
  // known. No toast repeats the title (finding D3).
  await expect(page.getByRole("heading", { level: 1, name: "Your minivan is booked." })).toBeVisible();
  const lit = page.getByRole("link", { name: /^The car’s star is lit\./ });
  await expect(lit).toBeVisible();
  await expect(lit).toContainText(`${before - 1} things left.`);
  await expect(lit.locator("[data-star='car']")).toHaveClass(/is-lit/);
  await expect(page.getByRole("status").filter({ hasText: "Your minivan is booked." })).toHaveCount(0);
  await expect(page.getByText(/,\s5:30\sPM$/)).toBeVisible();
  // A booked minivan is a minivan, not "a minivan, 3 seats" (finding F32).
  await expect(page.getByText("A minivan", { exact: true })).toBeVisible();
  // One "Change what's booked", not a pill on every row (finding D20); and nothing about
  // anybody's flights under a car (finding D10): one soft button for the plan's next thing.
  await expect(page.getByRole("link", { name: "Change", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Change what’s booked" })).toBeVisible();
  await expect(page.getByRole("region", { name: "What’s next" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "What to do now" }).getByRole("link")).toHaveCount(1);
  // A reload shows the star again; the way back tells the trip which star it was.
  await page.reload();
  await expect(page.getByRole("link", { name: /^The car’s star is lit\./ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Close" })).toHaveAttribute("href", `/plans/${planId}?lit=car`);
  await page.getByRole("link", { name: "Close" }).click();
  await expect(page).toHaveURL(new RegExp(`/plans/${planId}\\?lit=car$`));
  await expect(page.getByRole("heading", { name: /\d+ things? left/ }).first()).toBeVisible();

  // The trip agrees: its count went down by one.
  expect(await thingsLeft(page, planId)).toBe(before - 1);

  // The booking's own screen: the code to copy, both times, and a calendar file only she can fetch.
  await open(page, `/plans/${planId}/car`);
  await page.getByRole("link", { name: "Confirmation, calendar and more" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Enterprise minivan" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy confirmation: 1846302957COUNT" })).toBeVisible();
  await expect(page.getByText("Booked with Kayak")).toBeVisible();
  // One button adds both times to her calendar; each one by itself waits behind a fold.
  const file = page.getByRole("link", { name: "Add both to my calendar" });
  const calendar = await page.request.get((await file.getAttribute("href"))!);
  expect(calendar.status()).toBe(200);
  expect(calendar.headers()["content-type"]).toContain("text/calendar");
  const ics = await calendar.text();
  expect(ics).toContain("BEGIN:VEVENT");
  expect(ics).not.toContain("1846302957COUNT");
  await page.getByText("One at a time, or Google and Outlook").click();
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

  const there = await planStart(page, planId);
  const back = plusDays(there, 8);

  // Everyone's flights are booked in the example: the tool has nothing to ask.
  await open(page, `/plans/${planId}/flights`);
  await expect(page.getByRole("heading", { level: 1, name: "Your flights are booked." })).toBeVisible();
  await expect(page.getByRole("list", { name: /^Step/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /UA 1722 PDX to MCO/ })).toBeVisible();
  // A booked row says who is on it and which way, never "4 flights" (finding P28).
  await expect(page.getByRole("link", { name: /UA 1722 PDX to MCO/ })).toContainText(/there and back/);
  await expect(page.getByText(/· \d flights/)).toHaveCount(0);
  // What's next is about her own flights only: one reminder, for a flight she is on, and
  // nothing about the car, which the one soft button below already names (findings D10, F8).
  const next = page.getByRole("region", { name: "What’s next" });
  await expect(next.getByRole("heading", { level: 3 })).toHaveCount(1);
  await expect(next.getByRole("heading", { level: 3 })).toContainText(/^Check in for DL 1482/);
  await expect(next.getByRole("button", { name: /Not needed/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "What to do now" }).getByRole("link", { name: "Find a minivan" })).toBeVisible();
  const reminder = await next.getByRole("heading", { level: 3 }).innerText();
  await next.getByRole("button", { name: "Remind me" }).click();
  // Only what is true: the app sends nothing, Heads up shows the to-do when its day is near.
  await expect(next.getByText("It’s on your list for this trip. Heads up will show it when the day is near.")).toBeVisible();
  await expect(next.getByRole("heading", { level: 3, name: reminder })).toHaveCount(0);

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
  // The plan's own days: the leg home is eight days after the leg there. She types the flight
  // home first: a booking's flights are kept in the order they fly, not the order they were
  // typed (finding T4).
  await leg(1).getByLabel("Flight number").fill("DL 1876");
  await airport(1, "From", "MCO", /Orlando.*\(MCO\)/);
  await airport(1, "To", "PDX", /Portland.*\(PDX\)/);
  await leg(1).getByLabel("Leaves", { exact: true }).fill(back);
  await leg(1).getByLabel("Leaves at").fill("11:05");
  // The landing day is left empty: it is taken to be the day it leaves.
  await leg(1).getByLabel("Lands at").fill("16:32");

  await page.getByRole("button", { name: "Add another flight" }).click();
  await leg(2).getByLabel("Flight number").fill("dl 1423");
  await airport(2, "From", "PDX", /Portland.*\(PDX\)/);
  await airport(2, "To", "MCO", /Orlando.*\(MCO\)/);
  await leg(2).getByLabel("Leaves", { exact: true }).fill(there);
  await leg(2).getByLabel("Leaves at").fill("06:15");
  await leg(2).getByLabel("Lands", { exact: true }).fill(there);
  await leg(2).getByLabel("Lands at").fill("16:55");
  // The airport's name is readable in its box on a phone: From and To each take the row (finding F23).
  const fromBox = await leg(2).getByRole("combobox", { name: "From" }).boundingBox();
  expect(fromBox!.width).toBeGreaterThan(280);

  await page.getByRole("button", { name: "Save the booking" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your flights are booked." })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Your flights are booked." })).toHaveCount(0);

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
  await expect(held).toContainText("Sat Dec 19");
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

test("a plan of her own: one first question, an airline's own receipt, the planned number, and a booking removed with its cost", async ({ page, context }) => {
  test.setTimeout(240_000);
  const trouble = watch(page);
  await stubSellers(context);
  await signUpFreshAccount(page, "Zoe OBrien");
  const planId = await makeFamilyPlan(page);
  const before = await thingsLeft(page, planId);

  // Flights opens on one question with one filled button, her city's airports one tap away,
  // and an offer to remember the answer (finding D4, decision 12). No list of "Change" pills.
  await open(page, `/plans/${planId}/flights`);
  await expect(page.getByRole("heading", { level: 1, name: "Which airport are you flying from?" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Change/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Next: the search" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Remember this as my home airport/ })).toBeChecked();
  // Pressing the button with nothing chosen says what to do, under the field.
  await page.getByRole("button", { name: "Next: the search" }).click();
  await expect(page.getByText("Choose the airport from the list.")).toBeVisible();
  // (Which airports are offered as one tap depends on where the browser says home is; the
  // field takes any airport.)
  const field = page.getByRole("combobox", { name: /airport/i });
  await field.fill("ORD");
  await page.getByRole("option", { name: /O.Hare.*\(ORD\)/ }).first().click();
  await page.getByRole("button", { name: "Next: the search" }).click();

  // The search: the airport by its name, nothing still saying "we don't know", and seats for
  // all seven she planned for, two of them not named yet (findings F20, P1).
  await expect(page.getByRole("heading", { level: 1, name: "Ready to search for 7 seats to Duluth." })).toBeVisible();
  await expect(page.getByText("O’Hare International Airport (ORD)")).toBeVisible();
  await expect(page.getByText(/We don’t know which airport/)).toHaveCount(0);
  await expect(page.getByText(/and 2 not named yet/)).toBeVisible();
  await expect(page.getByRole("link", { name: /^Kayak:/ })).toHaveAttribute("href", /\/flights\/ORD-DLH\/2026-12-19\/2026-12-24\/7adults/);
  await expect(page.getByRole("link", { name: /^This lights the star for Flights\./ })).toBeVisible();

  // An airline's own receipt: both airports of both flights, each the right way round (finding F6).
  await page.getByRole("link", { name: "Paste confirmation" }).click();
  await page.getByRole("textbox", { name: "Confirmation" }).fill(unitedReceipt);
  await page.getByRole("button", { name: "Fill in the rest" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Check what we found." })).toBeVisible();
  const leg = (number: number) => page.getByRole("region", { name: `Flight ${number}` });
  await expect(leg(1).getByRole("combobox", { name: "From" })).toHaveValue(/O.Hare.*\(ORD\)/);
  await expect(leg(1).getByRole("combobox", { name: "To" })).toHaveValue(/Duluth.*\(DLH\)/);
  await expect(leg(2).getByRole("combobox", { name: "From" })).toHaveValue(/Duluth.*\(DLH\)/);
  await expect(leg(2).getByRole("combobox", { name: "To" })).toHaveValue(/O.Hare.*\(ORD\)/);
  await expect(page.getByText(/We couldn’t find the airports/)).toHaveCount(0);
  await expect(page.getByLabel("Confirmation code")).toHaveValue("K8WZ4N");
  await expect(page.getByLabel("What did it cost?")).toHaveValue("1001.80");
  // The three travelers on the receipt are the ones ticked; the form asks who paid.
  await expect(page.getByRole("checkbox", { name: "Zoe OBrien" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Mia OBrien" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Paul Alvarez" })).not.toBeChecked();
  await expect(page.getByLabel("Who paid?")).toBeVisible();
  await page.getByRole("button", { name: "Save the booking" }).click();

  // Others still need flights: the screen opens by saying hers are saved, and names who is left (finding F22).
  await expect(page.getByRole("heading", { level: 1, name: "Your flights are saved." })).toBeVisible();
  await expect(page.getByText(/Everyone still needs flights/)).toHaveCount(0);
  await expect(page.getByText("Paul, Renee and 2 more not named yet still need flights.")).toBeVisible();

  // Her home airport was remembered.
  await page.goto("/you");
  await expect(page.getByText(/\(ORD\)/).first()).toBeVisible();

  // Money has the flights' cost.
  await page.goto(`/plans/${planId}/money`);
  await expect(page.getByText("$1,001.80").first()).toBeVisible();

  // "We don't need a car for this trip" is a real answer: it is said, it is one thing fewer,
  // and it can be brought back (finding T8).
  const withCar = await thingsLeft(page, planId);
  await open(page, `/plans/${planId}/car`);
  await page.getByRole("button", { name: "We don’t need a car for this trip" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "No car needed for this trip." })).toBeVisible();
  expect(await thingsLeft(page, planId)).toBe(withCar - 1);
  await open(page, `/plans/${planId}/car`);
  await page.getByRole("button", { name: "We need a car after all" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Ready to search for your / })).toBeVisible();
  expect(await thingsLeft(page, planId)).toBe(withCar);

  // Removing the booking takes its cost out of Money with it (finding T7).
  await open(page, `/plans/${planId}/flights`);
  await page.getByRole("link", { name: /UA 5342 ORD to DLH/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "UA 5342 ORD to DLH" })).toBeVisible();
  await page.getByRole("button", { name: "Remove it" }).click();
  const sure = page.getByRole("dialog").filter({ hasText: "Take it off the plan?" });
  await expect(sure).toContainText("its cost under Money");
  await sure.getByRole("button", { name: /Yes, remove it/ }).click();
  await expect(page).toHaveURL(new RegExp(`/plans/${planId}/flights$`));
  await page.goto(`/plans/${planId}/money`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("$1,001.80")).toHaveCount(0);
  expect(before).toBeGreaterThan(0);

  expect(trouble, trouble.join("\n")).toEqual([]);
});
