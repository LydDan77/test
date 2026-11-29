// Copying words to the clipboard, the one way every copy button in the app does it
// (<CopyChip>, <CopyBlock>, <ShareOrCopyButton>, and any feature's own copy button).
//
//   import { copyText } from "@/components/ui/copy-text";
//   const done = await copyText("K7QX2M");   // false: say so, and let her select it herself
//
// The browser's clipboard is asked first. It can refuse (a page without focus, a browser
// setting, an older phone): then the old way is tried, which selects the words in a field made
// for the moment. That field takes the keyboard while it does so, so the keyboard is put back
// on the button that was pressed: without that the next Tab press starts at the top of the page.

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the old way: clipboard access can be refused on a page without focus.
  }
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.setAttribute("aria-hidden", "true");
    area.style.position = "fixed";
    area.style.opacity = "0";
    // Inside the open sheet when there is one: everything outside a modal dialog is inert.
    (document.querySelector("dialog[open]") ?? document.body).appendChild(area);
    area.select();
    const done = document.execCommand("copy");
    area.remove();
    return done;
  } catch {
    return false;
  } finally {
    if (before && before.isConnected && document.activeElement !== before) before.focus({ preventScroll: true });
  }
}
