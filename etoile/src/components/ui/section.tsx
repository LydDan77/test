import type { ReactNode } from "react";
import { cx } from "./cx";
import { Pressable, type PressableProps } from "./pressable";
import { StarGlyph } from "./star-glyph";
import { tidy } from "./text";

// The words a screen opens with, and the headings of its sections (DESIGN.md sections 4 and 6).

/**
 * A screen's title and its one sentence. Rule 1: every screen opens by saying, in words a
 * neighbour would use, the thing to do next. Put the part that matters in <strong>.
 *
 *   <ScreenTitle title="Heads up">Two things need you. The rest is just good to know.</ScreenTitle>
 */
export function ScreenTitle({
  title,
  roomy = false,
  className,
  children,
}: {
  title: ReactNode;
  /** Home on a wide screen: the greeting at 56px and the sentence at 24px from 960 up. */
  roomy?: boolean;
  className?: string;
  /** The one sentence under the title. */
  children?: ReactNode;
}) {
  return (
    <header className={cx("pt-0.5", roomy && "rail:pt-0 wide:col-span-full", className)}>
      <h1 className={cx("moment text-32 leading-[1.15]", roomy && "rail:text-56 rail:leading-[1.08]")}>{tidy(title)}</h1>
      {/* a size and its line height go together: `rail:text-24` alone would bring the token's 1.2 */}
      {children ? <Lead className={cx("mt-1.5", roomy && "rail:mt-3 rail:text-24 rail:leading-[1.42]")}>{children}</Lead> : null}
    </header>
  );
}

/** The one sentence under a title: 18px, supporting ink, with the part that matters in <strong>. */
export function Lead({ className, children }: { className?: string; children: ReactNode }) {
  return <p className={cx("text-18 text-pretty text-ink-2 [&_strong]:text-ink", className)}>{tidy(children)}</p>;
}

/**
 * A section of a screen. Sections are 28 apart (36 on Home's wide layout); `tight` is the 18
 * between the parts of one step; `first` is the 10 under a cover.
 */
export function Section({
  gap = "normal",
  className,
  children,
  ...rest
}: {
  gap?: "normal" | "tight" | "first" | "roomy";
  className?: string;
  children: ReactNode;
  "aria-labelledby"?: string;
  "aria-label"?: string;
  id?: string;
}) {
  return (
    <section {...rest} className={cx(gap === "tight" ? "mt-[18px]" : gap === "first" ? "mt-2.5" : gap === "roomy" ? "mt-7 rail:mt-9" : "mt-7", className)}>
      {children}
    </section>
  );
}

type HeadLink = { label: string } & PressableProps;

/**
 * A section's heading: 20px bold, with an optional link ("See all", underlined in starlight) or
 * a quiet note ("7 of 9") at the end of the line.
 *
 *   <SectionHead id="h-clock" title="World clock" link={{ href: "/you", label: "Change places" }} />
 *   <SectionHead title="Who's coming" note="7 of 9" />
 *   <SectionHead title="3 things left" big live />      the count on a trip: Fraunces 28, announced when it changes
 *   <SectionHead title="Needs you" star />              the ringed star: only beside these two words
 */
export function SectionHead({
  title,
  id,
  as: Heading = "h2",
  big = false,
  star = false,
  live = false,
  roomy = false,
  link,
  note,
  className,
}: {
  title: ReactNode;
  id?: string;
  as?: "h2" | "h3";
  /** Fraunces 28: "3 things left", "Every star is lit." */
  big?: boolean;
  /** The ringed star before the words. Only for "Needs you". */
  star?: boolean;
  /** Announce the title politely when it changes ("3 things left" becoming "2 things left"). */
  live?: boolean;
  /** Home's wide layout: 24px from 960 up. */
  roomy?: boolean;
  link?: HeadLink;
  note?: ReactNode;
  className?: string;
}) {
  const { label, ...target } = link ?? { label: "" };
  return (
    <div className={cx("flex min-h-11 items-center justify-between gap-3", big ? "mb-0" : "mb-1.5", className)}>
      <Heading
        id={id}
        aria-live={live ? "polite" : undefined}
        className={cx(
          // 1.25 is the heading's line height at every size it takes (the 28 and 24 tokens carry tighter ones)
          big ? "moment text-28 leading-[1.25]" : "text-20 font-bold tracking-[-0.01em]",
          !big && roomy && "rail:text-24 rail:leading-[1.25]",
          star && "flex items-center gap-2",
        )}
      >
        {star ? <StarGlyph kind="next" className="size-6" /> : null}
        {tidy(title)}
      </Heading>
      {link ? (
        <Pressable
          {...(target as PressableProps)}
          className="inline-flex min-h-11 flex-none items-center pl-3 text-15 font-bold whitespace-nowrap text-ink underline decoration-star-ink decoration-2 underline-offset-4"
        >
          {label}
        </Pressable>
      ) : null}
      {note ? <span className="flex-none text-15 font-bold whitespace-nowrap text-ink-2">{tidy(note)}</span> : null}
    </div>
  );
}

/** One quiet sentence between a heading and its content ("Do these and Christmas is all set."). */
export function SectionSub({ className, children }: { className?: string; children: ReactNode }) {
  return <p className={cx("-mt-1 mb-3.5 text-17 text-ink-2", className)}>{tidy(children)}</p>;
}

/**
 * The one closing line at the foot of a screen, led by the small brand mark
 * ("That's everything. We'll tell you if anything changes."). Pass the mark as `mark`.
 */
export function ClosingLine({
  mark,
  quiet = false,
  className,
  children,
}: {
  mark?: ReactNode;
  /** The foot of a page shared with people who have never heard of the app: "Made with Étoile". */
  quiet?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <p className={cx("mt-7 flex items-center justify-center text-15", quiet ? "gap-2 font-semibold text-ink-3" : "gap-2.5 text-ink-2", className)}>
      {mark}
      <span>{tidy(children)}</span>
    </p>
  );
}
