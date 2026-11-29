import "server-only";

// The one place a plan's logic is wired together.
//
//   const view = await loadPlanView(user, planId, { now, include: ["schedule", "headsUp"] });
//
// The pieces were built apart and take each other as optional arguments: readiness takes
// book-by dates, book-by dates take a holiday calendar and a ship-by function, next steps take
// airport lookups, and so on. Wired differently on two screens they would disagree. Here they
// are wired once:
//
//   which holiday the dates touch   planHolidayPeriod(data)            one answer, handed to everything
//   "things left" and the tiles     readinessConfigFor(data, now)      the settings Heads up uses too
//   book-by dates                   actByFor(…, { holidayPeriod, shipBy })
//   ship-by dates                   the dates on the shipment, and the shipping module's own
//                                   arithmetic where a shipment has none yet
//   airports                        the airport table: airportPlaceByIata, and for a place that
//                                   names no airport, one the plan's flights already use nearby,
//                                   else mainAirportNear
//   the constellation               planThingStars() on the same readiness and tiles
//   what no longer fits             bookingsOutOfStep(data): a flight, stay or car booked for
//                                   days or a place the plan no longer has is a thing left,
//                                   first in the list, and its tile and star are not settled
//
// planViewFrom() does all of it from one PlanData and touches no database and no network.
// loadPlanView() loads the PlanData (once) and adds the one part that waits on outside sources,
// Heads up, which can never fail the view. The shapes are in ./view-types: read that file.

import { loadPlanHeadsUp } from "@/features/heads-up/queries";
import type { Booking, BookingOf } from "@/db/schema";
import {
  actByFor,
  handoffLinks,
  planHolidayPeriod,
  proposalForBooking,
  proposeSearch,
  suggestNextSteps,
  type ActByDates,
  type ActByOptions,
  type BookingContext,
  type HolidayPeriod,
  type SearchKind,
  type ShipByLookup,
} from "@/lib/booking";
import { stayOf } from "@/lib/booking/context";
import { planThingStars, seedFromId } from "@/lib/constellation";
import { isSiteLive, type BookingKind, type BookingStatus, type PlaceRef, type SiteStatus } from "@/lib/domain";
import { toPublicPlanData } from "@/lib/guest";
import { airportLeadMinutes, readinessConfigFor } from "@/lib/intel/rules";
import { deriveItinerary, detectConflicts, groupByDay, upcomingItems } from "@/lib/itinerary";
import { balanceCurrencies, computeBalances, moneySummary, settleUpPlan } from "@/lib/money";
import { dietaryRollup, resolveArrivals, sleepingPlan, travelStatus, whereIsEverybody, whosComing, type WhosComing, type Wording } from "@/lib/people";
import { counts, isSettled } from "@/lib/people/shared";
import { airportByIata, airportPlaceByIata, distanceKm, mainAirportNear } from "@/lib/places";
import { placeShortLabel } from "@/lib/places/labels";
import type { PlanData } from "@/lib/plan-data";
import { computeReadiness, toolStates, type Readiness, type ReadinessComponent, type ReadinessConfig, type ThingLeft, type ToolKey, type ToolState } from "@/lib/readiness";
import { sendAheadDefaultsFromStay, shipByPlanFromDetails, shipmentStatus, trackingLink } from "@/lib/shipping";
import { KIND_FOR_TOOL, TOOL_FOR_KIND, templateConfig, type TemplateConfig } from "@/lib/templates";
import { compareDates, formatDateRange, localDateOf, type LocalDate } from "@/lib/time";
import { bookingsOutOfStep, type OutOfStep } from "./out-of-step";
import { loadPlanData } from "./queries";
import { PLAN_STATUS_LABELS, daysToGo, headcount, planStatus } from "./status";
import type {
  BookingTool,
  PlanBooking,
  PlanHeadsUpPart,
  PlanHub,
  PlanMoney,
  PlanPeople,
  PlanSchedule,
  PlanSendAhead,
  PlanSharePage,
  PlanSummary,
  PlanTool,
  PlanView,
  PlanViewOptions,
  PlanViewPart,
  PlanViewer,
  ProposalWithLinks,
  SendAheadItem,
  ThingsLeft,
  ToolBooking,
  WhosComingBrief,
} from "./view-types";

