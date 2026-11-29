import { readFile } from "node:fs/promises";
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// Money, as a person meets it on a phone. On a new family get-together with three households:
// add two costs, read the sentence and the lines that settle up, mark one as paid (it stays in
// place, ticked, with Undo), copy the message for the other, change a split to exact amounts
// and see the lines change, remove a cost behind its sheet. On a work event: the budget
// sentence, the project code, what can be claimed back, and the file of the expenses. On a
// trip: split by person. And the example plan every account starts with: sums that add up, a
// booked cost offered with its split said first, and a family's costs file.

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "America/Chicago", locale: "en-US", permissions: ["clipboard-read", "clipboard-write"] });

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

const DAY_MS = 86_400_000;
const dayFromNow = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);

/** Makes a plan through the real new-plan flow, with these people named, and returns its address ("/plans/<id>"). */
async function makeNewPlan(page: Page, kind: "template=family_event" | "template=trip" | "template=work&mode=event", names: string[]): Promise<string> {
  await page.goto(`/plans/new?${kind}`);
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
  // Where: typed as it is, without choosing from the list (the place search is an outside service).
  await form.getByRole("combobox").first().fill(kind.includes("work") ? "Austin" : "Orlando");
  await goTo(2);
  await form.locator('input[name="startDate"]').fill(dayFromNow(40));
  await form.locator('input[name="endDate"]').fill(dayFromNow(44));
  await goTo(3);
  // Who: on a family plan, people who share a last name start in one household.
  await form.locator('textarea[name="names"]').fill(names.join("\n"));
  await goTo(4);
  await next.click();
  await page.waitForURL(/\/plans\/[0-9a-z]{12}$/);
  return new URL(page.url()).pathname;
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

const title = (page: Page) => page.getByRole("heading", { level: 1 }).filter({ visible: true });
/** Something of the screen that is showing (Next keeps the page you came from in the document, hidden). */
const shown = (locator: Locator) => locator.filter({ visible: true });
const field = (page: Page, label: string | RegExp) => shown(page.getByLabel(label));
/** The section under a heading: "Costs", "Settling up". */
const section = (page: Page, name: string) => shown(page.getByRole("region", { name }));

/** Presses something until what it leads to is there (the first press can land before the page's scripts have). */
async function pressUntil(press: Locator, there: Locator): Promise<void> {
  await expect(async () => {
    if (!(await there.isVisible())) await press.click();
    await expect(there).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

/**
 * Adds a cost through both steps of the flow and ends on Money. `payer` presses Change beside
 * "Who paid" and picks that person; `split` picks another way to share it before saving.
 */
async function addCost(page: Page, plan: string, cost: { amount: string; what: string; payer?: string; split?: (page: Page) => Promise<void> }): Promise<void> {
  await page.goto(`${plan}/money/add`);
  await expect(title(page)).toHaveText("What did it cost?");
  await field(page, "How much?").fill(cost.amount);
  await field(page, "What was it for?").fill(cost.what);
  if (cost.payer) {
    const choice = shown(page.getByRole("radio", { name: cost.payer, exact: true }));
    await pressUntil(shown(page.getByRole("button", { name: "Change who paid" })), choice);
    await choice.check({ force: true });
  }
  await pressUntil(shown(page.getByRole("button", { name: "Next: split it" })), shown(page.getByRole("button", { name: "Add this cost" })));
  await expect(page).toHaveURL(/\/money\/add\?step=2$/);
  if (cost.split) await cost.split(page);
  await shown(page.getByRole("button", { name: "Add this cost" })).click();
  await page.waitForURL(new RegExp(`${plan}/money$`));
}

/** Opens an address as someone else: signed out, or signed in to another account. Says how the server answered. */
async function fetchAs(browser: Browser, url: string, signedIn: boolean): Promise<number> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await keepOffLiveReload(context);
  const visitor = await context.newPage();
  if (signedIn) await signUpFreshAccount(visitor, "Someone Else");
  const response = await context.request.get(url, { maxRedirects: 0 });
  await context.close();
  return response.status();
}

test("a family get-together: two costs, who owes whom, one paid, a split changed to exact amounts, a cost removed", async ({ page }) => {
  test.setTimeout(240_000);
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  // Three households: Lydia and Rob Hartley, Tom and Ann Okafor, Megan Reyes.
  const plan = await makeNewPlan(page, "template=family_event", ["Rob Hartley", "Tom Okafor", "Ann Okafor", "Megan Reyes"]);

  // Nothing yet: one sentence, and the one button that fixes it.
  await page.goto(`${plan}/money`);
  await expect(title(page)).toHaveText("Nothing spent yet.");
  await expect(shown(page.getByRole("link", { name: "Add a cost" }))).toHaveAttribute("href", `${plan}/money/add`);
  await expect(page.getByRole("heading", { name: "Settling up" })).toHaveCount(0);

  // A mistake on the first step is said under its field, and nothing typed is lost.
  await page.goto(`${plan}/money/add`);
  await field(page, "What was it for?").fill("Dinner at the pier");
  await pressUntil(shown(page.getByRole("button", { name: "Next: split it" })), shown(page.getByText("Enter what it cost, like 42.50")));
  await expect(field(page, "What was it for?")).toHaveValue("Dinner at the pier");
  // What the app already knows is filled in.
  const form = shown(page.locator("form")).filter({ has: page.getByLabel("How much?") });
  await expect(form).toContainText(/Who paid\s*You/);
  // (A date is held together with a non-breaking space.)
  await expect(form).toContainText(/When\s*Today,\s(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s[A-Z][a-z]{2}\s\d{1,2}/);

  // The first cost: she paid, and the usual split for a family is already chosen.
  await addCost(page, plan, {
    amount: "300",
    what: "Dinner at the pier",
    split: async () => {
      await expect(title(page)).toHaveText("Who’s sharing it?");
      await expect(shown(page.getByRole("radio", { name: /Evenly, by household/ }))).toBeChecked();
      await expect(shown(page.getByText("That’s $100.00 for each household."))).toBeVisible();
    },
  });
  await expect(title(page)).toHaveText("$300 so far.");
  // What each household's share really is: never the total over a head count.
  await expect(shown(page.getByText("About $100 a household."))).toBeVisible();
  const costs = section(page, "Costs");
  await expect(costs.getByRole("link", { name: /Dinner at the pier, \$300\. You paid, split by household/ })).toBeVisible();
  const settle = section(page, "Settling up");
  await expect(settle.getByRole("heading", { name: "The Okafor household owes you $100." })).toBeVisible();
  await expect(settle.getByRole("heading", { name: "The Reyes household owes you $100." })).toBeVisible();

  // The second cost: Tom paid.
  await addCost(page, plan, { amount: "90", what: "Groceries", payer: "Tom" });
  await expect(title(page)).toHaveText("$390 so far.");
  await expect(shown(page.getByText("About $130 a household."))).toBeVisible();
  // Newest first.
  await expect(costs.getByRole("link").first()).toHaveAccessibleName(/^Groceries, \$90\. Tom paid, split by household/);
  // The fewest payments: each of the other two households pays hers once.
  await expect(settle.getByRole("heading", { level: 3 })).toHaveCount(2);
  await expect(settle.getByRole("heading", { name: "The Reyes household owes you $130." })).toBeVisible();
  await expect(settle.getByRole("heading", { name: "The Okafor household owes you $40." })).toBeVisible();
  await expect(settle).toContainText("2 to go");

  // A message to send, ready to paste.
  await settle.getByRole("button", { name: "Send a message to the Reyes household" }).click();
  await expect(shown(page.getByText("Copied to paste"))).toBeVisible();
  const message = await page.evaluate(() => navigator.clipboard.readText());
  expect(message).toMatch(/^Hi Megan\. Settling up for .+: you owe me \$130\. Send it however is easiest\. Thank you\.$/);

  // What each payment is made of is said, so it can be checked.
  await expect(settle.getByRole("listitem").filter({ hasText: "The Reyes household owes you $130." })).toContainText("Its share of Dinner at the pier and Groceries.");

  // Mark one as paid: its card stays where it was, ticked, and says what was recorded, with Undo (D35).
  await settle.getByRole("button", { name: "Mark as paid: The Okafor household owes you $40." }).click();
  await expect(settle.getByRole("heading", { name: "Paid: $40 from the Okafor household." })).toBeVisible();
  await expect(settle.getByRole("heading", { name: /The Okafor household owes you/ })).toHaveCount(0);
  await expect(settle).toContainText("1 to go");
  await expect(settle.getByRole("status").first()).toHaveText("1 payment left to settle up.");
  await expect(settle.getByRole("status").filter({ hasText: "Paid: $40 from the Okafor household." })).toHaveCount(1);
  // Undo takes it back; marking it again records it again.
  await settle.getByRole("button", { name: "Undo: Paid: $40 from the Okafor household." }).click();
  await expect(settle.getByRole("heading", { name: "The Okafor household owes you $40." })).toBeVisible();
  await expect(settle).toContainText("2 to go");
  await settle.getByRole("button", { name: "Mark as paid: The Okafor household owes you $40." }).click();
  await expect(settle.getByRole("heading", { name: "Paid: $40 from the Okafor household." })).toBeVisible();
  // It is kept under what has been paid as well.
  await settle.getByText("See the payment marked as paid").click();
  await expect(settle.getByText("The Okafor household paid you $40.")).toBeVisible();

  // Change the dinner's split to exact amounts, and the lines change.
  await costs.getByRole("link", { name: /^Dinner at the pier/ }).click();
  await page.waitForURL(new RegExp(`${plan}/money/[0-9a-z]{12}$`));
  await expect(title(page)).toHaveText("Dinner at the pier");
  await expect(field(page, "How much?")).toHaveValue("300.00");
  await shown(page.getByRole("radio", { name: /Exact amounts/ })).check({ force: true });
  await field(page, "Hartley household").fill("100");
  await field(page, "Okafor household").fill("150");
  // Not adding up yet: said as it is typed, and refused with the amount that is left.
  await expect(shown(page.getByText("$50.00 is still left to share.")).first()).toBeVisible();
  await shown(page.getByRole("button", { name: "Save the changes" })).click();
  await expect(shown(page.getByText("These add up to $250.00. $50.00 is still left to share"))).toBeVisible();
  // The refusal put nothing back: the choice and the amounts are as she left them.
  await expect(shown(page.getByRole("radio", { name: /Exact amounts/ }))).toBeChecked();
  await expect(field(page, "Okafor household")).toHaveValue("150");
  await field(page, "Reyes household").fill("50");
  await expect(shown(page.getByText("That adds up.")).first()).toBeVisible();
  await shown(page.getByRole("button", { name: "Save the changes" })).click();
  await page.waitForURL(new RegExp(`${plan}/money$`));
  await expect(costs.getByRole("link", { name: /Dinner at the pier, \$300\. You paid, split by exact amounts/ })).toBeVisible();
  // The Okafors now owe $150 + $30, paid $90 and sent $40; the Reyes household owes $50 + $30.
  await expect(settle.getByRole("heading", { name: "The Reyes household owes you $80." })).toBeVisible();
  await expect(settle.getByRole("heading", { name: "The Okafor household owes you $50." })).toBeVisible();
  await expect(settle.getByRole("heading", { level: 3 })).toHaveCount(2);

  // Remove the groceries, behind a sheet that says what goes with it.
  await costs.getByRole("link", { name: /^Groceries/ }).click();
  await expect(title(page)).toHaveText("Groceries");
  const sheet = page.getByRole("dialog", { name: "Remove Groceries?" });
  await pressUntil(shown(page.getByRole("button", { name: "Remove it from Money" })), sheet);
  await expect(sheet).toContainText("who owes whom is worked out again without it");
  await sheet.getByRole("button", { name: /Yes, remove it/ }).click();
  await page.waitForURL(new RegExp(`${plan}/money$`));
  await expect(title(page)).toHaveText("$300 so far.");
  await expect(costs.getByRole("link")).toHaveCount(1);

  // The trip's tile says the same total.
  await page.goto(plan);
  await expect(shown(page.locator(`a[href="${plan}/money"]`))).toContainText("$300 so far");

  expect(complaints).toEqual([]);
});

test("a work event: the budget sentence, what can be claimed back, and the file of the expenses", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  const plan = await makeNewPlan(page, "template=work&mode=event", ["Priya Shah"]);

  // The budget is the plan's own: set where the plan's facts are changed.
  await page.goto(`${plan}/settings?change=budget`);
  await shown(page.locator('input[name="budget"]')).fill("22,000");
  await shown(page.getByRole("button", { name: "Save the budget" })).click();
  await page.waitForURL(/settings\?saved=budget/);

  // Before anything is spent, the project code already has its place on Money (T16).
  await page.goto(`${plan}/money`);
  await expect(title(page)).toHaveText("Nothing spent yet.");
  await expect(shown(page.getByRole("region", { name: "Project code" }))).toContainText("Not added yet");

  // At work the usual answer is the company: nothing is split, and what she paid can be claimed back.
  await addCost(page, plan, {
    amount: "240",
    what: "Team dinner",
    split: async () => {
      await expect(title(page)).toHaveText("Who’s covering it?");
      await expect(shown(page.getByRole("radio", { name: /The company covers it/ }))).toBeChecked();
      await expect(shown(page.getByRole("switch", { name: /It can be claimed back/ }))).toBeChecked();
    },
  });
  await expect(title(page)).toHaveText("$240 of $22,000.");
  await addCost(page, plan, { amount: "18,000", what: "Hotel block", payer: "The company" });
  await expect(title(page)).toHaveText("$18,240 of $22,000.");
  await expect(shown(page.getByText("$240 to claim back.").first())).toBeVisible();

  // The project code finance asks for: typed once, here, and from then on in the file (T16).
  const codeRow = section(page, "Claiming it back").getByText("Not added yet");
  await expect(codeRow).toBeVisible();
  await shown(page.getByRole("link", { name: /Change.*[Pp]roject code/ })).click();
  await page.waitForURL(new RegExp(`${plan}/money/project-code$`));
  await expect(title(page)).toHaveText("What’s the project code?");
  await field(page, "Project code").fill("ACME-2027");
  await expect(async () => {
    if (new URL(page.url()).pathname.endsWith("/project-code")) await shown(page.getByRole("button", { name: "Save the project code" })).click();
    await page.waitForURL(new RegExp(`${plan}/money$`), { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  await expect(section(page, "Claiming it back")).toContainText("ACME-2027");

  // Each person's expenses, and the budget line. Nobody owes anybody: there is nothing to settle.
  const claims = section(page, "Claiming it back");
  await expect(claims).toContainText("The company paid $18,000 directly.");
  await expect(claims.getByRole("listitem").filter({ hasText: "You" })).toContainText("$240 to claim back");
  await expect(section(page, "Budget")).toContainText("$3,760 left of $22,000");
  await expect(page.getByRole("heading", { name: "Settling up" })).toHaveCount(0);
  const costs = section(page, "Costs");
  await expect(costs.getByRole("link", { name: /^Hotel block, \$18,000\. The company paid/ })).toBeVisible();
  await expect(costs.getByRole("link", { name: /^Team dinner/ })).toContainText("To claim back");

  // The file, for whoever needs it: one row per expense, stable columns.
  const link = shown(page.getByRole("link", { name: "Download the expenses" }));
  const address = await link.getAttribute("href");
  expect(address).toBe(`/api/plan-expenses/${plan.split("/")[2]}`);
  const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
  expect(download.suggestedFilename()).toMatch(/-expenses\.csv$/);
  const file = (await readFile(await download.path(), "utf8")).replace(/^﻿/, "");
  const lines = file.trim().split("\r\n");
  expect(lines[0]).toBe("date,merchant,description,category,amount,currency,amount_home,home_currency,payment_method,reimbursable,billable,project_code,paid_by,attendees,confirmation,receipt,plan,notes");
  expect(lines).toHaveLength(3);
  expect(lines.find((line) => line.includes("Team dinner"))).toMatch(/^\d{4}-\d{2}-\d{2},Team dinner,,Meals,240\.00,USD,240\.00,USD,Personal card,yes,no,ACME-2027,Lydia Hartley,/);
  expect(lines.find((line) => line.includes("Hotel block"))).toMatch(/,Hotel block,,Lodging,18000\.00,USD,18000\.00,USD,Company card,no,no,ACME-2027,/);
  // Only its owner can ask for it.
  expect(await fetchAs(browser, address!, false)).toBe(401);
  expect(await fetchAs(browser, address!, true)).toBe(404);

  // By hand: the claims were submitted.
  await claims.getByRole("button", { name: "I’ve submitted these" }).click();
  await expect(shown(page.getByText("$240 submitted, not paid back yet.").first())).toBeVisible();
  await expect(costs.getByRole("link", { name: /^Team dinner/ })).toContainText("Submitted");

  expect(complaints).toEqual([]);
});

test("a trip splits by person, and the example plan says where it stands in sums that add up", async ({ page }) => {
  test.setTimeout(240_000);
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");

  // The example every account starts with: $4,280 paid and $362 still to pay, nine people, three
  // households. The headline's figures add up (4,280 + 362 = 4,642; 4,642 + 1,858 = 6,500), and
  // "a household" is what each of the other two really owes (P13, F50, T27).
  const example = await examplePlan(page);
  await page.goto(`${example}/money`);
  await expect(title(page)).toHaveText("$4,642 so far.");
  await expect(shown(page.getByText("$4,280 paid, $362 still to pay. About $1,410 a household. $1,858 left of $6,500."))).toBeVisible();
  const settle = section(page, "Settling up");
  await expect(settle.getByRole("heading", { name: /^The Seattle Hartleys owe you \$1,410\.4\d\.$/ })).toBeVisible();
  await expect(settle.getByRole("heading", { name: /^Dana and Chris owe you \$1,410\.4\d\.$/ })).toBeVisible();
  // A planned amount is there, set apart in words.
  await expect(section(page, "Costs").getByRole("link", { name: /^Heron & Oak Catering, \$362\. You’ll pay/ })).toContainText("Not paid yet");
  // The count beside the heading has its noun: "5 costs", never a bare "5" (A22).
  await expect(section(page, "Costs").getByText("5 costs", { exact: true })).toBeVisible();
  // On a computer Money keeps the rail and the wide column; adding a cost is a guided step (D13).
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(shown(page.locator("main"))).toHaveAttribute("data-layout", "list");
  await expect(page.locator("nav[data-shell-nav]")).toBeVisible();
  expect(Math.round((await shown(page.locator("main [class*=rounded-card]")).first().boundingBox())!.width)).toBe(720);
  await page.goto(`${example}/money/add`);
  await expect(shown(page.locator("main"))).toHaveAttribute("data-layout", "step");
  // the shell keeps two copies of the tabs (one for screens under a trip): neither may show here
  for (const tabs of await page.locator("nav[data-shell-nav]").all()) await expect(tabs).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${example}/money`);
  await expect(title(page)).toHaveText("$4,642 so far.");
  // The trip's Money tile says the same total, beside what is left of the budget.
  await page.goto(example);
  await expect(shown(page.locator(`a[href="${example}/money"]`))).toContainText("$4,642 so far");
  await page.goto(`${example}/money`);

  // A family's costs file is in a person's own words: what it cost, who paid, who shares it (F38).
  const costsLink = shown(page.getByRole("link", { name: "Download the costs" }));
  const [costsFile] = await Promise.all([page.waitForEvent("download"), costsLink.click()]);
  expect(costsFile.suggestedFilename()).toBe("hartley-family-christmas-costs.csv");
  const rows = (await readFile(await costsFile.path(), "utf8")).replace(/^﻿/, "").trim().split("\r\n");
  expect(rows[0]).toBe("Date,What,Note,Kind,Amount,Currency,Who paid,Shared between,Each share,Paid");
  expect(rows.find((row) => row.includes(",Vrbo,"))).toMatch(/^\d{4}-\d{2}-\d{2},Vrbo,"Lakeside house, 8 nights",Stay,3840\.00,USD,Lydia Hartley,The Minneapolis Hartleys; The Seattle Hartleys; Dana and Chris,1280\.00,yes$/);
  expect(rows.find((row) => row.includes(",UPS,"))).toContain(",Not shared,,yes");
  expect(rows.some((row) => row.endsWith(",not yet"))).toBe(true);

  // Take the house out of Money: its booking keeps its price, and Money offers it again, saying
  // how it would be shared BEFORE anything is saved, with the way to share it differently (F11).
  await section(page, "Costs").getByRole("link", { name: /^Vrbo, \$3,840/ }).click();
  await expect(title(page)).toHaveText("Vrbo");
  const removeSheet = page.getByRole("dialog", { name: "Remove Vrbo?" });
  await pressUntil(shown(page.getByRole("button", { name: "Remove it from Money" })), removeSheet);
  await removeSheet.getByRole("button", { name: /Yes, remove it/ }).click();
  await page.waitForURL(new RegExp(`${example}/money$`));
  const offer = section(page, "Booked, not in Money yet").getByRole("listitem").filter({ hasText: "$3,840" });
  await expect(offer).toContainText("Stay · booked. Split by household, between everyone coming.");
  await offer.getByRole("link", { name: /^Share it another way/ }).click();
  await page.waitForURL(/\/money\/add\?booking=[0-9a-z]{12}&step=2$/);
  await expect(title(page)).toHaveText("Who’s sharing it?");
  await expect(shown(page.getByRole("radio", { name: /Evenly, by household/ }))).toBeChecked();
  // By person: a household of five pays five shares, and a couple two.
  await shown(page.getByRole("radio", { name: /Evenly, by person/ })).check({ force: true });
  await expect(shown(page.getByText("That’s about $426.66 for each person."))).toBeVisible();
  await shown(page.getByRole("button", { name: "Add this cost" })).click();
  await page.waitForURL(new RegExp(`${example}/money$`));
  await expect(section(page, "Costs").getByRole("link", { name: /, \$3,840\. You paid, split evenly by person/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Booked, not in Money yet" })).toHaveCount(0);
  // The shares are no longer one figure, so no "a household" is claimed.
  await expect(shown(page.getByText("$4,280 paid, $362 still to pay. $1,858 left of $6,500."))).toBeVisible();

  // A cost that is not there is said plainly, inside the tool.
  await page.goto(`${example}/money/aaaaaaaaaaaa`);
  await expect(title(page)).toHaveText("That cost is no longer in Money.");

  // A trip: three people, split evenly by person, only some of them for one cost.
  const trip = await makeNewPlan(page, "template=trip", ["Sam Rivera", "Jo Park"]);
  await addCost(page, trip, {
    amount: "90",
    what: "Tram passes",
    split: async () => {
      await expect(shown(page.getByRole("radio", { name: /Evenly, by person/ }))).toBeChecked();
      await expect(shown(page.getByText("That’s $30.00 for each person."))).toBeVisible();
    },
  });
  await expect(title(page)).toHaveText("$90 so far.");
  const tripSettle = section(page, "Settling up");
  await expect(tripSettle.getByRole("heading", { name: "Sam owes you $30." })).toBeVisible();
  await expect(tripSettle.getByRole("heading", { name: "Jo owes you $30." })).toBeVisible();

  await addCost(page, trip, {
    amount: "40",
    what: "Museum",
    payer: "Sam",
    split: async () => {
      await shown(page.getByRole("radio", { name: /Only some of us/ })).check({ force: true });
      // Everyone starts ticked: take Jo out.
      await shown(page.getByRole("checkbox", { name: "Jo Park" })).uncheck({ force: true });
      await expect(shown(page.getByText("That’s $20.00 for each person."))).toBeVisible();
    },
  });
  await expect(section(page, "Costs").getByRole("link", { name: /^Museum, \$40\. Sam paid, split between you and Sam/ })).toBeVisible();
  // Sam is owed $20 for the museum and owes $30 for the tram: $10 to her. Jo still owes $30.
  await expect(tripSettle.getByRole("heading", { name: "Sam owes you $10." })).toBeVisible();
  await expect(tripSettle.getByRole("heading", { name: "Jo owes you $30." })).toBeVisible();

  // Mark both as paid: all settled, with each still in place to undo.
  await tripSettle.getByRole("button", { name: /^Mark as paid: Sam/ }).click();
  await expect(tripSettle.getByRole("heading", { name: /Sam owes you/ })).toHaveCount(0);
  await expect(tripSettle.getByRole("heading", { name: "Paid: $10 from Sam." })).toBeVisible();
  await tripSettle.getByRole("button", { name: /^Mark as paid: Jo/ }).click();
  await expect(tripSettle.getByRole("heading", { name: "All settled." })).toBeVisible();
  // Undo one: it is owed again.
  await tripSettle.getByText("See the 2 payments marked as paid").click();
  await tripSettle.getByRole("button", { name: "Undo: Jo paid you $30." }).click();
  await expect(tripSettle.getByRole("heading", { name: "Jo owes you $30." })).toBeVisible();

  expect(complaints).toEqual([]);
});
