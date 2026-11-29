import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// The page a plan shares, as the two kinds of people meet it on a phone. The planner puts it
// up, looks it over and shares it; a visitor with only the address sees the invitation and
// nothing private; a household with its own link says it is coming, tells the plan how it is
// getting there and takes something from the bring list; a passcode puts a gate in front of
// the page; a page that is taken down is simply not there.

const PHONE = { width: 390, height: 844 };
test.use({ viewport: PHONE, timezoneId: "America/Chicago", locale: "en-US", permissions: ["clipboard-read", "clipboard-write"] });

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
  await keepOffLiveReload(context);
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
  // The preview is a picture; right under it the same page can be read as words (A18), and
  // those are the page's own words.
  await expect(page.getByRole("img", { name: "The page as a guest sees it" })).toBeVisible();
  await page.getByText("Read the page as words", { exact: true }).click();
  const words = page.getByLabel("The page as a guest reads it");
  await expect(words.getByRole("heading", { name: "The invitation" })).toBeVisible();
  await expect(words.getByText(/^Thu Dec 24: Christmas Eve dinner|: Christmas Eve dinner\./).first()).toBeVisible();
  await expect(words.getByText(/Ruth and Walt, you’re invited/)).toBeVisible();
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
  // The address that is printed is the one that opens the page: this server's, not a fixed name (P22).
  await expect(page.getByRole("img", { name: new RegExp(`^QR code for localhost:\\d+${path}$`) })).toBeVisible();
  await expect(page.getByRole("main").getByText(/etoile\.app/)).toHaveCount(0);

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
  // Each "Send link" says whose it is, after the words it shows (A10).
  await expect(page.getByRole("button", { name: "Send link: Dana and Chris" })).toBeVisible();
  const danaAndChris = await householdLink(page, /Dana and Chris/);
  await visitor.goto(danaAndChris);
  await expect(visitor.getByText("Chris and Dana, you’re invited")).toBeVisible();
  await expect(visitor.getByText("You", { exact: true }).first()).toBeVisible();
  await expect(visitor.getByRole("heading", { name: "Who’s coming" })).toBeVisible();
  await expect(visitor.getByRole("heading", { name: "Where we’re staying" })).toBeVisible();
  await expectNothingPrivate(visitor, "a guest's page");

  // The host's pinned note is a sentence to read, not a heading to jump to (A22).
  const pinned = visitor.getByRole("region", { name: "A note from the host" });
  await expect(pinned.getByText(/^Flights are booked/)).toBeVisible();
  await expect(pinned.getByRole("heading")).toHaveCount(0);

  // "We're coming": the two lines change, the count changes, and the button holds the answer.
  // It is said as well (a toast, heard by a screen reader), not only shown (A6).
  await visitor.getByRole("button", { name: "We’re coming" }).click();
  await expect(visitor.getByRole("status").filter({ hasText: "You’re coming, Chris and Dana." })).toBeVisible();
  await expect(visitor.locator("#invitation").getByText("You’re coming, Chris and Dana.")).toBeVisible();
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
  await expect(visitor.locator("#invitation").getByText("You’re coming, Tom.")).toBeVisible();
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
  // Saved, and said so as their page comes back (A6).
  await expect(visitor.getByRole("status").filter({ hasText: "Saved. Lydia can see it now." })).toBeVisible();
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
  await expect(visitor.getByRole("status").filter({ hasText: "Thanks. That one’s yours to bring." })).toBeVisible();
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
  // Four digits fall to plain counting: refused, with what to do instead (S3).
  await page.getByRole("textbox", { name: /The passcode/ }).fill("122519");
  // The button says what will happen (D33).
  await page.getByRole("button", { name: "Save the passcode" }).click();
  await expect(page.getByText(/Add a letter or two, or use at least 8 numbers/).filter({ visible: true }).first()).toBeVisible();
  await page.getByRole("textbox", { name: /The passcode/ }).fill("lake house");
  await page.getByRole("button", { name: "Save the passcode" }).click();
  await page.waitForURL(`**${plan}/page`);
  await expect(page.getByText("The address alone opens nothing").filter({ visible: true })).toBeVisible();

  // A visitor gets the gate, and nothing of the page.
  const { context, visitor, complaints: visitorComplaints } = await visitorIn(browser);
  await visitor.goto(path);
  await expect(title(visitor)).toHaveText("Hartley Family Christmas");
  await expect(visitor.getByText(/This page has a passcode/).first()).toBeVisible();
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
  await expect(page.getByText(new RegExp(`^localhost:\\d+/${fresh} is free\\.$`))).toBeVisible();
  await page.getByRole("button", { name: "Use this address" }).click();
  await page.waitForURL(`**${plan}/page`);
  await expect(page.getByText(new RegExp(`^localhost:\\d+/${fresh}$`)).filter({ visible: true })).toBeVisible();

  // The old address is not there any more, and says nothing about why.
  await visitor.goto(path);
  await expect(title(visitor)).toHaveText("This page isn’t available.");
  await expect(visitor.getByText("Hartley")).toHaveCount(0);
  // The screen belongs to the product and offers a way on (D32).
  await expect(visitor.getByRole("link", { name: "Go to Étoile" })).toBeVisible();

  // While it is up, the picture a chat app shows beside the link is served, and nothing may keep a copy of it (S4).
  const made = [`/${fresh}/card`, `/${fresh}/calendar`, `${new URL(household).pathname.replace(path, `/${fresh}`)}/calendar`, `/_next/image?url=${encodeURIComponent(`/${fresh}/card`)}&w=1200&q=75`];
  const picture = await visitor.request.get(made[0]);
  expect(picture.status()).toBe(200);
  expect(picture.headers()["content-type"]).toContain("image/png");
  expect(picture.headers()["cache-control"]).toBe("private, no-store");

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
  // Everything made from the page went down with it: no address returns its picture or its
  // calendar file, the image optimizer's address included (S4).
  for (const address of made) {
    const gone = await visitor.request.get(address);
    expect(gone.status(), `${address} after the page was taken down`).toBe(404);
    expect(gone.headers()["content-type"] ?? "", `${address} after the page was taken down`).not.toContain("image/");
  }

  expect(visitorComplaints, "the shared page logged errors").toEqual([]);
  expect(complaints, "the tool logged errors").toEqual([]);
  await context.close();
});

