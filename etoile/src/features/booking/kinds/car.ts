// Car: what the shared booking flow needs to know about a rental car. The shortest whole
// example of a kind: read it top to bottom before writing another.
//
//   the search    pick-up (place, day, time), drop-off, how big a car     rows + their Change sheets
//   the record    code, company, the four times, the price, who drives    one short form
//   on record     the same things as plain rows

import type { Booking } from "@/db/schema";
import { estimateDriveMinutes, stayOf, type CarQuery } from "@/lib/booking";
import { VEHICLE_CLASSES, type CarDetails, type PlaceRef, type VehicleClass } from "@/lib/domain";
import { placeLabel } from "@/lib/booking/wording";
import { sunTimes, zonedToUtc } from "@/lib/time";
import type { FlowContext, FlowTarget, FormSpec, FormValues, KindSpec, RowSpec } from "../types";
import { bookedPrice, codeFields, costHint, datesNeedACheck, dayText, fieldsByKey, formatMoney, localParts, placeValue, priceField, priceValues, readCode, readPeople, readPlace, readPrice, readWhen, upperFirst } from "./shared";

const CLASS_WORDS: Record<VehicleClass, string> = {
  economy: "An economy car",
  compact: "A compact car",
  midsize: "A midsize car",
  standard: "A standard car",
  full_size: "A full-size car",
  suv: "An SUV",
  minivan: "A minivan",
  van: "A van",
  pickup: "A pickup",
  luxury: "A luxury car",
  other: "A car",
};

const NOT_SET = "Not set yet";

function carQuery(target: FlowTarget | null): CarQuery | null {
  return target?.search.kind === "car" ? target.search.query : null;
}

function carDetails(booking: Booking | null | undefined): CarDetails | null {
  return booking?.details.kind === "car" ? booking.details : null;
}

/** "A minivan", "A minivan or a large SUV" for six and up with no class chosen, "A car". */
function classWords(vehicleClass: VehicleClass | undefined, seats: number | undefined): string {
  if (vehicleClass) return CLASS_WORDS[vehicleClass];
  return (seats ?? 0) >= 6 ? "A minivan or a large SUV" : "A car";
}

const seatsText = (n: number) => `${n} ${n === 1 ? "seat" : "seats"}`;
const cityOf = (place: PlaceRef | undefined) => place?.locality ?? place?.name ?? null;

function whenText(at: { at: string; tz: string } | undefined, ctx: FlowContext): string | null {
  if (!at) return null;
  return `${dayText(localParts(at.at, at.tz).date)}, ${ctx.clock(at.at, at.tz)}`;
}

