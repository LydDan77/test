import { expect, test, type Page } from "./support/test";
import { signUpFreshAccount } from "./support/account";

// The design system, in a browser (the galleries at /dev/kit and /dev/sky).
//
// Unit tests render these components to a string; nothing there presses a key or hydrates a
// page. This spec covers what only a browser shows: the tabs stepping aside for a screen that
// stands alone (a race that once left them over a flow's main button), Home's plate keeping
// its drawn height on a wide screen, the weight of a kept trip's name, and the client
// behaviours (the sheet, a place field, the stepper, a busy button, copy, the toast, the theme).
//
// The second half is the review's findings about the shared parts, each pinned where a person
// would meet it: a sheet's Close button and a question that deletes (A2, A4), where the
// keyboard goes after a page change, a vanished button, a mistake and a changed step (A3, A5,
// A6), the tab's name (A8), the step line (D23), a tool on a computer (D13), a star coming on
// as a screen arrives (D3), and the smaller ones.

// The galleries exist only in development: a production build answers 404 for /dev.
test.skip(process.env.E2E_MODE !== "dev", "the galleries under /dev are not served in production");

/** Fails the test if the page logs a hydration mismatch. */
function watchHydration(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /hydrat/i.test(message.text())) seen.push(message.text().slice(0, 300));
  });
  return seen;
}

test("a screen that stands alone never shows the tabs: twenty loads of a flow, phone and wide", async ({ browser }) => {
  test.setTimeout(180_000);
  for (let load = 0; load < 20; load++) {
    const context = await browser.newContext({ viewport: load % 2 === 0 ? { width: 390, height: 844 } : { width: 1440, height: 900 } });
    const page = await context.newPage();
    const mismatches = watchHydration(page);
    await page.goto("/dev/kit/shell/flow");
    const action = page.getByRole("link", { name: "That’s right" });
    await expect(action).toBeVisible();
    // once the page is alive the screen has counted itself on <html>
    await expect(page.locator("html")).toHaveAttribute("data-bare", "1");
    const nav = page.locator("nav[data-shell-nav]");
    await expect(nav, `load ${load + 1}`).toBeHidden();
    // and nothing lies over the step's one main button
    const box = (await action.boundingBox())!;
    const onTop = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("a")?.textContent ?? null, [box.x + box.width / 2, box.y + box.height / 2]);
    expect(onTop, `load ${load + 1}`).toContain("That’s right");
    expect(mismatches, mismatches.join("\n")).toEqual([]);
    await context.close();
  }
});

test("the tabs come back when the flow is left, and the keyboard meets the rail in the order the eye does", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dev/kit/shell");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav).toBeVisible();
  await page.getByRole("link", { name: "Find a minivan" }).click();
  await expect(page).toHaveURL("/dev/kit/shell/flow");
  await expect(page.locator("nav[data-shell-nav]")).toBeHidden();
  await page.getByRole("link", { name: "Close" }).click();
  await expect(page).toHaveURL("/dev/kit/shell");
  await expect(nav).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-bare");

  // Tab from the top: the skip link, the wordmark, the four tabs, and "Plan something new" last.
  await page.reload();
  const order: string[] = [];
  for (let stop = 0; stop < 7; stop++) {
    await page.keyboard.press("Tab");
    order.push(await page.evaluate(() => (document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent ?? "").trim()));
  }
  expect(order).toEqual(["Skip to the page", "Étoile, home", "Home", "Trips", "Heads up", "You", "Plan something new"]);
  // the skip link steps over them all, to the page
  for (let stop = 0; stop < 6; stop++) await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("link", { name: "Skip to the page" })).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("MAIN");
});

test("Home's plate keeps its drawn height at every width, and its figure is fitted to its box", async ({ page }) => {
  // drawn: 343 on a phone; 470 from 960 (home-1024.png, home-1280.png); 542 beside the clocks from 1340
  for (const [width, height] of [
    [390, 343],
    [1024, 470],
    [1280, 470],
    [1440, 542],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/dev/sky/home");
    const plate = page.locator(".sk-hero").first();
    await expect(plate.locator(".sk-stars.is-fitted")).toHaveCount(1);
    const box = (await plate.boundingBox())!;
    expect(Math.round(box.height), `plate at ${width}`).toBeGreaterThanOrEqual(height);
    expect(Math.round(box.height), `plate at ${width}`).toBeLessThanOrEqual(height + 1);
    // the picture is drawn for its real box, not stretched from the phone's
    const drawn = await plate.locator(".sk-stars > svg").evaluate((svg) => [Number(svg.getAttribute("width")), Number(svg.getAttribute("height")), svg.getBoundingClientRect().width, svg.getBoundingClientRect().height].map(Math.round));
    expect(drawn[0]).toBe(drawn[2]);
    expect(drawn[1]).toBe(drawn[3]);
  }
});

test("on skies, Fraunces lines keep what the design gave them; Your sky is night from edge to edge", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/dev/sky/your-sky");
  const style = (selector: string) => page.locator(selector).first().evaluate((el) => ({ weight: getComputedStyle(el).fontWeight, style: getComputedStyle(el).fontStyle, family: getComputedStyle(el).fontFamily }));
  // a kept trip's name is italic 400 (DESIGN.md section 3), large and in the gallery of earlier trips
  expect(await style(".sk-keepsake-name")).toMatchObject({ weight: "400", style: "italic" });
  expect((await style(".sk-keepsake-name")).family).toContain("Fraunces");
  for (const name of await page.locator(".sk-past-name").all()) expect(await name.evaluate((el) => getComputedStyle(el).fontWeight + " " + getComputedStyle(el).fontStyle)).toBe("400 italic");
  // the page behind the 430px column is night too, in the light theme, and the tabs are away
  await expect(page.locator("html")).toHaveAttribute("data-night", "1");
  expect(await page.evaluate(() => [getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.body).backgroundColor])).toEqual(["rgb(5, 9, 25)", "rgb(5, 9, 25)"]);

  await page.goto("/dev/sky/trip");
  const cover = await page.locator(".sk-cover-name").evaluate((el) => ({ spacing: parseFloat(getComputedStyle(el).letterSpacing), size: parseFloat(getComputedStyle(el).fontSize) }));
  expect(cover.spacing / cover.size).toBeCloseTo(-0.018, 3);
  expect(await page.locator(".sk-cover-count b").evaluate((el) => getComputedStyle(el).fontWeight)).toBe("600");
  // leaving Your sky gave the page its paper back
  await expect(page.locator("html")).not.toHaveAttribute("data-night");
});

