import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// Send ahead, on a phone. On a new plan with a stay recorded: send a box of gifts, see the day
// to send it by and why, copy the label, go to a carrier and come back, paste the tracking
// number (a mistyped one says so; the right one names the carrier), mark it arrived and see the
// tile on the trip. On the example plan: the box that is on its way reads correctly. And the
// two side roads: somewhere that will hold it, and her own mail while she is away.
//
// No carrier's site is ever loaded: every request to one is answered here with an empty page.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

// One development server is shared, and its live-reload channel reloads every open page whenever
// anyone's compile lands (it can loop for minutes). Nothing here tests live reload, so these pages
// take from that channel only what a page needs to start (React's own data, which is binary, and
// the two greetings) and never ask it for updates. A production build has no such channel.
async function keepOffLiveReload(context: BrowserContext): Promise<void> {
  await context.routeWebSocket(/\/_next\/(webpack-)?hmr/, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      if (typeof message === "string" && /"turbopack-subscribe"|"browser-logs"/.test(message)) return;
      server.send(message);
    });
    server.onMessage((message) => {
      if (typeof message === "string" && !/"type":"(sync|turbopack-connected)"/.test(message)) return;
      socket.send(message);
    });
  });
}
test.beforeEach(({ context }) => keepOffLiveReload(context));

const OUTSIDE = /^https:\/\/([a-z0-9-]+\.)*(ups|fedex|usps|lugless|shipgo|luggageforward|luggagefree|amazon|booking|airbnb|vrbo|hotels|expedia|google)\.com\//;
const ORLANDO = { kind: "city", name: "Orlando", region: "Florida", countryCode: "US", lat: 28.53834, lon: -81.37924, tz: "America/New_York" };

async function stubOutside(context: BrowserContext): Promise<void> {
  await context.route(OUTSIDE, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>Another site</title>" }));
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

const STREET = "2218 Heron Cove Lane";
const ADDRESS = `${STREET}, Kissimmee, FL 34746`;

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

/** The stay, recorded the way Stay records one: its confirmation pasted, read and saved. */
async function recordStay(page: Page, plan: string, start: string, end: string): Promise<void> {
  await open(page, `${plan}/stay`);
  await page.getByRole("link", { name: "Paste confirmation" }).click();
  await page.getByRole("textbox", { name: "Confirmation" }).fill(confirmation(start, end));
  await page.getByRole("button", { name: "Fill in the rest" }).click();
  await expect(page.getByLabel("Name of the place")).toHaveValue("Lakefront Family House");
  await page.getByRole("button", { name: "Save the booking" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your place to stay is booked." })).toBeVisible();
}

/** The example plan's address, read from Trips. */
async function examplePlan(page: Page): Promise<string> {
  await page.goto("/plans");
  const href = await page.getByRole("link", { name: /Hartley Family Christmas/ }).first().getAttribute("href");
  expect(href).toMatch(/^\/plans\/[^/]+$/);
  return href!;
}

/** One tap on a carrier: a new tab is asked for. Its address is returned and the tab is closed. */
async function tapCarrier(page: Page, name: string): Promise<string> {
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

/** She comes back to this tab: it lost the focus when the carrier's tab opened, and has it again. */
async function comeBack(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("focus"));
  });
}

/** Text read off the page, with its non-breaking spaces ("Dec 21" never breaks across a line) as plain ones. */
const plain = (text: string) => text.replace(/\s+/g, " ").trim();

/** Presses something until what it leads to is there (the first press can land before the page's scripts have). */
async function pressUntil(press: Locator, there: Locator): Promise<void> {
  await expect(async () => {
    if (!(await there.isVisible())) await press.click();
    await expect(there).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 40_000 });
}
const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });
/** The Send ahead tile on the trip's own screen (the cover's star carries the same name). */
const tileOf = (page: Page) => page.getByRole("region", { name: "Everything for this trip" }).getByRole("link", { name: /^Send ahead/ });
const region = (page: Page, name: string | RegExp) => page.getByRole("region", { name });
/** One of the four big choices of "Where it stands". */
const standing = (page: Page, words: string) => region(page, "Where it stands").getByRole("button", { name: new RegExp(`^${words}`) });

