import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// Rides, on a phone, on the example plan: who lands when (read from the flights), a ride chosen
// for each landing ("Book them a car" through the shared booking flow, "We'll pick them up"
// with its driver and door), each person's own line copied, "They've got it" for the way back,
// and the trip's tile saying something new at the end.
//
// No seller's site is ever loaded: every request to one is answered here with an empty page,
// and the spec only looks at the address the new tab was asked for.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const SELLERS = /^https:\/\/([a-z0-9-]+\.)*(uber|lyft)\.com\//;

async function stubSellers(context: BrowserContext): Promise<void> {
  await context.route(SELLERS, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>A seller</title>" }));
}

/** Fails the test on a page error, a console error or a hydration warning. */
function watch(page: Page): string[] {
  const seen: string[] = [];
  page.on("pageerror", (error) => seen.push(`page error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") seen.push(message.text().slice(0, 300));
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

/** What the trip's Rides tile says. */
async function ridesTile(page: Page, planId: string): Promise<string> {
  await page.goto(`/plans/${planId}`);
  // Among the tiles: the cover's picture has a star called Rides too.
  const tile = page.getByRole("region", { name: "Everything for this trip" }).getByRole("link", { name: /^Rides/ });
  await expect(tile).toBeVisible();
  return (await tile.innerText()).replace(/\s+/g, " ").trim();
}

/** Waits until a tool's screen is alive: a tap before that would be a tap on plain HTML. */
async function alive(page: Page): Promise<void> {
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

// A time on screen keeps its "PM" on the same line with a non-breaking space, so a pattern for
// text on screen says \s there.

/** She comes back to this tab: it lost the focus when the seller's tab opened, and has it again. */
async function comeBack(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("focus"));
  });
}

const title = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });

test("who lands when, a car booked for one landing, a pickup for the other, each person's line, and the way back", async ({ page, context }) => {
  test.setTimeout(240_000);
  const trouble = watch(page);
  await stubSellers(context);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  // A browser with no share sheet of its own: "Send to …" copies the line, and says so.
  await page.addInitScript(() => Object.defineProperty(navigator, "share", { value: undefined, configurable: true }));
  await signUpFreshAccount(page);
  const planId = await examplePlan(page);
  const tileBefore = await ridesTile(page, planId);
  expect(tileBefore).toContain("Airport pickup planned");

  // --- Who lands when: the arrivals, earliest first, read from the flights. ---
  await page.goto(`/plans/${planId}/rides`);
  await alive(page);
  await expect(title(page, /^Nine people land at Orlando airport on (Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} \d{1,2}\.$/)).toBeVisible();
  await expect(page.getByText("Here’s who needs a ride.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 1 of 3" })).toBeVisible();
  const board = page.getByRole("region", { name: "Who lands when" });
  const landings = board.getByRole("link");
  await expect(landings).toHaveCount(2);
  await expect(landings.nth(0)).toContainText("You, Rob, Theo, June and Wes");
  await expect(landings.nth(0)).toContainText("DL 1482 from Minneapolis");
  await expect(landings.nth(0)).toContainText("4:00 PM");
  await expect(landings.nth(1)).toContainText("Dana, Chris, Ruth and Walt");
  await expect(landings.nth(1)).toContainText("UA 2041 from Portland, then AS 1054 from Seattle at 6:50 PM");
  await expect(landings.nth(1)).toContainText("Pickup planned, nobody is driving yet");

  // --- Choose rides: one question, three big choices. Landings close together are offered as one. ---
  await page.getByRole("link", { name: "Choose their ride" }).click();
  await expect(title(page, "How will Dana, Chris, Ruth and Walt get from Orlando airport?")).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 2 of 3" })).toBeVisible();
  await expect(page.getByText(/They land 30 minutes apart, so one trip can meet both\./)).toBeVisible();
  await expect(page.getByRole("link", { name: /We’ll pick them up/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /They’ve got it/ })).toBeVisible();

  // "Book them a car", for Dana and Chris only: the shared booking flow opens on the search.
  await page.getByRole("link", { name: "Only Dana and Chris" }).click();
  await expect(title(page, "How will Dana and Chris get from Orlando airport?")).toBeVisible();
  await page.getByRole("button", { name: /Book them a car/ }).click();
  await expect(title(page, "Ready to book a car for Dana and Chris.")).toBeVisible();
  await alive(page);
  await expect(page.getByText("30 minutes after they land")).toBeVisible();
  // What no link can carry is said plainly, with the value to copy.
  await expect(page.getByText("Uber can’t take a time from a link. Choose Reserve in the app and enter the pick-up time.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Copy pick-up time: .+ 6:50 PM$/ })).toBeVisible();

  // One tap: a new tab is asked for, with the pick-up and the drop-off in its address.
  const uber = new URL(await tapSeller(page, "Uber"));
  expect(uber.origin + uber.pathname).toBe("https://m.uber.com/ul/");
  expect(uber.searchParams.get("action")).toBe("setPickup");
  expect(uber.searchParams.get("pickup[latitude]")).toBe("28.4322");
  expect(uber.searchParams.get("pickup[nickname]")).toBe("Orlando International Airport");
  expect(uber.searchParams.get("dropoff[latitude]")).toBe("28.4955");
  expect(uber.searchParams.get("dropoff[nickname]")).toBe("Lakeside house");
  const lyft = new URL((await page.getByRole("link", { name: /^Lyft:/ }).getAttribute("href"))!);
  expect(lyft.origin + lyft.pathname).toBe("https://lyft.com/ride");
  expect(lyft.searchParams.get("pickup[latitude]")).toBe("28.4322");
  expect(lyft.searchParams.get("destination[latitude]")).toBe("28.4955");

  // Back in this tab: "Did you book it?", then the booking is saved.
  await comeBack(page);
  const question = page.getByRole("dialog").filter({ hasText: "Did you book it?" });
  await expect(question.getByText("Welcome back from Uber")).toBeVisible();
  await question.getByRole("button", { name: /Yes, I booked it/ }).click();
  await expect(title(page, "Paste your confirmation.")).toBeVisible();
  await page.getByRole("button", { name: "Type it in instead" }).click();
  await expect(title(page, "Tell us what you booked.")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Uber" })).toBeChecked();
  await expect(page.getByLabel("Pick-up time")).toHaveValue("18:50");
  await page.getByRole("button", { name: "Save the booking" }).click();

  // The list again: one landing settled, one still to choose.
  await expect(title(page, /^Nine people land at Orlando airport/)).toBeVisible();
  await expect(landings).toHaveCount(3);
  await expect(landings.nth(1)).toContainText("Dana and Chris");
  await expect(landings.nth(1)).toContainText("Uber booked for 6:50 PM");
  await expect(landings.nth(2)).toContainText("Ruth and Walt");

  // "We'll pick them up", for Ruth and Walt: who drives, which door, when.
  await page.getByRole("link", { name: "Choose their ride" }).click();
  await expect(title(page, "How will Ruth and Walt get from Orlando airport?")).toBeVisible();
  await page.getByRole("link", { name: /We’ll pick them up/ }).click();
  await expect(title(page, "Who’s picking Ruth and Walt up?")).toBeVisible();
  await expect(page.getByRole("radio", { name: /Rob Hartley/ })).toBeChecked();
  await expect(page.getByLabel("Be there at")).toHaveValue("19:15");
  await expect(page.getByText(/To be there at 7:15\sPM, leave by 6:25\sPM\./)).toBeVisible();
  // A mistake is a sentence under its field, and what was typed is kept.
  await page.getByLabel("Which door?").fill("Door 4");
  await page.getByLabel("Be there at").fill("17:00");
  await page.getByRole("button", { name: "Save the pickup" }).click();
  await expect(page.getByText("That’s before they land. Choose a later time.").first()).toBeVisible();
  await expect(page.getByLabel("Which door?")).toHaveValue("Door 4");
  await page.getByLabel("Be there at").fill("19:15");
  await page.getByRole("button", { name: "Save the pickup" }).click();

  // --- Tell everyone: each person's own line, ready to send. ---
  await expect(title(page, "Tell everyone how they’re getting there.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 3 of 3" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Everyone has a ride." })).toBeVisible();
  await expect(page.getByText(/^Dana: An Uber is booked to bring you from Orlando airport to Lakeside house, at 6:50\sPM on /)).toBeVisible();
  await expect(page.getByText(/^Rob: You’re picking up Ruth and Walt at door 4, Orlando airport, about 7:15\sPM on .+ Leave by 6:25\sPM\.$/)).toBeVisible();
  const ruthsLine = page.getByText(/^Ruth: Rob picks you up at door 4, Orlando airport, about 7:15\sPM on /);
  await expect(ruthsLine).toBeVisible();
  // Copy someone's line.
  await page.getByRole("button", { name: "Send to Ruth" }).click();
  await expect(page.getByRole("button", { name: /Copied/ })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Ruth: Rob picks you up at door 4, Orlando airport, about 7:15 PM on (Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} \d{1,2}\.$/);
  await page.getByRole("link", { name: "Done" }).click();

  // --- Settled: every ride in words, each with Change. The pickup is a stop on that day. ---
  await expect(title(page, "Everyone has a ride.")).toBeVisible();
  await expect(page.getByRole("list", { name: /^Step / })).toHaveCount(0);
  const there = page.getByRole("region", { name: "Getting there" });
  await expect(there.getByText("Rob is picking them up at 7:15 PM.")).toBeVisible();
  await expect(there.getByText(/Door 4, Orlando airport \(MCO\)\. Landing 6:50\sPM\. Rob leaves by 6:25\sPM\./)).toBeVisible();
  await expect(there.getByText("Uber booked for 6:50 PM.")).toBeVisible();
  await expect(there.getByRole("link", { name: /^Change / })).toHaveCount(3);

  // The way back, on the same screen: a leave-by time from each flight. "They've got it" for one.
  const back = page.getByRole("region", { name: "The way back" });
  await expect(back.getByText(/AS 1055 leaves Orlando airport \(MCO\) at 8:15\sAM\. Leave by \d{1,2}:\d{2}\sAM\./)).toBeVisible();
  await back.getByRole("link", { name: "Change ruth and walt" }).click();
  await expect(title(page, "How will Ruth and Walt get to Orlando airport?")).toBeVisible();
  await page.getByRole("button", { name: /They’ve got it/ }).click();
  await expect(title(page, "Everyone has a ride.")).toBeVisible();
  await expect(back.getByText("They’ve got it.")).toBeVisible();

  // The ride's own screen shows the stop: the time both ways, the day and the place.
  await there.getByRole("link", { name: "Change dana and chris" }).click();
  await page.getByRole("button", { name: /Book them a car/ }).click();
  await expect(title(page, "Uber from the airport for Dana and Chris")).toBeVisible();
  await expect(page.getByText("Booked with Uber")).toBeVisible();

  // The trip's tile says something new.
  const tileAfter = await ridesTile(page, planId);
  expect(tileAfter).not.toBe(tileBefore);
  expect(tileAfter).toMatch(/2 rides set/);

  expect(trouble).toEqual([]);
});

test("a ride for another moment: where, when, who drives", async ({ page }) => {
  test.setTimeout(120_000);
  const trouble = watch(page);
  await signUpFreshAccount(page);
  const planId = await examplePlan(page);

  await page.goto(`/plans/${planId}/rides?ride=new`);
  await alive(page);
  await expect(title(page, "Where are you going, and when?")).toBeVisible();
  // Nothing typed: the sentence is under the field.
  await page.getByRole("button", { name: "Add this ride" }).click();
  await expect(page.getByText("Say where you’re going.").first()).toBeVisible();
  await page.getByLabel("Where to?").fill("Dockside Pizza, Windermere");
  await page.getByLabel("What’s it for?").fill("Dinner out");
  await page.getByRole("button", { name: "Add this ride" }).click();

  // The same choices: one of us drives.
  await expect(title(page, "How will everyone get there?")).toBeVisible();
  await page.getByRole("link", { name: /One of us will drive/ }).click();
  await expect(title(page, "Who’s driving?")).toBeVisible();
  // The radio itself is not drawn; its card is what a finger meets.
  await page.locator("label").filter({ hasText: "Rob Hartley" }).click();
  await expect(page.getByRole("radio", { name: /Rob Hartley/ })).toBeChecked();
  await page.getByRole("button", { name: "Save the ride" }).click();

  // Back on the list, in words, with Change.
  const other = page.getByRole("region", { name: "Other rides" });
  await expect(other.getByText("Dinner out")).toBeVisible();
  await expect(other.getByText("Rob is driving at 6:00 PM.")).toBeVisible();
  await expect(other.getByRole("link", { name: "Change dinner out" })).toBeVisible();

  expect(trouble).toEqual([]);
});
