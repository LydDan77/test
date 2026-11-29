// Rides: what the shared booking flow needs to know about a car that is booked for someone
// (Uber, Lyft, a taxi, a shuttle). Who drives when the family does the airport run is Rides'
// own business (src/features/rides): this file is only the part that goes to a seller.
//
//   the search    pick up at, going to, the pick-up time, who is riding      rows + their Change sheets
//   the record    who it was booked with, the time, a number if there is one, the price
//   on record     the same things as plain rows (and, for a family pickup, who is driving)

import type { Booking } from "@/db/schema";
import { providerName, type RideQuery } from "@/lib/booking";
import { addressText, placeLabel } from "@/lib/booking/wording";
import type { PlaceRef, RideDetails, RideType } from "@/lib/domain";
import type { FlowContext, FlowTarget, FormSpec, FormValues, KindSpec, RowSpec } from "../types";
import { bookedPrice, costHint, datesNeedACheck, dayText, fieldsByKey, formatMoney, localParts, peopleChoices, placeValue, priceField, priceValues, readPeople, readPlace, readPrice, readWhen, upperFirst } from "./shared";

const NOT_SET = "Not set yet";

/** Who a ride can be booked with, as the save form offers them. */
const VIA = [
  { value: "uber", label: "Uber", rideType: "rideshare" },
  { value: "lyft", label: "Lyft", rideType: "rideshare" },
  { value: "taxi", label: "Taxi", rideType: "taxi" },
  { value: "shuttle", label: "Shuttle", rideType: "shuttle" },
] as const satisfies readonly { value: string; label: string; rideType: RideType }[];

function rideQuery(target: FlowTarget | null): RideQuery | null {
  return target?.search.kind === "ride" ? target.search.query : null;
}

function rideDetails(booking: Booking | null | undefined): RideDetails | null {
  return booking?.details.kind === "ride" ? booking.details : null;
}

const cityOf = (place: PlaceRef | undefined) => place?.locality ?? place?.name ?? null;

