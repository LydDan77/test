import "server-only";

import { ArrowRight, BedDouble, Bike, CalendarDays, ChefHat, Clock, Gift, ListChecks, MapPin, ShoppingBasket, Store, Users, Utensils, type LucideIcon } from "lucide-react";
import type { Route } from "next";
import { notFound, redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { Assure, FlowScaffold } from "@/components/ui/flow";
import { NightRow } from "@/components/ui/night-row";
import { ChoiceRow, LookList, LookRow, RowList } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { Status } from "@/components/ui/status";
import { BookedWord } from "@/features/booking/booked-word";
import { toolHref } from "@/features/booking/model";
import { BookingToolPage, hubLit, toolBar, ToolAfter, toolIsLit, type ToolFrame } from "@/features/booking/tool-screen";
import { bookingTarget } from "@/features/booking/types";
import { sayName } from "@/features/plans/words";
import { clockText } from "@/lib/calendar";
import { addressText } from "@/lib/booking/wording";
import { formatDate, isLocalDate } from "@/lib/time";
import { orderOpensOn } from "@/lib/booking";
import { MealChoices, MealForm, PlanMealButton, type MealChoice } from "./choices";
import { dietLine, foodNights, homeForm, nightWords, stayPlaceOf, windowFor, type DeliverySort, type MealSort, type Night, type NightItem } from "./meals";

// Food's own screens: "Night · From where · Save it".
//
//   /plans/<id>/food                          the nights of the trip, with what is settled for each
//   …?night=2026-12-19                        "What's for dinner on arrival night?": the ways to feed it
//   …?night=2026-12-19&choose=table           the short form for a table (or choose=bringing)
//   …?booked=<id>                             back on the nights after something was settled: the quiet word
//
// An order that goes to a seller (a meal, groceries, catering) is the shared booking flow from
// there on: …?for=b-<id> is its search, …?step=save its record, and /food/<bookingId> one
// booking's own screen. This file hands those addresses straight to it.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Food's page. The shared flow signs her in, loads the plan once (the booking part, and who is
 * coming: what they can and cannot eat) and keeps its own steps; everything else is foodRoot.
 */
export function FoodToolPage({ params, searchParams }: { params: Promise<{ planId: string }>; searchParams: SearchParams }) {
  return <BookingToolPage kind="meal" params={params} searchParams={searchParams} include={["people"]} extra={{ root: foodRoot }} />;
}

function foodRoot(frame: ToolFrame, query: Record<string, string | undefined>) {
  const night = query.night;
  if (night !== undefined) {
    if (!isLocalDate(night)) notFound();
    const found = foodNights(frame.view).nights.find((entry) => entry.date === night);
    if (!found) notFound();
    if (query.choose === "table" || query.choose === "bringing") return <MealFormScreen frame={frame} night={found} sort={query.choose} />;
    if (query.choose === "delivered" || query.choose === "groceries" || query.choose === "catering") {
      // One of these already waiting for this night is the one to go on with.
      const waiting = found.items.find((item) => !item.settled && item.sort === query.choose);
      if (waiting) redirect(itemHref(frame, waiting));
      return <PlanOrderScreen frame={frame} night={found} sort={query.choose} />;
    }
    return <NightScreen frame={frame} night={found} />;
  }
  return <NightsScreen frame={frame} justBooked={query.booked ?? null} justChanged={query.changed ?? null} />;
}

/** The flow bar on Food's own screens: the lit star once the trip's Food tile says everything is settled. */
function foodBar(frame: ToolFrame) {
  const bar = toolBar(frame);
  const done = frame.view.tools.find((tool) => tool.tool === "food")?.tone === "done";
  return frame.mark !== "next" && done ? { ...bar, mark: "lit" as const } : bar;
}

const nightHref = (frame: ToolFrame, date: string, choose?: string) => `${frame.root}?night=${date}${choose ? `&choose=${choose}` : ""}` as Route;

