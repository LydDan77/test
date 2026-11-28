import type { ReactNode } from "react";
import { cx } from "./cx";

// People, as initials (DESIGN.md section 7, "Chips and tags"). A tint when coming, a dashed
// outline when there is no reply yet. The four tints are assigned by order and mean nothing.
// The names are always written out beside the initials; never rely on the circle alone.

export type Tint = "gold" | "dawn" | "day" | "dusk";
const TINTS: readonly Tint[] = ["gold", "dawn", "day", "dusk"];
const TINT_CLASS: Record<Tint, string> = { gold: "bg-tint-gold", dawn: "bg-tint-dawn", day: "bg-tint-day", dusk: "bg-tint-dusk" };

/** The tint for the nth person of a list. */
export function tintAt(index: number): Tint {
  return TINTS[((index % TINTS.length) + TINTS.length) % TINTS.length];
}

/** "L" for "Lydia Hartley", "É" for "élodie". "?" when there is nothing to show. */
export function initialOf(name: string): string {
  const first = Array.from(name.trim())[0];
  return first ? first.toLocaleUpperCase("en-US") : "?";
}

const SIZES = {
  s: "size-8 text-13",
  m: "size-11 text-17",
  l: "size-14 text-20",
} as const;

export type AvatarSize = keyof typeof SIZES;

export function Avatar({
  name,
  tint = "gold",
  waiting = false,
  size = "m",
  className,
  children,
}: {
  /** The person's name; its first letter is shown. */
  name: string;
  tint?: Tint;
  /** No reply yet: a dashed outline instead of a tint. */
  waiting?: boolean;
  /** 32, 44 or 56. */
  size?: AvatarSize;
  className?: string;
  /** Instead of the initial ("+1"). */
  children?: ReactNode;
}) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "inline-grid flex-none place-items-center rounded-full font-bold",
        SIZES[size],
        waiting ? "border-[1.5px] border-dashed border-ink-3 bg-transparent text-ink-2" : cx(TINT_CLASS[tint], "text-on-tint"),
        className,
      )}
    >
      {children ?? initialOf(name)}
    </span>
  );
}

export type StackPerson = { name: string; tint?: Tint; waiting?: boolean };

/**
 * Initials in a row, overlapping a little. `max` shows that many and then a count ("+1"): three
 * on a "who's where" row. Always write the names out beside it; the stack is hidden from
 * screen readers.
 */
export function AvatarStack({
  people,
  max,
  size = "s",
  overlap = 6,
  className,
}: {
  people: readonly StackPerson[];
  max?: number;
  size?: AvatarSize;
  /** Px each circle sits over the one before: 6 in a guest list, 8 on a "who's where" row. */
  overlap?: 6 | 8;
  className?: string;
}) {
  const shown = max === undefined ? people : people.slice(0, max);
  const more = people.length - shown.length;
  const step = overlap === 8 ? "-ml-2 first:ml-0" : "-ml-1.5 first:ml-0";
  return (
    <span aria-hidden="true" className={cx("flex", className)}>
      {shown.map((person, index) => (
        <Avatar
          key={index}
          name={person.name}
          tint={person.tint ?? tintAt(index)}
          waiting={person.waiting}
          size={size}
          className={cx(step, "shadow-[0_0_0_2px_var(--surface)]", person.waiting && "bg-surface")}
        />
      ))}
      {more > 0 ? (
        <span className={cx("inline-grid flex-none place-items-center rounded-full bg-surface-2 text-13 font-bold text-ink shadow-[0_0_0_2px_var(--surface)]", SIZES[size].split(" ")[0], step)}>
          +{more}
        </span>
      ) : null}
    </span>
  );
}