test("a new plan with a stay: send a box, see when and why, copy the label, add the tracking, mark it arrived", async ({ page, context }) => {
  test.setTimeout(300_000);
  const trouble = watch(page);
  await stubOutside(context);
  await answerPlaces(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signUpFreshAccount(page);
  const start = daysFromNow(40);
  const end = daysFromNow(44);
  const plan = await newGetTogether(page, start, end);
  await recordStay(page, plan, start, end);

  // --- What you're sending: nothing sent yet, so the tool opens on its first question.
  await open(page, `${plan}/send-ahead`);
  await expect(heading(page, "What are you sending?")).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 1 of 3" })).toContainText("What");
  for (const choice of ["A box of gifts", "Clothes or a suitcase", "Gear", "Groceries that keep", "My mail"]) {
    await expect(page.getByRole("link", { name: new RegExp(`^${choice}`) })).toBeVisible();
  }
  await page.getByRole("link", { name: /^A box of gifts/ }).click();

  await expect(heading(page, "What’s going in the box?")).toBeVisible();
  // What should not travel this way is said as she types, in plain words, and does not stop her.
  await page.getByLabel("What’s inside?").fill("Wrapped gifts and a power bank");
  await expect(page.getByRole("heading", { name: "Loose batteries and power banks" })).toBeVisible();
  await expect(page.getByText(/carry them on the plane in your hand luggage/)).toBeVisible();
  await expect(page.getByLabel("How many boxes?")).toHaveValue("1");
  await page.getByRole("button", { name: "Next: where and when" }).click();

  // --- Where and when: the stay's address and the day she arrives are already filled in.
  await expect(heading(page, "Where should the box be waiting?")).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 2 of 3" })).toContainText("Where");
  const here = region(page, "Here’s the plan");
  await expect(here.getByText("Lakefront Family House")).toBeVisible();
  await expect(here.getByText(new RegExp(STREET))).toBeVisible();
  await expect(here.getByText("Where you’re staying")).toBeVisible();
  await expect(here.getByText(written(start))).toBeVisible();
  await expect(here.getByText("Your stay’s check-in day")).toBeVisible();
  await expect(here.getByText("UPS Ground")).toBeVisible();

  // The day to send it by, with its reason, the "cutting it close" day, and the day it lands.
  const when = region(page, "When to send it");
  await expect(when.getByText("Send it by this day")).toBeVisible();
  await expect(when.getByText(/^UPS Ground, \d business days?( plus \d for peak season)?\.$/)).toBeVisible();
  await expect(when.getByText("Cutting it close", { exact: true })).toBeVisible();
  // (A rental with a weekend check-in cannot have it waiting: then it says so in the row itself.)
  await expect(when.getByText(/^It arrives( \d+ days? after you)?$/)).toBeVisible();
  const sendBy = plain(await when.locator("b").first().innerText());
  expect(sendBy).toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);
  // How it was worked out is there for whoever wants it.
  await when.getByText("How we worked this out", { exact: true }).click();
  await expect(when.getByText(`You check in on ${written(start)}.`)).toBeVisible();
  await expect(when.getByText(/^Counting back \d+ business days from /)).toBeVisible();

  // "Ask your host first": the note is written for her, to copy or to open as an email.
  const ask = region(page, "Ask your host first");
  await expect(ask.getByText(/Only send it to a rental if the host says yes in writing/)).toBeVisible();
  await expect(ask.getByRole("blockquote", { name: "A note to your host" })).toContainText("Would it be all right if I sent a box ahead");
  await ask.getByRole("button", { name: "Copy the note" }).click();
  await expect(ask.getByRole("status")).toHaveText("A note to your host copied, ready to paste.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("checking in");
  await ask.getByRole("button", { name: "They said yes" }).click();
  await expect(region(page, "Your host said yes").getByText("Yes, send it")).toBeVisible();

  // The trip says the same day.
  await page.goto(plan);
  await expect(tileOf(page)).toContainText(`Send by ${sendBy}`);

  // --- The thing's own screen, then the label.
  await open(page, `${plan}/send-ahead`);
  await expect(heading(page, `Send the box by ${sendBy}.`)).toBeVisible();
  await expect(standing(page, "Planned")).toHaveAttribute("aria-pressed", "true");
  await expect(region(page, "Before you pack").getByRole("heading", { name: "Loose batteries and power banks" })).toBeVisible();
  await page.getByRole("link", { name: "Get the label" }).click();

  await expect(heading(page, "Here’s what to write on the box.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Step 3 of 3" })).toContainText("Label");
  const label = region(page, "The label");
  await expect(label.getByRole("blockquote", { name: "The label" })).toContainText("Lydia Hartley");
  await expect(label.getByRole("blockquote", { name: "The label" })).toContainText(STREET);
  await label.getByRole("button", { name: "Copy the label" }).click();
  await expect(label.getByRole("status")).toHaveText("The label copied, ready to paste.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(["Lydia Hartley", STREET, "Kissimmee, FL 34746"].join("\n"));

  // Who to send it with: a carrier opens in a new tab, and one question waits when she is back.
  const carriers = region(page, "Who to send it with");
  await expect(carriers.getByRole("link", { name: /^FedEx:/ })).toBeVisible();
  expect(await tapCarrier(page, "UPS")).toMatch(/^https:\/\/www\.ups\.com\//);
  await comeBack(page);
  const question = page.getByRole("dialog").filter({ hasText: "Did you book it?" });
  await expect(question).toBeVisible();
  await expect(question).toContainText("Welcome back from UPS");
  await question.getByRole("button", { name: /^Yes, I booked it/ }).click();

  // --- The tracking number: a mistyped one says so, the right one names the carrier.
  await expect(heading(page, "Paste the tracking number.")).toBeVisible();
  const number = page.getByRole("textbox", { name: "Tracking number" });
  await number.fill("1Z999AA10123456785");
  await page.getByRole("button", { name: "Save the tracking number" }).click();
  await expect(page.getByText("This looks like a UPS number, but one character seems off. Check it against your receipt.").first()).toBeVisible();
  await expect(number).toHaveValue("1Z999AA10123456785");
  await number.fill("1Z999AA10123456784");
  await expect(page.getByText("That’s a UPS number.")).toBeVisible();
  await page.getByRole("button", { name: "Save the tracking number" }).click();

  // On its way: the carrier is named, there is a link to follow it, and where it stands has changed.
  await expect(heading(page, "The box is on its way.")).toBeVisible();
  await expect(region(page, "Follow it").getByRole("link", { name: "Track on UPS" })).toHaveAttribute("href", "https://www.ups.com/track?loc=en_US&tracknum=1Z999AA10123456784");
  await expect(standing(page, "On its way")).toHaveAttribute("aria-pressed", "true");
  await expect(standing(page, "Planned")).toHaveAttribute("aria-pressed", "false");
  await expect(region(page, /^Box of gifts to Lakefront Family House/).getByText("UPS", { exact: true })).toBeVisible();

  // Where it stands changes at one tap, either way.
  await standing(page, "A problem").click();
  await expect(heading(page, "Check on the box.")).toBeVisible();
  await expect(standing(page, "A problem")).toHaveAttribute("aria-pressed", "true");
  await standing(page, "On its way").click();
  await expect(heading(page, "The box is on its way.")).toBeVisible();

  // --- "It arrived" settles it.
  await page.getByRole("button", { name: "It arrived", exact: true }).click();
  await expect(heading(page, "The box is waiting for you.")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Your box has arrived." })).toBeVisible();
  await expect(standing(page, "Waiting for you")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "It arrived", exact: true })).toHaveCount(0);

  // The tile on the trip says so, with a tick's words.
  await page.goto(plan);
  await expect(tileOf(page)).toContainText("1 box arrived");

  expect(trouble).toEqual([]);
});

test("the example plan: the box that is on its way reads correctly", async ({ page, context, baseURL }) => {
  test.setTimeout(120_000);
  const trouble = watch(page);
  await stubOutside(context);
  await signUpFreshAccount(page);
  const plan = await examplePlan(page);

  // The trip's tile and the tool say the same thing. A box on its way is settled, so the tile
  // says only that; the day it lands is the tool's to say.
  await page.goto(plan);
  await expect(tileOf(page)).toContainText("1 box on its way");

  await open(page, `${plan}/send-ahead`);
  await expect(heading(page, "The box is on its way.")).toBeVisible();
  // A box on its way is settled, so it is no longer one of the trip's things left: the screen
  // says it in its own words, and the day it lands is in "When it lands".
  await expect(page.getByText("It should arrive", { exact: true })).toBeVisible();
  // A thing that is settled in the flow has no step line.
  await expect(page.getByRole("list", { name: /^Step/ })).toHaveCount(0);

  const follow = region(page, "Follow it");
  await expect(follow.getByRole("link", { name: "Track on UPS" })).toHaveAttribute("href", /tracknum=1Z999AA10123456784$/);
  await expect(follow.getByRole("button", { name: "Copy tracking number: 1Z999AA10123456784" })).toBeVisible();
  const landing = region(page, "When it lands");
  await expect(landing.getByText("It should arrive")).toBeVisible();
  await expect(landing.getByText("At Lakeside house")).toBeVisible();
  await expect(landing.locator("b").first()).toHaveText(/^[A-Z][a-z]{2}\s\d{1,2}$/);
  const lands = plain(await landing.locator("b").first().innerText());

  // Past its day and still on its way, it is never "due" or "overdue": the same words the trip
  // and Heads up use (decision 4). Looked at 26 days from now, then back to today.
  const later = new Date(Date.now() + 26 * 86_400_000);
  await context.addCookies([{ name: "etoile_now", value: encodeURIComponent(later.toISOString()), url: baseURL ?? "http://localhost:3000" }]);
  await open(page, `${plan}/send-ahead`);
  await expect(region(page, "When it lands").getByText("It should have arrived", { exact: true })).toBeVisible();
  await expect(page.getByText(/\b(was due|overdue)\b/i)).toHaveCount(0);
  await context.clearCookies({ name: "etoile_now" });
  await open(page, `${plan}/send-ahead`);
  await expect(page.getByText("It should arrive", { exact: true })).toBeVisible();

  await expect(standing(page, "On its way")).toHaveAttribute("aria-pressed", "true");
  for (const other of ["Planned", "Waiting for you", "A problem"]) await expect(standing(page, other)).toHaveAttribute("aria-pressed", "false");

  // Each thing it knows, with Change.
  const facts = region(page, "Gift box to the lake house");
  await expect(facts.getByText("Wrapped gifts, Christmas stockings")).toBeVisible();
  await expect(facts.getByText("Lakeside house")).toBeVisible();
  await expect(facts.getByText(/418 Lakeshore Loop/).first()).toBeVisible();
  await expect(facts.getByText("UPS", { exact: true })).toBeVisible();
  await expect(facts.getByRole("link", { name: "Change what" })).toHaveAttribute("href", /step=what&edit=1$/);
  await expect(facts.getByRole("link", { name: "Change the label" })).toHaveAttribute("href", /step=label&edit=1$/);
  await expect(page.getByRole("button", { name: "It arrived", exact: true })).toBeVisible();

  // The way home is planned at one tap, with its own days.
  await pressUntil(page.getByRole("button", { name: "Plan the way home" }), heading(page, /^Send the box by [A-Z][a-z]{2}\s\d{1,2}\.$/));
  const days = region(page, "When to hand it over");
  await expect(days.getByText(/^Hand it over (by )?this day$/)).toBeVisible();
  await expect(days.getByText("Back home by")).toBeVisible();
  await expect(days.getByText(/^You leave on /)).toBeVisible();
  // The day to hand it over is counted back from the day she leaves: it is never a day after
  // she has gone home (F14). The example's stay ends 31 days from the day the account was made.
  const handOver = plain(await days.locator("b").first().innerText());
  const whileThere = Array.from({ length: 8 }, (_, back) => written(daysFromNow(31 - back)).replace(/^[A-Z][a-z]{2} /, ""));
  const afterLeaving = Array.from({ length: 8 }, (_, on) => written(daysFromNow(32 + on)).replace(/^[A-Z][a-z]{2} /, ""));
  expect(whileThere).toContain(handOver);
  expect(afterLeaving).not.toContain(handOver);
  // What comes home in it is hers to say: the way out's "Wrapped gifts" is not copied onto it.
  await expect(region(page, "Box of gifts home").getByText("You didn’t say what’s inside")).toBeVisible();

  // With two things, the tool opens on the list: each one, where it is, when it lands, with Change.
  await open(page, `${plan}/send-ahead`);
  const list = region(page, /^What you’re sending/);
  await expect(list.getByText("Gift box to the lake house")).toBeVisible();
  await expect(list.getByText("Box of gifts home")).toBeVisible();
  await expect(list.getByText(`1 box on its way, arrives ${lands}. Going to Lakeside house`)).toBeVisible();
  await expect(list.getByText("On its way", { exact: true })).toBeVisible();
  await expect(list.getByText("Planned", { exact: true })).toBeVisible();
  await expect(list.getByRole("link", { name: "Change gift box to the lake house" })).toHaveAttribute("href", /\/send-ahead\?box=[a-z0-9]+$/);

  expect(trouble).toEqual([]);
});

test("somewhere that will hold it, and her own mail while she is away", async ({ page, context }) => {
  test.setTimeout(180_000);
  const trouble = watch(page);
  await stubOutside(context);
  await signUpFreshAccount(page);
  const plan = await examplePlan(page);

  // --- A suitcase, sent to a carrier's counter instead of the house.
  await open(page, `${plan}/send-ahead?step=what`);
  await pressUntil(page.getByRole("link", { name: /^Clothes or a suitcase/ }), heading(page, "What’s going in the bag?"));
  await page.getByRole("button", { name: "One more bag" }).click();
  await page.getByRole("button", { name: "Next: where and when" }).click();
  await expect(heading(page, "Where should the 2 bags be waiting?")).toBeVisible();
  await page.getByRole("link", { name: "Change waiting at" }).click();

  await expect(heading(page, "Where should the 2 bags wait?")).toBeVisible();
  const hold = region(page, "Somewhere that will hold it");
  for (const place of ["A UPS counter", "A FedEx counter", "The post office", "An Amazon Locker"]) await expect(hold.getByRole("button", { name: new RegExp(`^${place}`) })).toBeVisible();
  await expect(region(page, "Where you’re staying").getByRole("button", { name: /^Lakeside house/ })).toHaveAttribute("aria-pressed", "true");
  await hold.getByRole("button", { name: /^A UPS counter/ }).click();

  await expect(heading(page, "Where should the 2 bags be waiting?")).toBeVisible();
  const here = region(page, "Here’s the plan");
  await expect(here.getByText("UPS Access Point", { exact: true })).toBeVisible();
  await expect(here.getByText("Held for 7 days, then sent back")).toBeVisible();
  await expect(here.getByText("UPS Ground")).toBeVisible();
  // Nobody to ask at a counter: the note is gone, and the screen asks which counter instead.
  await expect(region(page, /^Ask /)).toHaveCount(0);
  await page.getByRole("link", { name: "Add its name and address" }).click();
  await expect(heading(page, "Which UPS Access Point?")).toBeVisible();
  // A mistake is a sentence under its field, and nothing typed is lost.
  await page.getByLabel("Its name").fill("The UPS Store, Windermere");
  await page.getByRole("button", { name: "Save this place" }).click();
  await expect(page.getByText("Add the address, with the city, state and ZIP code.").first()).toBeVisible();
  await expect(page.getByLabel("Its name")).toHaveValue("The UPS Store, Windermere");
  await page.getByLabel("Address").fill("6735 Conroy Road\nOrlando, FL 32835");
  await page.getByRole("button", { name: "Save this place" }).click();
  await expect(region(page, "Here’s the plan").getByText("The UPS Store, Windermere")).toBeVisible();
  await page.getByRole("link", { name: "Next: get the label" }).click();
  await expect(region(page, "The label").getByRole("blockquote", { name: "The label" })).toContainText("HOLD FOR PICKUP");
  await expect(region(page, "The label").getByRole("blockquote", { name: "The label" })).toContainText("6735 Conroy Road");
  // Only the carrier that delivers there is offered.
  const carriers = region(page, "Who to send it with");
  await expect(carriers.getByRole("link", { name: /^UPS:/ })).toBeVisible();
  await expect(carriers.getByRole("link", { name: /^FedEx:/ })).toHaveCount(0);

  // --- Another address: an empty form says what it lacks, field by field, and never that the thing is gone (F39).
  await open(page, `${plan}/send-ahead`);
  await page.getByRole("link", { name: /^Change 2 suitcases/i }).click();
  await page.getByRole("link", { name: "Change going to" }).click();
  await page.getByRole("link", { name: "Change waiting at" }).click();
  await page.getByRole("link", { name: /^Somewhere else/ }).click();
  await expect(heading(page, "Where is it going?")).toBeVisible();
  await page.getByRole("button", { name: "Save this place" }).click();
  await expect(page.getByText("Choose what kind of place it is.").first()).toBeVisible();
  await expect(page.getByText("Add the name of the place, like Hotel Aurora or Grandma’s house.").first()).toBeVisible();
  await expect(page.getByText("Add the address, with the city, state and ZIP code.").first()).toBeVisible();
  await expect(page.getByText(/no longer on this trip/)).toHaveCount(0);

  // --- Her own mail: the trip's days are filled in, with the official page to open.
  await open(page, `${plan}/send-ahead?step=mail`);
  await expect(heading(page, "Your mail while you’re away.")).toBeVisible();
  await expect(page.getByText(/^USPS can hold your mail [A-Z][a-z]{2}\s\d{1,2}–/)).toBeVisible();
  const fits = region(page, "What fits this trip");
  await expect(fits.getByRole("heading", { name: "Hold your mail" })).toBeVisible();
  await expect(fits.getByRole("link", { name: "Ask USPS to hold your mail" })).toHaveAttribute("href", "https://www.usps.com/manage/hold-mail.htm");
  // The plan already carries "Hold the mail" on its to-do list: that IS the reminder, and no
  // second to-do about the same thing is offered (F37).
  await expect(fits.getByText(/^On your to-do list for /)).toBeVisible();
  await expect(fits.getByRole("button", { name: /^Remind me / })).toHaveCount(0);
  await fits.getByText("Other things the post office can do", { exact: true }).click();
  await expect(fits.getByRole("link", { name: "See Premium Forwarding on USPS" })).toHaveAttribute("href", "https://www.usps.com/manage/forward-premium.htm");
  await expect(fits.getByRole("link", { name: "Sign up for Informed Delivery on USPS" })).toBeVisible();

  expect(trouble).toEqual([]);
});
