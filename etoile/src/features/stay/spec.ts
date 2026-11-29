// Stay: what the shared booking flow (src/features/booking) needs to know about a place to stay.
//
//   the search    where (and "near the airport" or "on the water"), which nights, beds for
//                 whom, and what matters (one house for everyone, hotel rooms, a block of rooms,
//                 staying with family)                                   rows + their Change sheets
//   the record    the place's name and address, check-in and check-out with their times, the
//                 cost, and how to get in (private)                      one short form
//   on record     the same things as plain rows
//
// Once a stay is on record its address is the one Rides, Food, Send ahead and travel day use:
// they all read the plan's stay (stayOf in src/lib/booking), so nothing here copies it anywhere.
//
// PRIVATE: how to get in (the door code, the wifi) is for the organizer. It is never part of
// what a shared page holds (src/lib/guest/public-data.ts leaves it out for every visitor).

import type { Booking } from "@/db/schema";
import { bookedPrice, fieldsByKey, dayText, codeFields, costHint, datesNeedACheck, firstNamesOf, formatMoney, peopleChoices, priceField, priceValues, readCode, readDate, readPeople, readPlace, readPrice, upperFirst } from "@/features/booking/kinds/shared";
import type { BookingView, FieldSpec, FlowContext, FlowTarget, FormSpec, FormValues, KindSpec, Moment, RowSpec } from "@/features/booking/types";
import type { StayQuery } from "@/lib/booking";
import { addressText, placeLabel, placeSearchText } from "@/lib/booking/wording";
import { countWord } from "@/lib/constellation";
import { DEFAULT_CHECK_IN_TIME, DEFAULT_CHECK_OUT_TIME, httpUrlSchema, type LodgingDetails, type LodgingType, type PlaceRef } from "@/lib/domain";
import { sleepingPlan } from "@/lib/people";
import { airportPlaceByIata } from "@/lib/places";
import { compareDates, nightsBetween, zonedToUtc } from "@/lib/time";
import { hasAddress, oneLine, placeAt } from "./address";

const NOT_SET = "Not set yet";

// What matters about where, kept on the search's place (its `notes`): the place itself stays
// the plan's own, so the links go on carrying it.
const NEAR_AIRPORT = "near:airport";
const ON_THE_WATER = "near:water";

/** The kinds of place a person chooses between. "other" is kept when a booking already says it. */
const KIND_WORDS: Record<LodgingType, { title: string; sub: string }> = {
  rental: { title: "One house for everyone", sub: "A whole home with a kitchen" },
  hotel: { title: "Hotel rooms", sub: "Rooms in one hotel" },
  room_block: { title: "A block of hotel rooms", sub: "Rooms held at one rate, that people book themselves" },
  family_home: { title: "Staying with family or friends", sub: "Nothing to book, just the address" },
  other: { title: "Somewhere else", sub: "A cabin, a campsite, a boat" },
};
const CHOICES: readonly LodgingType[] = ["rental", "hotel", "room_block", "family_home"];

