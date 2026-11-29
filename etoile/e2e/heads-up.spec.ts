import { expect, test, type Locator, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// Heads up, as a person meets it in a phone-sized window.
//
// A fresh account starts with the example plan ("Hartley Family Christmas", 23 days out). Its
// one next thing, the minivan, is what "needs you": the gold card under "Needs you", the count
// on the Heads up tab, and Home's sentence all count that one thing. Under "Good to know" are
// the plan's own notes (two people have not replied; the box is on its way), which do not
// depend on any outside source, so the walks below use those.

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "America/Chicago", locale: "en-US" });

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

const group = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
/** One note's card, by a few words of its headline. */
const note = (within: Locator, headline: RegExp) => within.getByRole("article").filter({ has: within.page().getByRole("heading", { name: headline }) });

async function openHeadsUp(page: Page) {
  await page.goto("/heads-up");
  await expect(page.getByRole("heading", { level: 1, name: "Heads up" })).toBeVisible();
  // the list streams in behind its skeleton: wait for the first group
  await expect(group(page, "Needs you")).toBeVisible({ timeout: 30_000 });
}

test("the example's next thing is under Needs you with its button, the tab counts the same things, and the button opens the right tool", async ({ page }) => {
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  await openHeadsUp(page);

  await expect(page.getByText("Just one thing needs you. The rest is just good to know.")).toBeVisible();

  // One plan, one thing that needs her: the minivan, as the one gold card, with its one button.
  const needs = group(page, "Needs you");
  const cards = needs.getByRole("article");
  await expect(cards).toHaveCount(1);
  await expect(cards.first().getByRole("heading", { name: /Find the minivan\./ })).toBeVisible();
  await expect(cards.first().getByText("For Hartley Family Christmas")).toBeVisible();
  await expect(cards.first().getByText("From your plan")).toBeVisible();
  // It cannot be put away: it leaves when the thing itself is done.
  await expect(cards.first().getByRole("button", { name: /^Done/ })).toHaveCount(0);

  // The count on the Heads up tab is the number of cards under "Needs you".
  const tab = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /Heads up/ });
  await expect(tab).toHaveAttribute("aria-current", "page");
  const badge = tab.getByLabel(/needs? you$/);
  await expect(badge).toHaveText(String(await cards.count()));

  // The other groups hold notes, each saying why she sees it and where it came from.
  const good = group(page, "Good to know");
  await expect(note(good, /have not replied/)).toBeVisible();
  await expect(note(good, /Your box is on its way/).getByText("From your plan")).toBeVisible();

  // The gold card's button opens the tool for that thing.
  const button = cards.first().getByRole("link", { name: "Find a minivan" });
  await expect(button).toHaveAttribute("href", /^\/plans\/[^/]+\/car$/);
  await button.click();
  await expect(page).toHaveURL(/\/plans\/[^/]+\/car/);
  await expect(page.getByText("Hartley Family Christmas").first()).toBeVisible();

  expect(complaints, complaints.join("\n")).toEqual([]);
});

test("a note is put away, brought back with Undo where it stood, put away again and found in the list at the foot", async ({ page }) => {
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  await openHeadsUp(page);

  const good = group(page, "Good to know");
  const box = note(good, /Your box is on its way/);
  await expect(box).toBeVisible();
  const before = await good.getByRole("article").count();

  // Done: the card leaves, and a quiet strip stands where it was, with Undo.
  await box.getByRole("button", { name: /^Done/ }).click();
  await expect(box).toHaveCount(0);
  const strip = good.getByRole("status").filter({ hasText: "Put away." });
  await expect(strip).toContainText("Your box is on its way");
  await expect(good.getByRole("article")).toHaveCount(before - 1);
  // The keyboard's focus went with the card: it is on Undo now.
  await expect(strip.getByRole("button", { name: "Undo" })).toBeFocused();

  // Undo: it is back where it stood, and the strip is gone.
  await strip.getByRole("button", { name: "Undo" }).click();
  await expect(box).toBeVisible();
  await expect(strip).toHaveCount(0);
  await expect(good.getByRole("article")).toHaveCount(before);

  // Put away again, and it is in the list at the foot of the screen, with what she did.
  await box.getByRole("button", { name: /^Done/ }).click();
  await expect(box).toHaveCount(0);
  await page.getByText(/^What you put away \(1\)$/).click();
  const away = page.getByRole("list", { name: "What you put away" });
  await expect(away.getByText(/Your box is on its way/)).toBeVisible();
  await expect(away.getByText(/^Done · /)).toBeVisible();

  // And it comes back from there too.
  await away.getByRole("button", { name: /^Bring it back/ }).click();
  await expect(box).toBeVisible();
  await expect(page.getByText(/^What you put away/)).toHaveCount(0);

  // What is put away stays put away on the next visit.
  await box.getByRole("button", { name: /^Done/ }).click();
  await expect(box).toHaveCount(0);
  await page.reload();
  await expect(group(page, "Needs you")).toBeVisible({ timeout: 30_000 });
  await expect(note(group(page, "Good to know"), /Your box is on its way/)).toHaveCount(0);
  await expect(page.getByText(/^What you put away \(1\)$/)).toBeVisible();

  expect(complaints, complaints.join("\n")).toEqual([]);
});

