// The chosen theme, applied before first paint (see the house rules in AGENTS.md).
// Stored value: "light" | "dark". Absent means "follow the system".
//
// THEME_SCRIPT runs while the HTML is parsed, so there is no light/dark flash; the root layout
// puts it in the <head>. applyStoredTheme() does the same from a script that is already
// running (the screen that replaces the whole document after a crash).

export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;

export function applyStoredTheme(): void {
  try {
    const theme = localStorage.getItem("theme");
    if (theme === "light" || theme === "dark") document.documentElement.setAttribute("data-theme", theme);
  } catch {
    // no storage (a private window): the system's choice stands
  }
}