test("a time standing on its own is read out in words, and the picture a clock shows is one sentence", async ({ page }) => {
  await page.goto("/dev/kit");
  const lockup = page.locator("time.sk-lockup").first();
  await expect(lockup).toBeVisible();
  // no label on the <time> (it is not allowed there): the words are inside it
  expect(await lockup.getAttribute("aria-label")).toBeNull();
  expect(await lockup.evaluate((el) => el.querySelector(".sr-only")?.textContent)).toMatch(/^\d{1,2}:\d\d [AP]M, \d{4} in 24-hour time$/);
  expect(await lockup.evaluate((el) => [...el.querySelectorAll(":scope > span:not(.sr-only)")].every((span) => span.getAttribute("aria-hidden") === "true"))).toBe(true);
});

test("the sheet: opened and closed by keyboard, focus held inside and given back", async ({ page }) => {
  await page.goto("/dev/kit/flow");
  const opener = page.getByRole("button", { name: "Open the sheet" });
  await opener.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Did you book it?" });
  await expect(sheet).toBeVisible();
  // focus goes to the first answer, the likely one
  await expect(sheet.getByRole("button", { name: /Yes, I booked it/ })).toBeFocused();
  // Tab never reaches the page behind the sheet: the focus is in the sheet, or has stepped out
  // to the browser's own bar and comes back into the sheet
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest("dialog"))).toBe(true);
  }
  expect(await page.evaluate(() => (document.querySelector("dialog[open]") as HTMLDialogElement | null)?.matches(":modal"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();
  // and an answer closes it too
  await page.keyboard.press("Enter");
  await sheet.getByRole("button", { name: /Still looking/ }).press("Enter");
  await expect(sheet).toBeHidden();
  await expect(page.getByText("You answered: Still looking.")).toBeVisible();
});

test("a place is chosen with the arrow keys, and the row they are on stays in view", async ({ page }) => {
  await signUpFreshAccount(page); // the place search answers only to someone signed in
  await page.goto("/dev/kit");
  const field = page.getByRole("combobox", { name: "Where to?" }).first();
  await field.click();
  await field.pressSequentially("Orl", { delay: 30 });
  const list = page.getByRole("listbox", { name: "Where to?" }).first();
  await expect(list.getByRole("option").first()).toBeVisible();
  const count = await list.getByRole("option").count();
  // the sentence above the rows, when there is one, is not inside the listbox: only options are
  expect(await list.evaluate((el) => [...el.children].every((child) => child.getAttribute("role") === "option"))).toBe(true);
  // Up from the first row goes to the last: it must be scrolled into view, inside the list
  await field.press("ArrowUp");
  const last = list.getByRole("option").nth(count - 1);
  await expect(last).toHaveAttribute("aria-selected", "true");
  const seen = await last.evaluate((row) => {
    const box = row.getBoundingClientRect();
    const frame = row.parentElement!.getBoundingClientRect();
    return box.top >= frame.top - 1 && box.bottom <= frame.bottom + 1;
  });
  expect(seen).toBe(true);
  await field.press("ArrowDown"); // round to the first again
  await expect(list.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  const chosen = (await list.getByRole("option").first().locator("span").first().innerText()).trim();
  await field.press("Enter");
  await expect(list).toBeHidden();
  await expect(field).toBeFocused();
  expect(await field.inputValue()).toContain(chosen.split(",")[0]);
  // the place itself went into the form, with its time zone
  expect(await page.locator('input[type="hidden"][name="kit-place"]').inputValue()).toContain('"tz"');
});

test("the stepper keeps the focus at its limit, shows its own ring, and says the count", async ({ page }) => {
  await page.goto("/dev/kit");
  const group = page.locator("label, div").filter({ has: page.locator('input[name="kit-people"]') }).last();
  const input = page.locator('input[name="kit-people"]');
  const fewer = group.getByRole("button", { name: "One fewer person" });
  await expect(input).toHaveValue("9");
  await fewer.focus();
  for (let press = 0; press < 12; press++) await page.keyboard.press("Enter");
  await expect(input).toHaveValue("1");
  // at the limit it says so, ignores the press and still has the focus (it is not disabled)
  await expect(fewer).toHaveAttribute("aria-disabled", "true");
  await expect(fewer).toBeFocused();
  expect(await fewer.evaluate((button) => (button as HTMLButtonElement).disabled)).toBe(false);
  await expect(group.getByRole("status")).toHaveText("1 person");
  await group.getByRole("button", { name: "One more person" }).press("Enter");
  await expect(input).toHaveValue("2");
  await expect(group.getByRole("status")).toHaveText("2 people");
  // the number field shows the ring on its wrapper
  await input.focus();
  await page.keyboard.press("ArrowUp");
  const ring = await input.evaluate((el) => {
    const wrapper = el.parentElement!;
    return { style: getComputedStyle(wrapper).outlineStyle, width: getComputedStyle(wrapper).outlineWidth };
  });
  expect(ring).toEqual({ style: "solid", width: "3px" });
});

test("a busy button keeps the focus and ignores the press; copy and the toast are said aloud; the theme can be chosen", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/dev/kit");

  // the second of the two buttons that can say "Opening Kayak…": the first is the busy state standing still
  const busy = page.locator("button").filter({ hasText: "Opening Kayak…" }).nth(1);
  await expect(busy).not.toHaveAttribute("aria-busy", "true");
  // a press before React has the button is a press on nothing (the first visit after the server starts compiles the page)
  await alive(busy);
  await busy.focus();
  await page.keyboard.press("Enter");
  await expect(busy).toHaveAttribute("aria-busy", "true");
  await expect(busy).toHaveAttribute("aria-disabled", "true");
  await expect(busy).toBeFocused();
  await page.keyboard.press("Enter"); // swallowed
  await expect(busy).toBeFocused();
  await expect(busy).not.toHaveAttribute("aria-busy", "true", { timeout: 6000 });
  await expect(busy).toBeFocused();

  const copy = page.getByRole("button", { name: "Copy confirmation: K7QX2M" });
  await copy.press("Enter");
  await expect(copy).toContainText("Copied");
  await expect(page.getByRole("status").filter({ hasText: "Confirmation copied." })).toHaveCount(1);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("K7QX2M");

  await page.getByRole("button", { name: "Say “Your minivan is booked.”" }).press("Enter");
  const toast = page.getByRole("status").filter({ hasText: "Your minivan is booked." });
  await expect(toast).toBeVisible();
  // the words are whole: nothing is cut with an ellipsis
  expect(await toast.locator("span").last().evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await expect(toast).toBeHidden({ timeout: 6000 });

  const theme = page.getByRole("group", { name: "Theme" });
  await theme.getByRole("button", { name: /^Dark/ }).press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await theme.getByRole("button", { name: /^Match my phone/ }).press("Enter");
  await expect(page.locator("html")).not.toHaveAttribute("data-theme");
});

test("large text and a contrast theme: nothing is cut in a flow's bar, and every edge is still drawn", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => (document.documentElement.style.fontSize = "200%")));
  await page.goto("/dev/kit/flow");
  const bar = page.locator("main header").first();
  const names = await bar.locator("span.block").evaluateAll((spans) => spans.map((span) => ({ cut: span.scrollWidth > span.clientWidth + 1, top: span.getBoundingClientRect().top, bottom: span.getBoundingClientRect().bottom })));
  const box = (await bar.boundingBox())!;
  for (const name of names) {
    expect(name.cut).toBe(false);
    expect(name.top).toBeGreaterThanOrEqual(box.y);
    expect(name.bottom).toBeLessThanOrEqual(box.y + box.height + 1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // forced colours remove every box-shadow and background: a field and a button keep an outline
  const forced = await page.context().browser()!.newContext({ forcedColors: "active", viewport: { width: 390, height: 844 } });
  const kit = await forced.newPage();
  await kit.goto("/dev/kit");
  const outline = (locator: ReturnType<Page["locator"]>) => locator.evaluate((el) => getComputedStyle(el).outlineStyle + " " + getComputedStyle(el).outlineWidth);
  expect(await outline(kit.locator('input[type="text"]').first())).toBe("solid 1px");
  expect(await outline(kit.getByRole("button", { name: "Paste confirmation" }).first())).toBe("solid 1px");
  await forced.close();
});

// ================================================================================================
// The review's findings about the shared parts.

/**
 * Opens a page and waits until it is alive. These tests press keys the moment a page is up; on
 * a server that has just been restarted the scripts can be a second behind the picture, and a
 * key pressed before them is a key pressed on nothing.
 */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

/** Waits until React has taken this element over: from then on a press is a press. */
async function alive(target: ReturnType<Page["locator"]>): Promise<void> {
  await expect(target).toBeVisible();
  await expect.poll(() => target.evaluate((element) => Object.keys(element).some((key) => key.startsWith("__reactProps$"))), { timeout: 15_000 }).toBe(true);
}

/** What has the keyboard, by its accessible words. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    return active ? `${active.tagName}:${(active.getAttribute("aria-label") ?? active.textContent ?? "").replace(/\s+/g, " ").trim()}` : "none";
  });

test("a question that deletes opens with the keyboard on the question: Enter twice deletes nothing (A2)", async ({ page }) => {
  await open(page, "/dev/kit");
  const opener = page.getByRole("button", { name: "Delete this plan" });
  await alive(opener);
  await opener.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Delete this plan for good?" });
  await expect(sheet).toBeVisible();
  // the second press of a double press, and a third for good measure
  await page.waitForTimeout(400);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(sheet).toBeVisible();
  await expect(page.getByText("The plan is still here.", { exact: false })).toBeVisible();
  // the keyboard is on the question, which cannot be pressed; the answers follow, then Close
  expect(await focused(page)).toBe("H2:Delete this plan for good?");
  await page.keyboard.press("Tab");
  await expect(sheet.getByRole("button", { name: /Yes, delete it/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(sheet.getByRole("button", { name: /Keep it/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(sheet.getByRole("button", { name: "Close" })).toBeFocused();
  // deliberately choosing "Yes" still works
  await sheet.getByRole("button", { name: /Yes, delete it/ }).press("Enter");
  await expect(sheet).toBeHidden();
  await expect(page.getByText("The plan was deleted.")).toBeVisible();

  // a double click on the button that opens a sheet opens it, and answers nothing
  await page.reload();
  await alive(page.getByRole("button", { name: "Open the sheet" }));
  await page.getByRole("button", { name: "Open the sheet" }).dblclick();
  await expect(page.getByRole("dialog", { name: "Did you book it?" })).toBeVisible();
  await page.waitForTimeout(700);
  await expect(page.getByRole("dialog", { name: "Did you book it?" })).toBeVisible();
  await expect(page.getByText(/^You answered/)).toHaveCount(0);
});

test("a sheet has a Close button, in reach with large text on a small phone (A4)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/dev/kit");
  const opener = page.getByRole("button", { name: "Delete this plan" });
  await alive(opener);
  await opener.click();
  const sheet = page.getByRole("dialog", { name: "Delete this plan for good?" });
  const close = sheet.getByRole("button", { name: "Close" });
  await expect(close).toBeVisible();
  const box = (await close.boundingBox())!;
  expect(Math.round(box.width)).toBeGreaterThanOrEqual(44);
  expect(Math.round(box.height)).toBeGreaterThanOrEqual(44);
  await close.click();
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();

  // 200% text on a 320 by 640 phone: the paper fills the screen, and the button is still there to press
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  await page.getByRole("button", { name: "Open the sheet" }).click();
  const tall = page.getByRole("dialog", { name: "Did you book it?" });
  const pinned = tall.getByRole("button", { name: "Close" });
  await expect(pinned).toBeVisible();
  // scroll the words to their end: the button has not moved, and nothing lies over it
  await tall.locator("[data-sheet-body]").evaluate((body) => body.parentElement!.scrollTo(0, 9999));
  const at = (await pinned.boundingBox())!;
  expect(at.y).toBeGreaterThanOrEqual(0);
  expect(at.y + at.height).toBeLessThanOrEqual(640);
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label") ?? null, [at.x + at.width / 2, at.y + at.height / 2])).toBe("Close");
  await pinned.click();
  await expect(tall).toBeHidden();
});

test("after a page change the keyboard is on the new page's heading, and the tab has its name (A3, A8)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, "/dev/kit/shell");
  await expect(page).toHaveTitle("The kit: the shell · Étoile");
  // the first page of a visit is left alone: the browser announces that one itself
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

  await alive(page.getByRole("link", { name: "Find a minivan" }));
  await page.getByRole("link", { name: "Find a minivan" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/dev/kit/shell/flow");
  await expect(page.getByRole("heading", { name: "When do you need the car?", level: 1 })).toBeFocused();
  // the tab is named from the flow's bar: the tool, the trip, the app
  await expect(page).toHaveTitle("Rental car · Hartley Family Christmas · Étoile");
  // a heading that takes the focus is not a tab stop and shows no ring
  expect(await page.evaluate(() => [document.activeElement?.getAttribute("tabindex"), getComputedStyle(document.activeElement!).outlineStyle])).toEqual(["-1", "none"]);
  // the next Tab press starts at the top of the page's own content, not on nothing
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Change pick up" })).toBeFocused();

  // a link pressed in the rail, which stays on screen: the keyboard still goes to the new page
  await page.goBack();
  await expect(page.getByRole("heading", { name: "A screen with tabs", level: 1 })).toBeFocused();
  await expect(page).toHaveTitle("The kit: the shell · Étoile");
  await page.goForward();
  await expect(page.getByRole("heading", { name: "When do you need the car?", level: 1 })).toBeFocused();
  await expect(page).toHaveTitle("Rental car · Hartley Family Christmas · Étoile");

  // the framework's own announcer, which named the page just left, is switched off
  expect(await page.evaluate(() => [...document.querySelectorAll("next-route-announcer")].every((el) => getComputedStyle(el).display === "none"))).toBe(true);
});

test("a flow's tab is named on a first load too, before and after its scripts run (A8)", async ({ page, browser }) => {
  await page.goto("/dev/kit/shell/flow");
  await expect(page).toHaveTitle("Rental car · Hartley Family Christmas · Étoile");
  // Opened directly, the document holds the screen's title twice (once from the server, once
  // from the browser). They must not take turns at being first: that once hung the page the
  // moment it was left. Leaving works, and the tab takes the next page's name.
  await alive(page.getByRole("link", { name: "Close" }));
  await page.getByRole("link", { name: "Close" }).click();
  await expect(page).toHaveURL("/dev/kit/shell");
  await expect(page).toHaveTitle("The kit: the shell · Étoile");
  expect(await page.evaluate(() => 1 + 1)).toBe(2); // the page still answers
  // the gallery's own specimens of the bar leave the tab alone
  await open(page, "/dev/kit");
  await expect(page).toHaveTitle("The kit · Étoile");
  // with no scripts the screen's own title is in the document all the same
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const still = await plain.newPage();
  await still.goto("/dev/kit/shell/flow");
  expect(await still.locator("title[data-tab-title]").first().evaluate((el) => el.textContent)).toBe("Rental car · Hartley Family Christmas · Étoile");
  await plain.close();
});

test("when the pressed button is gone, or was switched off while it worked, the keyboard is not left on nothing (A6)", async ({ page }) => {
  await open(page, "/dev/kit/focus");
  // replaced by another button: the keyboard goes to the page's heading
  await alive(page.getByRole("button", { name: "Put the page up" }));
  await page.getByRole("button", { name: "Put the page up" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("It’s up now.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Paste your confirmation.", level: 1 })).toBeFocused();
  await page.keyboard.press("Tab"); // and Tab goes on from there

  // switched off while it works: when it is back, so is the keyboard, on its new words
  const coming = page.getByRole("button", { name: "We’re coming" });
  await coming.focus();
  await page.keyboard.press("Enter");
  const done = page.getByRole("button", { name: "You’re coming" });
  await expect(done).toBeVisible();
  await expect(done).toBeFocused();
  await expect(done).toHaveAttribute("aria-pressed", "true");

  // she has gone her own way: nothing takes the keyboard back
  await page.getByRole("button", { name: "Share it" }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  const went = await focused(page);
  await page.waitForTimeout(400);
  expect(await focused(page)).toBe(went);
});

test("a mistake is spoken, and the keyboard is put on the field that needs fixing (A5)", async ({ page }) => {
  await open(page, "/dev/kit/focus");
  const form = page.locator("form").filter({ has: page.getByLabel("Confirmation", { exact: true }) });
  const send = form.getByRole("button", { name: "Fill in the rest" });
  const whose = form.getByLabel("Whose booking");
  const pasted = form.getByLabel("Confirmation", { exact: true });

  await alive(send);
  await send.focus();
  await page.keyboard.press("Enter");
  // each sentence is an alert under its field, and the first wrong field has the keyboard
  await expect(form.getByRole("alert").filter({ hasText: "Say whose booking it is." })).toBeVisible();
  await expect(form.getByRole("alert").filter({ hasText: "Paste the confirmation first." })).toBeVisible();
  await expect(whose).toBeFocused();
  await expect(whose).toHaveAttribute("aria-invalid", "true");

  // one fixed: the keyboard goes to the next one that is wrong
  await page.keyboard.type("Lydia");
  await send.focus();
  await page.keyboard.press("Enter");
  await expect(pasted).toBeFocused();
  // the same mistake again, in the same words: it is a new answer all the same
  await send.focus();
  await page.keyboard.press("Enter");
  await expect(form.getByText("Tried 3 times.")).toBeVisible();
  await expect(pasted).toBeFocused();
  // typing in a field is never interrupted: the sentence changes under her and she stays put
  await page.keyboard.type("hello there, see you saturday");
  await page.keyboard.press("Enter"); // a new line in the box, not a send
  await expect(pasted).toBeFocused();
  await send.focus();
  await page.keyboard.press("Enter");
  await expect(form.getByRole("alert").filter({ hasText: "We couldn’t find a confirmation number in that." })).toBeVisible();
  await expect(pasted).toBeFocused();
  // put right, it goes through, and nothing is left marked wrong
  await pasted.fill("Confirmation K7QX2M, Hertz");
  await send.focus();
  await page.keyboard.press("Enter");
  await expect(form.getByText("Read. Nothing was wrong.")).toBeVisible();
  await expect(form.locator('[aria-invalid="true"]')).toHaveCount(0);
});

test("a step that changes in place is read out, and Tab starts at its top (A6)", async ({ page }) => {
  await open(page, "/dev/kit/focus");
  const next = page.getByRole("link", { name: "Fill in the rest" });
  await alive(next);
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/dev/kit/focus?step=2");
  // the address's path has not changed, and the pinned button is the same button: the new question takes the keyboard
  await expect(page.getByRole("heading", { name: "Check what we found.", level: 1 })).toBeFocused();
  await page.keyboard.press("Tab");
  // …so the fields to check are met first, not skipped on the way to "Save the booking"
  await expect(page.getByLabel("Confirmation number")).toBeFocused();
});

test("the step line stays one row on a phone, whatever its names (D23)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/dev/kit");
  const lines = page.locator("#flow ol");
  const read = () =>
    lines.evaluateAll((all) =>
      all.map((ol) => ({
        names: [...ol.querySelectorAll("li")].map((li) => li.textContent!.replace("Done: ", "").replace(/^\d/, "")),
        rows: new Set([...ol.children].map((li) => Math.round(li.getBoundingClientRect().top))).size,
        shown: [...ol.querySelectorAll("li")].filter((li) => li.lastElementChild!.getBoundingClientRect().width > 1).map((li) => li.lastElementChild!.textContent!.replace("Done: ", "")),
        current: ol.querySelector('[aria-current="step"]')!.lastElementChild!.textContent!,
        fits: ol.scrollWidth <= ol.clientWidth + 1,
      })),
    );
  const before = await read();
  expect(before.length).toBeGreaterThanOrEqual(8);
  for (const line of before) {
    expect(line.rows, line.names.join(" · ")).toBe(1);
    expect(line.fits, line.names.join(" · ")).toBe(true);
    // the current step's name is always there
    expect(line.shown, line.names.join(" · ")).toContain(line.current);
  }
  // names that fit are all shown; names that do not leave only the current one
  expect(before.find((line) => line.names.join() === "Your trip,Search,Save it")!.shown).toEqual(["Your trip", "Search", "Save it"]);
  for (const line of before.filter((l) => l.names.includes("Who lands when") || l.names.includes("Choose what shows"))) expect(line.shown, line.names.join(" · ")).toEqual([line.current]);
  // every name is still there for a screen reader
  await expect(page.getByRole("list", { name: "Step 2 of 3" }).filter({ hasText: "Choose rides" }).getByRole("listitem")).toHaveText(["Done: Who lands when", "2Choose rides", "3Tell everyone"]);

  // in a wider column the same long names have their room again
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/dev/kit/shell/list");
  await page.setViewportSize({ width: 390, height: 844 });
  // …and with large text even short names give way rather than wrap
  await open(page, "/dev/kit");
  await page.evaluate(() => (document.documentElement.style.fontSize = "150%"));
  for (const line of await read()) expect(line.fits, line.names.join(" · ")).toBe(true);
});

test("on a computer a guided step stands on a card and a list tool keeps the rail (D13)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const nav = page.locator("nav[data-shell-nav]");
  const box = async (selector: string) => {
    const b = (await page.locator(selector).first().boundingBox())!;
    return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) };
  };

  // a guided step: no rail, a card 430 + 2 x 32 wide in the middle of the window, with an edge
  await page.goto("/dev/kit/shell/flow");
  await expect(page.getByRole("heading", { name: "When do you need the car?", level: 1 })).toBeVisible();
  await expect(nav).toBeHidden();
  const card = await box("main");
  expect(card.width).toBe(494);
  expect(card.x).toBe((1440 - 494) / 2);
  expect(card.y).toBe(40);
  const look = await page.locator("main").first().evaluate((el) => ({ radius: getComputedStyle(el).borderTopLeftRadius, shadow: getComputedStyle(el).boxShadow }));
  expect(look.radius).toBe("28px");
  expect(look.shadow).not.toBe("none");
  // its one main button is inside the card, at its foot
  const action = (await page.getByRole("link", { name: "That’s right" }).boundingBox())!;
  expect(action.x).toBeGreaterThanOrEqual(card.x + 32);
  expect(action.x + action.width).toBeLessThanOrEqual(card.x + card.width - 32 + 1);
  expect(action.y + action.height).toBeLessThanOrEqual(card.y + card.height);

  // a list tool: the rail stays, and the screen lays out in the 720 column beside it
  await page.goto("/dev/kit/shell/list");
  await expect(page.getByRole("heading", { name: "Nine days, hour by hour.", level: 1 })).toBeVisible();
  await expect(nav).toBeVisible();
  expect((await box("nav[data-shell-nav]")).width).toBe(264);
  const column = (await page.getByRole("heading", { name: "Nine days, hour by hour.", level: 1 }).boundingBox())!;
  expect(Math.round(column.x)).toBe(264 + (1440 - 264 - 720) / 2);
  expect(Math.round((await page.locator("main [class*=rounded-card]").first().boundingBox())!.width)).toBe(720);
  // the page is named in the tab, and the rail is there from the server's own HTML (no flash)
  await expect(page).toHaveTitle("Schedule · Hartley Family Christmas · Étoile");

  // on a phone both stand alone: no tab bar under either
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(nav).toBeHidden();
  await page.goto("/dev/kit/shell/flow");
  await expect(nav).toBeHidden();
  await open(page, "/dev/kit/shell");
  await expect(nav).toBeVisible();
});

test("on a computer Your sky is the whole window, with the earlier trips three and four to a row (D13)", async ({ page }) => {
  const columns = () => page.locator(".sk-pasts").evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(" ").length);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dev/sky/your-sky");
  await expect(page.locator(".sk-yoursky .sk-sky svg")).toBeVisible();
  // the sky itself, horizon and all, runs from edge to edge
  await expect.poll(async () => Math.round((await page.locator(".sk-yoursky .sk-sky").boundingBox())!.width)).toBe(1440);
  await expect.poll(async () => page.locator(".sk-yoursky .sk-sky svg").getAttribute("viewBox")).toMatch(/^0 0 1440 /);
  expect(await columns()).toBe(4);
  // the newest figure keeps a column in the middle
  const newest = (await page.locator(".sk-keepsake").boundingBox())!;
  expect(Math.round(newest.width)).toBe(560);
  expect(Math.round(newest.x)).toBe((1440 - 560) / 2);
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect.poll(columns).toBe(3);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(columns).toBe(2);
  // before the first trip is kept: the headline is two sentences on two lines
  await page.goto("/dev/sky/your-sky/empty");
  const lines = await page.locator(".sk-yoursky h1 .sk-line").evaluateAll((spans) => spans.map((span) => [span.textContent!.trim(), Math.round(span.getBoundingClientRect().top)] as const));
  expect(lines.map(([words]) => words)).toEqual(["Nothing here yet.", "It’s waiting."]);
  expect(lines[1][1]).toBeGreaterThan(lines[0][1]);
});

test("a star lit just before the screen opened is seen coming on (D3)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/dev/sky/lit");
  const cover = page.locator(".sk-cover .sk-stars");
  // the cover does not draw itself in: it stands complete, and the car's star alone blooms
  await expect(cover).toHaveClass(/is-arriving/);
  await expect(cover.locator(".cs-draw")).toHaveCount(0);
  const car = cover.locator('.cs-star[data-star="car"]');
  await expect(car).toHaveClass(/is-lit/);
  await expect(car).toHaveClass(/is-fresh/);
  expect(await car.evaluate((star) => getComputedStyle(star).animationName)).toBe("sk-bloom");
  expect(await cover.locator(".cs-star.is-fresh").count()).toBe(1);
  // the card under it says it is done, and counts now that the count is known
  const done = page.getByRole("link", { name: /The car’s star is lit\./ });
  await expect(done).toContainText("2 things left.");
  await expect(page.getByRole("link", { name: "This lights the car’s star." })).toBeVisible();
  // the tile of the tool she settled glows once
  expect(await page.getByRole("link", { name: /^Car/ }).evaluate((tile) => getComputedStyle(tile).animationName)).toBe("glow");
  // when the bloom is over the star is simply lit: nothing goes on moving
  await expect(car).not.toHaveClass(/is-fresh/, { timeout: 8000 });
  await expect(cover).not.toHaveClass(/is-arriving/);
  await expect(car).toHaveClass(/is-lit/);

  // with reduced motion everything is simply lit, at once
  const calm = await page.context().browser()!.newContext({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
  const quiet = await calm.newPage();
  await quiet.goto("/dev/sky/lit");
  const still = quiet.locator('.sk-cover .cs-star[data-star="car"]');
  await expect(still).toHaveClass(/is-lit/);
  expect(await still.evaluate((star) => [getComputedStyle(star).animationName, getComputedStyle(star).opacity])).toEqual(["none", "1"]);
  await calm.close();
});

test("a place field in a sheet has room for its list, and a search that never answers gives up (F7, A25)", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signUpFreshAccount(page); // the airport search answers only to someone signed in
  await open(page, "/dev/kit");
  await alive(page.getByRole("button", { name: "Change flying from" }));
  await page.getByRole("button", { name: "Change flying from" }).click();
  const sheet = page.getByRole("dialog", { name: "Where are you flying from?" });
  await expect(sheet).toBeVisible();
  // the sheet stands tall from the start: its paper nearly fills the screen
  const paper = (await sheet.locator("> div").boundingBox())!;
  expect(Math.round(paper.height)).toBe(844 - 24);
  const field = sheet.getByRole("combobox", { name: "Flying from" });
  await field.click();
  await field.pressSequentially("chicago", { delay: 20 });
  const options = sheet.getByRole("option");
  await expect(options.first()).toBeVisible();
  // at least three airports can be read and pressed, whole, above the foot of the screen
  const whole = await options.evaluateAll((rows) => rows.filter((row) => row.getBoundingClientRect().top >= 0 && row.getBoundingClientRect().bottom <= window.innerHeight).length);
  expect(whole).toBeGreaterThanOrEqual(3);
  await options.nth(1).click();
  await expect(sheet.getByRole("listbox")).toBeHidden();
  expect(await field.inputValue()).not.toBe("chicago");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();

  // a search that never answers: "Searching…" does not stand for ever
  await page.route("**/api/places?**", () => {
    /* held open: never answered */
  });
  const where = page.getByRole("combobox", { name: "Where to?" }).first();
  await where.click();
  await where.pressSequentially("Lisbon", { delay: 20 });
  const panel = page.locator("[data-lookup]").filter({ has: page.getByRole("combobox", { name: "Where to?" }) }).first();
  // (the sentence is shown in the panel and said in the field's status line: look at each)
  await expect(panel.locator("p").filter({ hasText: "Searching…" })).toBeVisible();
  await expect(panel.locator("p").filter({ hasText: "We couldn’t search just now. Try again in a moment." })).toBeVisible({ timeout: 12_000 });
  await expect(panel.getByText("Searching…")).toHaveCount(0);
  await expect(panel.getByRole("status")).toHaveText("We couldn’t search just now. Try again in a moment.");
});

