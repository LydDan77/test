import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "./cx";
import { Pressable, type PressableProps } from "./pressable";
import { tidy } from "./text";

// Buttons (DESIGN.md section 7). Pill radius, Figtree 700, 17px, 24px side padding, 10px to a
// 20px icon. The words stay on one line when they fit and wrap inside the button when they do
// not. A button says what will happen ("Find a minivan", "Tell everyone: 9:30"), never
// "Submit" or "OK".
//
//   kind      where                                     size
//   primary   the one action of a step or form          main (56, full width, 18px)
//   primary   the gold "needs you" card, and only there mid (52)
//   light     the one action on a sky                   main
//   soft      a quieter action on a white card          mid
//   outline   "Paste confirmation"                      mid
//   glass     the other answer on a sky                 main
//
// One filled button per screen. Everything else is soft.

export type ButtonKind = "primary" | "light" | "soft" | "outline" | "glass";
export type ButtonSize = "main" | "mid" | "pair";

const KINDS: Record<ButtonKind, string> = {
  primary: "bg-primary text-on-primary",
  // On a sky: white with night words in both themes, and its own soft shadow.
  light: "bg-[#FFFFFF] text-[#0E1730] shadow-[0_8px_22px_rgba(4,7,24,0.4)]",
  soft: "bg-surface-2 text-ink",
  outline: "bg-surface text-ink edge",
  glass: "bg-plate-glass text-[#FFFFFF] edge-glass",
};

const SIZES: Record<ButtonSize, string> = {
  main: "min-h-14 w-full px-6 text-18",
  mid: "min-h-[52px] px-[22px] text-17",
  // Inside <ButtonPair>, which sets its size.
  pair: "min-w-0",
};

const BASE =
  "inline-flex min-w-0 max-w-full items-center justify-center gap-2.5 rounded-pill py-2 text-center font-bold leading-[1.15] text-balance select-none motion:transition-transform motion:duration-[160ms] motion:ease-out";
const PRESS = "motion:active:scale-[0.97]";
/** Disabled: a flat fill, quiet words, no shadow (not drawn; DESIGN.md says how). */
const DISABLED = "bg-surface-3 text-ink-3 shadow-none cursor-not-allowed";

type Own = {
  kind?: ButtonKind;
  size?: ButtonSize;
  /** Full width at `mid` size ("Get directions"). `main` is always full width. */
  block?: boolean;
  /**
   * A `main` button with room around it (Home's plate from 960 wide): as wide as its words,
   * 64 tall, 20px. On a phone it is the ordinary main button.
   */
  roomy?: boolean;
  /** A 20px icon before the words. */
  icon?: LucideIcon;
  /** Instead of an icon: the lit star on a guest's "You're coming" (<StarGlyph kind="lit" />). */
  lead?: ReactNode;
  /** A 20px icon after the words: an arrow for "go there", an out-arrow for another site. */
  iconEnd?: LucideIcon;
  /**
   * Busy: the button keeps its size, shows `busyLabel` instead of its words ("Opening Kayak…")
   * and ignores presses. There are no spinners inside buttons. It is not disabled while busy
   * (a disabled button drops the keyboard's focus to the top of the page): it says
   * aria-disabled and swallows the press, so the focus stays where the person left it.
   */
  busy?: boolean;
  busyLabel?: ReactNode;
  className?: string;
  children: ReactNode;
};

export type ButtonProps = Own & PressableProps;

export function Button({ kind = "soft", size = "mid", block, roomy, lead, icon: Icon, iconEnd: IconEnd, busy = false, busyLabel, className, children, ...rest }: ButtonProps) {
  const isButton = rest.href === undefined;
  const disabled = isButton && rest.disabled === true;
  const inert = disabled || busy;
  const classes = cx(BASE, SIZES[size], block && "w-full", roomy && "rail:min-h-16 rail:w-auto rail:px-9 rail:text-20", disabled && !busy ? DISABLED : KINDS[kind], !inert && PRESS, busy && "cursor-progress", className);

  const words =
    busyLabel === undefined ? (
      <span>{tidy(children)}</span>
    ) : (
      // Both labels share one cell, so the button is as wide as the wider of the two.
      <span className="grid">
        <span className={cx("col-start-1 row-start-1", busy && "invisible")} aria-hidden={busy || undefined}>
          {tidy(children)}
        </span>
        <span className={cx("col-start-1 row-start-1", !busy && "invisible")} aria-hidden={!busy || undefined}>
          {tidy(busyLabel)}
        </span>
      </span>
    );
  const content = (
    <>
      {lead}
      {Icon ? <Icon className="size-5 flex-none" strokeWidth={2} aria-hidden="true" /> : null}
      {words}
      {IconEnd ? <IconEnd className="size-5 flex-none" strokeWidth={2} aria-hidden="true" /> : null}
    </>
  );

  if (rest.href === undefined) {
    if (busy && !disabled) {
      // Working: it keeps the focus and does nothing when pressed. No handler is needed for
      // that (so this still renders from a server component): while busy it is a plain button
      // with no action of its own, and it says so with aria-disabled.
      return (
        <Pressable {...rest} type="button" onClick={undefined} disabled={false} aria-disabled="true" aria-busy="true" className={classes}>
          {content}
        </Pressable>
      );
    }
    return (
      <Pressable {...rest} disabled={disabled} className={classes}>
        {content}
      </Pressable>
    );
  }
  return (
    <Pressable {...rest} aria-busy={busy || undefined} className={classes}>
      {content}
    </Pressable>
  );
}