export * from "./view-types";

// --- the shared wiring ----------------------------------------------------------------------------

/** What every part is worked out from. Made once per view. */
type Wiring = {
  data: PlanData;
  viewer: PlanViewer;
  now: Date;
  today: LocalDate;
  wording: Wording;
  template: TemplateConfig;
  holiday: HolidayPeriod | null;
  /** The settings "things left" is worked out with: the same ones Heads up uses. */
  config: ReadinessConfig;
  actByOptions: ActByOptions;
  booking: BookingContext;
};

/**
 * The ship-by dates of a send-ahead: the ones on record, and the shipping module's own
 * arithmetic for whatever is not on record yet. This is the function handed to the book-by
 * dates and to the next-step suggestions, so they say the day "things left" and Heads up say
 * (those read the dates on the shipment) and still have a day for a shipment that was saved
 * before its dates were worked out.
 */
export const shipByDatesFor: ShipByLookup = (shipment) => {
  const details = shipment.details;
  if (details.shipByDate && details.latestRiskyDate) return { shipByDate: details.shipByDate, latestRiskyDate: details.latestRiskyDate };
  const plan = shipByPlanFromDetails(details);
  return { shipByDate: details.shipByDate ?? plan?.shipByDate ?? null, latestRiskyDate: details.latestRiskyDate ?? plan?.latestRiskyDate ?? null };
};

/** How near an airport already in the plan has to be to count as a place's own. */
const OWN_AIRPORT_KM = 120;

/**
 * The airport to assume for a place that names none: one the plan's own flights already use,
 * when it is near (the Seattle household that is booked out of SEA flies from SEA), otherwise
 * the airport most people near the place fly from.
 */
function airportNear(data: PlanData): (place: Pick<PlaceRef, "iata" | "lat" | "lon">) => string | null {
  const used = new Set<string>();
  for (const booking of data.bookings) {
    if (booking.details.kind !== "flight" || !counts(booking)) continue;
    for (const segment of booking.details.segments) {
      used.add(segment.originIata);
      used.add(segment.destinationIata);
    }
  }
  const known = [...used].map((code) => airportByIata(code)).filter((airport) => airport !== undefined);
  return (place) => {
    if (!place.iata && place.lat !== undefined && place.lon !== undefined && known.length > 0) {
      const { lat, lon } = place;
      const near = known
        .map((airport) => ({ iata: airport.iata, km: distanceKm(lat, lon, airport.lat, airport.lon) }))
        .filter((airport) => airport.km <= OWN_AIRPORT_KM)
        .sort((a, b) => a.km - b.km || a.iata.localeCompare(b.iata));
      if (near.length > 0) return near[0].iata;
    }
    return mainAirportNear(place);
  };
}

function wire(data: PlanData, viewer: PlanViewer, now: Date): Wiring {
  const holiday = planHolidayPeriod(data);
  const actByOptions: ActByOptions = { holidayPeriod: () => holiday, shipBy: shipByDatesFor };
  return {
    data,
    viewer,
    now,
    today: localDateOf(now, data.plan.tz),
    wording: { style: viewer.timeStyle, militaryStyle: viewer.militaryStyle },
    template: templateConfig(data.plan),
    holiday,
    config: readinessConfigFor(data, now, holiday),
    actByOptions,
    booking: {
      data,
      home: viewer.home,
      homeAirportIata: viewer.homeAirportIata,
      now,
      // The real airport table: names, coordinates and zones for every code, and the airport
      // a place flies from (see airportNear).
      airport: airportPlaceByIata,
      nearestAirport: airportNear(data),
      // The time at the airport Heads up's "Leave by" allows, so a ride to the airport agrees with it.
      airportLeadMinutes,
    },
  };
}

function actByOf(w: Wiring, kind: BookingKind, booking: Booking | null): ActByDates {
  return actByFor(kind, w.data, booking, w.now, w.actByOptions);
}

// --- the hub --------------------------------------------------------------------------------------

function countdownOf(status: PlanSummary["status"], days: number | null): string {
  if (status === "archived") return "Archived";
  if (status === "draft" || days === null) return "No dates yet";
  if (status === "past") return "Finished";
  if (status === "in_progress") return days === 0 ? "Today" : "Happening now";
  return days === 1 ? "Tomorrow" : `${days} days to go`;
}

