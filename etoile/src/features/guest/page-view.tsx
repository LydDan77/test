import { CalendarDays, CalendarPlus, Gift, MessageCircle, MessageCircleQuestion, Navigation, PartyPopper, Pin, Plane, PlaneLanding, PlaneTakeoff, Presentation, Salad, TreePine, Utensils, Waves, type LucideIcon } from "lucide-react";
import type { Route } from "next";
import { Suspense, type ReactNode } from "react";
import { Mark } from "@/components/brand/mark";
import { PaperOverCover } from "@/components/shell/page";
import { PlacePicture } from "@/components/sky";
import { MoreFold } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { AskCard, ItemCard, PictureCard, WhoCard } from "@/components/ui/card";
import { PageSpread, Qa, QaList, WordsCard } from "@/components/ui/page-parts";
import { BringRow, DayRow, LookList, LookRow, RowList, StopRow, WhereRow } from "@/components/ui/rows";
import { ClosingLine, Section, SectionHead, SectionSub } from "@/components/ui/section";
import { Status } from "@/components/ui/status";
import { Time } from "@/components/ui/time";
import { BRAND } from "@/lib/brand";
import type { UnitSystem } from "@/lib/domain";
import { listOf } from "@/lib/people/text";
import { formatDate, formatDateRange, localDateOf } from "@/lib/time";
import { BringButton } from "./bring-button";
import type { GuestExtras } from "./load";
import type { ArrivalLine, DayKind, PageSection, ScheduleRow, SharePageModel, Travel } from "./model";
import { ReplyPlate } from "./reply-plate";
import { ReplyReach } from "./reply-reach";
import { guestRoutes } from "./routes";
import { ClockWaiting, LiveClock, PackingCard, PackingWaiting } from "./weather";
import { WhoAreYou } from "./who-are-you";

// The page a plan shares, as a visitor sees it: the invitation, the time and the sky there
// right now, then the parts the organizer switched on, on paper (5-page.png). A guest with
// their own link also gets their own part: what is still missing from them, with one button
// each. The Share page tool shows this same component as its preview.
//
// No app chrome: this is a web page for people who have never heard of the app. On a phone it
// is the 430px column it is drawn as. On a computer (`wide`, from 960) it is laid out as the
// little website it is: the invitation a band of sky across the window, the paper in two
// columns (see <PageSpread> and `invitationBand` in the design system). Everything it shows
// comes from the page's model (./model), which is worked out from the public copy of the plan
// and nothing else.

const DAY_ICONS: Record<DayKind, LucideIcon> = { arrive: PlaneLanding, food: Utensils, gift: Gift, water: Waves, outdoors: TreePine, music: PartyPopper, work: Presentation, day: CalendarDays };

/** How many days of the plan show before the rest are folded away. */
const DAYS_SHOWN = 6;

/**
 * One thing on the plan: its name, then when and where it is ("2:00 PM to 5:00 PM · Grandma
 * June’s house"), then the line she wrote about it (finding F12).
 */
function dayRow(row: ScheduleRow) {
  const when = row.at ? (
    <>
      <Time at={row.at.at} tz={row.at.tz} user={null} />
      {row.until ? (
        <>
          {" to "}
          <Time at={row.until.at} tz={row.until.tz} user={null} />
        </>
      ) : null}
    </>
  ) : null;
  const sub =
    when || row.where || row.sub ? (
      <>
        {when || row.where ? (
          <span className="block">
            {when}
            {when && row.where ? " · " : null}
            {row.where}
          </span>
        ) : null}
        {row.sub ? <span className="block">{row.sub}</span> : null}
      </>
    ) : undefined;
  return <DayRow key={row.id} weekday={row.weekday} date={row.day} title={row.title} sub={sub} icon={DAY_ICONS[row.kind]} />;
}

