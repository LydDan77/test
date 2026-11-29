import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "./cx";
import { Mono } from "./tag";
import { tidy } from "./text";

// The parts of a page a plan shares, and of the tool that sets it up. None of these is drawn
// in DESIGN.md as a part of its own; each is built from parts that are (a card and its
// hairlines, a row at least 72 tall, the 430px column of a screen that stands alone, the mono
// face for an address). See them at /dev/kit/share-page.
//
//   <PageColumn>     the column of a page with no app chrome: the family's page, its gate, its not-found
//   invitationBand   on a computer: the invitation as a band of sky across the whole window
//   <PageSpread>     on a computer: the paper under it in two columns
//   <ReachBar>       on a computer: the page's one action, kept within reach while reading
//   <SwitchList>     a card of <Switch> rows, a hairline between them ("What should the family see?")
//   <WordsCard>      the host's own words on paper: a welcome, directions, a note
//   <QaList> <Qa>    questions that open to their answers ("Good to know")
//   <PreviewFrame>   a page shown inside a screen, exactly as someone else will see it
//   <PageWords>      the same page as words, for whoever reads it instead of looking at it
//   <QrBlock>        a QR code to print or hold up, with the address written under it
//
// The family's page on a computer (finding D5). It is "a little website", so from 960 wide it
// is laid out as one: the invitation is a band of night across the whole window, its words on
// the left and the figure large on the right, the house and the moon line on ground that runs
// edge to edge; the paper under it is two columns of cards, the words she wrote and the plan
// on the left, the clock, who is coming and what to bring on the right; and once the
// invitation has scrolled away its reply is one press away in a small bar. Under 960 none of
// this applies: the page is the 430px column it is drawn as (5-page.png). Three widths were
// looked at: 1024, 1440 and 1920.

/**
 * The column of a page that has no app chrome at all: 430 wide and centred at every width, as
 * a flow is, with the page's own bottom room. `pad` gives it the page's 16px side margin (a
 * gate, a not-found page); without it the content runs edge to edge (a page that opens with
 * its invitation). `wide` is for the page itself: from 960 it takes the whole window, and its
 * parts lay themselves out (`invitationBand`, <PageSpread>).
 */
export function PageColumn({ pad = false, wide = false, className, children }: { pad?: boolean; wide?: boolean; className?: string; children: ReactNode }) {
  return (
    <main
      className={cx(
        "mx-auto w-full max-w-[430px] pb-[calc(40px+env(safe-area-inset-bottom))] [overflow-wrap:anywhere]",
        wide && "rail:max-w-none",
        pad && "pt-[calc(40px+env(safe-area-inset-top))] pr-[max(16px,env(safe-area-inset-right))] pl-[max(16px,env(safe-area-inset-left))]",
        className,
      )}
    >
      {children}
    </main>
  );
}

/**
 * Give this to <InvitationPlate className> on the page itself: from 960 the invitation is a
 * band across the window instead of a phone's cover. Left: the greeting, the title at 56px,
 * the dates, the two answers side by side (at most 420 wide) and the two-line note. Right: the
 * figure, in a box 520 by 304 (600 by 344 from 1340). Below both, the ground the house stands on, with
 * the moon line, edge to edge: the sky measures its own box, so the horizon and the land are
 * drawn for the real width. The words line up with the paper's columns below.
 *
 * It lays out the plate's own parts (`sk-invite-…`, src/components/sky) by placing them on a
 * grid; it changes none of their colours, faces or shapes, and under 960 it does nothing.
 */