/** The plan in the few facts a heading needs. Pure. */
export function planSummary(data: Pick<PlanData, "plan" | "people">, now: Date): PlanSummary {
  const { plan } = data;
  const status = planStatus(plan, now);
  const days = daysToGo(plan, now);
  return {
    id: plan.id,
    title: plan.title,
    template: plan.template,
    workMode: plan.workMode,
    isExample: plan.isExample,
    destination: plan.destination,
    placeText: plan.destination ? placeShortLabel(plan.destination) : null,
    startDate: plan.startDate,
    endDate: plan.endDate,
    datesText: plan.startDate ? formatDateRange(plan.startDate, plan.endDate ?? plan.startDate) : null,
    tz: plan.tz,
    status,
    statusLabel: PLAN_STATUS_LABELS[status],
    daysToGo: days,
    countdown: countdownOf(status, days),
    people: headcount(plan, data.people.length),
    currency: plan.currency,
    href: `/plans/${plan.id}`,
  };
}

const COMPONENT_OF_OUT_OF_STEP: Record<OutOfStep["tool"], ReadinessComponent> = { flights: "gettingThere", stay: "lodging", car: "car" };

/** A booking that no longer fits the plan, as a thing left: it needs her now, and it comes first. */
function outOfStepThing(entry: OutOfStep, planHref: string): ThingLeft {
  return {
    key: `${entry.tool}:out-of-step`,
    kind: entry.tool,
    component: COMPONENT_OF_OUT_OF_STEP[entry.tool],
    sentence: entry.sentence,
    detail: entry.detail,
    actionLabel: entry.actionLabel,
    target: { tool: entry.tool, href: `${planHref}/${entry.tool}`, bookingId: entry.bookingIds[0] },
    dueBy: null,
    urgency: 2,
    waiting: false,
    gain: 0,
  };
}

function thingsLeftOf(readiness: Readiness, first: readonly ThingLeft[] = []): ThingsLeft {
  // What no longer fits comes before everything else: it is the first thing to put right.
  const items = [...first, ...readiness.thingsLeft];
  const count = items.length;
  return {
    headline: count === 0 ? "All set" : count === 1 ? "1 thing left" : `${count} things left`,
    count,
    needsYouNow: readiness.thingsLeftCount + first.length,
    items,
    next: first[0] ?? readiness.nextAction,
  };
}

/** The tools that can hold a star, in slot order (the order planThingStars gives them). Money never has one. */
const STAR_TOOLS: readonly ToolKey[] = ["flights", "stay", "car", "rides", "food", "send-ahead", "people", "schedule", "page"];

/**
 * The things that have a star of their own beside their tool's (DESIGN.md section 1: "Christmas
 * has ten stars: … Food (the two deliveries), Groceries (Food's second thing) …"). A grocery
 * order planned beside other food is one: Food's star is then about the deliveries, lit once
 * they are set, and the groceries are a star named "Groceries", hollow until they are ordered.
 *
 * It keeps its slot whether it is left, settled or past, so the figure never reshapes: the
 * slots handed to planThingStars are every tool's star, then these.
 */
function ownStars(data: PlanData, tiles: readonly ToolState[]): { slots: string[]; names: Record<string, string>; settled: string[] } | null {
  const meals = data.bookings.filter((booking) => booking.kind === "meal" && counts(booking) && booking.status !== "needed");
  const groceries = meals.filter((booking) => booking.details.kind === "meal" && booking.details.mealType === "groceries");
  // Only beside other food: groceries alone are simply what Food's own star stands for.
  if (groceries.length === 0 || groceries.length === meals.length) return null;
  if (tiles.find((tile) => tile.tool === "food")?.tone === "off") return null;
  const ids = groceries.map((booking) => `food:${booking.id}`);
  return {
    slots: [...STAR_TOOLS.filter((tool) => tiles.some((tile) => tile.tool === tool && tile.tone !== "off")), ...ids],
    names: Object.fromEntries(ids.map((id) => [id, "Groceries"])),
    settled: groceries.filter(isSettled).map((booking) => `food:${booking.id}`),
  };
}