function rows(target: FlowTarget): RowSpec[] {
  const query = target.search.query as CarQuery;
  const line = fieldsByKey(target.search);
  const details = carDetails(target.booking);
  const pickupPlace = query.pickupPlace;
  const returnPlace = query.returnPlace ?? pickupPlace;
  const samePlace = !query.returnPlace || (pickupPlace !== undefined && placeLabel(query.returnPlace) === placeLabel(pickupPlace));
  const pickupHint = cityOf(pickupPlace) ? `${cityOf(pickupPlace)} time` : undefined;
  const returnHint = cityOf(returnPlace) ? `${cityOf(returnPlace)} time` : undefined;

  return [
    {
      key: "pickup",
      icon: "map-pin",
      label: "Pick up",
      value: pickupPlace ? placeLabel(pickupPlace) : NOT_SET,
      sub: line.pickup?.value ? line.pickup.display : pickupPlace ? "Day and time not set yet" : undefined,
      because: line.pickup?.because ? upperFirst(line.pickup.because) : line.pickupPlace?.because ? upperFirst(line.pickupPlace.because) : undefined,
      becauseIcon: /you land/.test(line.pickup?.because ?? line.pickupPlace?.because ?? "") ? "plane-landing" : "calendar",
      change: {
        title: "Where and when will you pick it up?",
        // The time first: it is what people change most, and a place field would open the keyboard.
        fields: [
          { type: "date", name: "pickupDate", label: "Day", half: true },
          { type: "time", name: "pickupTime", label: "Time", half: true, hint: pickupHint },
          { type: "place", name: "pickupPlace", label: "Pick-up place", placeholder: "MCO", hint: "A city, or an airport by its three letters." },
        ],
        values: { pickupPlace: placeValue(pickupPlace), pickupDate: query.pickupDate ?? "", pickupTime: query.pickupTime ?? "" },
      },
    },
    {
      key: "return",
      icon: "calendar-check",
      label: "Drop off",
      value: line.return?.value ? line.return.display : NOT_SET,
      sub: samePlace ? "Same place" : placeLabel(returnPlace as PlaceRef),
      because: line.return?.because ? upperFirst(line.return.because) : undefined,
      becauseIcon: /flight/.test(line.return?.because ?? "") ? "plane-takeoff" : "calendar",
      change: {
        title: "When will you bring it back?",
        fields: [
          { type: "date", name: "returnDate", label: "Day", half: true },
          { type: "time", name: "returnTime", label: "Time", half: true, hint: returnHint },
          { type: "place", name: "returnPlace", label: "Somewhere else?", optional: true, placeholder: "Tampa airport", hint: "Leave it empty to bring it back where you picked it up." },
        ],
        values: { returnDate: query.returnDate ?? "", returnTime: query.returnTime ?? "", returnPlace: samePlace ? "" : placeValue(query.returnPlace) },
      },
    },
    {
      key: "car",
      icon: "car",
      label: "Car",
      value: `${classWords(details?.vehicleClass, query.seats)}, ${seatsText(query.seats)}`,
      sub: query.childSeats > 0 ? `${query.childSeats} child ${query.childSeats === 1 ? "seat" : "seats"}` : undefined,
      because: line.seats?.because ? upperFirst(line.seats.because) : undefined,
      becauseIcon: "users",
      change: {
        title: "How big a car?",
        fields: [
          { type: "stepper", name: "seats", label: "Seats", min: 1, max: 15, unit: ["seat", "seats"] },
          { type: "stepper", name: "childSeats", label: "Child seats", min: 0, max: 6, unit: ["child seat", "child seats"] },
        ],
        values: { seats: String(Math.max(1, query.seats)), childSeats: String(query.childSeats) },
      },
    },
  ];
}

function form(target: FlowTarget | null, booking: Booking | null, ctx: FlowContext): FormSpec {
  const { view } = ctx;
  const query = carQuery(target);
  const details = carDetails(booking ?? target?.booking);
  const settled = booking && (booking.status === "booked" || booking.status === "done") ? booking : null;
  const pickup = details?.pickupAt ? localParts(details.pickupAt.at, details.pickupAt.tz) : { date: query?.pickupDate ?? "", time: query?.pickupTime ?? "" };
  const back = details?.returnAt ? localParts(details.returnAt.at, details.returnAt.tz) : { date: query?.returnDate ?? "", time: query?.returnTime ?? "" };
  const place = details?.pickupPlace ?? query?.pickupPlace;
  const drivers = view.data.people.filter((person) => person.ageGroup === "adult" && person.rsvpStatus !== "no").map((person) => ({ value: person.id, label: person.name }));

  return {
    fields: [
      ...codeFields(),
      { type: "text", name: "company", label: "Rental company", optional: true, placeholder: "Alamo" },
      { type: "date", name: "pickupDate", label: "Pick-up day", half: true },
      { type: "time", name: "pickupTime", label: "Pick-up time", half: true, hint: cityOf(place) ? `${cityOf(place)} time` : undefined },
      { type: "date", name: "returnDate", label: "Drop-off day", half: true },
      { type: "time", name: "returnTime", label: "Drop-off time", half: true },
      priceField(view.plan.currency, costHint(view, { id: settled?.id, kind: "car", personIds: (booking ?? target?.booking)?.personIds.length ? (booking ?? target?.booking)!.personIds : (target?.search.personIds ?? []) })),
      ...(drivers.length > 1 ? [{ type: "select" as const, name: "driver", label: "Who’s driving?", optional: true, options: drivers, placeholder: "Not sure yet" }] : []),
    ],
    values: {
      code: settled?.confirmationCode ?? "",
      noCode: settled && !settled.confirmationCode ? "on" : "",
      company: details?.company ?? settled?.vendorName ?? "",
      pickupDate: pickup.date,
      pickupTime: pickup.time,
      returnDate: back.date,
      returnTime: back.time,
      ...priceValues(bookedPrice(settled)),
      driver: details?.driverPersonIds[0] ?? "",
      vehicleClass: details?.vehicleClass ?? "",
    },
  };
}