test("small things: a date field's ring, a refused clipboard, three answers on one line, the toast's tick (A13, A14, D31, A6)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // the clipboard refuses, as a browser may: the old way is tried, and the keyboard stays on the button
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError")) } });
  });
  await open(page, "/dev/kit");

  // a date field: month, day, year, then the calendar button. The ring holds on every stop.
  for (const type of ["date", "time"]) {
    const input = page.locator(`input[type="${type}"]`).first();
    await input.focus();
    const stops: string[] = [];
    for (let stop = 0; stop < 6; stop++) {
      const state = await input.evaluate((el) => (document.activeElement === el ? `${getComputedStyle(el).outlineStyle} ${getComputedStyle(el).outlineWidth}` : "left"));
      if (state === "left") break;
      stops.push(state);
      await page.keyboard.press("Tab");
    }
    expect(stops.length, type).toBeGreaterThanOrEqual(3);
    for (const state of stops) expect(state, type).toBe("solid 3px");
  }

  const copy = page.getByRole("button", { name: "Copy confirmation: K7QX2M" });
  await alive(copy);
  await copy.focus();
  await page.keyboard.press("Enter");
  // (whether the old way managed the copy or not, it says which; either way the keyboard has not moved)
  await expect(page.getByRole("status").filter({ hasText: /Confirmation copied\.|We couldn’t copy that\./ })).toHaveCount(1);
  await page.waitForTimeout(150);
  await expect(copy).toBeFocused();

  // three answers side by side: one line each, chosen or not
  const reply = page.getByRole("group", { name: "Are you coming?" });
  for (const answer of ["I’m coming", "Can’t make it", "Not sure yet"]) {
    await reply.getByText(answer, { exact: true }).click();
    const heights = await reply.locator("label").evaluateAll((labels) => labels.map((label) => Math.round(label.getBoundingClientRect().height)));
    expect(heights, `with “${answer}” chosen`).toEqual([44, 44, 44]);
    expect(await reply.locator("label svg").count()).toBe(0);
  }

  // something saved that lit no star: said aloud, with a tick and not a star
  await page.getByRole("button", { name: "Say “Added to Sat Dec 19.”" }).press("Enter");
  const toast = page.getByRole("status").filter({ hasText: "Added to Sat Dec 19." });
  await expect(toast).toBeVisible();
  expect(await toast.locator("svg").count()).toBe(1);
  expect(await toast.locator("svg").evaluate((svg) => svg.classList.contains("lucide-check"))).toBe(true);
});

