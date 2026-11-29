import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// The page a plan shares, as the two kinds of people meet it on a phone. The planner puts it
// up, looks it over and shares it; a visitor with only the address sees the invitation and
// nothing private; a household with its own link says it is coming, tells the plan how it is
// getting there and takes something from the bring list; a passcode puts a gate in front of
// the page; a page that is taken down is simply not there.

const PHONE = { width: 390, height: 844 };
test.use({ viewport: PHONE, timezoneId: "America/Chicago", locale: "en-US", permissions: ["clipboard-read", "clipboard-write"] });

/** Things from the example plan that must never be in a shared page's HTML. */
const PRIVATE = [
  "HA-4417K29", // the stay's confirmation code
  "KXLPQD", // a flight's
  "GH7K2M",
  "DP-20417",
  "3,840", // what the house cost
  "384000",
  "4417, then the star key", // the door code
  "heron-dock-22", // the Wi-Fi password
  "407-555-0118", // the property's phone
  "206-555-0113", // a guest's phone
  "dana.hartley@example.com", // a guest's email
  "Offered to do the evening airport run", // a private note about a person
  "Dana said yes in the family chat", // a private note about a household
];

/** Everything a page complains about: console errors (hydration mismatches among them) and uncaught errors. */
function watchConsole(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (message) => {
    const text = message.text();
    // A page that is not there answers 404, and the browser says so in the console: that is the point.
    if (/Failed to load resource.*404/.test(text)) return;
    if (message.type() === "error" || /hydrat/i.test(text)) seen.push(`${message.type()}: ${text.slice(0, 300)}`);
  });
  page.on("pageerror", (error) => seen.push(`uncaught: ${error.message.slice(0, 300)}`));
  return seen;
}

const title = (page: Page) => page.getByRole("heading", { level: 1 });

/** The address of the example plan a fresh account starts with ("/plans/<id>"). */
async function examplePlan(page: Page): Promise<string> {
  await page.goto("/plans");
  const link = page.getByRole("main").getByRole("link", { name: /Hartley Family Christmas/ }).first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  if (!href) throw new Error("The example plan has no address");
  return href;
}

/** A browser of someone who is not signed in, the size of a phone. */
async function visitorIn(browser: Browser): Promise<{ context: BrowserContext; visitor: Page; complaints: string[] }> {
  const context = await browser.newContext({ viewport: PHONE, timezoneId: "America/New_York", locale: "en-US" });
  const visitor = await context.newPage();
  return { context, visitor, complaints: watchConsole(visitor) };
}

/** On the Share step: the page's own address as a path ("/hartley-christmas-ab12cd"). */
async function pagePath(page: Page): Promise<string> {
  const href = await page.getByRole("link", { name: "Open the page" }).getAttribute("href");
  if (!href || !/^\/[a-z0-9-]+$/.test(href)) throw new Error(`No address on the Share step: ${href}`);
  return href;
}

/** On the Share step: presses "Send link" for a household and gives back the link that was copied. */
async function householdLink(page: Page, household: RegExp): Promise<string> {
  const row = page.getByRole("listitem").filter({ hasText: household });
  await row.getByRole("button", { name: /Send link/ }).click();
  await expect(row.getByText("Copied", { exact: true })).toBeVisible();
  const link = (await page.evaluate(() => navigator.clipboard.readText())).trim();
  expect(link).toMatch(/^http:\/\/localhost:\d+\/[a-z0-9-]+\/g\/[A-Za-z0-9_-]{43}$/);
  return link;
}

async function expectNothingPrivate(visitor: Page, where: string) {
  const html = await visitor.content();
  for (const secret of PRIVATE) expect(html, `${where} must not contain "${secret}"`).not.toContain(secret);
}