function arrivalRow(row: ArrivalLine) {
  return (
    <StopRow
      key={row.id}
      time={row.at ? <Time at={row.at.at} tz={row.at.tz} user={null} variant="lockup" size="s" /> : <span className="text-13 font-semibold text-ink-3">No time yet</span>}
      title={row.yours ? `${row.who} (you)` : row.who}
      sub={row.at ? `${formatDate(dayOf(row.at), { weekday: true })} · ${row.how}` : row.how}
      tag={row.ride ? <Status kind={/needs a ride|asked for a ride/i.test(row.ride) ? "wait" : "done"} size="s">{row.ride}</Status> : undefined}
    />
  );
}

/** The local day of an instant at its own place, as YYYY-MM-DD. */
function dayOf(at: { at: string; tz: string }): string {
  return localDateOf(at.at, at.tz);
}

type Shown = {
  page: SharePageModel;
  token: string | null;
  units: UnitSystem;
  now: Date;
  /** True when "I'll bring it" may be the page's one filled button. */
  bringFilled: boolean;
};

function SectionView({ section, shown }: { section: PageSection; shown: Shown }) {
  const { page, token, units, now } = shown;
  const id = `h-${section.key}`;
  switch (section.type) {
    case "announcement":
      return (
        <Section aria-label="A note from the host">
          {/* Her note is a whole sentence: a paragraph to read, not a heading (finding A22). The section itself is the landmark. */}
          <ItemCard icon={Pin} kicker={`${page.host ? `From ${page.host}` : "From the host"} · ${formatDate(dayOf({ at: section.postedAt, tz: page.tz }), { weekday: true })}`} title={section.text} headingLevel="p" />
        </Section>
      );
    case "details":
      return (
        <Section aria-labelledby={id}>
          <SectionHead id={id} title={section.title} />
          <WordsCard facts={section.dressCode ? [{ label: "What to wear", text: section.dressCode }] : []} from={section.hostLine ?? undefined}>
            {section.text ?? undefined}
          </WordsCard>
        </Section>
      );
    case "schedule": {
      const first = section.rows.slice(0, section.rows.length <= DAYS_SHOWN + 1 ? section.rows.length : DAYS_SHOWN);
      const rest = section.rows.slice(first.length);
      return (
        <Section aria-labelledby={id}>
          <SectionHead id={id} title={section.title} />
          <RowList as="ul" aria-labelledby={id}>
            {first.map(dayRow)}
          </RowList>
          {rest.length > 0 ? (
            <MoreFold more={`See the other ${rest.length}`} className="mt-3">
              <RowList as="ul" className="mt-3" aria-label={`More of ${section.title.toLowerCase()}`}>
                {rest.map(dayRow)}
              </RowList>
            </MoreFold>
          ) : null}
        </Section>
      );
    }
    case "stay":
      return (
        <Section aria-labelledby={id}>
          <SectionHead id={id} title={section.title} />
          <PictureCard
            picture={<PlacePicture place={section.picture.place} noon={section.picture.noon} />}
            title={section.name}
            action={
              section.directionsUrl ? (
                <Button kind="soft" block icon={Navigation} href={section.directionsUrl} external>
                  Get directions
                </Button>
              ) : section.block?.url ? (
                <Button kind="soft" block href={section.block.url} external>
                  Book a room
                </Button>
              ) : undefined
            }
          >
            {[section.sentence, section.room, section.block?.code ? `Ask for the block “${section.block.code}”${section.block.bookBy ? ` by ${formatDate(section.block.bookBy, { weekday: true })}` : ""}.` : null].filter(Boolean).join(" ") || undefined}
          </PictureCard>
        </Section>
      );
    case "getting_there":
      return (
        <Section aria-labelledby={id}>
          <SectionHead id={id} title={section.title} />
          <WordsCard
            facts={section.parking ? [{ label: "Parking", text: section.parking }] : []}
            foot={
              section.directionsUrl ? (
                <Button kind="soft" block icon={Navigation} href={section.directionsUrl} external>
                  Get directions
                </Button>
              ) : undefined
            }
          >
            {section.text ?? undefined}
          </WordsCard>
        </Section>
      );
    case "who":
      return (
        <Section aria-labelledby={id}>
          <SectionHead id={id} title={section.title} note={`${section.coming} of ${section.total}`} />
          {section.people.length > 0 ? <WhoCard people={section.people.map((person) => ({ name: person.name, waiting: person.waiting }))}>{section.sentence}</WhoCard> : <WordsCard>{section.sentence}</WordsCard>}
        </Section>
      );
    case "arrivals":
      return (
        <Section aria-labelledby={id}>
          <SectionHead id={id} title={section.title} />
          <RowList aria-labelledby={id}>{section.rows.map(arrivalRow)}</RowList>
        </Section>
      );
    case "bring": {
      const firstOpen = section.items.find((item) => item.state === "open")?.id;
      return (
        <Section aria-labelledby={id}>
          <SectionHead id={id} title={section.title} />
          {section.note ? <SectionSub>{section.note}</SectionSub> : null}
          {section.items.length > 0 ? (
            <RowList as="ul" aria-labelledby={id}>
              {section.items.map((item) => (
                <BringRow
                  key={item.id}
                  title={item.title}
                  status={<Status kind={item.state === "open" ? "wait" : "done"}>{item.line}</Status>}
                  action={
                    token && page.household && item.state !== "taken" ? (
                      <BringButton slug={page.slug} token={token} taskId={item.id} title={item.title} mode={item.state === "open" ? "take" : "release"} filled={shown.bringFilled && item.id === firstOpen} />
                    ) : undefined
                  }
                />
              ))}
            </RowList>
          ) : null}
          {section.packing.length > 0 ? <WordsCard className={section.items.length > 0 ? "mt-3" : undefined} facts={[{ label: "Don’t forget", text: section.packing.join("\n") }]} /> : null}
        </Section>
      );
    }
    case "weather":
      if (!page.forecastPlace || !page.startDate) return null;
      return (
        <Section aria-labelledby={id}>
          <SectionHead id={id} title={section.title} />
          {/* The preview shows the real sentence too: "exactly what they'll see" (findings F41, P23). */}
          <Suspense fallback={<PackingWaiting />}>
            <PackingCard place={page.forecastPlace} startDate={page.startDate} endDate={page.endDate ?? page.startDate} units={units} now={now} />
          </Suspense>
        </Section>
      );
    case "faq":
      return (
        <Section aria-labelledby={id}>
          <SectionHead id={id} title={section.title} />
          <QaList aria-labelledby={id}>
            {section.items.map((item, index) => (
              <Qa key={index} question={item.question}>
                {item.answer}
              </Qa>
            ))}
          </QaList>
        </Section>
      );
    case "contact":
      return (
        <Section aria-label="Who to ask">
          <div className="flex flex-col gap-3">
            {section.people.map((person, index) => {
              const first = person.name.split(/\s+/)[0];
              const digits = person.phone ? person.phone.replace(/[^\d+]/g, "") : "";
              return (
                <AskCard
                  key={index}
                  id={index === 0 ? "h-contact" : undefined}
                  title={index === 0 ? "Questions?" : (person.role ?? "Questions?")}
                  action={
                    digits ? (
                      <Button kind="soft" icon={MessageCircle} href={`sms:${digits}`} external>
                        Text {first}
                      </Button>
                    ) : null
                  }
                >
                  {digits ? `Text ${first}.` : `Ask ${first}.`}
                </AskCard>
              );
            })}
          </div>
        </Section>
      );
    case "text":
      return (
        <Section aria-labelledby={id}>
          <SectionHead id={id} title={section.title} />
          {section.text ? <WordsCard>{section.text}</WordsCard> : null}
          {section.links.length > 0 ? (
            <div className={section.text ? "mt-3 flex flex-col gap-2.5" : "flex flex-col gap-2.5"}>
              {section.links.map((link, index) => (
                <WhereRow key={index} name={link.label} sub={hostOf(link.url)} href={link.url} external />
              ))}
            </div>
          ) : null}
        </Section>
      );
  }
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

/** Her own questions that this household has not answered yet. */
function openQuestions(page: SharePageModel, extras: GuestExtras | null) {
  const answers = extras?.answers ?? {};
  return page.reply.questions.filter((question) => {
    const given = answers[question.id];
    return given === undefined || given === null || given === "" || (Array.isArray(given) && given.length === 0);
  });
}

/** What glows in "Your part": the host's question first (it follows the tap on "I'm coming"), then how they are getting there. */
function firstMissing(page: SharePageModel, extras: GuestExtras | null): "question" | "arrival" | null {
  const household = page.household;
  if (!household || !page.yours || page.over) return null;
  const coming = household.members.some((member) => member.reply === "yes" || member.reply === "maybe");
  if (!coming) return null;
  if (page.reply.open && openQuestions(page, extras).length > 0) return "question";
  return !page.yours.there && page.yours.arrivalAsked ? "arrival" : null;
}

/** A guest's own part: the first thing still missing glows, the rest are rows with Change. */
function Yours({ page, token, extras }: { page: SharePageModel; token: string; extras: GuestExtras | null }) {
  const household = page.household;
  const yours = page.yours;
  if (!household || !yours) return null;
  const routes = guestRoutes(page.slug, token);
  const replied = household.members.filter((member) => member.reply !== "none");
  const coming = household.members.filter((member) => member.reply === "yes" || member.reply === "maybe");
  // Nothing more to ask of a household that is not coming, or has not said yet.
  if (replied.length === 0 || coming.length === 0) return null;

  const several = household.members.length > 1;
  const host = page.host ?? "the host";
  const there = yours.there;
  const back = yours.home;
  const missing = firstMissing(page, extras);
  const questions = openQuestions(page, extras);
  const diet = extras ? household.members.map((member) => ({ first: member.first, text: extras.diet[member.id] ?? "" })).filter((entry) => entry.text) : [];
  const dates = page.startDate ? formatDateRange(page.startDate, page.endDate ?? page.startDate) : null;
  const when = (travel: Travel) =>
    travel.at ? (
      <>
        {formatDate(dayOf(travel.at), { weekday: true })}, <Time at={travel.at.at} tz={travel.at.tz} user={null} />
        {travel.rideLine ? ` · ${travel.rideLine}` : ""}
      </>
    ) : (
      (travel.rideLine ?? undefined)
    );
  // A flight the organizer saved is hers to change; all a guest can add to it is whether they need a ride.
  const canChange = (travel: Travel | null) => !page.over && (!travel?.fromBooking || yours.rideAsked);
  const yes = household.members.filter((member) => member.reply === "yes");
  const maybe = household.members.filter((member) => member.reply === "maybe");
  const replyValue =
    yes.length === household.members.length
      ? several
        ? "All of you are coming"
        : "You’re coming"
      : !several
        ? "Not sure yet"
        : [yes.length > 0 ? `${listOf(yes.map((member) => member.first))} ${yes.length === 1 ? "is" : "are"} coming` : null, maybe.length > 0 ? `${listOf(maybe.map((member) => member.first))} ${maybe.length === 1 ? "isn’t" : "aren’t"} sure yet` : null].filter(Boolean).join(" · ");

  return (
    <Section aria-labelledby="h-yours">
      <SectionHead id="h-yours" title={several ? "Your part" : `Your part, ${household.members[0].first}`} />
      {missing === "question" ? (
        // Her own question follows the one-tap reply: it is asked here, once, in gold (finding F42).
        <ItemCard
          next
          icon={MessageCircleQuestion}
          kicker={`${host[0].toUpperCase()}${host.slice(1)} asks`}
          headingLevel="h3"
          title={questions.length === 1 ? questions[0].label : `${questions.length} questions for you.`}
          sub={questions.length === 1 ? "A line in your own words is plenty." : "They take a minute."}
          action={
            <Button kind="primary" href={routes.reply}>
              Answer
            </Button>
          }
          className="mb-3"
        />
      ) : missing === "arrival" ? (
        <ItemCard
          next
          icon={Plane}
          kicker="Getting there"
          headingLevel="h3"
          title={`Tell ${host} how you’re getting there.`}
          sub="A flight number and when it lands, or “driving, about 4 PM”."
          action={
            <Button kind="primary" href={routes.arriving}>
              Add it
            </Button>
          }
          className="mb-3"
        />
      ) : null}
      <LookList aria-labelledby="h-yours">
        {several || page.reply.questions.length > 0 || page.reply.allowMaybe ? (
          <LookRow icon={PartyPopper} label="Your reply" value={replyValue} sub={page.reply.byLine ?? undefined} change={page.reply.open ? { href: routes.reply } : undefined} />
        ) : null}
        {missing !== "arrival" ? (
          <LookRow icon={Plane} label="Getting there" value={there?.line ?? "Not told yet"} sub={there ? when(there) : undefined} change={canChange(there) ? { href: routes.arriving, children: there ? "Change" : "Add it" } : undefined} />
        ) : null}
        {there && there.mode !== "local" && !page.over ? (
          <LookRow icon={PlaneTakeoff} label="Getting home" value={back?.line ?? "Not told yet"} sub={back ? when(back) : undefined} change={canChange(back) ? { href: routes.home, children: back ? "Change" : "Add it" } : undefined} />
        ) : null}
        {yours.dietAsked ? (
          <LookRow
            icon={Salad}
            label="Food"
            value={diet.length === 0 ? "Nothing to tell us yet" : diet.length === 1 && !several ? diet[0].text : diet.map((entry) => `${entry.first}: ${entry.text}`).join(" · ")}
            change={page.over ? undefined : { href: routes.food }}
          />
        ) : null}
        {dates ? <LookRow icon={CalendarPlus} label="Your calendar" value={dates} sub="The dates and the plan, in one file" change={{ href: routes.calendar, external: true, children: "Add it", download: true }} /> : null}
      </LookList>
    </Section>
  );
}

export type SharePageProps = {
  page: SharePageModel;
  token: string | null;
  units: UnitSystem;
  extras: GuestExtras | null;
  now: Date;
  /** The Share page tool's preview: the same page (the weather's own sentence included), with nothing that follows the window. */
  preview?: boolean;
  /**
   * The page itself, in a column that takes the whole window from 960 (<PageColumn wide>): the
   * invitation becomes a band of sky and the paper two columns. Left out (the tool's preview,
   * which stands in a phone's width whatever the window), it is the phone's page.
   */
  wide?: boolean;
};

/** The parts that open the right-hand column on a computer: what is glanced at, not read. Everything from the first of them on goes there. */
const GLANCED: ReadonlySet<PageSection["type"]> = new Set(["who", "arrivals", "bring", "weather", "faq", "contact"]);

/** The whole page. Wrap it in the page's column: <PageColumn wide> for the real thing, <PreviewFrame> in the tool. */
export function SharePage({ page, token, units, extras, now, preview = false, wide = false }: SharePageProps) {
  const routes = guestRoutes(page.slug, token);
  const household = page.household;
  const identified = household !== null && token !== null;
  const goldCard = identified && firstMissing(page, extras) !== null;
  const shown: Shown = { page, token, units, now, bringFilled: !goldCard };
  const byName = !household && page.reply.byName;

  // Her order is kept. On a computer it is cut once, at the first part that is only glanced at
  // (who is coming, what to bring …): what comes before is the left column, the rest the right.
  // On a phone the two halves simply follow each other, so nothing there changes.
  const cut = page.sections.findIndex((section) => GLANCED.has(section.type));
  const read = cut < 0 ? page.sections : page.sections.slice(0, cut);
  const glanced = cut < 0 ? [] : page.sections.slice(cut);
  const view = (section: PageSection) => <SectionView key={section.key} section={section} shown={shown} />;

  // The clock is drawn at once from the sun alone and takes its weather when the source answers.
  const lead = page.clock ? (
    <Suspense fallback={<ClockWaiting place={page.clock.place} label={page.clock.label} now={now} />}>
      <LiveClock place={page.clock.place} label={page.clock.label} where={page.clock.where} units={units} now={now} weather={page.clock.weather} />
    </Suspense>
  ) : null;

  const first: ReactNode[] = [];
  if (byName) {
    first.push(
      <Section key="who-are-you" id="who-are-you" aria-labelledby="h-who-are-you" className="scroll-mt-6">
        <SectionHead id="h-who-are-you" title="Which one are you?" />
        <SectionSub>{page.viewer === "guest" ? "Type your name and say whether you’re coming." : `If ${page.host ?? "your host"} sent you your own link, open that instead: it knows who you are. Otherwise, type your name.`}</SectionSub>
        <WhoAreYou slug={page.slug} host={page.host} allowMaybe={page.reply.allowMaybe} />
      </Section>,
    );
  }
  if (identified && token) first.push(<Yours key="yours" page={page} token={token} extras={extras} />);
  let main: ReactNode[] = [...first, ...read.map(view)];
  let aside: ReactNode[] = glanced.map(view);
  // Nothing to read: what there is takes the wider column.
  if (main.length === 0) [main, aside] = [aside, []];
  if (main.length === 0 && !lead) {
    main = [
      <Section key="empty">
        <WordsCard>There’s nothing more on this page yet. Check back closer to the day.</WordsCard>
      </Section>,
    ];
  }

  const foot = (
    <ClosingLine quiet mark={<Mark size="s" />}>
      Made with {BRAND.name}
    </ClosingLine>
  );

  // Once the invitation has scrolled away on a computer, its reply is one press from anywhere.
  const waiting = identified && page.reply.open && household.members.some((member) => member.reply === "none");
  const reach =
    wide && !preview ? (
      waiting ? (
        <ReplyReach watch="invitation" to="invitation" focus=".sk-invite-reply button" label="Reply">
          {household.members.length === 1 ? `Are you coming, ${household.members[0].first}?` : "Are you coming?"}
        </ReplyReach>
      ) : byName ? (
        <ReplyReach watch="invitation" to="who-are-you" focus="input[name=name]" label="Reply">
          Are you coming?
        </ReplyReach>
      ) : null
    ) : null;

  return (
    <>
      <div id="invitation" className="scroll-mt-0">
        <ReplyPlate
          plate={page.plate}
          members={household?.members ?? []}
          open={page.reply.open}
          byDay={page.reply.byDay}
          slug={page.slug}
          token={token}
          notYouHref={routes.page}
          eachHref={identified ? routes.reply : undefined}
          askHref={byName ? ("#who-are-you" as Route) : undefined}
          wide={wide}
        />
      </div>
      {/* With the reply bar at the foot of the window, the page ends with room for it: the closing line is never under the bar. */}
      <PaperOverCover className={wide ? (reach ? "pt-4 pb-6 rail:px-0 rail:pb-24" : "pt-4 pb-6 rail:px-0") : "pt-4 pb-6 rail:px-4"}>
        {wide ? (
          <PageSpread lead={lead} main={main} aside={aside.length > 0 ? aside : undefined} foot={foot} />
        ) : (
          <>
            {lead}
            {main}
            {aside}
            {foot}
          </>
        )}
      </PaperOverCover>
      {reach}
    </>
  );
}
