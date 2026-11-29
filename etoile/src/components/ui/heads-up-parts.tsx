import type { ReactNode } from "react";
import { SEVERITY_WORDS, type BriefingSeverity } from "@/lib/intel/briefing-types";
import { cx } from "./cx";
import { Pressable, type PressableProps } from "./pressable";
import { tidy } from "./text";

// Heads up's own parts. None of them is drawn in DESIGN.md (4-heads-up.png shows the notes and
// nothing a person does with one); each is built from parts that are. See them all, in every
// state, at /dev/kit/heads-up.
//
//   <PutAwayStrip>  what stands where a note was, right after it was put away, with its Undo
//   <QuietAction>   a quiet thing to press in that strip: "Undo", "Stop weather notes"
//
// A note's card itself is <ItemCard> with one round tick in its corner (`corner`), which puts
// the note away. After the first review a card carries no level of its own and no foot line
// (findings D8 and D15): its group's heading says what it is ("Today", "Needs you", "Also left
// to do", "Good to know"), and the two quiet lines say why she sees it and where it came from.
// <LevelMark>, <LevelShape> and <NoteFoot> are kept for the gallery, and for a screen that has
// to name a level in words; the Heads up screen no longer uses them.
//
// Heads up is deliberately the plainest screen: a list she reads when something might be
// wrong. So nothing here is filled, nothing is gold and nothing is red.

/**
 * The three levels, as shapes. A diamond, so that it is never mistaken for a status (a status
 * is a circle: a tick, a half, a dashed ring) or for a star (a star is a yes).
 *
 *   important      a filled diamond
 *   worth a look   a diamond, its left half filled
 *   good to know   a diamond in outline
 */
export function LevelShape({ level, className }: { level: BriefingSeverity; className?: string }) {
  const classes = cx("flex-none", className ?? "size-4", level === "info" ? "text-ink-3" : "text-ink");
  const outline = <path d="M12 3 21 12 12 21 3 12Z" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />;
  return (
    <svg className={classes} viewBox="0 0 24 24" aria-hidden="true">
      {level === "alert" ? <path d="M12 3 21 12 12 21 3 12Z" fill="currentColor" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" /> : outline}
      {level === "caution" ? <path d="M12 3 3 12 12 21Z" fill="currentColor" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" /> : null}
    </svg>
  );
}

/**
 * How much a note matters, as a word plus a shape: "Important", "Worth a look", "Good to
 * know" (the words are SEVERITY_WORDS, in one place). Three calm levels; never an alarm.
 *
 *   <LevelMark level="caution" />                       above a note's headline
 *   <LevelMark level="info">Good to know · Weather</LevelMark>     with more words of your own
 *
 * It is a block of its own, so it can stand inside a heading: a screen reader then hears the
 * level before the headline.
 */
export function LevelMark({ level, onGlow = false, className, children }: { level: BriefingSeverity; /** On the gold card: the words take its ink. */ onGlow?: boolean; className?: string; children?: ReactNode }) {
  return (
    <span className={cx("flex items-center gap-1.5 text-13 leading-[1.4] font-bold", onGlow ? "text-next-ink" : level === "info" ? "text-ink-2" : "text-ink", className)}>
      <LevelShape level={level} />
      <span className="min-w-0">{children ?? SEVERITY_WORDS[level]}</span>
    </span>
  );
}

/**
 * The foot of a note's card: one quiet line under a hairline, for what she may do with the
 * note itself (not the thing it is about: that is the card's own button, above). The first
 * child stands at the start of the line and the last at its end; when the text is large they
 * wrap, one under the other.
 *
 *   <NoteFoot>
 *     <QuietAction onClick={…}>Why am I seeing this?</QuietAction>
 *     <QuietAction kind="pill" type="submit">Done</QuietAction>
 *   </NoteFoot>
 *
 * `glow` is for the gold card: its hairline is the card's own edge colour.
 */
export function NoteFoot({ glow = false, className, children }: { glow?: boolean; className?: string; children: ReactNode }) {
  return <div className={cx("-mb-1.5 flex w-full flex-wrap items-center justify-between gap-x-4 border-t pt-1.5", glow ? "border-next-line" : "border-line", className)}>{children}</div>;
}

type QuietOwn = {
  /**
   * `text` (the default): quiet underlined words, the quietest thing on the card.
   * `pill`: the quiet pill of a Change button, for the one thing in the line that acts at once.
   */
  kind?: "text" | "pill";
  /** What it stands on: a white card (the default), the gold card (`glow`), or a quiet strip (`fill`). */
  on?: "card" | "glow" | "fill";
  /** Working: the words stay, presses are ignored, and it says so to a screen reader. */
  busy?: boolean;
  className?: string;
  /** What will happen: "Done", "Undo", "Why am I seeing this?". */
  children: ReactNode;
};

/**
 * A quiet thing to press: 44 tall, 15px, no icon. It is a link with an `href` and a
 * button without one, like every pressable part.
 */
export function QuietAction({ kind = "text", on = "card", busy = false, className, children, ...rest }: QuietOwn & PressableProps) {
  const classes = cx(
    "inline-flex min-h-11 items-center text-left text-15 motion:transition-transform motion:duration-[160ms] motion:ease-out motion:active:scale-[0.97]",
    kind === "pill"
      ? cx("min-w-[76px] flex-none justify-center rounded-pill px-4 font-bold text-ink", on === "card" ? "bg-surface-2" : "bg-surface")
      : cx("rounded-chip font-semibold underline decoration-[1.5px] underline-offset-4", on === "glow" ? "text-next-ink decoration-next-ink" : "text-ink-2 decoration-ink-3"),
    busy && "cursor-progress",
    className,
  );
  if (rest.href === undefined && busy) {
    // It keeps the keyboard's focus while it works, as a busy <Button> does.
    return (
      <Pressable {...rest} type="button" onClick={undefined} aria-disabled="true" aria-busy="true" className={classes}>
        {tidy(children)}
      </Pressable>
    );
  }
  return (
    <Pressable {...rest} className={classes}>
      {tidy(children)}
    </Pressable>
  );
}

/**
 * What stands where a note was, right after she put it away: one quiet line saying so, and
 * Undo. It is the size of a small card, so the list does not jump far. Only the last note put
 * away gets one; everything put away is also listed at the foot of the screen.
 *
 *   <PutAwayStrip action={<QuietAction kind="pill" on="fill" type="submit">Undo</QuietAction>}>
 *     <strong>Put away.</strong> Your box is on its way and should arrive Mon, Dec 21.
 *   </PutAwayStrip>
 *
 * It is announced when it appears (role="status").
 */
export function PutAwayStrip({ action, className, children }: { /** Undo. */ action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div role="status" className={cx("flex min-h-[60px] flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-card bg-surface-2 py-2 pr-2 pl-4", className)}>
      <p className="min-w-0 flex-[1_1_10rem] py-1 text-15 text-pretty text-ink-2 [&_strong]:text-ink">{tidy(children)}</p>
      {action}
    </div>
  );
}