/** Where one thing on a night goes: its own screen once it is settled, its search while it is still to order. */
function itemHref(frame: ToolFrame, item: NightItem): Route {
  // What someone was bringing before they said no is on record, with its own screen to change it or take it off.
  return (item.settled || item.declined ? `${frame.root}/${item.bookingId}` : toolHref(frame.planId, "food", { for: bookingTarget(item.bookingId) })) as Route;
}

const ITEM_ICONS: Record<MealSort, LucideIcon> = { delivered: Bike, groceries: ShoppingBasket, catering: Store, table: Utensils, cooking: ChefHat, bringing: Gift };
const SETTLED_WORDS: Record<MealSort, string> = { delivered: "Ordered", groceries: "Ordered", catering: "Ordered", table: "Booked", cooking: "Sorted", bringing: "Sorted" };

/** A night's state as a word plus a shape. */
function NightStatus({ night }: { night: Night }) {
  if (night.items.length === 0) return <Status kind="wait">Nothing planned yet</Status>;
  const allSettled = night.items.every((item) => item.settled);
  // Whoever was bringing dinner has said no, and nothing else is settled: the night waits for her again.
  const fellThrough = !night.sorted && night.items.some((item) => item.declined);
  return <Status kind={allSettled ? "done" : fellThrough ? "wait" : "going"}>{night.line}</Status>;
}

/**
 * How many the plan is for, when it was made for more people than are on its list yet (eleven
 * attendees, one name): the number she gave. Zero when the list is the whole of it, and the
 * count is of who has not said no.
 */
function toFeed(frame: ToolFrame): number {
  const { view } = frame;
  return view.plan.people > view.data.people.length ? view.plan.people : 0;
}

function timeOf(item: NightItem, frame: ToolFrame): string | null {
  return item.at ? frame.ctx.clock(item.at.at, item.at.tz) : null;
}

// --- which night -------------------------------------------------------------------------------------