export const invitationBand = cx(
  "rail:grid rail:min-h-[37.5rem] rail:grid-cols-[minmax(0,1fr)_minmax(0,32.5rem)] rail:grid-rows-[repeat(5,auto)_minmax(9.5rem,1fr)_auto] rail:gap-x-10 rail:px-[max(2rem,calc((100%_-_68.5rem)_/_2))] rail:pt-12 rail:text-left",
  "wide:min-h-[41rem] wide:grid-cols-[minmax(0,1fr)_minmax(0,37.5rem)] wide:gap-x-14 wide:px-[max(2rem,calc((100%_-_76rem)_/_2))] wide:pt-16",
  // the words, down the left
  "rail:[&>.sk-invite-top]:col-start-1 rail:[&>.sk-invite-top]:mx-0 rail:[&>.sk-invite-top]:flex rail:[&>.sk-invite-top]:flex-wrap rail:[&>.sk-invite-top]:justify-start rail:[&>.sk-invite-top]:gap-x-3",
  "rail:[&>.sk-invite-title]:col-start-1 rail:[&>.sk-invite-title]:mt-3 rail:[&>.sk-invite-title]:text-56 rail:[&>.sk-invite-title]:leading-[1.04] rail:[&>.sk-invite-title]:text-balance",
  "rail:[&>.sk-invite-when]:col-start-1 rail:[&>.sk-invite-when]:mt-4 rail:[&>.sk-invite-when]:text-20 rail:[&>.sk-invite-when]:leading-[1.4]",
  "rail:[&>.sk-invite-reply]:col-start-1 rail:[&>.sk-invite-reply]:mt-7 rail:[&>.sk-invite-reply]:w-full rail:[&>.sk-invite-reply]:max-w-[26.25rem]",
  "rail:[&>.sk-invite-note]:col-start-1 rail:[&>.sk-invite-note]:max-w-[26.25rem]",
  // The figure beside them, in a box of its own: 520 by 304 (600 by 344 from 1340). A figure is
  // fitted to its box with its names at their own size, so it must not be scaled from outside
  // (a transform moves its ring away from its star). The plate draws it larger by itself once
  // this box is at least 440 wide (<InvitationPlate>'s `wide` figure, src/components/sky).
  "rail:[&>.sk-invite-stars]:col-start-2 rail:[&>.sk-invite-stars]:row-span-5 rail:[&>.sk-invite-stars]:row-start-1 rail:[&>.sk-invite-stars]:m-0 rail:[&>.sk-invite-stars]:h-[19rem] rail:[&>.sk-invite-stars]:self-center",
  "wide:[&>.sk-invite-stars]:h-[21.5rem]",
  // the moon line, on the ground that runs the whole width
  "rail:[&>.sk-invite-moon]:col-span-full rail:[&>.sk-invite-moon]:row-start-7",
);

/**
 * The paper of the page on a computer: two columns of cards from 960, 1096 wide in all (1216
 * from 1340), lined up with the invitation's words above. Under 960 it is nothing at all: its
 * three parts follow one another exactly as the phone's page has them.
 *
 *   lead    the first thing on a phone (the clock). On a computer it heads the right column.
 *   main    what is read: her part, her words, the plan, the stay. The left column, the wider one.
 *   aside   what is glanced at: who is coming, what to bring, what to pack, who to ask. The right column.
 *   foot    one last line under both.
 *
 * The order in the document is lead, main, aside, foot, at every width: it is the order a
 * phone shows and the order a screen reader meets.
 */
export function PageSpread({ lead, main, aside, foot, className }: { lead?: ReactNode; main: ReactNode; aside?: ReactNode; foot?: ReactNode; className?: string }) {
  return (
    <div
      className={cx(
        "rail:mx-auto rail:grid rail:max-w-[72.5rem] rail:grid-cols-[minmax(0,1fr)_22.5rem] rail:grid-rows-[auto_1fr_auto] rail:gap-x-10 rail:px-8 rail:pt-6 wide:max-w-[80rem] wide:grid-cols-[minmax(0,1fr)_27.5rem] wide:gap-x-12",
        className,
      )}
    >
      {lead ? <div className="min-w-0 rail:col-start-2 rail:row-start-1">{lead}</div> : null}
      <div className="min-w-0 rail:col-start-1 rail:row-span-2 rail:row-start-1 rail:[&>:first-child]:mt-0">{main}</div>
      {aside ? <div className={cx("min-w-0 rail:col-start-2 rail:row-start-2", !lead && "rail:[&>:first-child]:mt-0")}>{aside}</div> : null}
      {foot ? <div className="rail:col-span-full rail:row-start-3">{foot}</div> : null}
    </div>
  );
}

