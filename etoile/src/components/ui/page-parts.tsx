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
//   <SwitchList>     a card of <Switch> rows, a hairline between them ("What should the family see?")
//   <WordsCard>      the host's own words on paper: a welcome, directions, a note
//   <QaList> <Qa>    questions that open to their answers ("Good to know")
//   <PreviewFrame>   a page shown inside a screen, exactly as someone else will see it
//   <QrBlock>        a QR code to print or hold up, with the address written under it

/**
 * The column of a page that has no app chrome at all: 430 wide and centred at every width, as
 * a flow is, with the page's own bottom room. `pad` gives it the page's 16px side margin (a
 * gate, a not-found page); without it the content runs edge to edge (a page that opens with
 * its invitation).
 */
export function PageColumn({ pad = false, className, children }: { pad?: boolean; className?: string; children: ReactNode }) {
  return (
    <main
      className={cx(
        "mx-auto w-full max-w-[430px] pb-[calc(40px+env(safe-area-inset-bottom))] [overflow-wrap:anywhere]",
        pad && "pt-[calc(40px+env(safe-area-inset-top))] pr-[max(16px,env(safe-area-inset-right))] pl-[max(16px,env(safe-area-inset-left))]",
        className,
      )}
    >
      {children}
    </main>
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
      {children ? <p className="text-17 text-pretty whitespace-pre-line">{tidy(children)}</p> : null}
      {facts.length > 0 ? (
        <dl className={cx("flex flex-col gap-2.5", children ? "mt-3.5" : undefined)}>
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt className="text-15 font-bold">{fact.label}</dt>
              <dd className="text-17 whitespace-pre-line text-ink-2">{tidy(fact.text)}</dd>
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