function NightsScreen({ frame, justBooked, justChanged = null }: { frame: ToolFrame; justBooked: string | null; /** A meal on record whose details were changed a moment ago: said quietly. */ justChanged?: string | null }) {
  const { view, planId, spec, ctx } = frame;
  const food = foodNights(view);
  const bar = foodBar(frame);
  const plan = sayName(view.plan);

  if (food.nights.length === 0) {
    return (
      <FlowScaffold
        {...bar}
        backHref={frame.hub}
        icon={CalendarDays}
        title="Pick your dates first."
        lead="Food is planned night by night: dinner on arrival night, groceries at the door, a table for everyone. Once the trip has dates, its nights show up here."
        action={
          <Button kind="primary" size="main" href={`/plans/${planId}/settings` as Route} iconEnd={ArrowRight}>
            Add the dates
          </Button>
        }
      />
    );
  }

  const arrival = food.nights.find((night) => night.isArrival) ?? food.nights[0];
  // An order still to place. (What someone was bringing before they said no is not one: that night is planned afresh.)
  const open = arrival.items.find((item) => !item.settled && !item.declined) ?? null;
  // What was just settled, said once.
  const saved = justBooked ? (view.data.bookings.find((row) => row.id === justBooked && row.kind === "meal") ?? null) : null;
  const said = saved ? (spec.onRecord?.(saved, ctx)?.said ?? "Dinner is sorted.") : null;
  const left = view.thingsLeft;
  // The plan's next thing, in the trip's own words. A to-do is done on the trip itself.
  const next = left.next && left.next.kind !== "food" && left.next.kind !== "task" ? left.next : null;
  const where = arrival.isArrival ? "arrival night" : arrival.name;
  // The night that was just settled is the one the screen speaks of (finding F34: after
  // "We're cooking" for Sunday the headline still said "Arrival night is sorted.").
  const savedNight = saved?.startsAt && saved.startTz ? (food.nights.find((night) => night.items.some((item) => item.bookingId === saved.id)) ?? null) : null;
  const spoken = savedNight ?? arrival;
  // Food's star came on with this save: it is seen coming on, and the way back tells the trip.
  const fresh = saved !== null && toolIsLit(frame);
  const hub = fresh ? hubLit(frame) : frame.hub;

  // One sentence, one button: arrival night first, then the order that is waiting, then what is next for the trip.
  const head = !arrival.sorted && !open
    ? {
        steps: true,
        title: "Which night are you planning?",
        lead: arrival.isArrival ? "Start with arrival night: everyone gets in hungry. The other nights can wait." : "Pick a night and say how everyone eats.",
        action: (
          <Button kind="primary" size="main" href={nightHref(frame, arrival.date)} iconEnd={ArrowRight}>
            Plan {where}
          </Button>
        ),
      }
    : open && !arrival.sorted
      ? {
          steps: true,
          title: `${arrival.isArrival ? "Arrival night" : arrival.name} is planned.`,
          lead: open.opensOn
            ? `Ordering opens ${formatDate(open.opensOn, { weekday: true })}. It waits as planned until then, and Heads up will say when.`
            : open.actBy
              ? `${open.actBy}. Everything is filled in and ready.`
              : "Everything is filled in and ready to order.",
          action: (
            <Button kind="primary" size="main" href={itemHref(frame, open)} iconEnd={ArrowRight}>
              {open.waiting ? "See the order" : "Go on with the order"}
            </Button>
          ),
        }
      : {
          steps: false,
          title: food.sorted === food.nights.length ? "Every night is sorted." : `${spoken.isArrival ? "Arrival night" : spoken.called} is sorted.`,
          lead: fresh ? "Plan another night whenever you like." : left.count === 0 ? `Nothing left to do. ${plan.charAt(0).toUpperCase()}${plan.slice(1)} is all set.` : `${left.headline} for ${plan}. Plan another night whenever you like.`,
          action: next ? (
            <Button kind="soft" size="main" href={next.target.href as Route} iconEnd={ArrowRight}>
              {next.actionLabel}
            </Button>
          ) : (
            <Button kind="soft" size="main" href={hub} icon={ListChecks}>
              Back to the trip
            </Button>
          ),
        };

  const diet = view.people?.dietary ?? null;

  // No after-card on the list of nights: it is a list she opens every day (decision 5). The one
  // time a star is shown is when this save lit Food's own.
  return (
    <FlowScaffold {...bar} backHref={hub} closeHref={hub} steps={head.steps ? frame.steps : undefined} step={1} title={head.title} lead={head.lead} after={fresh ? <ToolAfter frame={frame} fresh /> : undefined} action={head.action}>
      {/* The quiet word, unless the headline already says it ("Wednesday night is sorted."): no toast repeats the title. */}
      {said && !fresh && !(savedNight !== null && !head.steps) ? <BookedWord text={said} href={frame.root} /> : null}
      {!said && justChanged && view.data.bookings.some((row) => row.id === justChanged && row.kind === "meal") ? <BookedWord text="Your changes are saved." href={frame.root} /> : null}

      <Section gap="tight" aria-labelledby="h-nights">
        <SectionHead id="h-nights" title="The nights of your trip" note={`${food.sorted} of ${food.nights.length} sorted`} />
        <RowList as="ul" aria-labelledby="h-nights">
          {food.nights.map((night) => (
            <NightRow key={night.date} weekday={night.weekday} date={night.day} title={night.called} status={<NightStatus night={night} />} href={nightHref(frame, night.date)} />
          ))}
        </RowList>
        {diet ? <Assure icon={Utensils}>{dietLine(diet, toFeed(frame))}</Assure> : null}
      </Section>
    </FlowScaffold>
  );
}

// --- where from --------------------------------------------------------------------------------------