/**
 * The page's one action kept within reach on a computer: a small bar of night at the foot of
 * the window, shown (by whoever renders it) once the invitation has scrolled away. One line
 * and the one white button. Never on a phone, where the invitation is a thumb away.
 *
 *   <ReachBar action={<Button kind="light" href="#invitation">Reply</Button>}>Are you coming, Tom?</ReachBar>
 */
export function ReachBar({ action, label, children }: { action: ReactNode; /** What the bar is, for a screen reader: "Your reply". */ label: string; children: ReactNode }) {
  return (
    <aside aria-label={label} className="pointer-events-none fixed inset-x-0 bottom-6 z-20 hidden justify-center px-8 rail:flex">
      <div className="pointer-events-auto flex max-w-full items-center gap-4 rounded-pill bg-plate py-2 pr-2 pl-6 text-on-plate shadow-float [--focus:var(--focus-sky)] motion:animate-rise">
        <p className="min-w-0 text-17 font-bold">{tidy(children)}</p>
        {action}
      </div>
    </aside>
  );
}

/**
 * A card of switches, one to a row with a hairline between them. Each child is a <Switch>
 * (src/components/ui/choice-inputs), which is the whole row and its own target.
 *
 *   <SwitchList aria-labelledby="h-parts">
 *     <Switch label="The plan" sub="From Schedule: the days and what's on" defaultChecked name="schedule" />
 *     <Switch label="Who's coming" sub="First names, for people with their own link" name="who" />
 *   </SwitchList>
 */
export function SwitchList({ className, children, ...rest }: { className?: string; children: ReactNode; "aria-label"?: string; "aria-labelledby"?: string }) {
  return (
    <div role="group" {...rest} className={cx("divide-y divide-line rounded-card bg-surface px-4 py-1.5 shadow-card [&>*]:py-3", className)}>
      {children}
    </div>
  );
}

/**
 * The host's own words, on paper: what she wrote is shown as she wrote it, line breaks kept.
 * `facts` are short labelled lines under it ("What to wear", "Parking"); `foot` is one button.
 *
 *   <WordsCard facts={[{ label: "What to wear", text: "Pajamas on Christmas morning." }]} from="Hosted by Lydia and Rob">
 *     A week at the lake house, all of us under one roof.
 *   </WordsCard>
 */
