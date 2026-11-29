import { expect, test, type Page } from "@playwright/test";
import { signUpFreshAccount } from "./support/account";

// The design system, in a browser (the galleries at /dev/kit and /dev/sky).
//
// Unit tests render these components to a string; nothing there presses a key or hydrates a
// page. This spec covers what only a browser shows: the tabs stepping aside for a screen that
// stands alone (a race that once left them over a flow's main button), Home's plate keeping
// its drawn height on a wide screen, the weight of a kept trip's name, and the client
// behaviours (the sheet, a place field, the stepper, a busy button, copy, the toast, the theme).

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