const nightsText = (n: number) => `${n} ${n === 1 ? "night" : "nights"}`;
const roomsText = (n: number) => `${n} ${n === 1 ? "room" : "rooms"}`;
const peopleText = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
const isTime = (text: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(text);

function stayQuery(target: FlowTarget | null): StayQuery | null {
  return target?.search.kind === "lodging" ? target.search.query : null;
}

function stayDetails(booking: Booking | null | undefined): LodgingDetails | null {
  return booking?.details.kind === "lodging" ? booking.details : null;
}

const isSettled = (booking: Booking | null | undefined): booking is Booking => booking !== null && booking !== undefined && (booking.status === "booked" || booking.status === "done");

/**
 * Who sleeps in a stay, by the same reading "Who sleeps where" and each person's own page use
 * (sleepingPlan): the three can no longer disagree (finding F10). Someone who lives nearby
 * needs no bed and is never counted.
 */
function sleepersOf(view: BookingView, bookingId: string): string[] {
  return sleepingPlan(view.data, view.now)
    .people.filter((person) => person.nights.some((night) => night.bookingId === bookingId))
    .map((person) => person.personId);
}

/** People who live where the plan is: they need no bed, so no stay's tick boxes start with them ticked. */
function localsOf(view: BookingView): Set<string> {
  return new Set(sleepingPlan(view.data, view.now).people.filter((person) => person.need === "lives_here").map((person) => person.personId));
}

/** The airport people fly into, as the plan's own flight search has it. */
function arrivalAirport(ctx: FlowContext): PlaceRef | null {
  const { view } = ctx;
  const iata = view.plan.destination?.iata ?? view.booking.flight.proposals.find((proposal) => proposal.query.destinationIata)?.query.destinationIata;
  return iata ? airportPlaceByIata(iata) : null;
}

/** A place to search around an airport: named so that a seller's search box finds the airport itself. */
function nearAirport(airport: PlaceRef): PlaceRef {
  const where = [airport.locality, airport.region].filter(Boolean).join(", ");
  const { kind: _kind, iata: _iata, ...rest } = airport;
  void _kind;
  void _iata;
  return { ...rest, kind: "address", name: where ? `${airport.name}, ${where}` : `${airport.name},`, notes: NEAR_AIRPORT };
}

function plain(place: PlaceRef): PlaceRef {
  const { notes: _notes, ...rest } = place;
  void _notes;
  return rest;
}

const areaOf = (place: PlaceRef | undefined): "anywhere" | "airport" | "water" => (place?.notes === NEAR_AIRPORT ? "airport" : place?.notes === ON_THE_WATER ? "water" : "anywhere");

function whenText(date: string, time: string, tz: string, ctx: FlowContext): string {
  try {
    return `${dayText(date)}, ${ctx.clock(zonedToUtc(`${date}T${time}`, tz), tz)}`;
  } catch {
    return dayText(date);
  }
}

function rows(target: FlowTarget, ctx: FlowContext): RowSpec[] {
  const query = target.search.query as StayQuery;
  const line = fieldsByKey(target.search);
  const { view } = ctx;
  const total = query.adults + query.children + query.infants;
  const nights = query.checkInDate && query.checkOutDate ? nightsBetween(query.checkInDate, query.checkOutDate) : null;
  const area = areaOf(query.place);
  const airport = arrivalAirport(ctx);
  const city = view.plan.destination ? placeSearchText(view.plan.destination) : query.place ? placeSearchText(plain(query.place)) : null;
  const people = peopleChoices(view);
  const covered = target.booking?.personIds.length ? target.booking.personIds : target.search.personIds;
  const hotel = query.lodgingType === "hotel" || query.lodgingType === "room_block";
  const fromFlights = (text: string | undefined) => /land|fly|flight|arrive/.test(text ?? "");

  const where: RowSpec = {
    key: "where",
    icon: "map-pin",
    label: "Where",
    value: !query.place ? NOT_SET : area === "airport" && airport ? `Near ${placeLabel(airport)}` : placeSearchText(plain(query.place)),
    sub: area === "water" ? "On the water" : undefined,
    because: line.where?.because && area === "anywhere" ? upperFirst(line.where.because) : undefined,
    becauseIcon: "map-pin",
    change: {
      title: "Where should it be?",
      fields: [
        {
          type: "choice",
          name: "area",
          label: "What matters about where",
          options: [
            { value: "anywhere", title: city ? `Anywhere in ${city}` : "Anywhere there" },
            ...(airport ? [{ value: "airport", title: "Near the airport", sub: placeLabel(airport) }] : []),
            { value: "water", title: "On the water", sub: "A lake, a river or the sea" },
          ],
        },
        { type: "place", name: "place", label: "Somewhere else?", optional: true, placeholder: "Kissimmee", hint: city ? `Leave it empty to look in ${city}.` : "A city or a town." },
      ],
      values: { area, place: "" },
    },
  };

  const nightsRow: RowSpec = {
    key: "nights",
    icon: "moon",
    label: "Nights",
    value: nights !== null ? nightsText(nights) : query.checkInDate ? `From ${dayText(query.checkInDate)}` : NOT_SET,
    sub: query.checkInDate && query.checkOutDate ? `${dayText(query.checkInDate)} to ${dayText(query.checkOutDate)}` : query.checkInDate ? "Check-out not set yet" : undefined,
    because:
      line.checkIn?.because === "the day your trip starts" && line.checkOut?.because === "the day your trip ends"
        ? "Your trip’s dates"
        : line.checkIn?.because && line.checkOut?.because
        ? upperFirst(`${line.checkIn.because} to ${line.checkOut.because}`)
        : line.checkIn?.because
          ? upperFirst(line.checkIn.because)
          : undefined,
    becauseIcon: fromFlights(line.checkIn?.because) || fromFlights(line.checkOut?.because) ? "plane-landing" : "calendar",
    change: {
      title: "Which nights?",
      fields: [
        { type: "date", name: "checkInDate", label: "Check-in day", half: true },
        { type: "date", name: "checkOutDate", label: "Check-out day", half: true },
      ],
      values: { checkInDate: query.checkInDate ?? "", checkOutDate: query.checkOutDate ?? "" },
    },
  };

  // A plan made for eleven with only her own name on the list is searched for one: say so,
  // and send Change to where the others are added.
  const planned = view.plan.people;
  const unnamed = planned > view.data.people.length && planned > total;
  const beds: RowSpec = {
    key: "beds",
    icon: "bed",
    label: "Beds for",
    value: total > 0 ? peopleText(total) : NOT_SET,
    sub: unnamed ? `You planned for ${planned}. Add the others under Who’s coming and their beds are counted.` : query.children + query.infants > 0 ? (line.guests?.display ?? undefined) : undefined,
    because: line.guests?.because && !unnamed ? upperFirst(line.guests.because) : undefined,
    becauseIcon: "users",
    href: unnamed ? `/plans/${view.plan.id}/people` : undefined,
    // With nobody on the list yet there is nobody to tick: the count is the one she gave.
    change:
      people.length > 1 && !unnamed
        ? {
            title: "Who needs a bed here?",
            fields: [{ type: "people", name: "who", label: "Staying here", people }],
            values: { who: covered.filter((id) => people.some((person) => person.id === id)).join(",") },
          }
        : undefined,
  };

  const kind: RowSpec = {
    key: "kind",
    icon: hotel ? "building" : "home",
    label: "What matters",
    value: KIND_WORDS[query.lodgingType].title,
    sub: hotel ? roomsText(Math.max(1, query.rooms)) : undefined,
    because: line.type?.because ? upperFirst(line.type.because) : hotel && line.rooms?.because ? upperFirst(line.rooms.because) : undefined,
    becauseIcon: "users",
    change: {
      title: "What kind of place?",
      fields: [
        { type: "choice", name: "type", label: "Kind of place", options: CHOICES.map((value) => ({ value, ...KIND_WORDS[value] })) },
        { type: "stepper", name: "rooms", label: "Hotel rooms", min: 1, max: 30, unit: ["room", "rooms"], hint: "Only for hotel rooms. A whole home is one place." },
      ],
      values: { type: CHOICES.includes(query.lodgingType) ? query.lodgingType : "hotel", rooms: String(Math.max(1, query.rooms)) },
    },
  };

  return [where, nightsRow, beds, kind];
}

function form(target: FlowTarget | null, booking: Booking | null, ctx: FlowContext): FormSpec {
  const { view } = ctx;
  const query = stayQuery(target);
  const details = stayDetails(booking ?? target?.booking);
  const settled = isSettled(booking) ? booking : null;
  const type: LodgingType = details?.lodgingType ?? query?.lodgingType ?? "hotel";
  const family = type === "family_home";
  const place = details?.place;
  const city = place?.locality ?? query?.place?.locality ?? view.plan.destination?.locality ?? view.plan.destination?.name ?? null;
  const people = peopleChoices(view);
  // Who sleeps here is asked on every stay's form once there is anyone but her to tick: it is
  // the one place it can be said, and changed (finding F10).
  const several = people.length > 1;
  const everyone = people.map((person) => person.id);
  const locals = localsOf(view);
  // A stay on record starts with the people who really sleep there; a new one with everyone who needs a bed.
  const here = settled ? sleepersOf(view, settled.id) : [];
  const named = booking?.personIds.length ? booking.personIds : target?.booking?.personIds.length ? target.booking.personIds : (target?.search.personIds ?? everyone);
  const who = here.length > 0 ? here : named.filter((id) => !locals.has(id));

  const fields: FieldSpec[] = [
    ...(family ? [] : codeFields("Confirmation number", "HMXQ4T9RPA")),
    { type: "text", name: "name", label: family ? "Whose place is it?" : "Name of the place", placeholder: family ? "Grandma’s house" : "Lakeside house" },
    { type: "text", name: "address", label: "Address", optional: true, placeholder: "4120 Lake Butler Blvd, Windermere, FL 34786", hint: "Rides, deliveries and anything you send ahead will go here." },
    { type: "date", name: "checkInDate", label: family ? "Arriving" : "Check-in day", half: true },
    { type: "time", name: "checkInTime", label: family ? "Around" : "Check-in time", half: true, hint: city ? `${city} time` : undefined },
    { type: "date", name: "checkOutDate", label: family ? "Leaving" : "Check-out day", half: true },
    { type: "time", name: "checkOutTime", label: family ? "Around" : "Check-out time", half: true },
    ...(family ? [] : [priceField(view.plan.currency, costHint(view, { id: settled?.id, kind: "lodging", personIds: who }))]),
    ...(type === "room_block"
      ? ([
          { type: "text", name: "blockCode", label: "Block code", optional: true, placeholder: "KICKOFF26", upper: true, hint: "What people give the hotel to get the rate. It shows on the page you share." },
          { type: "date", name: "blockBookBy", label: "Book by", optional: true, hint: "The day the hotel lets the held rooms go." },
          { type: "text", name: "blockUrl", label: "Booking link", optional: true, placeholder: "https://www.marriott.com/…" },
        ] satisfies FieldSpec[])
      : []),
    ...(several ? [{ type: "people" as const, name: "who", label: "Who’s sleeping here?", people }] : []),
    {
      type: "textarea",
      name: "access",
      label: "Getting in",
      optional: true,
      placeholder: "Door code 4471. The wifi password is on the fridge.",
      hint: "The door code, the wifi, where the key is. Private: only you see it, and it never goes on a page you share.",
    },
  ];

  return {
    fields,
    values: {
      code: settled?.confirmationCode ?? "",
      noCode: settled && !settled.confirmationCode ? "on" : "",
      name: details?.propertyName ?? (settled ? settled.title : ""),
      address: hasAddress(place) ? addressText(place) : "",
      checkInDate: details?.checkInDate ?? query?.checkInDate ?? "",
      checkInTime: details?.checkInTime ?? DEFAULT_CHECK_IN_TIME,
      checkOutDate: details?.checkOutDate ?? query?.checkOutDate ?? "",
      checkOutTime: details?.checkOutTime ?? DEFAULT_CHECK_OUT_TIME,
      ...priceValues(bookedPrice(settled)),
      access: details?.accessNotes ?? "",
      ...(type === "room_block" ? { blockCode: details?.roomBlock?.code ?? "", blockBookBy: details?.roomBlock?.bookBy ?? "", blockUrl: details?.roomBlock?.bookingUrl ?? "" } : {}),
      ...(several ? { who: who.filter((id) => everyone.includes(id)).join(",") } : {}),
      lodgingType: type,
      site: "",
    },
  };
}

function nounOf(type: LodgingType | undefined): { word: string; plural: boolean } {
  if (type === "hotel") return { word: "hotel", plural: false };
  if (type === "room_block") return { word: "rooms", plural: true };
  return { word: "place to stay", plural: false };
}

function placeWord(type: LodgingType | undefined): string {
  return type === "hotel" || type === "room_block" ? "the hotel" : type === "rental" || type === "family_home" ? "the house" : "the place";
}

export const staySpec: KindSpec<"lodging"> = {
  kind: "lodging",
  toolName: "Stay",
  firstStep: "What you need",
  star: "the stay’s star",

  noun: ({ search, booking }) => nounOf(stayDetails(booking)?.lodgingType ?? (search?.kind === "lodging" ? search.query.lodgingType : undefined)),

  // A seller needs a place and both days. Staying with family needs no seller at all.
  ready: (target) => {
    const query = target.search.query as StayQuery;
    return query.lodgingType === "family_home" || Boolean(query.place && query.checkInDate && query.checkOutDate);
  },

  question: (target) => {
    const query = target.search.query as StayQuery;
    if (query.lodgingType === "family_home") return { title: "Staying with family or friends.", lead: "Nothing to book. Add the address, so rides and deliveries know where to go." };
    if (!query.place || !query.checkInDate || !query.checkOutDate) {
      return { title: "Where are you staying, and which nights?", lead: target.search.missing[0] ?? "Tell us where and when, and we’ll fill in the rest." };
    }
    const total = query.adults + query.children + query.infants;
    const fromFlights = target.search.fields.some((field) => /land|fly|flight/.test(field.because ?? ""));
    return {
      title: total > 0 ? `Ready to look for a place for ${countWord(total).toLowerCase()}.` : "Ready to look for a place to stay.",
      lead: fromFlights ? "We filled this in from your flights. Change anything that looks off." : "We filled this in from your trip. Change anything that looks off.",
    };
  },

  rows,

  assure: (target) => {
    const query = target.search.query as StayQuery;
    if (query.lodgingType === "room_block") {
      return { icon: "phone", text: "A block is set up with the hotel itself. Find the hotel here, then ask its group sales desk for a rate and a code." };
    }
    if (areaOf(query.place) === "water" && query.lodgingType !== "family_home") {
      return { icon: "map-pin", text: "A link can’t ask for a place on the water. On their page, tick Waterfront or Beachfront in the filters." };
    }
    return null;
  },

  pasteOut: (target) => {
    const query = target.search.query as StayQuery;
    return query.lodgingType === "family_home" ? { title: "Nothing to book here.", text: "Add the address, so rides and deliveries know where to go.", label: "Add the address", type: true } : null;
  },

  onRecord: (booking) => (stayDetails(booking)?.lodgingType === "family_home" ? { said: "Your place to stay is set.", status: "All set", noCode: true } : null),

  change: (rowKey, values, target, ctx) => {
    const query = target.search.query as StayQuery;
    const errors: Record<string, string> = {};
    const { view } = ctx;

    if (rowKey === "where") {
      const chosen = readPlace(values.place);
      const typed = (values.placeText ?? "").trim();
      if (!chosen && typed) errors.place = "Choose the place from the list, or leave it empty.";
      // Left empty: the plan's own place, or the one this search already has.
      const base = chosen ?? view.plan.destination ?? (query.place ? plain(query.place) : null);
      const area = values.area === "airport" || values.area === "water" ? values.area : "anywhere";
      const airport = area === "airport" ? arrivalAirport(ctx) : null;
      if (area === "airport" && !airport) errors.area = "We don’t know which airport you’ll fly into yet. Add your flights, or choose a place below.";
      if (!base && !airport) errors.place = errors.place ?? "Choose a place from the list.";
      if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
      const place = airport ? nearAirport(airport) : area === "water" ? { ...plain(base as PlaceRef), notes: ON_THE_WATER } : plain(base as PlaceRef);
      return { ok: true, patch: { details: { place } } };
    }

    if (rowKey === "nights") {
      const checkIn = readDate(values, "checkInDate", errors, "Choose the day you check in.");
      const checkOut = readDate(values, "checkOutDate", errors, "Choose the day you check out.");
      if (checkIn && checkOut && compareDates(checkOut, checkIn) <= 0) errors.checkOutDate = `That’s not after check-in on ${dayText(checkIn)}. Choose a later day.`;
      if (checkIn && checkOut && nightsBetween(checkIn, checkOut) > 365) errors.checkOutDate = "That’s more than a year of nights. Check the two days.";
      if (Object.keys(errors).length > 0 || !checkIn || !checkOut) return { ok: false, fieldErrors: errors };
      // Only what she changed is written, so the other day goes on following the flights.
      const details: Record<string, unknown> = {};
      if (checkIn !== query.checkInDate) details.checkInDate = checkIn;
      if (checkOut !== query.checkOutDate) details.checkOutDate = checkOut;
      return { ok: true, patch: { details } };
    }

    if (rowKey === "beds") {
      const who = readPeople(values.who, view.data.people);
      if (who.length === 0) return { ok: false, fieldErrors: { who: "Tick at least one person who needs a bed." } };
      return { ok: true, patch: { personIds: who } };
    }

    if (rowKey === "kind") {
      const type = CHOICES.find((value) => value === values.type);
      if (!type) return { ok: false, fieldErrors: { type: "Choose the kind of place." } };
      const rooms = Number(values.rooms || "1");
      if (!Number.isInteger(rooms) || rooms < 1 || rooms > 30) return { ok: false, fieldErrors: { rooms: "Choose between 1 and 30 rooms." } };
      const details: Record<string, unknown> = { lodgingType: type };
      const hotel = type === "hotel" || type === "room_block";
      // Rooms are only counted for a hotel, and only written when she changed the count.
      if (hotel && rooms !== query.rooms) details.rooms = Array.from({ length: rooms }, (_, index) => ({ label: `Room ${index + 1}`, personIds: [] }));
      if (!hotel) details.rooms = [];
      return { ok: true, patch: { details } };
    }

    return { ok: false, fieldErrors: { [rowKey]: "That can’t be changed here." } };
  },

  choose: () => ({ title: "Which place are you booking?", lead: "Each one opens with its search already filled in." }),

  record: {
    pasteLead: "The email from the hotel or the rental site. We’ll pull out the address, the dates and the check-in time.",
    // A home has no confirmation number: its form asks for none, and says none is needed (finding F51).
    typedWords: (target, booking) => {
      const type = stayDetails(booking ?? target?.booking)?.lodgingType ?? stayQuery(target)?.lodgingType;
      if (type !== "family_home") return null;
      return booking && isSettled(booking)
        ? { title: "Change this stay.", lead: "Fix what changed, then save." }
        : // Nothing was booked and no confirmation exists: the button and the way out say so too.
          { title: "Where are you staying?", lead: "Whose place it is, the address and the days you’ll be there. That’s all we need.", save: "Save where we’re staying", noPaste: true };
    },
    form,

    fromParsed: (parsed, spec) => {
      const values: FormValues = { ...spec.values };
      const unsure: string[] = [];
      if (parsed.kind !== "lodging") return { values, unsure, notes: parsed.warnings };
      const found = parsed.fields;
      const take = (name: string, value: string | undefined) => {
        if (value) values[name] = value;
        // What the confirmation did not say stays as the plan's own guess: worth a look.
        else if (values[name] && name.endsWith("Date")) unsure.push(name);
      };
      if (found.confirmationCode) values.code = found.confirmationCode;
      take("name", found.propertyName);
      take("address", found.address);
      take("checkInDate", found.checkInDate);
      take("checkInTime", found.checkInTime);
      take("checkOutDate", found.checkOutDate);
      take("checkOutTime", found.checkOutTime);
      if (found.total) Object.assign(values, priceValues(found.total));
      // A home booked where hotel rooms were looked for (or the other way round) is what it is.
      if (found.lodgingType && spec.values.lodgingType !== "room_block" && spec.values.lodgingType !== "family_home") values.lodgingType = found.lodgingType;
      if (found.provider) values.site = found.provider;
      if (datesNeedACheck(parsed.warnings)) for (const name of ["checkInDate", "checkOutDate"]) if (values[name] && !unsure.includes(name)) unsure.push(name);
      return { values, unsure, notes: parsed.warnings };
    },

    toDraft: (values, target, booking, ctx) => {
      const { view } = ctx;
      const errors: Record<string, string> = {};
      const query = stayQuery(target);
      const existing = stayDetails(booking ?? target?.booking);
      const wasSettled = isSettled(booking);
      const type: LodgingType = (["hotel", "rental", "family_home", "room_block", "other"] as const).find((value) => value === values.lodgingType) ?? existing?.lodgingType ?? query?.lodgingType ?? "hotel";
      const family = type === "family_home";

      const code = family ? null : readCode(values, errors);
      const name = (values.name ?? "").replace(/\s+/g, " ").trim();
      if (!name) errors.name = family ? "Say whose place it is, like Grandma’s house." : "Add the name of the place, like Lakeside house.";
      else if (name.length > 200) errors.name = "Use a shorter name.";
      const address = oneLine(values.address ?? "");
      if (address.length > 300) errors.address = "That’s too long for an address. Keep the street, the city and the postcode.";

      const checkIn = readDate(values, "checkInDate", errors, family ? "Choose the day you arrive." : "Choose the check-in day.");
      const checkOut = readDate(values, "checkOutDate", errors, family ? "Choose the day you leave." : "Choose the check-out day.");
      if (checkIn && checkOut && compareDates(checkOut, checkIn) < 0) errors.checkOutDate = "That’s before check-in. Check the two days.";
      const inTime = (values.checkInTime ?? "").trim() || DEFAULT_CHECK_IN_TIME;
      const outTime = (values.checkOutTime ?? "").trim() || DEFAULT_CHECK_OUT_TIME;
      if (!isTime(inTime)) errors.checkInTime = "Add the time, like 4:00 PM.";
      if (!isTime(outTime)) errors.checkOutTime = "Add the time, like 11:00 AM.";
      const price = family ? null : readPrice(values, view.plan.currency, errors);
      const access = (values.access ?? "").trim();
      if (access.length > 2000) errors.access = "That’s a lot to keep here. Keep it to what gets you through the door.";

      // Who sleeps here: asked only when there is more than one place; otherwise who it already
      // covers, or everyone the search was for.
      const everyone = peopleChoices(view).map((person) => person.id);
      let who: string[];
      if (values.who !== undefined) {
        who = readPeople(values.who, view.data.people);
        if (who.length === 0) errors.who = "Tick who’s sleeping here.";
      } else {
        const kept = booking?.personIds.length ? booking.personIds : target?.booking?.personIds.length ? target.booking.personIds : (target?.search.personIds ?? everyone);
        who = readPeople(kept.join(","), view.data.people);
      }

      let roomBlock = existing?.roomBlock;
      if (type === "room_block") {
        const blockCode = (values.blockCode ?? "").trim().slice(0, 60);
        const bookBy = readDate(values, "blockBookBy", errors, "Choose the day, or leave it empty.", false);
        const typedUrl = (values.blockUrl ?? "").trim();
        const url = typedUrl ? httpUrlSchema.safeParse(/^https?:\/\//i.test(typedUrl) ? typedUrl : `https://${typedUrl}`) : null;
        if (url && !url.success) errors.blockUrl = "That doesn’t look like a web address. It usually starts with https://";
        roomBlock = { ...(existing?.roomBlock ?? {}), code: blockCode || undefined, bookBy: bookBy ?? undefined, bookingUrl: url?.success ? url.data : undefined };
      }
      if (Object.keys(errors).length > 0 || !checkIn || !checkOut) return { ok: false, fieldErrors: errors };

      // The zone comes from the place: the property already on record, else where the search
      // was, else the plan's own.
      const recorded = wasSettled && existing?.place ? existing.place : undefined;
      const near = recorded ?? (query?.place ? plain(query.place) : undefined) ?? (existing?.place ? plain(existing.place) : undefined) ?? view.plan.destination ?? { tz: view.plan.tz };
      const tz = near.tz;
      const unchanged = recorded !== undefined && hasAddress(recorded) && addressText(recorded) === address;
      const place: PlaceRef = unchanged
        ? { ...recorded, name }
        : address
          ? placeAt("lodging", name, address, { tz, countryCode: "countryCode" in near ? near.countryCode : undefined })
          : { kind: "lodging", name, tz, ...("countryCode" in near && near.countryCode ? { countryCode: near.countryCode } : {}) };

      let startsAt: Date;
      let endsAt: Date;
      try {
        startsAt = zonedToUtc(`${checkIn}T${inTime}`, tz);
        endsAt = zonedToUtc(`${checkOut}T${outTime}`, tz);
      } catch {
        return { ok: false, fieldErrors: { checkInTime: "Add the time, like 4:00 PM." } };
      }
      if (endsAt.getTime() <= startsAt.getTime()) return { ok: false, fieldErrors: { checkOutTime: "That’s not after check-in. Check the two times." } };

      return {
        ok: true,
        draft: {
          title: name,
          vendorName: name,
          provider: (values.site ?? "").trim().slice(0, 60) || undefined,
          confirmationCode: code,
          personIds: who,
          price,
          startsAt,
          startTz: tz,
          endsAt,
          endTz: tz,
          details: {
            kind: "lodging",
            lodgingType: type,
            propertyName: name,
            place,
            checkInDate: checkIn,
            checkInTime: inTime,
            checkOutDate: checkOut,
            checkOutTime: outTime,
            // Rooms counted for the search are not rooms anybody sleeps in: only named ones are kept.
            rooms: (existing?.rooms ?? []).filter((room) => room.personIds.length > 0),
            contactName: existing?.contactName,
            contactPhone: existing?.contactPhone,
            accessNotes: access || undefined,
            packagePolicy: existing?.packagePolicy,
            roomBlock: roomBlock && (roomBlock.code || roomBlock.bookBy || roomBlock.bookingUrl || roomBlock.rate) ? roomBlock : undefined,
          },
        },
      };
    },
  },

  bookedRows: (booking, ctx) => {
    const details = stayDetails(booking);
    if (!details) return [];
    const out: RowSpec[] = [];
    const tz = details.place?.tz ?? booking.startTz ?? ctx.view.plan.tz;
    const hotel = details.lodgingType === "hotel" || details.lodgingType === "room_block";
    out.push({
      key: "place",
      icon: hotel ? "building" : "home",
      label: hotel ? "Hotel" : details.lodgingType === "family_home" ? "With family or friends" : details.lodgingType === "rental" ? "House" : "Place",
      value: details.propertyName ?? booking.title,
      sub: hasAddress(details.place) ? addressText(details.place) : "No address yet. Add it and rides and deliveries will use it.",
    });
    if (details.checkInDate) out.push({ key: "checkIn", icon: "calendar", label: "Check-in", value: whenText(details.checkInDate, details.checkInTime, tz, ctx), moment: true });
    if (details.checkOutDate) {
      const nights = details.checkInDate ? nightsBetween(details.checkInDate, details.checkOutDate) : null;
      out.push({ key: "checkOut", icon: "calendar-check", label: "Check-out", value: whenText(details.checkOutDate, details.checkOutTime, tz, ctx), sub: nights ? nightsText(nights) : undefined, moment: true });
    }
    // The same people "Who sleeps where" lists under it: never somebody who sleeps elsewhere
    // or lives nearby, whatever the row once named.
    const expected = peopleChoices(ctx.view).map((person) => person.id);
    const sleeping = sleepersOf(ctx.view, booking.id);
    const here = sleeping.length > 0 ? sleeping : booking.personIds.filter((id) => expected.includes(id));
    if (here.length > 0) {
      const all = expected.length > 1 && expected.every((id) => here.includes(id));
      out.push({ key: "who", icon: "bed", label: "Sleeping here", value: all ? `All ${here.length} of you` : firstNamesOf(ctx.view, here) });
    }
    if (details.roomBlock && (details.roomBlock.code || details.roomBlock.bookBy)) {
      out.push({
        key: "block",
        icon: "ticket",
        label: "Room block",
        value: details.roomBlock.code ?? "Rooms are held",
        sub: details.roomBlock.bookBy ? `People book by ${dayText(details.roomBlock.bookBy)}` : undefined,
        copy: details.roomBlock.code ? { label: "Block code", value: details.roomBlock.code, mono: true } : undefined,
      });
    }
    if (details.accessNotes) out.push({ key: "access", icon: "key", label: "Getting in", value: details.accessNotes, sub: "Private: only you see this." });
    if (booking.priceAmount != null && booking.priceCurrency) out.push({ key: "price", icon: "wallet", label: "Cost", value: formatMoney({ amount: booking.priceAmount, currency: booking.priceCurrency }) });
    return out;
  },

  moments: (booking, ctx) => {
    const details = stayDetails(booking);
    if (!details) return [];
    const tz = details.place?.tz ?? booking.startTz ?? ctx.view.plan.tz;
    const name = details.propertyName ?? booking.title;
    const out: Moment[] = [];
    const at = (date: string, time: string) => {
      try {
        return zonedToUtc(`${date}T${time}`, tz).toISOString();
      } catch {
        return null;
      }
    };
    const checkIn = details.checkInDate ? at(details.checkInDate, details.checkInTime) : null;
    const checkOut = details.checkOutDate ? at(details.checkOutDate, details.checkOutTime) : null;
    if (checkIn && details.checkInDate) out.push({ key: "checkIn", at: checkIn, tz, title: "Check-in", sub: `${dayText(details.checkInDate)} · ${name}` });
    if (checkOut && details.checkOutDate) out.push({ key: "checkOut", at: checkOut, tz, title: "Check-out", sub: `${dayText(details.checkOutDate)} · ${name}` });
    return out;
  },

  place: (booking) => {
    const details = stayDetails(booking);
    const place = details?.place;
    return hasAddress(place) ? { label: placeWord(details?.lodgingType), place } : null;
  },

  // Whoever was ticked sleeps here now: they leave any other stay on the same nights.
  afterSave: (booking) => ({ sleepers: booking.personIds }),

  bookedLine: (booking) => {
    const details = stayDetails(booking);
    if (!details?.checkInDate) return details?.propertyName ?? "Booked";
    if (!details.checkOutDate) return `From ${dayText(details.checkInDate)}`;
    return `${dayText(details.checkInDate)} to ${dayText(details.checkOutDate)} · ${nightsText(nightsBetween(details.checkInDate, details.checkOutDate))}`;
  },
};