function NightScreen({ frame, night }: { frame: ToolFrame; night: Night }) {
  const { view, planId } = frame;
  const work = view.plan.template === "work";
  const words = nightWords(night.date, view);
  const place = stayPlaceOf(view);
  const diet = view.people?.dietary ?? null;
  const catering = view.booking.meal.proposals.some((proposal) => proposal.query.mealType === "catering");
  const at = (sort: MealChoice["sort"]) => clockText(windowFor(view, night.date, sort).start);
  const moved = (sort: MealChoice["sort"]) => windowFor(view, night.date, sort).date !== night.date;
  const to = place ? place.name : "where you’re staying";
  const addressed: boolean = (place?.addressLines?.length ?? 0) > 0;

  // A delivery is looked at first and planned with a button of its own: the tap here saves nothing.
  const delivered: MealChoice = {
    sort: "delivered",
    title: "A meal delivered",
    sub: moved("delivered") ? `You get in late, so it would come to ${to} the next morning` : `To ${to}, around ${at("delivered")}`,
    href: nightHref(frame, night.date, "delivered"),
  };
  const groceries: MealChoice = {
    sort: "groceries",
    title: "Groceries delivered",
    sub: night.isArrival && !moved("groceries") ? `At the door of ${to} when you get in` : moved("groceries") ? `To ${to}, the next morning` : `To ${to}, around ${at("groceries")}`,
    href: nightHref(frame, night.date, "groceries"),
  };
  const cater: MealChoice = { sort: "catering", title: `Catering for the ${view.words.party}`, sub: "Ordered days ahead, set up when you need it", href: nightHref(frame, night.date, "catering") };
  const table: MealChoice = { sort: "table", title: work ? `A table for the ${view.words.party}` : "A table booked", sub: "Eat out. We’ll keep the place and the time.", href: nightHref(frame, night.date, "table") };
  const cooking: MealChoice = { sort: "cooking", title: "We’re cooking", sub: "Nothing to order. The night is sorted." };
  const bringing: MealChoice = { sort: "bringing", title: "Someone’s bringing it", sub: "Say who, and the night is sorted.", href: nightHref(frame, night.date, "bringing") };
  // At work the dinner out comes first, and nobody is cooking for the team.
  const choices = work ? [table, ...(catering ? [cater] : []), delivered, groceries] : [delivered, groceries, ...(catering ? [cater] : []), table, cooking, bringing];

  return (
    <FlowScaffold
      {...foodBar(frame)}
      backHref={frame.root as Route}
      backLabel="Back to the nights"
      steps={frame.steps}
      step={2}
      title={work ? `What’s the plan for dinner on ${words}?` : `What’s for dinner on ${words}?`}
      lead={diet ? dietLine(diet, toFeed(frame)) : "Pick how everyone eats. You can change it later."}
    >
      {night.items.length > 0 ? (
        <Section gap="tight" aria-labelledby="h-planned">
          <SectionHead id="h-planned" title="Already on this night" />
          <div className="flex flex-col gap-2.5">
            {night.items.map((item) => (
              <ChoiceRow
                key={item.bookingId}
                href={itemHref(frame, item)}
                icon={ITEM_ICONS[item.sort]}
                title={item.title}
                sub={
                  item.declined
                    ? `${item.statusLabel}. Choose again below, or open it to change who’s bringing it.`
                    : [item.settled ? SETTLED_WORDS[item.sort] : item.statusLabel, timeOf(item, frame), item.settled ? null : item.opensOn ? `Ordering opens ${formatDate(item.opensOn, { weekday: true })}` : item.actBy].filter(Boolean).join(" · ")
                }
              />
            ))}
          </div>
        </Section>
      ) : null}

      <Section gap="tight" aria-labelledby="h-where">
        <SectionHead id="h-where" title={night.items.length === 0 ? "Where from" : night.items.every((item) => item.declined) ? "Choose again" : "Add something else"} />
        <MealChoices planId={planId} night={night.date} choices={choices} />
      </Section>

      <Section gap="tight" aria-label="Where deliveries go">
        {place && addressed ? (
          <Assure icon={BedDouble}>
            Deliveries go to {place.name}: {addressText(place)}.
          </Assure>
        ) : (
          <ItemCard
            icon={BedDouble}
            headingLevel="h2"
            title={place ? `We don’t have the address of ${place.name} yet.` : "No address for deliveries yet."}
            sub="Add where you’re staying and every delivery goes there."
            action={
              <Button kind="soft" href={`/plans/${planId}/stay` as Route} iconEnd={ArrowRight}>
                {place ? "Add the address" : "Add where you’re staying"}
              </Button>
            }
          />
        )}
      </Section>
    </FlowScaffold>
  );
}