/** A tile whose bookings no longer fit the plan stops showing a tick, and says why in three words. */
function unsettle(states: readonly ToolState[], outOfStep: readonly OutOfStep[]): ToolState[] {
  if (outOfStep.length === 0) return [...states];
  return states.map((state) => {
    const entry = outOfStep.find((candidate) => candidate.tool === state.tool);
    return entry ? { ...state, state: entry.why === "dates" ? "Booked for other dates" : "Booked for another place", note: null, tone: "underway" as const } : state;
  });
}

/** The readiness component behind each tool that can hold a star. */
const COMPONENT_OF: Partial<Record<ToolKey, Readiness["leftOut"][number]>> = {
  flights: "gettingThere",
  stay: "lodging",
  car: "car",
  rides: "rides",
  food: "meals",
  "send-ahead": "shipAhead",
  people: "people",
  schedule: "schedule",
  page: "site",
};

/**
 * The tiles as the constellation reads them. A tool that does not count on this plan (a share
 * page on a work trip for one) and has nothing left to do gets no star: every hollow star then
 * has a sentence in "things left", and "9 things left" is nine hollow stars.
 */
function tilesForFigure(states: readonly ToolState[], readiness: Pick<Readiness, "leftOut" | "thingsLeft">): ToolState[] {
  const leftOut = new Set(readiness.leftOut);
  return states.map((state) => {
    const component = COMPONENT_OF[state.tool];
    const hasThing = readiness.thingsLeft.some((thing) => thing.kind === state.tool);
    if (state.tone !== "done" && state.tone !== "off" && !hasThing && component && leftOut.has(component)) return { ...state, tone: "off" as const };
    return state;
  });
}

function toolsOf(w: Wiring, states: readonly ToolState[], things: ThingsLeft): PlanTool[] {
  return states.map((state): PlanTool => {
    const kind = KIND_FOR_TOOL[state.tool] ?? null;
    const thing = things.items.find((item) => item.kind === state.tool) ?? null;
    let actBy: ActByDates | null = null;
    if (kind && thing && state.tone !== "off") {
      const booking = thing.target.bookingId ? (w.data.bookings.find((candidate) => candidate.id === thing.target.bookingId && candidate.kind === kind) ?? null) : null;
      const dates = actByOf(w, kind, booking);
      // Nothing to say (a shipment with no dates yet) is no act-by at all.
      actBy = dates.line || dates.recommended || dates.hard || dates.opensOn ? dates : null;
    }
    return { ...state, kind, thing, isNext: things.next !== null && things.next.kind === state.tool, actBy };
  });
}

function briefOf(who: WhosComing): WhosComingBrief {
  return { line: who.line, total: who.total, coming: who.coming, noReply: who.noReply, notComing: who.notComing, expected: who.expected, needRide: who.needRide, rideNotSettled: who.rideNotSettled };
}

function hubOf(w: Wiring): { hub: PlanHub; who: WhosComing } {
  const { data, now } = w;
  const readiness = computeReadiness(data, w.config, now, { wording: w.wording });
  const plan = planSummary(data, now);
  // Only a plan that is still ahead, or under way, has anything to put right.
  const outOfStep = plan.status === "upcoming" || plan.status === "in_progress" ? bookingsOutOfStep(data) : [];
  const states = unsettle(toolStates(data, w.config, now, { wording: w.wording }), outOfStep);
  const thingsLeft = thingsLeftOf(readiness, outOfStep.map((entry) => outOfStepThing(entry, plan.href)));
  const who = whosComing(data, now, w.template.words);
  const figureTiles = tilesForFigure(states, { leftOut: readiness.leftOut, thingsLeft: thingsLeft.items });
  const hub: PlanHub = {
    now,
    today: w.today,
    plan,
    words: w.template.words,
    template: w.template,
    holiday: w.holiday,
    thingsLeft,
    progress: { score: readiness.score, pace: readiness.pace, paceLabel: readiness.paceLabel, paceReason: readiness.paceReason, breakdown: readiness.breakdown },
    tools: toolsOf(w, states, thingsLeft),
    figure: planThingStars({
      seed: seedFromId(data.plan.id),
      readiness: { thingsLeft: thingsLeft.items, nextAction: thingsLeft.next },
      tools: figureTiles,
      ...(ownStars(data, figureTiles) ?? {}),
    }),
    whosComing: briefOf(who),
    outOfStep,
    data,
  };
  return { hub, who };
}

