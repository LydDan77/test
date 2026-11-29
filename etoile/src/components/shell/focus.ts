// Where the keyboard goes when the screen changes under it. Browser only; no React here.
//
// Three things use these: <PageFocus> (./page-focus: a page change, a pressed button that is no
// longer there, a mistake that has just been shown), <Sheet> (when it closes and what opened it
// is gone) and <FlowHeading> (a step whose question has changed in place).
//
// The rule everywhere: the keyboard is put on the heading of what is showing (the open sheet's
// question, otherwise the page's <h1>). A heading that takes the focus is read out, so the
// same move is also the announcement; and the next Tab press starts at the top of the page.

/** True for an element that is in the document and drawn (not inside a hidden page or a closed sheet). */
export function isShown(element: Element | null | undefined): element is HTMLElement {
  return element instanceof HTMLElement && element.isConnected && element.getClientRects().length > 0;
}

/** The sheet that is open, if one is. */
export function openSheet(doc: Document = document): HTMLDialogElement | null {
  return doc.querySelector<HTMLDialogElement>("dialog[open]");
}

/**
 * The <main> that is showing. Next keeps the page you came from in the document, hidden, so
 * there can be several; an id or the first one found would name the wrong page.
 */
export function showingMain(doc: Document = document): HTMLElement | null {
  return Array.from(doc.querySelectorAll<HTMLElement>("main")).find(isShown) ?? null;
}

/**
 * The heading of what is showing: the open sheet's question, otherwise the page's first <h1>
 * that is drawn (a page still loading may have none yet: null, and the caller waits).
 */
export function showingHeading(doc: Document = document): HTMLElement | null {
  const sheet = openSheet(doc);
  if (sheet) return sheet.querySelector<HTMLElement>("[data-sheet-title]");
  const main = showingMain(doc);
  if (!main) return null;
  return Array.from(main.querySelectorAll<HTMLElement>("h1")).find(isShown) ?? null;
}

/**
 * Puts the keyboard on a heading. It is not a tab stop (tabindex -1), it shows no ring (a
 * heading cannot be pressed), and the page is not scrolled: the router has already put the
 * page where it should be.
 */
export function focusHeading(heading: HTMLElement | null | undefined): boolean {
  if (!isShown(heading)) return false;
  if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
  heading.focus({ preventScroll: true });
  return heading.ownerDocument.activeElement === heading;
}

/** Puts the keyboard on the heading of what is showing. False when there is none yet. */
export function focusShowingHeading(doc: Document = document): boolean {
  return focusHeading(showingHeading(doc));
}

/** True while the keyboard is on nothing: the page's <body>, or an element that is no longer drawn. */
export function focusIsNowhere(doc: Document = document): boolean {
  const active = doc.activeElement;
  return !active || active === doc.body || active === doc.documentElement || !isShown(active);
}

/** True for something a person types into or chooses in: never take the keyboard away from one. */
export function isEntry(element: Element | null | undefined): boolean {
  if (!(element instanceof HTMLElement)) return false;
  if (element.isContentEditable) return true;
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true;
  if (element instanceof HTMLInputElement) return !["button", "submit", "reset", "image"].includes(element.type);
  return false;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The first thing inside `root` the keyboard can be put on. `drawn: false` when `root` is not
 * on screen yet (a sheet about to open): the first in the document's order, seen or not.
 */
export function firstFocusable(root: ParentNode | null | undefined, { drawn = true }: { drawn?: boolean } = {}): HTMLElement | null {
  if (!root) return null;
  const all = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
  return (drawn ? all.find(isShown) : all[0]) ?? null;
}

/**
 * The first field marked wrong in what is showing (the open sheet, otherwise the page): the
 * control itself, or for a group of choices its first choice.
 */
export function firstWrongField(doc: Document = document): HTMLElement | null {
  const scope: ParentNode | null = openSheet(doc) ?? showingMain(doc);
  if (!scope) return null;
  for (const wrong of Array.from(scope.querySelectorAll<HTMLElement>('[aria-invalid="true"]'))) {
    // A field that is drawn out of sight on purpose (a tick box, a switch) has a box of 1px: it counts.
    if (!wrong.isConnected || wrong.closest("[hidden]")) continue;
    if (wrong instanceof HTMLFieldSetElement) {
      const inside = firstFocusable(wrong);
      if (inside) return inside;
      continue;
    }
    if (wrong.getClientRects().length > 0) return wrong;
  }
  return null;
}