/** "Dana and Chris": first names in the order the ride lists them (a household at a time), not the plan's. */
function ridersNames(ctx: FlowContext, riders: readonly string[]): string {
  const order = new Map(riders.map((id, index) => [id, index]));
  const people = ctx.view.data.people.filter((person) => order.has(person.id)).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const names = people.map((person) => person.name.trim().split(/\s+/)[0]);
  if (names.length <= 1) return names.join("");
  if (names.length > 6) return `${names.slice(0, 5).join(", ")} and ${names.length - 5} more`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
const peopleText = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
const bagsText = (n: number) => `${n} ${n === 1 ? "bag" : "bags"}`;

function whenText(at: { at: string; tz: string } | undefined, ctx: FlowContext): string | null {
  if (!at) return null;
  return `${dayText(localParts(at.at, at.tz).date)}, ${ctx.clock(at.at, at.tz)}`;
}

/** The street address under a place's name, when it has one that says more than the name does. */
function addressUnder(place: PlaceRef | undefined): string | undefined {
  if (!place || (place.addressLines?.length ?? 0) === 0) return undefined;
  const address = addressText(place);
  return address === placeLabel(place) ? undefined : address;
}

/** Which seller the form starts on: the one she went to, else what is on record, else Uber. */
function viaOf(target: FlowTarget | null, booking: Booking | null): string {
  const known = [target?.asking?.provider, target?.lookedAt?.provider, booking?.provider, target?.booking?.provider, booking?.vendorName].map((name) => (name ?? "").toLowerCase());
  const details = rideDetails(booking ?? target?.booking);
  return VIA.find((option) => known.includes(option.value))?.value ?? (details?.rideType === "taxi" ? "taxi" : details?.rideType === "shuttle" ? "shuttle" : "uber");
}

/** "a car for Dana and Chris", "your ride": who the ride is for, said for the middle of a sentence. */
function forWhom(target: FlowTarget, ctx: FlowContext): string {
  const query = target.search.query as RideQuery;
  const organizer = ctx.view.data.people.find((person) => person.role === "organizer");
  const riders = query.passengerIds.length > 0 ? query.passengerIds : target.search.personIds;
  if (riders.length === 0 || (organizer && riders.includes(organizer.id))) return "your ride";
  const names = ridersNames(ctx, riders);
  return names ? `a car for ${names}` : "a car";
}

function rows(target: FlowTarget, ctx: FlowContext): RowSpec[] {
  const query = target.search.query as RideQuery;
  const line = fieldsByKey(target.search);
  const landing = query.direction === "from_airport";
  const leaving = query.direction === "to_airport";
  const riders = query.passengerIds.length > 0 ? query.passengerIds : target.search.personIds;
  const names = ridersNames(ctx, riders);
  const count = Math.max(query.passengers, riders.length);
  const pickupHint = cityOf(query.fromPlace ?? query.toPlace) ? `${cityOf(query.fromPlace ?? query.toPlace)} time` : undefined;
  const extras = [query.bags ? bagsText(query.bags) : null, query.childSeatNeeded ? "a child seat" : null].filter(Boolean).join(", ");

  return [
    {
      key: "from",
      icon: "map-pin",
      label: "Pick up at",
      value: query.fromPlace ? placeLabel(query.fromPlace) : NOT_SET,
      sub: addressUnder(query.fromPlace),
      because: line.from?.because ? upperFirst(line.from.because) : undefined,
      becauseIcon: landing ? "plane-landing" : "home",
      change: {
        title: "Where should the car pick up?",
        fields: [{ type: "place", name: "fromPlace", label: "Pick-up place", placeholder: "MCO", hint: "An airport by its three letters, a city, or type the address." }],
        values: { fromPlace: placeValue(query.fromPlace) },
      },
    },
    {
      key: "to",
      icon: leaving ? "plane-takeoff" : "home",
      label: "Going to",
      value: query.toPlace ? placeLabel(query.toPlace) : NOT_SET,
      sub: addressUnder(query.toPlace),
      because: line.to?.because ? upperFirst(line.to.because) : undefined,
      becauseIcon: leaving ? "plane-takeoff" : "home",
      change: {
        title: "Where is the car going?",
        fields: [{ type: "place", name: "toPlace", label: "Drop-off place", placeholder: "Orlando", hint: "An airport by its three letters, a city, or type the address." }],
        values: { toPlace: placeValue(query.toPlace) },
      },
    },
    {
      key: "pickup",
      icon: "clock",
      label: "Pick-up time",
      value: line.pickup?.value ? line.pickup.display : NOT_SET,
      because: line.pickup?.because ? upperFirst(line.pickup.because) : undefined,
      becauseIcon: leaving ? "plane-takeoff" : landing ? "plane-landing" : "calendar",
      change: {
        title: "When should the car come?",
        fields: [
          { type: "date", name: "pickupDate", label: "Day", half: true },
          { type: "time", name: "pickupTime", label: "Time", half: true, hint: pickupHint },
        ],
        values: { pickupDate: query.pickupDate ?? "", pickupTime: query.pickupTime ?? "" },
      },
    },
    {
      key: "riders",
      icon: "users",
      label: "Riding",
      value: count > 0 ? peopleText(count) : NOT_SET,
      sub: [names, extras].filter(Boolean).join(" · ") || undefined,
      change: {
        title: "Who is riding?",
        sub: "A standard car seats four. With more, choose a larger car in the app.",
        fields: [
          { type: "people", name: "riders", label: "Riders", people: peopleChoices(ctx.view) },
          { type: "stepper", name: "bags", label: "Bags", min: 0, max: 30, unit: ["bag", "bags"] },
        ],
        values: { riders: riders.join(","), bags: String(query.bags ?? 0) },
      },
    },
  ];
}

function form(target: FlowTarget | null, booking: Booking | null, ctx: FlowContext): FormSpec {
  const { view } = ctx;
  const query = rideQuery(target);
  const details = rideDetails(booking ?? target?.booking);
  const settled = booking && (booking.status === "booked" || booking.status === "done") ? booking : null;
  const pickup = details?.pickupAt ? localParts(details.pickupAt.at, details.pickupAt.tz) : { date: query?.pickupDate ?? "", time: query?.pickupTime ?? "" };
  const place = details?.fromPlace ?? query?.fromPlace ?? details?.toPlace ?? query?.toPlace;

  return {
    fields: [
      { type: "segmented", name: "via", label: "Booked with", options: VIA.map(({ value, label }) => ({ value, label })) },
      { type: "date", name: "pickupDate", label: "Pick-up day", half: true },
      { type: "time", name: "pickupTime", label: "Pick-up time", half: true, hint: cityOf(place) ? `${cityOf(place)} time` : undefined },
      { type: "text", name: "code", label: "Confirmation or trip number", optional: true, placeholder: "K7QX2M", upper: true, hint: "If the app or the email shows one." },
      priceField(view.plan.currency, costHint(view, { id: settled?.id, kind: "ride", personIds: query?.passengerIds.length ? query.passengerIds : details?.passengerIds.length ? details.passengerIds : ((booking ?? target?.booking)?.personIds ?? target?.search.personIds ?? []) })),
    ],
    values: {
      via: viaOf(target, booking),
      pickupDate: pickup.date,
      pickupTime: pickup.time,
      code: settled?.confirmationCode ?? "",
      ...priceValues(bookedPrice(settled)),
    },
  };
}

/** "Uber from the airport for Dana and Chris", "Taxi to Dockside Pizza". */
function titleOf(via: string, from: PlaceRef | undefined, to: PlaceRef | undefined, names: string): string {
  const where = from?.kind === "airport" ? "from the airport" : to?.kind === "airport" ? "to the airport" : to ? `to ${to.name}` : "";
  return [via, where, names ? `for ${names}` : ""].filter(Boolean).join(" ").slice(0, 200);
}

export const rideSpec: KindSpec<"ride"> = {
  kind: "ride",
  toolName: "Rides",
  firstStep: "Who lands",
  star: "the rides’ star",

  noun: () => ({ word: "ride", plural: false }),

  ready: (target) => {
    const query = target.search.query as RideQuery;
    return Boolean(query.fromPlace && query.toPlace && query.pickupDate);
  },

  question: (target, ctx) => {
    const query = target.search.query as RideQuery;
    if (!query.fromPlace || !query.toPlace || !query.pickupDate) {
      return { title: "Where from, where to, and when?", lead: target.search.missing[0] ?? "Fill in the three lines below and we’ll open the car already set up." };
    }
    const whom = forWhom(target, ctx);
    const yours = whom === "your ride";
    const fromFlight = target.search.fields.some((field) => /land|flight/.test(field.because ?? ""));
    return {
      title: `Ready to book ${whom}.`,
      lead: fromFlight ? `We filled this in from ${yours ? "your" : "their"} flight. Change anything that looks off.` : "Change anything that looks off.",
    };
  },

  rows,

  change: (rowKey, values, target, ctx) => {
    const query = target.search.query as RideQuery;
    const errors: Record<string, string> = {};
    const planTz = ctx.view.plan.destination?.tz ?? ctx.view.plan.tz;

    if (rowKey === "from" || rowKey === "to") {
      const name = rowKey === "from" ? "fromPlace" : "toPlace";
      const current = rowKey === "from" ? query.fromPlace : query.toPlace;
      const chosen = readPlace(values[name]);
      // A street address or a restaurant is not in the list: what she typed is taken as it is,
      // in the time of the place the ride happens.
      const typed = (values[`${name}Text`] ?? "").trim().replace(/\s+/g, " ").slice(0, 200);
      const place: PlaceRef | null = chosen ?? (typed ? { kind: "address", name: typed, tz: current?.tz ?? (rowKey === "from" ? query.toPlace?.tz : query.fromPlace?.tz) ?? planTz } : (current ?? null));
      if (!place) return { ok: false, fieldErrors: { [name]: rowKey === "from" ? "Say where the car should pick up." : "Say where the car is going." } };
      const same = current !== undefined && placeLabel(current) === placeLabel(place) && current.tz === place.tz;
      return { ok: true, patch: { details: same ? {} : { [name]: place } } };
    }

    if (rowKey === "pickup") {
      const tz = (query.fromPlace ?? query.toPlace)?.tz ?? planTz;
      const at = readWhen(values, { date: "pickupDate", time: "pickupTime" }, tz, errors, { day: "Choose the day of the ride.", time: "Add the pick-up time, like 7:20 PM.", required: true });
      if (Object.keys(errors).length > 0 || !at) return { ok: false, fieldErrors: errors };
      const changed = values.pickupDate !== query.pickupDate || values.pickupTime !== query.pickupTime;
      return { ok: true, patch: { details: changed ? { pickupAt: { at: at.toISOString(), tz } } : {} } };
    }

    if (rowKey === "riders") {
      const riders = readPeople(values.riders, ctx.view.data.people);
      const bags = Number(values.bags || "0");
      if (riders.length === 0) errors.riders = "Tick at least one person.";
      if (!Number.isInteger(bags) || bags < 0 || bags > 60) errors.bags = "Choose up to 60 bags.";
      if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
      return { ok: true, patch: { details: { passengerIds: riders, bags: bags > 0 ? bags : null }, personIds: riders } };
    }

    return { ok: false, fieldErrors: { [rowKey]: "That can’t be changed here." } };
  },

  record: {
    pasteLead: "The reservation email or the receipt from Uber, Lyft or the car company. We’ll pull out the time and the price.",
    form,

    fromParsed: (parsed, spec) => {
      const values: FormValues = { ...spec.values };
      const unsure: string[] = [];
      if (parsed.kind !== "ride") return { values, unsure, notes: parsed.warnings };
      const found = parsed.fields;
      const take = (name: string, value: string | undefined) => {
        if (value) values[name] = value;
        // What the confirmation did not say stays as the plan's own guess: worth a look.
        else if (values[name]) unsure.push(name);
      };
      const via = VIA.find((option) => option.label.toLowerCase() === (found.provider ?? "").toLowerCase());
      if (via) values.via = via.value;
      if (found.confirmationCode) values.code = found.confirmationCode;
      take("pickupDate", found.pickupDate);
      take("pickupTime", found.pickupTime);
      if (found.total) Object.assign(values, priceValues(found.total));
      if (datesNeedACheck(parsed.warnings) && values.pickupDate && !unsure.includes("pickupDate")) unsure.push("pickupDate");
      return { values, unsure, notes: parsed.warnings };
    },

    toDraft: (values, target, booking, ctx) => {
      const { view } = ctx;
      const errors: Record<string, string> = {};
      const query = rideQuery(target);
      const existing = rideDetails(booking ?? target?.booking);
      const from = query?.fromPlace ?? existing?.fromPlace;
      const to = query?.toPlace ?? existing?.toPlace;
      const planTz = view.plan.destination?.tz ?? view.plan.tz;
      const tz = from?.tz ?? to?.tz ?? planTz;

      const pickupAt = readWhen(values, { date: "pickupDate", time: "pickupTime" }, tz, errors, { day: "Choose the day of the ride.", time: "Add the pick-up time, like 7:20 PM.", required: true });
      const code = (values.code ?? "").trim().replace(/\s+/g, " ");
      if (code.length > 40) errors.code = "That’s too long for a confirmation number. Leave it empty if there isn’t one.";
      const price = readPrice(values, view.plan.currency, errors);
      if (Object.keys(errors).length > 0 || !pickupAt) return { ok: false, fieldErrors: errors };

      const via = VIA.find((option) => option.value === values.via) ?? VIA[0];
      const sent = query?.passengerIds.length ? query.passengerIds : existing?.passengerIds.length ? existing.passengerIds : (booking?.personIds ?? target?.booking?.personIds ?? target?.search.personIds ?? []);
      const riders = readPeople(sent.join(","), view.data.people);
      const arrivalIds = existing?.arrivalIds.length ? existing.arrivalIds : (query?.arrivalIds ?? []);
      return {
        ok: true,
        draft: {
          title: titleOf(via.label, from, to, ridersNames(ctx, riders)),
          vendorName: via.label,
          provider: via.label,
          confirmationCode: code || null,
          personIds: riders,
          price,
          startsAt: pickupAt,
          startTz: tz,
          endsAt: null,
          endTz: null,
          details: {
            kind: "ride",
            rideType: via.rideType,
            fromPlace: from,
            toPlace: to,
            pickupAt: { at: pickupAt.toISOString(), tz },
            passengerIds: riders,
            bags: query?.bags ?? existing?.bags,
            childSeatNeeded: query?.childSeatNeeded || existing?.childSeatNeeded || undefined,
            arrivalIds,
            reserveOn: existing?.reserveOn,
          },
        },
      };
    },
  },

  bookedRows: (booking, ctx) => {
    const details = rideDetails(booking);
    if (!details) return [];
    const out: RowSpec[] = [];
    const pickup = whenText(details.pickupAt, ctx);
    if (pickup) out.push({ key: "pickup", icon: "clock", label: "Pick-up time", value: pickup, moment: true });
    if (details.fromPlace) out.push({ key: "from", icon: "map-pin", label: "Pick up at", value: placeLabel(details.fromPlace), sub: details.fromPlace.notes ?? addressUnder(details.fromPlace) });
    if (details.toPlace) out.push({ key: "to", icon: details.toPlace.kind === "airport" ? "plane-takeoff" : "home", label: "Going to", value: placeLabel(details.toPlace), sub: addressUnder(details.toPlace) });
    const riders = details.passengerIds.length > 0 ? details.passengerIds : booking.personIds;
    const names = ridersNames(ctx, riders);
    if (names) out.push({ key: "who", icon: "users", label: "Riding", value: names, sub: details.bags ? bagsText(details.bags) : undefined });
    const driver = details.driverPersonId ? ctx.view.data.people.find((person) => person.id === details.driverPersonId) : undefined;
    if (driver) out.push({ key: "driver", icon: "car", label: "Driving", value: driver.name, sub: details.vehicleSeats ? `Car seats ${details.vehicleSeats}` : undefined });
    const seller = booking.vendorName ?? (booking.provider ? providerName(booking.provider) : null);
    if (seller && !driver) out.push({ key: "with", icon: "taxi", label: "Booked with", value: seller });
    if (booking.priceAmount != null && booking.priceCurrency) out.push({ key: "price", icon: "wallet", label: "Cost", value: formatMoney({ amount: booking.priceAmount, currency: booking.priceCurrency }) });
    return out;
  },

  moments: (booking) => {
    const details = rideDetails(booking);
    if (!details?.pickupAt) return [];
    const where = details.fromPlace ? placeLabel(details.fromPlace) : null;
    return [{ key: "pickup", at: details.pickupAt.at, tz: details.pickupAt.tz, title: "Pick up", sub: [dayText(localParts(details.pickupAt.at, details.pickupAt.tz).date), where].filter(Boolean).join(" · ") }];
  },

  place: (booking) => {
    const place = rideDetails(booking)?.fromPlace;
    return place ? { label: "the pick-up", place } : null;
  },

  bookedLine: (booking, ctx) => {
    const details = rideDetails(booking);
    const pickup = whenText(details?.pickupAt, ctx);
    const ends = [details?.fromPlace, details?.toPlace].filter((place): place is PlaceRef => Boolean(place)).map((place) => place.name);
    return [pickup, ends.length === 2 ? `${ends[0]} to ${ends[1]}` : ends[0]].filter(Boolean).join(" · ") || "Booked";
  },
};