/**
 * Two answers side by side on a sky: the white main button and one glass button beside it
 * ("I'm coming" / "Can't make it"). The first is a little wider and heavier. They are 3.5rem
 * tall, so they grow with the person's text, and they stack when the text is large.
 *
 *   <ButtonPair>
 *     <Button kind="light" size="pair">I'm coming</Button>
 *     <Button kind="glass" size="pair">Can't make it</Button>
 *   </ButtonPair>
 *
 * After a guest replies, the white button itself turns to glass and carries the lit star, and
 * the other reads "Change reply". The words are longer then, so with `replied` the first button
 * takes a little more of the row. Neither button changes height, so nothing under them moves.
 *
 *   <ButtonPair replied>
 *     <Button kind="glass" size="pair" aria-pressed="true" lead={<StarGlyph kind="lit" className="size-[26px]" />}>You're coming</Button>
 *     <Button kind="glass" size="pair">Change reply</Button>
 *   </ButtonPair>
 */
export function ButtonPair({ replied = false, className, children }: { replied?: boolean; className?: string; children: ReactNode }) {
  return (
    <div
      className={cx(
        "flex flex-wrap gap-2.5 [&>*]:min-h-[3.5rem] [&>*]:py-[5px] [&>:first-child]:px-3.5 [&>:first-child]:text-18 [&>:first-child]:font-extrabold [&>:last-child]:flex-[1_1_8rem] [&>:last-child]:px-3 [&>:last-child]:text-17",
        replied ? "[&>:first-child]:flex-[1.5_1_9rem]" : "[&>:first-child]:flex-[1.25_1_9rem]",
        className,
      )}
    >
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

type ChangeOwn = {
  /** What is being changed, for a screen reader: "pick up" gives "Change pick up". */
  what: string;
  className?: string;
  children?: ReactNode;
};

/** The pill beside each filled-in answer: 44 tall, at least 76 wide, 15px. It says "Change". */
export function ChangeButton({ what, className, children = "Change", ...rest }: ChangeOwn & PressableProps) {
  // The spoken name starts with the word that is shown, then says what it is about, so
  // someone using voice control can say what they see: "Add it: your calendar", "Guests only:
  // your welcome" (finding A12). The usual word reads as a phrase: "Change pick up".
  const word = typeof children === "string" && children.trim() ? children.trim() : "Change";
  return (
    <Pressable
      {...rest}
      // A row that is one of several alike says which it is itself ("Change who’s there in Lisbon").
      aria-label={rest["aria-label"] ?? (word === "Change" ? `Change ${what}` : `${word}: ${what}`)}
      className={cx(
        "inline-flex min-h-11 min-w-[76px] flex-none items-center justify-center rounded-pill bg-surface-2 px-3 text-15 font-bold text-ink motion:transition-transform motion:duration-[160ms] motion:ease-out motion:active:scale-[0.97]",
        className,
      )}
    >
      {children}
    </Pressable>
  );
}

// ---------------------------------------------------------------------------------------------

type RoundOwn = {
  /** `glass` on a sky (a cover, Your sky); `soft` on paper (a flow bar); `quiet` on a white card or a sheet (Close). */
  kind?: "glass" | "soft" | "quiet";
  icon: LucideIcon;
  /** What it does, for a screen reader: "Back to the trip", "Close", "Share this trip". */
  label: string;
  className?: string;
};

/** Back, close, share: a 44px circle with a 24px icon. */
export function RoundButton({ kind = "soft", icon: Icon, label, className, ...rest }: RoundOwn & PressableProps) {
  return (
    <Pressable
      {...rest}
      aria-label={label}
      className={cx(
        "grid size-11 flex-none place-items-center rounded-full motion:transition-transform motion:duration-[160ms] motion:ease-out motion:active:scale-[0.97]",
        kind === "glass" ? "bg-glass text-on-sky" : kind === "quiet" ? "bg-surface-2 text-ink" : "bg-surface text-ink shadow-card",
        className,
      )}
    >
      <Icon className="size-6" strokeWidth={2} aria-hidden="true" />
    </Pressable>
  );
}

// ---------------------------------------------------------------------------------------------

/** "See everything for this trip": 52 tall, full width, a quiet pill with a chevron. */
export function MoreButton({ className, children, ...rest }: { className?: string; children: ReactNode } & PressableProps) {
  return (
    <Pressable
      {...rest}
      className={cx(
        "flex min-h-[52px] w-full items-center justify-center gap-1 rounded-pill bg-surface-2 px-4 py-2 text-center text-17 font-bold text-ink motion:transition-transform motion:duration-[160ms] motion:ease-out motion:active:scale-[0.97]",
        className,
      )}
    >
      <span>{tidy(children)}</span>
      <ChevronRight className="size-[18px] flex-none" strokeWidth={2} aria-hidden="true" />
    </Pressable>
  );
}