test("Why am I seeing this? explains a note; a kind is stopped for the plan and turned back on", async ({ page }) => {
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");
  await openHeadsUp(page);

  const good = group(page, "Good to know");
  const replies = note(good, /have not replied/);
  await expect(replies).toBeVisible();

  // The explanation opens over the screen, says why and where from, and closes with Escape.
  await replies.getByRole("button", { name: "Why am I seeing this?" }).click();
  const sheet = page.getByRole("dialog", { name: "Why am I seeing this?" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(/From your plan\./)).toBeVisible();
  await expect(sheet.getByText(/Good to know|Worth a look|Important/).first()).toBeVisible();
  await expect(sheet.getByRole("button", { name: /Got it/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(replies.getByRole("button", { name: "Why am I seeing this?" })).toBeFocused();

  // "Not for me" puts this one note away; it is listed at the foot as that.
  const box = note(good, /Your box is on its way/);
  await box.getByRole("button", { name: "Why am I seeing this?" }).click();
  await page.getByRole("dialog", { name: "Why am I seeing this?" }).getByRole("button", { name: /Not for me/ }).click();
  await expect(box).toHaveCount(0);
  await expect(good.getByRole("status").filter({ hasText: "Put away." })).toBeVisible();

  // Stop the whole kind for this plan: its notes leave, and the strip says what was stopped.
  await replies.getByRole("button", { name: "Why am I seeing this?" }).click();
  await page.getByRole("dialog", { name: "Why am I seeing this?" }).getByRole("button", { name: /Stop notes about who’s coming/ }).click();
  await expect(replies).toHaveCount(0);
  await expect(good.getByRole("status").filter({ hasText: "are off" })).toContainText("Notes about who’s coming are off for Hartley Family Christmas.");

  // Both are in the list at the foot: the note she waved away, and the kind she stopped.
  await page.getByText(/^What you put away \(2\)$/).click();
  const away = page.getByRole("list", { name: "What you put away" });
  await expect(away.getByText(/^Not for me · /)).toBeVisible();
  await expect(away.getByText("Notes about who’s coming are off")).toBeVisible();

  // Turned back on from there, the note returns.
  await away.getByRole("button", { name: /^Show them again/ }).click();
  await expect(note(group(page, "Good to know"), /have not replied/)).toBeVisible();
  await expect(page.getByText("Notes about who’s coming are off")).toHaveCount(0);

  // The thing that needs her was never touched by any of this.
  await expect(group(page, "Needs you").getByRole("article")).toHaveCount(1);

  expect(complaints, complaints.join("\n")).toEqual([]);
});

test("with no plans at all, Heads up says all clear and how to switch it on, and Your sky is waiting", async ({ page }) => {
  const complaints = watchConsole(page);
  await signUpFreshAccount(page, "Lydia Hartley");

  // Remove the example, from its own screen (found through Your sky's one button).
  await page.goto("/you/sky");
  const tripHref = await page.getByRole("link", { name: "Open Hartley Family Christmas" }).getAttribute("href");
  await page.goto(tripHref!);
  await page.getByRole("button", { name: "Remove the example" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Yes, remove it/ }).click();
  await expect(page).not.toHaveURL(new RegExp(`${tripHref}$`));

  // Nothing to watch: one calm line, what Heads up is for, and the one button that fixes it.
  await page.goto("/heads-up");
  await expect(page.getByRole("heading", { level: 1, name: "Heads up" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "All clear." })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Nothing needs you right now.", { exact: true })).toBeVisible();
  await expect(page.getByText("Heads up watches weather, airports, holidays and deadlines for your plans. Make a plan to switch it on.")).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Plan something new" })).toHaveAttribute("href", "/plans/new");
  // No groups, nothing put away, and no count on the tab.
  await expect(page.getByRole("region", { name: /Needs you|Good to know|In the news/ })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /Heads up/ }).getByLabel(/needs? you$/)).toHaveCount(0);

  // And her sky has nothing coming to wait for: the button plans something.
  await page.goto("/you/sky");
  await expect(page.getByRole("heading", { level: 1, name: "Nothing here yet. It’s waiting." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Plan something new" })).toHaveAttribute("href", "/plans/new");

  expect(complaints, complaints.join("\n")).toEqual([]);
});