// --- the parts ------------------------------------------------------------------------------------

function scheduleOf(w: Wiring): PlanSchedule {
  const { data, now, wording } = w;
  const timeline = deriveItinerary(data, { airportCity: (iata) => airportByIata(iata)?.city || null });
  return {
    days: groupByDay(timeline, data.plan, { wording, includeEmptyDays: true }),
    timeline,
    conflicts: detectConflicts(timeline, data, { now, wording, airportCountry: (iata) => airportByIata(iata)?.country }),
    comingUp: upcomingItems(timeline, now, 3),
  };
}

function householdLinksOf(data: PlanData): { partyId: string; name: string; path: string }[] | null {
  const site = data.site;
  if (!site) return null;
  return [...data.parties].sort((a, b) => a.sortOrder - b.sortOrder).map((party) => ({ partyId: party.id, name: party.name, path: `/${site.slug}/g/${party.guestToken}` }));
}

function peopleOf(w: Wiring, who: WhosComing): PlanPeople {
  const { data, now, wording } = w;
  return {
    whosComing: who,
    board: resolveArrivals(data, now, { wording }),
    travel: travelStatus(data, now, { wording }),
    sleeping: sleepingPlan(data, now),
    dietary: dietaryRollup(data),
    whereabouts: whereIsEverybody(data, now, { wording }),
    householdLinks: householdLinksOf(data),
  };
}

function moneyOf(w: Wiring): PlanMoney {
  // A family get-together settles between households; everything else between people.
  const by = w.template.money.split === "by_party" ? "party" : "person";
  // Each currency settles by itself (there is no conversion); the plan's own comes first.
  const currencies = balanceCurrencies(w.data);
  const settleUps = currencies.map((currency) => settleUpPlan(w.data, { by, currency }));
  return {
    summary: moneySummary(w.data),
    settleUp: settleUps[0],
    settleUps,
    balances: currencies.map((currency) => computeBalances(w.data, currency)),
  };
}

const STATUS_LABELS: Record<BookingStatus, string> = {
  needed: "Needs you",
  planned: "Planned",
  looking: "Still looking",
  booked: "Booked",
  done: "Done",
  cancelled: "Canceled",
  not_needed: "Not needed",
};

function bookingToolOf<K extends SearchKind>(w: Wiring, kind: K): BookingTool<K> {
  const proposals = proposeSearch(kind, w.booking).map((proposal) => ({ ...proposal, links: handoffLinks(proposal, w.booking) })) as ProposalWithLinks<K>[];
  const bookings: ToolBooking[] = w.data.bookings
    .filter((booking) => booking.kind === kind && counts(booking))
    .map((booking) => {
      const settled = isSettled(booking);
      // The booking as a search: the lines a tool shows with Change, and what its links carry.
      const search = settled ? null : proposalForBooking(booking, w.booking);
      return {
        bookingId: booking.id,
        title: booking.title,
        statusLabel: STATUS_LABELS[booking.status],
        settled,
        actBy: actByOf(w, kind, booking),
        links: search ? handoffLinks(search, w.booking) : [],
        search,
      };
    });
  return { kind, tool: TOOL_FOR_KIND[kind], proposals, bookings, actBy: actByOf(w, kind, null) };
}

function bookingOf(w: Wiring): PlanBooking {
  const { viewer } = w;
  return {
    flight: bookingToolOf(w, "flight"),
    lodging: bookingToolOf(w, "lodging"),
    car: bookingToolOf(w, "car"),
    ride: bookingToolOf(w, "ride"),
    meal: bookingToolOf(w, "meal"),
    nextSteps: suggestNextSteps(w.data, w.now, {
      home: viewer.home,
      homeAirportIata: viewer.homeAirportIata,
      airport: w.booking.airport,
      nearestAirport: w.booking.nearestAirport,
      airportLeadMinutes: w.booking.airportLeadMinutes,
      shipBy: shipByDatesFor,
    }),
  };
}

