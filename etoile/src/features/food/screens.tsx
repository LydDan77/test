import "server-only";

import { ArrowRight, BedDouble, Bike, CalendarDays, ChefHat, Gift, ListChecks, ShoppingBasket, Store, Utensils, type LucideIcon } from "lucide-react";
import type { Route } from "next";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { Assure, FlowScaffold } from "@/components/ui/flow";
import { NightRow } from "@/components/ui/night-row";
import { ChoiceRow, RowList } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { Status } from "@/components/ui/status";
import { BookedWord } from "@/features/booking/booked-word";
import { toolHref } from "@/features/booking/model";
import { NextSteps } from "@/features/booking/next-steps";
import { BookingToolPage, toolBar, ToolAfter, toolNextSteps, type ToolFrame } from "@/features/booking/tool-screen";
import { bookingTarget } from "@/features/booking/types";
import { sayName } from "@/features/plans/words";
import { clockText } from "@/lib/calendar";
import { addressText } from "@/lib/booking/wording";
import { formatDate, isLocalDate } from "@/lib/time";
import { MealChoices, MealForm, type MealChoice } from "./choices";
import { dietLine, foodNights, homeForm, nightWords, stayPlaceOf, windowFor, type MealSort, type Night, type NightItem } from "./meals";

// Food's own screens: "Which night · Where from · Save it".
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
    return <NightScreen frame={frame} night={found} />;
  }
  return <NightsScreen frame={frame} justBooked={query.booked ?? null} />;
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
  return (item.settled ? `${frame.root}/${item.bookingId}` : toolHref(frame.planId, "food", { for: bookingTarget(item.bookingId) })) as Route;
}

const ITEM_ICONS: Record<MealSort, LucideIcon> = { delivered: Bike, groceries: ShoppingBasket, catering: Store, table: Utensils, cooking: ChefHat, bringing: Gift };
const SETTLED_WORDS: Record<MealSort, string> = { delivered: "Ordered", groceries: "Ordered", catering: "Ordered", table: "Booked", cooking: "Sorted", bringing: "Sorted" };

/** A night's state as a word plus a shape. */
function NightStatus({ night }: { night: Night }) {
  if (night.items.length === 0) return <Status kind="wait">Nothing planned yet</Status>;
  const allSettled = night.items.every((item) => item.settled);
  return <Status kind={allSettled ? "done" : "going"}>{night.line}</Status>;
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

function NightsScreen({ frame, justBooked }: { frame: ToolFrame; justBooked: string | null }) {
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
  const open = arrival.items.find((item) => !item.settled) ?? null;
  // What was just settled, said once.
  const saved = justBooked ? (view.data.bookings.find((row) => row.id === justBooked && row.kind === "meal") ?? null) : null;
  const said = saved ? (spec.onRecord?.(saved, ctx)?.said ?? "Dinner is sorted.") : null;
  const left = view.thingsLeft;
  const next = left.next && left.next.kind !== "food" ? left.next : null;
  const where = arrival.isArrival ? "arrival night" : arrival.name;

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
            ? `Ordering opens ${formatDate(open.opensOn, { weekday: true })}. It waits as planned until then, and we’ll remind you in Heads up.`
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
          title: food.sorted === food.nights.length ? "Every night is sorted." : `${arrival.isArrival ? "Arrival night" : arrival.name} is sorted.`,
          lead: left.count === 0 ? `Nothing left to do. ${plan.charAt(0).toUpperCase()}${plan.slice(1)} is all set.` : `${left.headline} for ${plan}. Plan another night whenever you like.`,
          action: next ? (
            <Button kind="soft" size="main" href={next.target.href as Route} iconEnd={ArrowRight}>
              {next.actionLabel}
            </Button>
          ) : (
            <Button kind="soft" size="main" href={frame.hub} icon={ListChecks}>
              Back to the trip
            </Button>
          ),
        };

  const diet = view.people?.dietary ?? null;
  // The plan's next steps, without Food's own (the nights are that list here).
  const steps = toolNextSteps(frame, justBooked).filter((step) => step.icon !== "utensils");

  return (
    <FlowScaffold {...bar} backHref={frame.hub} steps={head.steps ? frame.steps : undefined} step={1} title={head.title} lead={head.lead} after={head.steps ? <ToolAfter frame={frame} booking={false} /> : undefined} action={head.action}>
      {said ? <BookedWord text={said} href={frame.root} /> : null}

      <Section gap="tight" aria-labelledby="h-nights">
        <SectionHead id="h-nights" title="The nights of your trip" note={`${food.sorted} of ${food.nights.length} sorted`} />
        <RowList as="ul" aria-labelledby="h-nights">
          {food.nights.map((night) => (
            <NightRow key={night.date} weekday={night.weekday} date={night.day} title={night.called} status={<NightStatus night={night} />} href={nightHref(frame, night.date)} />
          ))}
        </RowList>
        {diet ? <Assure icon={Utensils}>{dietLine(diet, toFeed(frame))}</Assure> : null}
      </Section>

      <NextSteps planId={planId} steps={steps} />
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

  const delivered: MealChoice = {
    sort: "delivered",
    title: "A meal delivered",
    sub: moved("delivered") ? `You get in late, so it would come to ${to} the next morning` : `To ${to}, around ${at("delivered")}`,
  };
  const groceries: MealChoice = {
    sort: "groceries",
    title: "Groceries delivered",
    sub: night.isArrival && !moved("groceries") ? `At the door of ${to} when you get in` : moved("groceries") ? `To ${to}, the next morning` : `To ${to}, around ${at("groceries")}`,
  };
  const cater: MealChoice = { sort: "catering", title: `Catering for the ${view.words.party}`, sub: "Ordered days ahead, set up when you need it" };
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
                sub={[item.settled ? SETTLED_WORDS[item.sort] : item.statusLabel, timeOf(item, frame), item.settled ? null : item.opensOn ? `Ordering opens ${formatDate(item.opensOn, { weekday: true })}` : item.actBy].filter(Boolean).join(" · ")}
              />
            ))}
          </div>
        </Section>
      ) : null}

      <Section gap="tight" aria-labelledby="h-where">
        <SectionHead id="h-where" title={night.items.length > 0 ? "Add something else" : "Where from"} />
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
            sub="Record where you’re staying and every delivery goes there."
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