// --- a delivery, looked at before it is planned --------------------------------------------------------

const ORDER_WORDS: Record<DeliverySort, { what: string; button: string; seller: "doordash" | "instacart" | "ezcater" }> = {
  delivered: { what: "a meal", button: "Plan the meal", seller: "doordash" },
  groceries: { what: "groceries", button: "Plan the groceries", seller: "instacart" },
  catering: { what: "catering", button: "Plan the catering", seller: "ezcater" },
};

/**
 * What would be planned, before anything is: where it goes, when, and for how many. One button
 * puts it on the trip; going back changes nothing.
 */
function PlanOrderScreen({ frame, night, sort }: { frame: ToolFrame; night: Night; sort: DeliverySort }) {
  const { view, planId } = frame;
  const words = ORDER_WORDS[sort];
  const window = windowFor(view, night.date, sort);
  const place = stayPlaceOf(view);
  const diet = view.people?.dietary ?? null;
  const count = Math.max(diet?.headcount ?? 0, toFeed(frame), view.booking.meal.proposals[0]?.query.headcount ?? 0);
  const day = formatDate(window.date, { weekday: true });
  const opens = orderOpensOn(words.seller, window.date);
  const waits = opens !== null && opens > view.today;
  return (
    <FlowScaffold
      {...foodBar(frame)}
      backHref={nightHref(frame, night.date)}
      backLabel="Back to the choices"
      steps={frame.steps}
      step={2}
      title={`Plan ${words.what} for ${nightWords(night.date, view)}?`}
      lead={waits ? `Ordering opens ${formatDate(opens, { weekday: true })}. Until then it waits on this trip as planned.` : "It goes on this trip as planned, ready to order. Nothing is ordered yet."}
      action={
        <PlanMealButton planId={planId} night={night.date} sort={sort}>
          {words.button}
        </PlanMealButton>
      }
    >
      <Section gap="tight" aria-labelledby="h-order">
        <SectionHead id="h-order" title="Here’s what we’d plan" />
        <LookList>
          <LookRow icon={MapPin} label="Deliver to" value={place ? place.name : "Where you’re staying"} sub={place && (place.addressLines?.length ?? 0) > 0 ? addressText(place) : "Add where you’re staying and the address fills in."} />
          <LookRow icon={Clock} label="When" value={`${day}, around ${clockText(window.start)}`} sub={window.date !== night.date ? "You get in late, so it comes the next morning." : undefined} />
          {count > 0 ? <LookRow icon={Users} label="For" value={`${count} ${count === 1 ? "person" : "people"}`} sub={diet ? dietLine(diet, toFeed(frame)).replace(/^\d+ (?:person|people) to feed[.:]\s*/, "") || undefined : undefined} /> : null}
        </LookList>
      </Section>
    </FlowScaffold>
  );
}

// --- a table, or someone bringing it -----------------------------------------------------------------

function MealFormScreen({ frame, night, sort }: { frame: ToolFrame; night: Night; sort: "table" | "bringing" }) {
  const { view, planId } = frame;
  const day = formatDate(night.date, { weekday: true });
  const form = homeForm(sort, view, { night: night.date });
  return (
    <FlowScaffold
      {...foodBar(frame)}
      backHref={nightHref(frame, night.date)}
      backLabel="Back to the choices"
      steps={frame.steps}
      step={3}
      title={sort === "table" ? "Where’s the table?" : "Who’s bringing dinner?"}
      lead={`For ${night.isArrival ? `arrival night, ${day}` : day}. ${sort === "table" ? "Book it with the restaurant, then keep it here." : "Leave the name empty if you don’t know who yet."}`}
    >
      <MealForm planId={planId} night={night.date} sort={sort} form={form} label={sort === "table" ? "Save the table" : "Save who’s bringing it"} />
    </FlowScaffold>
  );
}
