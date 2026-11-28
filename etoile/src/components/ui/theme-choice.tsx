"use client";

import { Moon, Smartphone, Sun, type LucideIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { cx } from "./cx";
import { ChoiceRow } from "./rows";

// The theme, as three big choices under You: "Match my phone", "Light", "Dark", the current one
// ticked (DESIGN.md sections 5 and 10). The app follows the system unless a choice is made; a
// choice sets data-theme on <html> and always wins. It is kept in localStorage under `theme`
// and applied before first paint by the script in src/app/layout.tsx.

export type ThemeChoiceValue = "system" | "light" | "dark";

const EVENT = "themechange";

function read(): ThemeChoiceValue {
  const value = document.documentElement.getAttribute("data-theme");
  return value === "light" || value === "dark" ? value : "system";
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Applies a theme now and remembers it on this device. */
export function setTheme(choice: ThemeChoiceValue): void {
  const root = document.documentElement;
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
  try {
    if (choice === "system") localStorage.removeItem("theme");
    else localStorage.setItem("theme", choice);
  } catch {
    // Private mode: the choice still applies to this page view.
  }
  window.dispatchEvent(new Event(EVENT));
}

const OPTIONS: { value: ThemeChoiceValue; title: string; sub: string; icon: LucideIcon }[] = [
  { value: "system", title: "Match my phone", sub: "Light by day, dark when your phone is", icon: Smartphone },
  { value: "light", title: "Light", sub: "Always light", icon: Sun },
  { value: "dark", title: "Dark", sub: "Always dark", icon: Moon },
];

export function ThemeChoice({
  label = "Theme",
  onChoose,
  className,
}: {
  /** The group's name for a screen reader. */
  label?: string;
  /** Called after a choice, for saving it to the account as well. */
  onChoose?: (choice: ThemeChoiceValue) => void;
  className?: string;
}) {
  // The server cannot know the stored choice; it renders "system" and the browser corrects it
  // while taking over, without a mismatch.
  const current = useSyncExternalStore(subscribe, read, () => "system" as ThemeChoiceValue);
  return (
    <div role="group" aria-label={label} className={cx("flex flex-col gap-2.5", className)}>
      {OPTIONS.map((option) => (
        <ChoiceRow
          key={option.value}
          aria-pressed={current === option.value}
          icon={option.icon}
          title={option.title}
          sub={option.sub}
          selected={current === option.value}
          onClick={() => {
            setTheme(option.value);
            onChoose?.(option.value);
          }}
        />
      ))}
    </div>
  );
}