function nounOf(vehicleClass: VehicleClass | undefined, seats: number | undefined): string {
  if (vehicleClass === "minivan") return "minivan";
  if (vehicleClass === "van") return "van";
  if (vehicleClass === "suv") return "SUV";
  if (vehicleClass === "pickup") return "pickup";
  return !vehicleClass && (seats ?? 0) >= 6 ? "minivan" : "car";
}

export const carSpec: KindSpec<"car"> = {
  kind: "car",
  toolName: "Rental car",
  firstStep: "Your trip",
  star: "the car’s star",

  noun: ({ search, booking }) => {
    const details = carDetails(booking);
    const seats = search?.kind === "car" ? search.query.seats : details?.seats;
    return { word: nounOf(details?.vehicleClass, seats), plural: false };
  },

  ready: (target) => {
    const query = target.search.query as CarQuery;
    return Boolean(query.pickupPlace && query.pickupDate);
  },

  question: (target) => {
    const query = target.search.query as CarQuery;
    const noun = nounOf(carDetails(target.booking)?.vehicleClass, query.seats);
    if (!query.pickupPlace || !query.pickupDate) {
      return { title: "Where and when do you need the car?", lead: target.search.missing[0] ?? "Tell us where you’ll pick it up and we’ll fill in the rest." };
    }
    // From her flights only when a flight really timed it ("after you land", "before your … flight"):
    // "the nearest airport to Portland" has "land" in it and is not one (finding A21).
    const fromFlights = target.search.fields.some((field) => /after you land|before your .*flight|where you land|where your flight/.test(field.because ?? ""));
    return {
      title: `Ready to search for your ${noun}.`,
      lead: fromFlights ? "We filled this in from your flights. Change anything that looks off." : "We filled this in from your dates. Change anything that looks off.",
    };
  },

  rows,

  assure: (target, ctx) => {
    const query = target.search.query as CarQuery;
    const place = query.pickupPlace;
    if (!place || place.lat === undefined || place.lon === undefined || !query.pickupDate || !query.pickupTime) return null;
    try {
      const sun = sunTimes(place.lat, place.lon, query.pickupDate, place.tz);
      if (sun.kind !== "normal" || !sun.sunset) return null;
      const pickup = zonedToUtc(`${query.pickupDate}T${query.pickupTime}`, place.tz).getTime();
      const stay = stayOf(ctx.view.data);
      const home = stay?.details.lodgingType === "rental" || stay?.details.lodgingType === "family_home";
      const where = home ? "the house" : "where you’re staying";
      const drive = (estimateDriveMinutes(place, stay?.details.place) ?? 45) * 60_000;
      const sunset = `${sun.approximate ? "about " : ""}${ctx.clock(sun.sunset, place.tz)}`;
      if (pickup + drive <= sun.sunset.getTime()) return { icon: "sunset", text: `Sunset is ${sunset} that day, so you’ll drive to ${where} in daylight.` };
      if (pickup >= sun.sunset.getTime()) return { icon: "moon", text: `Sunset is ${sunset} that day, so it will be dark when you pick up the car.` };
      return { icon: "sunset", text: `Sunset is ${sunset} that day, so the end of the drive to ${where} will be after dark.` };
    } catch {
      return null;
    }
  },

  change: (rowKey, values, target, ctx) => {
    const query = target.search.query as CarQuery;
    const errors: Record<string, string> = {};
    const planTz = ctx.view.plan.destination?.tz ?? ctx.view.plan.tz;

    const samePlace = (a: PlaceRef | undefined, b: PlaceRef | undefined) => Boolean(a && b && placeLabel(a) === placeLabel(b) && a.tz === b.tz);

    if (rowKey === "pickup") {
      // A place field sends the place chosen from its list; words typed with nothing chosen
      // name no place (and no time zone) to go by. Left empty, the place stays as it was.
      const chosen = readPlace(values.pickupPlace);
      const typed = (values.pickupPlaceText ?? "").trim();
      const where = chosen ?? (typed ? undefined : query.pickupPlace);
      if (!where) errors.pickupPlace = typed ? "Choose the place from the list, so we know its time zone." : "Choose where you’ll pick it up.";
      const at = readWhen(values, { date: "pickupDate", time: "pickupTime" }, where?.tz ?? planTz, errors, { day: "Choose the day you’ll pick it up.", time: "Add the time you’ll pick it up.", required: true });
      if (Object.keys(errors).length > 0 || !at || !where) return { ok: false, fieldErrors: errors };
      if (query.returnDate && query.returnTime) {
        const back = zonedToUtc(`${query.returnDate}T${query.returnTime}`, (query.returnPlace ?? where).tz);
        if (back.getTime() <= at.getTime()) return { ok: false, fieldErrors: { pickupDate: `That’s after the drop-off on ${dayText(query.returnDate)}. Change the drop-off first, or choose an earlier day.` } };
      }
      // Only what she changed is written, so the lines she left alone keep following the plan.
      const details: Record<string, unknown> = {};
      if (values.pickupDate !== query.pickupDate || values.pickupTime !== query.pickupTime) details.pickupAt = { at: at.toISOString(), tz: where.tz };
      if (chosen && !samePlace(chosen, query.pickupPlace)) details.pickupPlace = chosen;
      return { ok: true, patch: { details } };
    }

    if (rowKey === "return") {
      const chosen = readPlace(values.returnPlace);
      const typed = (values.returnPlaceText ?? "").trim();
      if (!chosen && typed) errors.returnPlace = "Choose the place from the list, or leave it empty.";
      // Left empty: it goes back where it was picked up.
      const where = chosen ?? query.pickupPlace;
      const at = readWhen(values, { date: "returnDate", time: "returnTime" }, where?.tz ?? planTz, errors, { day: "Choose the day you’ll bring it back.", time: "Add the time you’ll bring it back.", required: true });
      if (Object.keys(errors).length > 0 || !at) return { ok: false, fieldErrors: errors };
      if (query.pickupDate && query.pickupTime && query.pickupPlace) {
        const pickup = zonedToUtc(`${query.pickupDate}T${query.pickupTime}`, query.pickupPlace.tz);
        if (at.getTime() <= pickup.getTime()) return { ok: false, fieldErrors: { returnDate: `That’s before you pick it up on ${dayText(query.pickupDate)}. Choose a later day.` } };
      }
      const details: Record<string, unknown> = {};
      if (values.returnDate !== query.returnDate || values.returnTime !== query.returnTime) details.returnAt = { at: at.toISOString(), tz: where?.tz ?? planTz };
      if (where && !samePlace(where, query.returnPlace ?? query.pickupPlace)) details.returnPlace = where;
      return { ok: true, patch: { details } };
    }

    if (rowKey === "car") {
      const seats = Number(values.seats);
      const childSeats = Number(values.childSeats || "0");
      if (!Number.isInteger(seats) || seats < 1 || seats > 15) errors.seats = "Choose between 1 and 15 seats.";
      if (!Number.isInteger(childSeats) || childSeats < 0 || childSeats > 6) errors.childSeats = "Choose up to 6 child seats.";
      if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
      return { ok: true, patch: { details: { seats, childSeats } } };
    }

    return { ok: false, fieldErrors: { [rowKey]: "That can’t be changed here." } };
  },

  record: {
    pasteLead: "The email from the rental company. We’ll pull out the dates and the pick-up spot.",
    form,

    fromParsed: (parsed, spec) => {
      const values: FormValues = { ...spec.values };
      const unsure: string[] = [];
      if (parsed.kind !== "car") return { values, unsure, notes: parsed.warnings };
      const found = parsed.fields;
      const take = (name: string, value: string | undefined) => {
        if (value) values[name] = value;
        // What the confirmation did not say stays as the plan's own guess: worth a look.
        else if (values[name]) unsure.push(name);
      };
      if (found.confirmationCode) values.code = found.confirmationCode;
      take("company", found.company);
      take("pickupDate", found.pickupDate);
      take("pickupTime", found.pickupTime);
      take("returnDate", found.returnDate);
      take("returnTime", found.returnTime);
      if (found.total) Object.assign(values, priceValues(found.total));
      if (found.vehicleClass) values.vehicleClass = found.vehicleClass;
      if (datesNeedACheck(parsed.warnings)) for (const name of ["pickupDate", "returnDate"]) if (values[name] && !unsure.includes(name)) unsure.push(name);
      return { values, unsure, notes: parsed.warnings };
    },

    toDraft: (values, target, booking, ctx) => {
      const { view } = ctx;
      const errors: Record<string, string> = {};
      const query = carQuery(target);
      const existing = carDetails(booking ?? target?.booking);
      const pickupPlace = query?.pickupPlace ?? existing?.pickupPlace;
      const returnPlace = query?.returnPlace ?? existing?.returnPlace ?? pickupPlace;
      const planTz = view.plan.destination?.tz ?? view.plan.tz;
      const pickupTz = pickupPlace?.tz ?? planTz;
      const returnTz = returnPlace?.tz ?? pickupTz;

      const code = readCode(values, errors);
      const pickupAt = readWhen(values, { date: "pickupDate", time: "pickupTime" }, pickupTz, errors, { day: "Choose the pick-up day.", time: "Add the pick-up time, like 4:30 PM." });
      const returnAt = readWhen(values, { date: "returnDate", time: "returnTime" }, returnTz, errors, { day: "Choose the drop-off day.", time: "Add the drop-off time, like 9:00 AM." });
      if (pickupAt && returnAt && returnAt.getTime() <= pickupAt.getTime()) errors.returnDate = "The drop-off is before the pick-up. Check the two days.";
      const price = readPrice(values, view.plan.currency, errors);
      const company = (values.company ?? "").trim().slice(0, 120);
      const drivers = readPeople(values.driver, view.data.people);
      if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };

      const vehicleClass = (VEHICLE_CLASSES as readonly string[]).includes(values.vehicleClass ?? "") ? (values.vehicleClass as VehicleClass) : existing?.vehicleClass;
      const seats = query?.seats && query.seats > 0 ? Math.min(query.seats, 15) : existing?.seats;
      const childSeats = query ? Math.min(query.childSeats, 6) : existing?.childSeats;
      const noun = nounOf(vehicleClass, seats);
      const people = booking?.personIds.length ? booking.personIds : target?.booking?.personIds.length ? target.booking.personIds : (target?.search.personIds ?? []);
      return {
        ok: true,
        draft: {
          title: company ? `${company} ${noun}` : upperFirst(noun === "car" ? "rental car" : noun),
          vendorName: company || null,
          confirmationCode: code,
          personIds: readPeople(people.join(","), view.data.people),
          price,
          startsAt: pickupAt,
          startTz: pickupAt ? pickupTz : null,
          endsAt: returnAt,
          endTz: returnAt ? returnTz : null,
          details: {
            kind: "car",
            company: company || undefined,
            vehicleClass,
            seats,
            childSeats: childSeats && childSeats > 0 ? childSeats : undefined,
            pickupPlace,
            pickupAt: pickupAt ? { at: pickupAt.toISOString(), tz: pickupTz } : undefined,
            returnPlace,
            returnAt: returnAt ? { at: returnAt.toISOString(), tz: returnTz } : undefined,
            driverPersonIds: drivers,
          },
        },
      };
    },
  },

  bookedRows: (booking, ctx) => {
    const details = carDetails(booking);
    if (!details) return [];
    const out: RowSpec[] = [];
    const pickup = whenText(details.pickupAt, ctx);
    const back = whenText(details.returnAt, ctx);
    const samePlace = !details.returnPlace || (details.pickupPlace !== undefined && placeLabel(details.returnPlace) === placeLabel(details.pickupPlace));
    if (details.pickupPlace || pickup) out.push({ key: "pickup", icon: "map-pin", label: "Pick up", value: details.pickupPlace ? placeLabel(details.pickupPlace) : (pickup as string), sub: details.pickupPlace ? (pickup ?? undefined) : undefined, moment: Boolean(pickup) });
    if (back) out.push({ key: "return", icon: "calendar-check", label: "Drop off", value: back, sub: samePlace ? "Same place" : placeLabel(details.returnPlace as PlaceRef), moment: true });
    // A booked minivan is a minivan: the seats counted for the search (three people riding)
    // are not the car's own, so they are said only when no class is known (finding F32).
    const car = details.vehicleClass ? CLASS_WORDS[details.vehicleClass] : details.seats ? `A car, ${seatsText(details.seats)}` : "";
    if (car || details.company) out.push({ key: "car", icon: "car", label: "Car", value: car || "A car", sub: [details.company, details.childSeats ? `${details.childSeats} child ${details.childSeats === 1 ? "seat" : "seats"}` : null].filter(Boolean).join(" · ") || undefined });
    const driver = ctx.view.data.people.find((person) => details.driverPersonIds.includes(person.id));
    if (driver) out.push({ key: "driver", icon: "users", label: "Driving", value: driver.name });
    if (booking.priceAmount != null && booking.priceCurrency) out.push({ key: "price", icon: "wallet", label: "Cost", value: formatMoney({ amount: booking.priceAmount, currency: booking.priceCurrency }) });
    return out;
  },

  moments: (booking) => {
    const details = carDetails(booking);
    if (!details) return [];
    const out = [];
    if (details.pickupAt) out.push({ key: "pickup", at: details.pickupAt.at, tz: details.pickupAt.tz, title: "Pick up", sub: [dayText(localParts(details.pickupAt.at, details.pickupAt.tz).date), details.pickupPlace ? placeLabel(details.pickupPlace) : null].filter(Boolean).join(" · ") });
    if (details.returnAt) {
      const where = details.returnPlace ?? details.pickupPlace;
      out.push({ key: "return", at: details.returnAt.at, tz: details.returnAt.tz, title: "Drop off", sub: [dayText(localParts(details.returnAt.at, details.returnAt.tz).date), where ? placeLabel(where) : null].filter(Boolean).join(" · ") });
    }
    return out;
  },

  place: (booking) => {
    const place = carDetails(booking)?.pickupPlace;
    return place ? { label: "the pick-up", place } : null;
  },

  bookedLine: (booking, ctx) => {
    const details = carDetails(booking);
    const pickup = whenText(details?.pickupAt, ctx);
    const back = whenText(details?.returnAt, ctx);
    if (pickup && back) return `${pickup} to ${back}`;
    return pickup ?? details?.company ?? "Booked";
  },
};