test("a wrong address and a page that breaks are the app's own screens, each with a way home (A9)", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  // a theme chosen under You is kept on these screens too
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  const lost = await page.goto("/a/b/c");
  expect(lost!.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "We can’t find that page.", level: 1 })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(7, 11, 26)");
  await expect(page.getByRole("main")).toHaveCount(1);
  await page.getByRole("link", { name: "Go home" }).click();
  await expect(page).toHaveURL("/");

  await page.goto("/dev/kit/broken?now=1");
  await expect(page.getByRole("heading", { name: "That didn’t work just now.", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("link", { name: "Go home" }).click();
  await expect(page).toHaveURL("/");
});

test("with scripts off only the one sentence shows: nothing pretends to load (A15)", async ({ browser }) => {
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const page = await plain.newPage();
  for (const path of ["/sign-in", "/dev/kit/shell", "/"]) {
    await page.goto(path);
    // (found by its place, not its words: a browser test's text search does not look inside <noscript>)
    const sentence = page.locator("body > noscript p");
    await expect(sentence).toBeVisible();
    expect(await sentence.evaluate((p) => p.textContent)).toContain("needs JavaScript to work");
    // no skeleton, no "Loading…", no half-drawn page under it
    expect(await page.evaluate(() => [...document.body.children].filter((child) => child.tagName !== "NOSCRIPT" && child.tagName !== "SCRIPT").every((child) => getComputedStyle(child).display === "none"))).toBe(true);
    await expect(page.getByText("Loading", { exact: false }).filter({ visible: true })).toHaveCount(0);
  }
  await plain.close();
});

test("a contrast theme: every word of a chosen option takes the highlight, and a pinned button has the page behind it (A23)", async ({ browser }) => {
  const forced = await browser.newContext({ forcedColors: "active", viewport: { width: 390, height: 844 } });
  const page = await forced.newPage();
  await page.goto("/dev/kit/flow?state=form");
  const pinned = page.locator("[data-flow-action]");
  await expect(pinned).toBeVisible();
  // the fade is gone and the page's own colour is there instead
  const look = await pinned.evaluate((el) => {
    const probe = document.createElement("span");
    probe.style.color = "Canvas";
    document.body.append(probe);
    const canvas = getComputedStyle(probe).color;
    probe.remove();
    return { colour: getComputedStyle(el).backgroundColor, canvas };
  });
  expect(look.colour).toBe(look.canvas);
  // the current step: its number and its words are all in the highlight's text colour
  const step = page.locator('[aria-current="step"]');
  const colours = await step.evaluate((li) => {
    const probe = document.createElement("span");
    probe.style.color = "HighlightText";
    document.body.append(probe);
    const want = getComputedStyle(probe).color;
    probe.remove();
    return { want, got: [...li.querySelectorAll("*")].map((el) => getComputedStyle(el).color) };
  });
  for (const colour of colours.got) expect(colour).toBe(colours.want);
  await forced.close();
});

// Hand-over H-7. React resets a form once its action has run, and a reset puts every box and
// radio back to its default, which React sets only when the input is first drawn. A choice a
// component holds came back as it first was, on screen and in the next save, while the
// component still believed the new one.
test("a choice a component holds comes through a save as it is, on screen and in the next save (H-7)", async ({ page }) => {
  await open(page, "/dev/kit");
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Save the choices" }) });
  const save = form.getByRole("button", { name: "Save the choices" });
  await alive(save);
  const status = form.getByRole("status");

  // change every one of the four from what it started as
  await form.getByRole("radio", { name: "Book them a car" }).check({ force: true });
  await form.getByRole("radio", { name: "One way" }).check({ force: true });
  await form.getByRole("switch", { name: "Text me the night before" }).check({ force: true });
  await form.getByRole("checkbox", { name: "Tell everyone when I leave home" }).uncheck({ force: true });

  const held = async () => ({
    ride: await form.getByRole("radio", { name: "Book them a car" }).isChecked(),
    first: await form.getByRole("radio", { name: "We’ll pick them up" }).isChecked(),
    trip: await form.getByRole("radio", { name: "One way" }).isChecked(),
    text: await form.getByRole("switch", { name: "Text me the night before" }).isChecked(),
    tell: await form.getByRole("checkbox", { name: "Tell everyone when I leave home" }).isChecked(),
  });
  const chosen = { ride: true, first: false, trip: true, text: true, tell: false };
  expect(await held()).toEqual(chosen);

  await save.click();
  await expect(status).toHaveText("Save 1 sent: ride=book, trip=one, text=on, tell=off.");
  // the form has been reset by now: what is on screen is still what she chose…
  expect(await held()).toEqual(chosen);
  // …and so is what the next save carries
  await save.click();
  await expect(status).toHaveText("Save 2 sent: ride=book, trip=one, text=on, tell=off.");
  expect(await held()).toEqual(chosen);

  // a choice changed back after a save is held just the same
  await form.getByRole("radio", { name: "They’ve got it" }).check({ force: true });
  await form.getByRole("switch", { name: "Text me the night before" }).uncheck({ force: true });
  await save.click();
  await expect(status).toHaveText("Save 3 sent: ride=own, trip=one, text=off, tell=off.");
  await expect(form.getByRole("radio", { name: "They’ve got it" })).toBeChecked();
  await expect(form.getByRole("switch", { name: "Text me the night before" })).not.toBeChecked();
});