export function WordsCard({
  facts = [],
  from,
  foot,
  className,
  children,
}: {
  facts?: readonly { label: string; text: ReactNode }[];
  /** A quiet last line: who is saying it, or when. */
  from?: ReactNode;
  foot?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cx("rounded-card bg-surface p-4 shadow-card [overflow-wrap:anywhere]", className)}>
      {children ? <p className="text-17 text-pretty whitespace-pre-line rail:max-w-[68ch]">{tidy(children)}</p> : null}
      {facts.length > 0 ? (
        <dl className={cx("flex flex-col gap-2.5", children ? "mt-3.5" : undefined)}>
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt className="text-15 font-bold">{fact.label}</dt>
              <dd className="text-17 whitespace-pre-line text-ink-2 rail:max-w-[68ch]">{tidy(fact.text)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {from ? <p className={cx("text-15 text-ink-3", Boolean(children) || facts.length > 0 ? "mt-3" : undefined)}>{tidy(from)}</p> : null}
      {foot ? <div className={cx("flex", Boolean(children) || facts.length > 0 || Boolean(from) ? "mt-4" : undefined)}>{foot}</div> : null}
    </div>
  );
}

/** The card that holds questions and their answers. */
export function QaList({ className, children, ...rest }: { className?: string; children: ReactNode; "aria-label"?: string; "aria-labelledby"?: string }) {
  return (
    <div {...rest} className={cx("divide-y divide-line rounded-card bg-surface px-4 shadow-card [overflow-wrap:anywhere]", className)}>
      {children}
    </div>
  );
}

/**
 * One question that opens to its answer. A native <details>: it opens before the page's
 * scripts arrive, by keyboard, and a screen reader says whether it is open. The question is
 * the whole row, at least 56 tall, and ends with a chevron that turns.
 */
export function Qa({ question, open = false, children }: { question: ReactNode; open?: boolean; children: ReactNode }) {
  return (
    <details open={open || undefined} className="group">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-3 text-17 leading-[1.3] font-bold select-none [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{tidy(question)}</span>
        <ChevronDown className="size-5 flex-none text-ink-3 motion:transition-transform motion:duration-[160ms] group-open:rotate-180" strokeWidth={2} aria-hidden="true" />
      </summary>
      <p className="pb-4 text-17 text-pretty whitespace-pre-line text-ink-2">{tidy(children)}</p>
    </details>
  );
}

/**
 * A page shown inside a screen exactly as someone else will see it: the Share page tool's
 * "Look it over". The page inside cannot be pressed or reached by keyboard (it is a picture
 * of the page, not the page), and a screen reader is told what it is and skips its inside.
 * `caption` says whose eyes these are ("As Ruth and Walt see it").
 *
 * A picture is nothing to someone who cannot see it, and nothing inert is ever read out. So
 * a preview never stands alone: give the same page as words right under it, with <PageWords>
 * (finding A18).
 */
export function PreviewFrame({ caption, label, className, children }: { caption: ReactNode; /** For a screen reader: "The page as a guest sees it". */ label: string; className?: string; children: ReactNode }) {
  return (
    <figure className={cx("m-0", className)}>
      <figcaption className="mb-2 text-15 font-semibold text-ink-2 [overflow-wrap:anywhere]">{tidy(caption)}</figcaption>
      <div role="img" aria-label={label} className="relative overflow-hidden rounded-card bg-bg shadow-float">
        {/* inert and hidden from a screen reader: nothing inside can be pressed, focused or read out one piece at a time */}
        <div inert aria-hidden="true" className="pointer-events-none select-none">
          {children}
        </div>
      </div>
    </figure>
  );
}

/**
 * A page as words: each of its parts as a small heading with what it says under it, on one
 * card. It stands under a <PreviewFrame>, folded away (in a <MoreFold>), for whoever reads a
 * page instead of looking at it.
 *
 *   <PageWords parts={[{ title: "The plan", lines: ["Sat Dec 19: Everyone arrives, pizza night"] }]} />
 */
export function PageWords({ parts, headingLevel: Heading = "h3", className, ...rest }: { parts: readonly { title: string; lines: readonly string[] }[]; headingLevel?: "h3" | "h4"; className?: string; "aria-label"?: string }) {
  return (
    <div {...rest} className={cx("divide-y divide-line rounded-card bg-surface px-4 shadow-card [overflow-wrap:anywhere]", className)}>
      {parts.map((part, index) => (
        <section key={index} className="py-3.5">
          <Heading className="text-15 font-bold">{tidy(part.title)}</Heading>
          {part.lines.length === 1 ? (
            <p className="mt-1 text-17 whitespace-pre-line text-ink-2">{tidy(part.lines[0])}</p>
          ) : (
            <ul className="mt-1 flex flex-col gap-1">
              {part.lines.map((line, at) => (
                <li key={at} className="text-17 whitespace-pre-line text-ink-2">
                  {tidy(line)}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

/**
 * A QR code to print or to hold up, with the address it opens written underneath. The code is
 * always night on white, in light and in dark: a camera needs the contrast, and paper is white.
 * `svg` is the code's own markup (the `qrcode` package's `toString(…, { type: "svg" })`), made
 * on the server from an address of this site.
 */
export function QrBlock({ svg, label, address, className }: { svg: string; /** "QR code for etoile.app/hartley-christmas" */ label: string; address: string; className?: string }) {
  return (
    <div className={cx("flex flex-col items-center gap-3 rounded-card bg-surface p-5 shadow-card [overflow-wrap:anywhere]", className)}>
      <div role="img" aria-label={label} className="w-full max-w-[13rem] rounded-chip bg-[#FFFFFF] p-3 [&>svg]:block [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="max-w-full text-center text-15 leading-[1.35]">
        <Mono>{address}</Mono>
      </p>
    </div>
  );
}