function sendAheadItemOf(w: Wiring, booking: Booking & BookingOf<"shipment">): SendAheadItem {
  const details = booking.details;
  // "Today" for a parcel is today where she ships from.
  const today = localDateOf(w.now, w.viewer.home.tz);
  const plan = shipByPlanFromDetails(details, { today });
  const onRecord = { shipByDate: details.shipByDate ?? null, targetDeliveryDate: details.targetDeliveryDate ?? null, latestRiskyDate: details.latestRiskyDate ?? null };
  const planAgrees =
    plan !== null &&
    (onRecord.shipByDate === null || onRecord.shipByDate === plan.shipByDate) &&
    (onRecord.targetDeliveryDate === null || onRecord.targetDeliveryDate === plan.targetDeliveryDate);
  // A shipment saved before its dates were worked out takes them from the arithmetic.
  const shipByDate = onRecord.shipByDate ?? plan?.shipByDate ?? null;
  const targetDeliveryDate = onRecord.targetDeliveryDate ?? plan?.targetDeliveryDate ?? null;
  const risky = onRecord.latestRiskyDate ?? plan?.latestRiskyDate ?? null;
  const tracking: SendAheadItem["tracking"] = [];
  details.parcels.forEach((parcel, index) => {
    const link = trackingLink(parcel.carrierDetected ?? booking.provider, parcel.trackingNumber);
    if (link && parcel.trackingNumber) tracking.push({ parcel: index, number: parcel.trackingNumber, url: link.url, label: link.label });
  });
  return {
    bookingId: booking.id,
    title: booking.title,
    direction: details.direction,
    shipByDate,
    targetDeliveryDate,
    latestRiskyDate: risky && shipByDate && compareDates(risky, shipByDate) > 0 ? risky : null,
    plan,
    planAgrees,
    status: shipmentStatus({
      parcels: details.parcels,
      today,
      shipmentKind: details.shipmentKind,
      destination: details.destinationType,
      shipByDate,
      targetDeliveryDate,
      arrivalDate: details.arrivalDate,
      propertyConfirmed: details.propertyAnswers?.confirmed,
    }),
    actBy: actByOf(w, "shipment", booking),
    tracking,
  };
}

function sendAheadOf(w: Wiring): PlanSendAhead {
  const { data } = w;
  const shipments = data.bookings.filter((booking): booking is Booking & BookingOf<"shipment"> => booking.kind === "shipment" && counts(booking));
  const items = shipments.map((booking) => sendAheadItemOf(w, booking));
  // What has not gone yet first, soonest ship-by day first; what is on its way after.
  const gone = (item: SendAheadItem) => item.status.stage !== "planned" && item.status.stage !== "packed" && item.status.stage !== "problem";
  items.sort((a, b) => Number(gone(a)) - Number(gone(b)) || (a.shipByDate ?? "9999").localeCompare(b.shipByDate ?? "9999"));

  // The stay the booking tools plan around: a booked one first, else one with dates or a place.
  const stay = stayOf(data) ?? null;
  return {
    items,
    defaults: stay ? sendAheadDefaultsFromStay(stay.details, w.viewer.home) : null,
    stayBookingId: stay?.id ?? null,
  };
}

const SITE_STATUS_LABELS: Record<SiteStatus, string> = { published: "Live", draft: "Draft", unpublished: "Taken down" };

function sharePageOf(w: Wiring, who: WhosComing): PlanSharePage | null {
  const { data } = w;
  const site = data.site;
  if (!site) return null;
  // Up means up for a visitor: published, and not yet at its take-down day (today at the plan's place).
  const isLive = isSiteLive(site, w.today);
  return {
    slug: site.slug,
    path: `/${site.slug}`,
    status: site.status,
    statusLabel: site.status === "published" && !isLive ? SITE_STATUS_LABELS.unpublished : SITE_STATUS_LABELS[site.status],
    isLive,
    title: site.title,
    access: site.access,
    hasPasscode: site.passcodeHash !== null,
    repliesOpen: site.repliesOpen,
    replyDeadline: site.replyDeadline ?? data.plan.replyDeadline ?? null,
    viewCount: site.viewCount,
    unpublishOn: site.unpublishOn,
    counts: { people: who.total, yes: who.coming, maybe: who.maybe, no: who.notComing, noReply: who.noReply },
    householdLinks: householdLinksOf(data) ?? [],
    asGuest: toPublicPlanData(data, "guest"),
    asAnyone: toPublicPlanData(data, "everyone"),
  };
}