test("with only the address: a typed name must be whole, says nothing about the list, and its reply is hers to check (S1)", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await signUpFreshAccount(page, "Lydia Hartley");
  const plan = await examplePlan(page);
  await page.goto(`${plan}/page/share`);
  const path = await pagePath(page);

  const { context, visitor, complaints } = await visitorIn(browser);
  await visitor.goto(path);
  await visitor.getByRole("link", { name: "Reply" }).click();
  const name = visitor.getByRole("textbox", { name: "Your name" });
  const find = visitor.getByRole("button", { name: "Find me on the list" });
  const refused = visitor.getByText(/We can’t take a reply for that name here/);

  // A prefix, a first name alone, a guest who has already replied, a stranger: one sentence, and never a name back.
  for (const typed of ["ru", "Ruth", "Dana", "Ruth Hartley", "Zelda Fitzgerald"]) {
    await name.fill(typed);
    await find.click();
    await expect(refused.first(), `"${typed}" must be refused`).toBeVisible();
    await expect(visitor.getByText(/^Hi, /)).toHaveCount(0);
    await expect(visitor.getByText(/already in|is coming|can’t make it, /i)).toHaveCount(0);
  }
  const html = await visitor.content();
  for (const guest of ["Walt", "Okafor", "Theo"]) expect(html, `the page must not name ${guest}`).not.toContain(guest);

  // A whole name of someone who has not answered: greeted with what they typed, and they can reply.
  await name.fill("dana hartley");
  await find.click();
  await expect(visitor.getByText("Hi, Dana. Are you coming?")).toBeVisible();
  await visitor.getByRole("button", { name: "I’m coming" }).click();
  await expect(visitor.getByText("You’re coming, Dana.")).toBeVisible();

  // The organizer sees it for what it is: typed under a name, to check. Recording it herself confirms it.
  await page.goto(`${plan}/people`);
  const fromGuests = page.getByRole("region", { name: "From your guests" });
  await expect(fromGuests.getByText(/typed on the page under their name, without their own link/)).toBeVisible();
  await expect(fromGuests.getByText("Coming, not confirmed")).toBeVisible();
  await fromGuests.getByRole("link", { name: "Check Dana’s reply" }).click();
  await expect(title(page)).toHaveText("Dana Hartley");
  await expect(page.getByText(/Typed on the page under this name on .*, without their own link\. If it’s really them/)).toBeVisible();
  await page.getByRole("button", { name: "Change Dana’s reply" }).click();
  await page.getByRole("dialog", { name: "Is Dana coming?" }).getByRole("button", { name: /Yes, Dana is coming/ }).click();
  await expect(page.getByText(/^You (recorded|put) this/)).toBeVisible();
  await page.goto(`${plan}/people`);
  await expect(page.getByText("Coming, not confirmed")).toHaveCount(0);

  // Once her reply is confirmed, the name form answers for Dana like for anybody else.
  await visitor.goto(path);
  await visitor.getByRole("link", { name: "Reply" }).click();
  await visitor.getByRole("textbox", { name: "Your name" }).fill("Dana Hartley");
  await visitor.getByRole("button", { name: "Find me on the list" }).click();
  await expect(visitor.getByText(/We can’t take a reply for that name here/).first()).toBeVisible();

  expect(complaints, "the shared page logged errors").toEqual([]);
  await context.close();
});

