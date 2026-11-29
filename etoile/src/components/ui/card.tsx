import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { AvatarStack, type StackPerson } from "./avatar";
import { Bubble } from "./bubble";
import { cx } from "./cx";
import { Status } from "./status";
import { Mono } from "./tag";
import { tidy } from "./text";

// Paper: a white card on the page (DESIGN.md section 7, "Card, and the 'needs you' card").

/** White, radius 24, the card shadow, 16 padding. `pad={false}` for a card that holds rows or a picture. */
export function Card({
  as: Tag = "div",
  pad = true,
  className,
  children,
  ...rest
}: {
  as?: "div" | "section" | "article" | "ul" | "ol" | "li";
  pad?: boolean;
  className?: string;
  children: ReactNode;
  id?: string;
  role?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}) {
  return (
    <Tag {...rest} className={cx("rounded-card bg-surface shadow-card", pad && "p-4", className)}>
      {children}
    </Tag>
  );
}

/**
 * One thing to do or to know, as a card: an icon circle, an optional kicker, a title that is a
 * plain sentence, one line of why, and one button.
 *
 * `next` makes it THE GOLD CARD: the first thing that needs you. There is one per paper screen
 * (on a trip it shows twice: as this card and as its tool's tile). Everything after it,
 * including a second thing that needs you and anything that is only a suggestion, is a white
 * card with a grey icon circle and a soft button.
 *
 *   <ItemCard next icon={Car} kicker="Car" title="Find the minivan." sub="Book by Dec 5. Holiday rentals sell out."
 *     action={<Button kind="primary" href={…} iconEnd={ArrowRight}>Find a minivan</Button>} />
 *
 * On Heads up every item also says why she is seeing it and where it came from:
 *   <ItemCard icon={Plane} title="3 people still need flights for the kickoff." text="Priya, Marcus and Dana. …"
 *     why="For the Q1 Sales Kickoff, Jan 12–15" from="From this week's fares to Austin" action={…} />
 */
export function ItemCard({
  icon,
  lead,
  next = false,
  kicker,
  title,
  sub,
  text,
  why,
  from,
  action,
  corner,
  align = "start",
  as: Tag = "div",
  headingLevel: Heading = "h3",
  className,
}: {
  /** The tool's own icon (a car, people, a plane), so cards can be told apart at a glance. */
  icon?: LucideIcon;
  /** Instead of the icon circle: a small sky for a note about a place. */
  lead?: ReactNode;
  next?: boolean;
  /** The tool's name. With `next` it reads "Car · needs you" beside the ringed star. */
  kicker?: string;
  title: ReactNode;
  /** One line of why, at 15px (a trip's list). */
  sub?: ReactNode;
  /** The same at 17px (Heads up). */
  text?: ReactNode;
  /** Heads up: why she is seeing it ("For your Christmas trip"). */
  why?: ReactNode;
  /** Heads up: where it came from ("From today's rental prices"). */
  from?: ReactNode;
  /** One button: primary on the gold card, soft everywhere else. */
  action?: ReactNode;
  /**
   * One small round control for the card itself, in its top corner beside the title (Heads up:
   * the tick that puts a note away). A 44px <RoundButton kind="quiet">; the title keeps clear of it.
   */
  corner?: ReactNode;
  /** `center` for a card with no button (the next real event when everything is done). */
  align?: "start" | "center";
  as?: "div" | "article" | "li";
  /** `"p"` when the title is a whole sentence someone wrote (a host's pinned note): words to read, not a heading to jump to. */
  headingLevel?: "h2" | "h3" | "h4" | "p";
  className?: string;
}) {
  return (
    <Tag className={cx("flex gap-3.5 rounded-card p-4", align === "center" && "items-center", next ? "bg-next-bg edge-next" : "bg-surface shadow-card", className)}>
      {lead ?? <Bubble icon={icon} next={next} />}
      <div className="min-w-0 flex-1">
        {kicker ? (
          next ? (
            <Status kind="next" size="s" center className="mb-px">
              {kicker} · needs you
            </Status>
          ) : (
            <p className="text-13 font-bold text-ink-3">{kicker}</p>
          )
        ) : null}
        {corner ? (
          // the title and the corner's control share a row; everything under them has the card's full width
          <div className="flex items-start gap-2">
            <Heading className="min-w-0 flex-1 text-17 leading-[1.3] font-bold">{tidy(title)}</Heading>
            <div className="-mt-1.5 -mr-1.5 flex-none">{corner}</div>
          </div>
        ) : (
          <Heading className="text-17 leading-[1.3] font-bold">{tidy(title)}</Heading>
        )}
        {sub ? <p className="mt-0.5 text-15 text-pretty text-ink-2">{tidy(sub)}</p> : null}
        {text ? <p className="mt-0.5 text-17 text-ink-2">{tidy(text)}</p> : null}
        {why || from ? (
          <p className={cx("mt-2 text-15", next ? "text-next-ink" : "text-ink-3")}>
            {why ? <span className="block">{tidy(why)}</span> : null}
            {/* two lines to the eye; to a screen reader two sentences, not one run-on ("For Christmas From your plan") */}
            {why && from ? <span className="sr-only">. </span> : null}
            {from ? <span className="block">{tidy(from)}</span> : null}
          </p>
        ) : null}
        {action ? <div className={cx("flex max-w-full", why || from || text ? "mt-3.5" : "mt-3")}>{action}</div> : null}
      </div>
    </Tag>
  );
}