test("the page goes up; a visitor sees it and nothing private; a household replies, says how it arrives and takes something to bring", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  const plan = await examplePlan(page);

  // A household with nothing on record yet, so there is an arrival for it to tell.
  await page.goto(`${plan}/people/add`);
  await page.getByRole("textbox", { name: "Names" }).fill("Tom Rivers");
  await page.getByRole("button", { name: /Add .* to the list/ }).click();
  await expect(page.getByRole("status").filter({ hasText: /Tom .* on the list/ })).toBeVisible();

  // Step 1: what should the family see?
  await page.goto(`${plan}/page`);
  await expect(title(page)).toHaveText("What should the family see?");
  await expect(page.getByRole("switch", { name: /^The plan/ })).toBeChecked();
  await expect(page.getByRole("switch", { name: /^Who lands when/ })).not.toBeChecked();

  // Step 2: the real page, as a guest sees it and as anyone with the address does.
  await page.getByRole("link", { name: "Look it over" }).click();
  await page.waitForURL(`**${plan}/page/look`);
  await expect(title(page)).toHaveText("Here’s the page.");
  await expect(page.getByRole("img", { name: "The page as a guest sees it" })).toBeVisible();
  await page.getByRole("region", { name: "Whose eyes" }).getByText("Anyone with the address", { exact: true }).click();
  await expect(page.getByRole("img", { name: "The page as anyone with the address sees it" })).toBeVisible();

  // Step 3. The example's page is already up: take it down, then put it up.
  await page.goto(`${plan}/page/share`);
  await expect(title(page)).toHaveText("The page is up.");
  const path = await pagePath(page);
  await page.getByRole("button", { name: "Take it down" }).click();
  const sheet = page.getByRole("dialog", { name: "Take the page down?" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: /^Take it down/ }).click();
  await expect(title(page)).toHaveText("The page is down.");
  await page.getByRole("button", { name: "Put the page up" }).click();
  await expect(title(page)).toHaveText("The page is up.");
  await expect(page.getByRole("img", { name: /^QR code for etoile\.app\// })).toBeVisible();

  // A visitor with only the address: the invitation, the count, and nobody's name.
  const { context, visitor, complaints: visitorComplaints } = await visitorIn(browser);
  const response = await visitor.goto(path);
  expect(response?.status()).toBe(200);
  await expect(title(visitor)).toHaveText("Hartley Family Christmas");
  await expect(visitor.getByText("7 of 10 are coming so far.")).toBeVisible();
  await expect(visitor.getByRole("heading", { name: "Which one are you?" })).toBeVisible();
  await expect(visitor.getByRole("heading", { name: "The plan" })).toBeVisible();
  await expect(visitor.getByText("Christmas Eve dinner", { exact: true })).toBeVisible();
  // Who's coming and where everyone is staying are for guests.
  await expect(visitor.getByRole("heading", { name: "Who’s coming" })).toHaveCount(0);
  await expect(visitor.getByRole("heading", { name: "Where we’re staying" })).toHaveCount(0);
  await expectNothingPrivate(visitor, "the page for anyone");
  const anyone = await visitor.content();
  for (const name of ["Walt", "Dana", "Theo", "Okafor", "612-555-0142"]) expect(anyone, `the page for anyone must not name ${name}`).not.toContain(name);
  // Never for search engines.
  await expect(visitor.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);

  // A household opens its own link: greeted by name, their star says "You".
  const danaAndChris = await householdLink(page, /Dana and Chris/);
  await visitor.goto(danaAndChris);
  await expect(visitor.getByText("Chris and Dana, you’re invited")).toBeVisible();
  await expect(visitor.getByText("You", { exact: true }).first()).toBeVisible();
  await expect(visitor.getByRole("heading", { name: "Who’s coming" })).toBeVisible();
  await expect(visitor.getByRole("heading", { name: "Where we’re staying" })).toBeVisible();
  await expectNothingPrivate(visitor, "a guest's page");

  // "We're coming": the two lines change, the count changes, and the button holds the answer.
  await visitor.getByRole("button", { name: "We’re coming" }).click();
  await expect(visitor.getByText("You’re coming, Chris and Dana.")).toBeVisible();
  await expect(visitor.getByText("That makes nine of ten.")).toBeVisible();
  await expect(visitor.getByRole("button", { name: "You’re coming", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(visitor.getByText("9 of 10", { exact: true })).toBeVisible();

  // Back in the planner's app, Who's coming says the same.
  await page.goto(`${plan}/people`);
  await expect(title(page)).toHaveText("9 of 10 are coming.");

  // A household with no travel on record: reply, then say how they are getting there.
  await page.goto(`${plan}/page/share`);
  const tom = await householdLink(page, /Rivers/);
  await visitor.goto(tom);
  await expect(visitor.getByText("Tom, you’re invited")).toBeVisible();
  await visitor.getByRole("button", { name: "I’m coming" }).click();
  await expect(visitor.getByText("You’re coming, Tom.")).toBeVisible();
  await expect(visitor.getByText("That’s everyone: all ten.")).toBeVisible();
  await visitor.getByRole("link", { name: "Add it" }).first().click();
  await visitor.waitForURL("**/arriving");
  await expect(title(visitor)).toHaveText("How are you getting there?");
  await visitor.getByText("Driving", { exact: true }).click();
  await expect(visitor.getByRole("radio", { name: /^Driving/ })).toBeChecked();
  await visitor.getByLabel(/About what time/).fill("16:00");
  await visitor.getByLabel(/Where from/).fill("Atlanta");
  await visitor.getByRole("button", { name: "Tell Lydia" }).click();
  await visitor.waitForURL(tom);
  const getting = visitor.getByRole("region", { name: /^Your part/ });
  await expect(getting.getByText("Driving from Atlanta")).toBeVisible();
  await expect(getting.getByText(/4:00\sPM/)).toBeVisible();

  // The planner sees it, as told by the guest.
  await page.goto(`${plan}/people`);
  await expect(page.getByRole("main").getByText(/Driving from Atlanta/).first()).toBeVisible();

  // Something from the bring list.
  const towels = visitor.getByRole("listitem").filter({ hasText: "Beach towels" });
  await expect(towels.getByText("Nobody yet")).toBeVisible();
  await towels.getByRole("button", { name: /I’ll bring/ }).click();
  await expect(towels.getByText("You’re bringing these")).toBeVisible();
  // Anyone with only the address is told it is taken, not by whom.
  await visitor.goto(path);
  await expect(visitor.getByRole("listitem").filter({ hasText: "Beach towels" }).getByText("Someone’s bringing these")).toBeVisible();

  expect(visitorComplaints, "the shared page logged errors").toEqual([]);
  expect(complaints, "the tool logged errors").toEqual([]);
  await context.close();
});

test("a passcode puts a gate in front of the page; a reserved address is refused in a sentence; a page taken down is not there", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  const plan = await examplePlan(page);
  await page.goto(`${plan}/page/share`);
  const path = await pagePath(page);
  const household = await householdLink(page, /The Seattle Hartleys/);

  // Turn the passcode on.
  await page.goto(`${plan}/page`);
  await page.getByRole("link", { name: "Change passcode" }).click();
  await expect(title(page)).toHaveText("Should the page ask for a passcode?");
  await page.getByText("Ask for a passcode", { exact: true }).click();
  await expect(page.getByRole("switch", { name: /Ask for a passcode/ })).toBeChecked();
  await page.getByRole("textbox", { name: /The passcode/ }).fill("lake house");
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(`**${plan}/page`);
  await expect(page.getByText("The address alone opens nothing").filter({ visible: true })).toBeVisible();

  // A visitor gets the gate, and nothing of the page.
  const { context, visitor, complaints: visitorComplaints } = await visitorIn(browser);
  await visitor.goto(path);
  await expect(title(visitor)).toHaveText("Hartley Family Christmas");
  await expect(visitor.getByText(/This page has a passcode/)).toBeVisible();
  await expect(visitor.getByText(/are coming so far/)).toHaveCount(0);
  await expect(visitor.getByText("Christmas Eve dinner")).toHaveCount(0);
  await visitor.getByRole("textbox", { name: "Passcode" }).fill("wrong word");
  await visitor.getByRole("button", { name: "Open the page" }).click();
  await expect(visitor.getByText("That isn’t the passcode.", { exact: false }).first()).toBeVisible();
  await visitor.getByRole("textbox", { name: "Passcode" }).fill("lake house");
  await visitor.getByRole("button", { name: "Open the page" }).click();
  await expect(visitor.getByText(/are coming so far/)).toBeVisible();
  // Past the gate they are a guest: the guest list shows.
  await expect(visitor.getByRole("heading", { name: "Who’s coming" })).toBeVisible();
  // A household's own link never asks.
  await visitor.context().clearCookies();
  await visitor.goto(household);
  await expect(visitor.getByText("Ruth and Walt, you’re invited")).toBeVisible();

  // The address: reserved, too short, then one that is free.
  await page.getByRole("link", { name: "Change the page’s address" }).click();
  await expect(title(page)).toHaveText("Where should the page live?");
  const address = page.getByRole("textbox", { name: "The page’s address" });
  await address.fill("Settings");
  await expect(page.getByText(/“settings” is a word the app keeps for itself/).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Use this address" })).toBeDisabled();
  await address.fill("ab");
  await expect(page.getByText(/too short/).filter({ visible: true })).toBeVisible();
  const fresh = `hartley-lake-${Date.now().toString(36)}`;
  await address.fill(fresh);
  await expect(page.getByText(`etoile.app/${fresh} is free.`)).toBeVisible();
  await page.getByRole("button", { name: "Use this address" }).click();
  await page.waitForURL(`**${plan}/page`);
  await expect(page.getByText(`etoile.app/${fresh}`).filter({ visible: true })).toBeVisible();

  // The old address is not there any more, and says nothing about why.
  await visitor.goto(path);
  await expect(title(visitor)).toHaveText("This page isn’t available.");
  await expect(visitor.getByText("Hartley")).toHaveCount(0);

  // Take the page down: its address and every household's link are the same not-found page.
  await page.goto(`${plan}/page/share`);
  await page.getByRole("button", { name: "Take it down" }).click();
  await page.getByRole("dialog", { name: "Take the page down?" }).getByRole("button", { name: /^Take it down/ }).click();
  await expect(title(page)).toHaveText("The page is down.");
  await visitor.goto(`/${fresh}`);
  await expect(title(visitor)).toHaveText("This page isn’t available.");
  await visitor.goto(household.replace(path, `/${fresh}`));
  await expect(title(visitor)).toHaveText("This page isn’t available.");
  await expect(visitor.getByText("Hartley")).toHaveCount(0);
  await expectNothingPrivate(visitor, "the not-found page");

  expect(visitorComplaints, "the shared page logged errors").toEqual([]);
  expect(complaints, "the tool logged errors").toEqual([]);
  await context.close();
});