// --- putting it together --------------------------------------------------------------------------

/** Every part except Heads up: the ones that need no network. */
type LocalPart = Exclude<PlanViewPart, "headsUp">;

/**
 * A plan view from a PlanData that is already loaded: the hub's facts, plus the parts asked
 * for. Touches no database and no network, so Heads up is not among them (`headsUp` is always
 * null here; loadPlanView adds it).
 *
 *   const view = planViewFrom(data, user, { now, include: ["schedule"] });
 *
 * Pages call loadPlanView(). This is for code that already holds the rows: Home, which reads
 * several plans at once, and tests.
 */
export function planViewFrom<P extends LocalPart = never>(data: PlanData, viewer: PlanViewer, options: PlanViewOptions<P>): PlanView<P> {
  const w = wire(data, viewer, options.now);
  const want = new Set<PlanViewPart>(options.include ?? []);
  const { hub, who } = hubOf(w);
  const view: PlanView<PlanViewPart> | PlanView<never> = {
    ...hub,
    schedule: want.has("schedule") ? scheduleOf(w) : null,
    people: want.has("people") ? peopleOf(w, who) : null,
    money: want.has("money") ? moneyOf(w) : null,
    booking: want.has("booking") ? bookingOf(w) : null,
    sendAhead: want.has("sendAhead") ? sendAheadOf(w) : null,
    sharePage: want.has("sharePage") ? sharePageOf(w, who) : null,
    headsUp: null,
  } as PlanView<never>;
  return view as PlanView<P>;
}

/** What Heads up is when it could not be worked out at all: empty, and saying so. */
function headsUpFailed(data: PlanData, now: Date): PlanHeadsUpPart {
  return {
    planId: data.plan.id,
    planTitle: data.plan.title,
    items: [],
    top: [],
    todayLine: null,
    // Not "All clear": nothing was looked at.
    allClear: null,
    putAway: [],
    muted: [],
    unavailable: ["Heads up"],
    credits: [],
    asOf: now.toISOString(),
    failed: true,
  };
}

/**
 * Everything a plan's screens need, from one load of the plan.
 *
 *   const user = await requireUser(`/plans/${planId}`);
 *   const view = await loadPlanView(user, planId, { now: await requestNow() });           // the hub
 *   const view = await loadPlanView(user, planId, { now, include: ["booking"] });         // a booking tool
 *   const view = await loadPlanView(user, planId, { now, include: ["schedule", "headsUp"] });
 *
 * - The plan must be the user's own: anything else ends in the not-found page, as loadPlanData does.
 * - The hub's facts always come and touch no network. Ask for the other parts by name
 *   (PLAN_VIEW_PARTS); a part that was not asked for is null, and TypeScript knows it.
 * - "headsUp" is the only part that waits on outside sources. A source that is down is named in
 *   `view.headsUp.unavailable`; if all of it fails, `view.headsUp.failed` is true. Either way
 *   the rest of the view is whole.
 * - Reads the database, so call it inside <Suspense>, in an action or in a route handler.
 */
export async function loadPlanView<const P extends PlanViewPart = never>(user: PlanViewer, planId: string, options: PlanViewOptions<P>): Promise<PlanView<P>> {
  const data = await loadPlanData(user, planId);
  const include = options.include ?? [];
  const local = include.filter((part): part is Exclude<P, "headsUp"> & LocalPart => part !== "headsUp");
  const view = planViewFrom(data, user, { now: options.now, include: local }) as PlanView<PlanViewPart> | PlanView<never>;
  if (!(include as readonly PlanViewPart[]).includes("headsUp")) return view as PlanView<P>;

  let headsUp: PlanHeadsUpPart;
  try {
    headsUp = { ...(await loadPlanHeadsUp(user, data, { now: options.now })), failed: false };
  } catch (error) {
    // loadPlanHeadsUp ends in notFound() only for a plan that is not this person's, and that
    // was settled above. Anything else is a failure of Heads up alone.
    console.error("[plan view] Heads up could not be worked out:", error instanceof Error ? error.message : error);
    headsUp = headsUpFailed(data, options.now);
  }
  return { ...view, headsUp } as PlanView<P>;
}