test("a home’s street address typed as the place never reaches anyone with only the address: not the page, its head, its calendar file or its picture (S2)", async ({ page, request, baseURL }) => {
  test.setTimeout(240_000);
  await signUpFreshAccount(page, "Lydia Hartley");
  const plan = await examplePlan(page);
  await page.goto(`${plan}/page/share`);
  const path = await pagePath(page);
  const household = await householdLink(page, /The Seattle Hartleys/);

  // Type the place as a get-together's "Where?" invites: a name, a street, a town.
  await page.goto(`${plan}/settings?change=place`);
  const where = page.getByRole("combobox", { name: /Place/ });
  await where.fill("Grandma Ruth’s house, 12 Elm Street, Springfield");
  await page.getByRole("button", { name: "Save the place" }).click();
  await page.waitForURL(`**${plan}/settings?saved=place`);

  // Signed out, as a chat app or a stranger would fetch them.
  const STREET = ["12 Elm", "Elm Street"];
  const html = await (await request.get(`${baseURL}${path}`)).text();
  expect(html).toContain("Springfield");
  for (const secret of [...STREET, ...PRIVATE]) expect(html, `the page (HTML, head and streamed data) must not contain "${secret}"`).not.toContain(secret);
  expect(html).toMatch(/property="og:description" content="[^"]*Springfield[^"]*"/);
  const calendar = await request.get(`${baseURL}${path}/calendar`);
  expect(calendar.status()).toBe(200);
  const ics = (await calendar.text()).replace(/\r?\n /g, "");
  expect(ics).toMatch(/LOCATION:Grandma Ruth.s house\\, Springfield/);
  for (const secret of [...STREET, ...PRIVATE]) expect(ics, `the calendar file must not contain "${secret}"`).not.toContain(secret);
  const card = await request.get(`${baseURL}${path}/card`);
  expect(card.status()).toBe(200);
  expect(card.headers()["content-type"]).toContain("image/png");
  expect(card.headers()["cache-control"]).toBe("private, no-store");

  // A guest, through their own link, reads the whole line.
  const guest = await (await request.get(household)).text();
  expect(guest).toContain("12 Elm Street");
  for (const secret of PRIVATE) expect(guest, `a guest's page must not contain "${secret}"`).not.toContain(secret);
});

