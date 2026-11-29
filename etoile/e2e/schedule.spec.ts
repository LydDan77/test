import { readFile } from "node:fs/promises";
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// Schedule, as a person meets it on a phone. On the example plan every account starts with:
// the days are in order, each reads top to bottom in one clock, a day's travel is one row that
// opens, and the stay is there from its booking. Then her own
// things: add "Christmas Eve dinner" at a time and see it on its day with both times, change
// its time, put it on the family's page, and find it in the calendar file. The things to do:
// add one, hand it to someone, tick it off. And on a day of the trip, today is marked.

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "America/Chicago", locale: "en-US" });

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

/** The address of the example plan a fresh account starts with. */
async function examplePlan(page: Page): Promise<string> {
  await page.goto("/plans");
  const link = page.getByRole("main").getByRole("link", { name: /Hartley Family Christmas/ }).first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  if (!href) throw new Error("The example plan has no address");
  return href;
}

const title = (page: Page) => page.getByRole("heading", { level: 1 });

const DAY_MS = 86_400_000;
const dayFromNow = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

/** Makes a family get-together of her own through the real new-plan flow, five days long and 40 days out, and returns its address ("/plans/<id>"). */
async function makeNewPlan(page: Page): Promise<string> {
  await page.goto("/plans/new?template=family_event");
  const form = page.locator("form#new-plan");
  const next = form.locator('button[type="submit"]');
  /** Presses the step's button until the next question shows (the first press can land before the page's scripts have). */
  const goTo = (step: number) =>
    expect(async () => {
      // A place typed and not chosen from the list: when the place search answers, the flow
      // asks "Which one?" before it goes on. As typed is enough for these tests.
      const asTyped = page.getByRole("button", { name: /^Use “.+” as typed/ });
      if (await asTyped.isVisible()) await asTyped.click();
      else await next.click();
      await expect(form.locator(`[data-step="${step}"]`)).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
  await form.getByRole("combobox").first().fill("Orlando");
  await goTo(2);
  await form.locator('input[name="startDate"]').fill(dayFromNow(40));
  await form.locator('input[name="endDate"]').fill(dayFromNow(44));
  await goTo(3);
  await goTo(4);
  await next.click();
  await page.waitForURL(/\/plans\/[0-9a-z]{12}$/);
  return new URL(page.url()).pathname;
}
/** The days on the schedule that is showing (Next keeps the page you came from in the document, hidden). */
const days = (page: Page) => page.locator('section[id^="d-"]').filter({ visible: true });
/** The day that holds a thing. */
const dayWith = (page: Page, name: RegExp) => days(page).filter({ has: page.getByRole("link", { name }) });

/** A field of the screen that is showing, by its label (the page you came from is still in the document, hidden). */
const field = (page: Page, label: string) => page.getByLabel(label).filter({ visible: true });

/** Presses something that opens a sheet until the sheet is there (the first press can land before the page's scripts have). */
async function openSheet(page: Page, opener: Locator, name: string | RegExp): Promise<Locator> {
  const sheet = page.getByRole("dialog", { name });
  await expect(async () => {
    if (!(await sheet.isVisible())) await opener.click();
    await expect(sheet).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  return sheet;
}

/**
 * Opens "Calendar and print" at the foot until what is inside it shows. (It is a native
 * <details>: the first press can land before the page's scripts have, and a reload closes it.)
 */
async function openCalendarAndPrint(page: Page, inside: Locator): Promise<void> {
  await expect(async () => {
    if (!(await inside.isVisible())) await page.getByText("Calendar and print", { exact: true }).filter({ visible: true }).click();
    await expect(inside).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

test("the example plan, day by day: the days in order, and the flights and the stay from the bookings", async ({ page }) => {
  test.setTimeout(120_000);
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  const plan = await examplePlan(page);

  await page.goto(`${plan}/schedule`);
  // The example's five moments each have their day and their place, so nothing is left for
  // Schedule: one sentence about the days, and one button that says "Add something" (never two).
  await expect(title(page)).toHaveText(/^\d+ days in Orlando, day by day\.$/);
  await expect(page.getByRole("link", { name: "Add something", exact: true })).toHaveCount(1);

  // The days are in order, earliest first, and none comes twice.
  await expect(days(page).first()).toBeVisible();
  const ids = await days(page).evaluateAll((sections) => sections.map((section) => section.id));
  expect(ids.length).toBeGreaterThanOrEqual(6);
  expect(ids).toEqual([...new Set(ids)].sort());

  // What was booked is there without anyone adding it. Three households fly in from three
  // cities: that is one row on the family's schedule, not four flight legs in three cities' times.
  const firstDay = days(page).first();
  await expect(firstDay.getByRole("link", { name: /^Flight / })).toHaveCount(0);
  const flyingIn = firstDay.locator("details").filter({ hasText: "Everyone flies in" });
  await expect(flyingIn.locator("summary")).toContainText("3 flights");
  await expect(flyingIn.locator("summary")).toContainText("All booked");
  // The clocks change with the first thing that happens at the place: said once, there.
  await expect(flyingIn.locator("summary")).toContainText("Orlando time from here");
  // Folded away until it is opened; then one row for each household, at the time it lands.
  const landing = flyingIn.getByRole("link", { name: /The Minneapolis Hartleys land/ });
  await expect(landing).toBeHidden();
  await expect(async () => {
    if (!(await landing.isVisible())) await flyingIn.locator("summary").click();
    await expect(landing).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(landing).toHaveAttribute("href", new RegExp(`^${plan}/flights/[0-9a-z]{12}$`));
  await expect(landing).toContainText("DL 1482 from Minneapolis");
  await expect(landing).toContainText("Booked");
  // A time that stands on its own is shown both ways, on the place's own clocks.
  await expect(landing.locator("time").first()).toContainText("4:00");
  await expect(landing.locator("time").first()).toContainText("1600");
  await expect(flyingIn.getByRole("link", { name: /Dana and Chris land/ })).toContainText("changing in Denver");
  // Every day reads top to bottom in one clock: no time is earlier than the one above it.
  // (A row's own time leads it; the instant is in its <time datetime>.)
  for (const day of await days(page).all()) {
    const times = await day.locator(":scope > div > a, :scope > div > details > summary").evaluateAll((rows) => rows.map((row) => row.querySelector(":scope > span:first-child time[datetime]")?.getAttribute("datetime") ?? "").filter(Boolean));
    expect(times, (await day.getAttribute("id")) ?? "").toEqual([...times].sort());
  }
  const checkIn = firstDay.getByRole("link", { name: /Check in at Lakeside house/ });
  await expect(checkIn).toHaveAttribute("href", new RegExp(`^${plan}/stay/[0-9a-z]{12}$`));
  const lastDay = days(page).last();
  await expect(lastDay.getByRole("link", { name: /Check out of Lakeside house/ })).toBeVisible();
  await expect(lastDay.locator("details").filter({ hasText: "Everyone flies home" }).locator("summary")).toContainText("3 flights");

  // What she added says "Change". A day with nothing on it is one quiet line that offers to add
  // something, and "Add" is never a target under 44px either way (A16).
  await expect(dayWith(page, /Christmas Eve dinner/).getByRole("link", { name: /Christmas Eve dinner/ })).toContainText("Change");
  const quiet = page.getByRole("region", { name: /· Nothing yet$/ }).filter({ visible: true }).first();
  await expect(quiet.getByRole("link", { name: /^(Add something to|Pick a day to add something)/ })).toBeVisible();
  const adds = page.getByRole("link", { name: /^(Add something to|Pick a day to add something)/ }).filter({ visible: true });
  expect(await adds.count()).toBeGreaterThanOrEqual(6);
  for (const box of await adds.evaluateAll((links) => links.map((link) => link.getBoundingClientRect()).map((rect) => ({ width: rect.width, height: rect.height })))) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }

  // The same days in ink on white, with the 24-hour times, and no app around them.
  // (The calendar and the printed page are for once in a while: behind one quiet button at the foot.)
  const print = page.getByRole("link", { name: "Print the schedule" });
  await expect(print).toBeHidden();
  await openCalendarAndPrint(page, print);
  await print.click();
  await page.waitForURL(`**${plan}/schedule/print`);
  await expect(title(page)).toHaveText("Hartley Family Christmas");
  await expect(page.getByRole("button", { name: "Print it" })).toBeVisible();
  // On paper nothing opens: each household's landing is printed, with its 24-hour time.
  await expect(page.getByRole("main").getByText("The Minneapolis Hartleys land")).toBeVisible();
  await expect(page.getByRole("main").getByText("1600").first()).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();

  expect(complaints).toEqual([]);
});

test("add Christmas Eve dinner at a time, change its time, put it on the page, and find it in the calendar file", async ({ page, request }) => {
  test.setTimeout(180_000);
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  const plan = await examplePlan(page);
  await page.goto(`${plan}/schedule`);

  // The example already has a Christmas Eve dinner. Take it off first (behind a sheet), so the
  // one on the schedule is the one added here.
  const day = dayWith(page, /Christmas Eve dinner/);
  const dayId = (await day.getAttribute("id")) ?? "";
  expect(dayId).toMatch(/^d-\d{4}-\d{2}-\d{2}$/);
  await day.getByRole("link", { name: /Christmas Eve dinner/ }).click();
  await expect(title(page)).toHaveText("Christmas Eve dinner");
  const remove = await openSheet(page, page.getByRole("button", { name: "Remove it from the schedule" }), "Remove Christmas Eve dinner?");
  await expect(remove).toContainText("off the family’s page");
  await remove.getByRole("button", { name: /Yes, remove it/ }).click();
  await page.waitForURL(`**${plan}/schedule`);
  await expect(days(page).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /Christmas Eve dinner/ })).toHaveCount(0);

  // Add it: the day is already picked, and the one question is what is happening.
  const sameDay = page.locator(`section[id="${dayId}"]`).filter({ visible: true });
  await sameDay.getByRole("link", { name: /^Add something to / }).click();
  await page.waitForURL(`**${plan}/schedule/add?day=${dayId.slice(2)}`);
  await expect(title(page)).toContainText("What’s happening on ");
  await expect(page.getByRole("list", { name: "Step 2 of 2" })).toBeVisible();

  // A mistake is a sentence under its field, and nothing typed is lost.
  await field(page, "Starts").fill("18:30");
  await page.getByRole("button", { name: /^Add it to / }).click();
  await expect(page.getByText("Say what’s happening")).toBeVisible();
  await expect(field(page, "Starts")).toHaveValue("18:30");

  await field(page, "What is it?").fill("Christmas Eve dinner");
  // An end before the start is asked about, never stored as a dinner that runs until tomorrow (F36).
  await field(page, "Ends").fill("17:00");
  await page.getByRole("button", { name: /^Add it to / }).click();
  await expect(page.getByText("It ends before it starts. Change one of the times, or leave the end empty")).toBeVisible();
  await expect(field(page, "What is it?")).toHaveValue("Christmas Eve dinner");
  await field(page, "Ends").fill("");
  // Off the page for now: it is put on the page further down.
  await page.getByText("Show it on the family’s page").filter({ visible: true }).click();
  await expect(page.getByRole("switch", { name: /Show it on the family’s page/ })).not.toBeChecked();
  // The plan has its key moments already, so this is not taken for one. Say that it is.
  const keyMoment = page.getByRole("switch", { name: /It’s a key moment/ });
  await expect(keyMoment).not.toBeChecked();
  await page.getByText("It’s a key moment").filter({ visible: true }).click();
  await expect(keyMoment).toBeChecked();
  await page.getByRole("button", { name: /^Add it to / }).click();

  // It is on its day, with its time both ways; and it is said, so it is heard as well as seen (A6).
  await page.waitForURL(`**${plan}/schedule#${dayId}`);
  await expect(page.getByRole("status").filter({ hasText: /^Added to \w{3} \w{3} \d{1,2}\.$/ })).toBeVisible();
  const row = sameDay.getByRole("link", { name: /Christmas Eve dinner/ });
  await expect(row).toBeVisible();
  await expect(row.locator("time").first()).toContainText("6:30");
  await expect(row.locator("time").first()).toContainText("PM");
  await expect(row.locator("time").first()).toContainText("1830");
  await expect(row).toContainText("Needs a place");
  await expect(row).not.toContainText("On the family’s page");

  // Change its time, and say where it is.
  await row.click();
  await expect(title(page)).toHaveText("Christmas Eve dinner");
  await expect(field(page, "Starts")).toHaveValue("18:30");
  await field(page, "Starts").fill("19:15");
  await page.getByRole("combobox", { name: /^Where\?/ }).fill("The long table");
  await page.getByRole("button", { name: "Save the changes" }).click();
  await page.waitForURL(`**${plan}/schedule#${dayId}`);
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(row.locator("time").first()).toContainText("7:15");
  await expect(row.locator("time").first()).toContainText("1915");
  await expect(row).toContainText("The long table");
  await expect(row).not.toContainText("Needs a place");

  // Put it on the family's page.
  await row.click();
  await expect(title(page)).toHaveText("Christmas Eve dinner");
  const onPage = page.getByRole("switch", { name: /Show it on the family’s page/ });
  await expect(onPage).not.toBeChecked();
  await expect(async () => {
    if (!(await onPage.isChecked())) await page.getByText("Show it on the family’s page").filter({ visible: true }).click();
    await expect(onPage).toBeChecked({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await page.getByRole("button", { name: "Save the changes" }).click();
  await page.waitForURL(`**${plan}/schedule#${dayId}`);
  await expect(row).toContainText("On the family’s page");

  // The whole trip as a calendar file, with the dinner in it once, at its new time.
  const fileLink = page.getByRole("link", { name: "Add the whole trip to my calendar" });
  await openCalendarAndPrint(page, fileLink);
  const href = (await fileLink.getAttribute("href")) ?? "";
  expect(href).toMatch(/^\/api\/plan-calendar\/[0-9a-z]{12}$/);
  // Pressing it downloads the file: no new tab, and the schedule stays where it is.
  const [download] = await Promise.all([page.waitForEvent("download"), fileLink.click()]);
  expect(download.suggestedFilename()).toBe("Hartley-Family-Christmas.ics");
  const saved = await download.path();
  const file = await readFile(saved, "utf8");
  expect(file.startsWith("BEGIN:VCALENDAR")).toBe(true);
  expect(file.match(/SUMMARY:Christmas Eve dinner/g)).toHaveLength(1);
  // 7:15 PM in Orlando is a quarter past midnight in UTC in winter, a quarter past eleven in summer.
  const at = file.indexOf("SUMMARY:Christmas Eve dinner");
  expect(file.slice(Math.max(0, at - 400), at + 400)).toMatch(/DTSTART:\d{8}T(0015|2315)00Z/);
  expect(file).toContain("SUMMARY:Stay: Lakeside house");
  // A night's food is called what the Schedule calls it, and a box that has gone has no "last day to send" (F35, P31).
  expect(file).not.toMatch(/SUMMARY:Food delivered/);
  expect(file).not.toContain("Last safe day to send");
  // One thing at a time: Google and Outlook, and a file of its own.
  const google = page.getByRole("link", { name: "Add to Google Calendar: Christmas Eve dinner" });
  await expect(async () => {
    const oneAtATime = page.getByText("Or add one thing at a time").filter({ visible: true });
    if (!(await google.isVisible())) {
      await openCalendarAndPrint(page, oneAtATime);
      await oneAtATime.click();
    }
    await expect(google).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(google).toHaveAttribute("href", /^https:\/\/calendar\.google\.com\//);

  // Someone who is not signed in gets nothing.
  const stranger = await request.get(href);
  expect(stranger.status()).toBe(401);
  expect(await stranger.text()).not.toContain("BEGIN:VCALENDAR");

  expect(complaints).toEqual([]);
});

test("things to do: add one, hand it to someone, tick it off", async ({ page }) => {
  test.setTimeout(120_000);
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  const plan = await examplePlan(page);

  // From the schedule, the short list leads to all of them.
  await page.goto(`${plan}/schedule`);
  await expect(days(page).first()).toBeVisible();
  await page.getByRole("link", { name: "See all the things to do" }).click();
  await page.waitForURL(`**${plan}/schedule/to-do`);
  // As the example opens: one to-do and two things to pack; the essential ones are ticked.
  await expect(title(page)).toHaveText("3 things to do.");
  const toDo = page.getByRole("list", { name: "To do" });
  await expect(toDo.getByRole("listitem")).toHaveCount(1);
  // The bring list says who took what.
  const bring = page.getByRole("list", { name: "To bring" });
  await expect(bring.getByRole("listitem").filter({ hasText: "Board games" })).toContainText("Ruth’s bringing these");
  await expect(bring.getByRole("listitem").filter({ hasText: "Beach towels" })).toContainText("Nobody yet");

  // Add one.
  const add = await openSheet(page, page.getByRole("button", { name: "Add something to do" }), "What needs doing?");
  await add.getByLabel("What is it?").fill("Charge the camera");
  await add.getByRole("button", { name: "Add it" }).click();
  await expect(add).toBeHidden();
  await expect(title(page)).toHaveText("4 things to do.");
  const mine = toDo.getByRole("listitem").filter({ hasText: "Charge the camera" });
  await expect(mine).toBeVisible();

  // Hand it to someone.
  const change = await openSheet(page, mine.getByRole("button", { name: "Change Charge the camera" }), "Who’s doing it, and by when?");
  await change.getByLabel("Who’s doing it?").selectOption({ label: "Rob Hartley" });
  await change.getByRole("button", { name: "Save it" }).click();
  await expect(change).toBeHidden();
  await expect(mine).toContainText("Rob");

  // Tick it off: it leaves the list, and the quiet word says what is left.
  await mine.getByRole("button", { name: "Tick off Charge the camera" }).click();
  await expect(page.getByRole("status").filter({ hasText: /Done\. \d+ things left\./ })).toBeVisible();
  await expect(toDo.getByRole("listitem").filter({ hasText: "Charge the camera" })).toHaveCount(0);
  await expect(title(page)).toHaveText("3 things to do.");
  // It is kept under Done, where one more press brings it back.
  await page.getByText(/^See the \d+ that are done/).filter({ visible: true }).click();
  await expect(page.getByRole("button", { name: "Bring back Charge the camera" })).toBeVisible();
  // Bringing it back is said too, with no star: nothing was lit (A6).
  await page.getByRole("button", { name: "Bring back Charge the camera" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Back on the list." })).toBeVisible();
  await expect(toDo.getByRole("listitem").filter({ hasText: "Charge the camera" })).toHaveCount(1);

  expect(complaints).toEqual([]);
});

test("on a computer the schedule and the things to do keep the rail and the wide column; adding something is a guided step (D13)", async ({ page }) => {
  test.setTimeout(120_000);
  await signUpFreshAccount(page, "Lydia Hartley");
  const plan = await examplePlan(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const nav = page.locator("nav[data-shell-nav]");
  const main = page.locator("main").filter({ visible: true });

  for (const list of ["/schedule", "/schedule/to-do"]) {
    await page.goto(`${plan}${list}`);
    await expect(title(page)).toBeVisible();
    await expect(main).toHaveAttribute("data-layout", "list");
    await expect(nav).toBeVisible();
    // The 720 column beside the 264 rail.
    const card = (await main.locator("[class*=rounded-card]").first().boundingBox())!;
    expect(Math.round(card.width), list).toBe(720);
    expect(Math.round(card.x), list).toBe(264 + (1440 - 264 - 720) / 2);
  }

  await page.goto(`${plan}/schedule/add`);
  await expect(title(page)).toHaveText("Which day?");
  await expect(main).toHaveAttribute("data-layout", "step");
  await expect(nav).toBeHidden();
});

test("on a day of the trip, today is marked and the line for now is on it", async ({ page, context, baseURL }) => {
  test.setTimeout(180_000);
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  // A plan of her own: the example is a demonstration and is put away on its first day, so it is never under way.
  const plan = await makeNewPlan(page);

  // Its days, as "Pick a day" lists them. Something on the first day, and a dinner on the third.
  await page.goto(`${plan}/schedule/add`);
  await expect(title(page)).toHaveText("Which day?");
  const picks = await page.locator(`a[href^="${plan}/schedule/add?day="]`).evaluateAll((links) => links.map((link) => new URL((link as HTMLAnchorElement).href).searchParams.get("day") ?? ""));
  expect(picks.length).toBeGreaterThanOrEqual(4);
  const [first, , third] = picks;
  const addOn = async (day: string, what: string, starts: string | null) => {
    await page.goto(`${plan}/schedule/add?day=${day}`);
    await expect(title(page)).toContainText("What’s happening on ");
    await field(page, "What is it?").fill(what);
    if (starts) await field(page, "Starts").fill(starts);
    else await page.getByRole("region", { name: "Add it" }).getByText("All day", { exact: true }).click();
    await page.getByRole("button", { name: /^Add it to / }).click();
    await page.waitForURL(`**${plan}/schedule#d-${day}`);
  };
  await addOn(first, "Everyone arrives", null);
  await addOn(third, "Dinner on the pier", "18:00");

  // Noon in Orlando on the third day.
  const then = new Date(`${third}T17:00:00Z`);
  await context.addCookies([{ name: "etoile_now", value: encodeURIComponent(then.toISOString()), url: baseURL ?? "http://localhost:3000" }]);
  await page.goto(`${plan}/schedule`);

  await expect(title(page)).toContainText("Today is ");
  const today = days(page).filter({ has: page.getByText("Today", { exact: true }) });
  await expect(today).toHaveCount(1);
  await expect(today.getByRole("link", { name: /Dinner on the pier/ })).toBeVisible();
  // The line for now sits among today's stops.
  await expect(today.getByText("Now", { exact: true })).toBeVisible();
  // The days that are over are folded away, one press from view.
  await expect(page.getByText("See what came before today")).toBeVisible();
  await expect(page.getByRole("link", { name: /Everyone arrives/ }).filter({ visible: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Add something to today" })).toBeVisible();

  expect(complaints).toEqual([]);
});