// --- cards with a picture, and the small cards of a shared page ---------------------------------

/**
 * A card that opens with a picture: where we're staying. The picture is a place picture from
 * src/components/sky (the place by day, 140 tall, no words on it); then the place's name in the
 * moment face, one sentence, and one soft button the width of the card.
 */
export function PictureCard({
  picture,
  title,
  action,
  headingLevel: Heading = "h3",
  className,
  children,
}: {
  /** The place picture. Without one the card shows a plain band of night where it goes. */
  picture?: ReactNode;
  title: ReactNode;
  /** <Button kind="soft" block …>Get directions</Button> */
  action?: ReactNode;
  headingLevel?: "h2" | "h3";
  className?: string;
  /** One sentence about the place. */
  children?: ReactNode;
}) {
  return (
    <div className={cx("overflow-hidden rounded-card bg-surface shadow-card", className)}>
      <div className="relative isolate h-[140px] bg-plate">{picture}</div>
      <div className="p-4">
        <Heading className="moment text-24">{tidy(title)}</Heading>
        {children ? <p className="mt-1 text-17 text-ink-2">{tidy(children)}</p> : null}
        {action ? <div className="mt-4 flex">{action}</div> : null}
      </div>
    </div>
  );
}

/**
 * The family's page (or the team's), as a card on Home: its thumbnail, its address in the mono
 * face, how many have replied, and a soft Share button.
 */
export function PageCard({
  thumb,
  address,
  status,
  action,
  roomy = false,
  className,
}: {
  /**
   * The page's small picture as a link to the page (112 by 152, radius 14: the guests' view of
   * the plan's figure, from src/components/sky). Without one the card shows a plain piece of night.
   */
  thumb?: ReactNode;
  /** "etoile.app/hartley-christmas" (sitePublicAddress(slug)). */
  address: string;
  /** <Status kind="going">7 of 9 have replied</Status> */
  status?: ReactNode;
  /** <Button kind="soft" icon={Share}>Share</Button> */
  action?: ReactNode;
  /** Home's wide layout: a larger thumbnail from 960. */
  roomy?: boolean;
  className?: string;
}) {
  return (
    <div className={cx("flex gap-4 rounded-card bg-surface p-3.5 shadow-card", className)}>
      {thumb ?? <span aria-hidden="true" className={cx("block min-h-[152px] w-28 flex-none rounded-chip bg-plate", roomy && "rail:min-h-[172px] rail:w-[132px]")} />}
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2 pt-1">
        {/* min-w-0 and max-w-full: the column shrinks to fit, and an address with no hyphen must still wrap in it */}
        <p className="max-w-full min-w-0 text-15 leading-[1.35]">
          <Mono>{address}</Mono>
        </p>
        {status}
        {action ? <div className="mt-auto flex max-w-full">{action}</div> : null}
      </div>
    </div>
  );
}

/**
 * Who's coming, in a glance: everyone's initials in a row, and the same thing in words underneath.
 * Past eleven people the row shows the first ten and a count ("+21"), so it never runs out of
 * the card; the words underneath still name everyone.
 */
export function WhoCard({ people, className, children }: { people: readonly StackPerson[]; className?: string; /** "Lydia, Nora … are coming. Still waiting on Tom and Ben." */ children: ReactNode }) {
  return (
    <div className={cx("rounded-card bg-surface px-4 pt-[18px] pb-4 shadow-card", className)}>
      <AvatarStack people={people} max={people.length > 11 ? 10 : undefined} />
      <p className="mt-3 text-15 leading-[1.45] text-ink-2">{tidy(children)}</p>
    </div>
  );
}

/** A short question with its one answer beside it, at the end of a page: "Questions? Text Lydia." */
export function AskCard({ title, id, action, className, children }: { title: ReactNode; id?: string; action: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <div className={cx("flex flex-wrap items-center justify-between gap-3 rounded-card bg-surface py-[18px] pr-4 pl-5 shadow-card", className)}>
      <div className="min-w-0">
        <h2 id={id} className="moment text-24">
          {tidy(title)}
        </h2>
        {children ? <p className="text-17 text-ink-2">{tidy(children)}</p> : null}
      </div>
      {action}
    </div>
  );
}