test("on a computer the page is laid out as a web page: the invitation across the window, the paper in two columns; a phone is unchanged (D5)", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await signUpFreshAccount(page, "Lydia Hartley");
  const plan = await examplePlan(page);
  await page.goto(`${plan}/page/share`);
  const household = await householdLink(page, /Dana and Chris/);

  for (const width of [1024, 1440, 1920]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: "America/New_York", locale: "en-US" });
    await keepOffLiveReload(context);
    const wide = await context.newPage();
    const complaints = watchConsole(wide);
    await wide.goto(household);
    await expect(title(wide)).toHaveText("Hartley Family Christmas");
    // The invitation is a band across the whole window, with its words on the left and the figure beside them.
    const cover = await wide.locator("#invitation > header").boundingBox();
    expect(Math.round(cover!.width), `the invitation spans the window at ${width}`).toBe(width);
    const heading = await title(wide).boundingBox();
    const figure = await wide.locator("#invitation .sk-invite-stars").boundingBox();
    expect(heading!.x + heading!.width, "the title stands left of the figure").toBeLessThanOrEqual(figure!.x + 1);
    expect(figure!.width).toBeGreaterThanOrEqual(480);
    // The paper is two columns: what is read on the left, what is glanced at on the right, side by side.
    const plan1 = await wide.getByRole("heading", { name: "The plan" }).boundingBox();
    const who = await wide.getByRole("heading", { name: "Who’s coming" }).boundingBox();
    expect(who!.x, "Who’s coming stands in the right-hand column").toBeGreaterThan(plan1!.x + 300);
    expect(plan1!.x, "the paper lines up with the invitation’s words").toBeCloseTo(heading!.x, 0);
    // Nothing runs off the side.
    expect(await wide.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    // Once the invitation has scrolled away, the reply is one press from anywhere, and brings it back.
    await wide.getByRole("heading", { name: "Getting there" }).scrollIntoViewIfNeeded();
    const reach = wide.getByRole("complementary", { name: "Your reply" });
    await expect(reach).toBeVisible();
    // At the very foot of the page the bar covers nothing: the closing line stands clear of it.
    await wide.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const bar = (await reach.getByRole("button", { name: "Reply" }).boundingBox())!;
    const closing = (await wide.getByText(/^Made with /).boundingBox())!;
    expect(closing.y + closing.height, `the closing line is clear of the reply bar at ${width}`).toBeLessThanOrEqual(bar.y);
    await reach.getByRole("button", { name: "Reply" }).click();
    await expect(wide.getByRole("button", { name: "We’re coming" })).toBeInViewport();
    await expect(reach).toHaveCount(0);
    expect(complaints, `the page logged errors at ${width}`).toEqual([]);
    await context.close();
  }

  // A phone: one column, the invitation as it is drawn, and no bar.
  const { context, visitor } = await visitorIn(browser);
  await visitor.goto(household);
  await expect(title(visitor)).toHaveText("Hartley Family Christmas");
  const plan1 = await visitor.getByRole("heading", { name: "The plan" }).boundingBox();
  const who = await visitor.getByRole("heading", { name: "Who’s coming" }).boundingBox();
  expect(Math.round(who!.x)).toBe(Math.round(plan1!.x));
  expect(who!.y).toBeGreaterThan(plan1!.y);
  const figure = await visitor.locator("#invitation .sk-invite-stars").boundingBox();
  const heading = await title(visitor).boundingBox();
  expect(figure!.y, "on a phone the figure stands under the words").toBeGreaterThan(heading!.y + heading!.height);
  await visitor.getByRole("heading", { name: "Getting there" }).scrollIntoViewIfNeeded();
  await expect(visitor.getByRole("complementary", { name: "Your reply" })).toBeHidden();
  await context.close();
});
