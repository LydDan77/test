// What a share page may hold. Pure: no database, no request.
//
// PlanData (src/lib/plan-data.ts) is everything about a plan, for its organizer: guest tokens,
// the passcode hash, emails, phone numbers, private notes, confirmation codes, prices, door
// codes. A share page must never hold that object, not even to pass it to a function that only
// reads the title: whatever a component holds can end up in the HTML or in the data sent to the
// browser.
//
// toPublicPlanData() makes the copy a share page works with instead. It is built the safe way
// round: every table and every booking kind has a short list of fields that MAY appear, and
// anything not on a list is left out. A column added later is therefore private until someone
// decides otherwise, here, in one place. public-data.test.ts plants a secret in every private
// field and checks that none of them comes out.
//
// The lists implement the rules that do not bend (product spec 9.3): never on any page are
// confirmation codes, prices paid, expenses, door codes and Wi-Fi passwords, private notes,
// and guests' email addresses and phone numbers. Which sections a page shows, and names
// following `whoIsComing`, are the share page's own business on top of this.
//
// And for anyone who has only the address ("everyone"), nothing that sits behind a guests-only
// section comes out at all: no flights, rides, cars or deliveries (arrivals are guests-only and
// cannot be made public), no street address or coordinates of a home or a stay (the plan's own
// place, a stop, a schedule item's place and the stay booking's place alike), no street out of
// a place that was typed by hand, no room lists, no titles the organizer typed for a booking,
// and the stay itself only when the organizer shows the Stay section to everyone. The list of what to bring follows its own section the same
// way, and never says who is bringing a thing: that is a guest's name.

import type { Arrival, Booking, ItineraryItem, Party, Person, Plan, Site, Task } from "@/db/schema";
import { sectionIsVisibleTo, type BookingDetails, type PlaceRef, type SiteSection } from "@/lib/domain";
import type { PlanData } from "@/lib/plan-data";

/** "guest": opened a personal link or entered the passcode. "everyone": has only the address. */
export type Viewer = "everyone" | "guest";

function pick<T extends object, K extends keyof T>(row: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const key of keys) if (row[key] !== undefined) out[key] = row[key];
  return out;
}

// --- the lists ------------------------------------------------------------------------------------

const PLAN = ["id", "template", "workMode", "title", "destination", "stops", "startDate", "endDate", "dateStatus", "tz", "replyDeadline", "isExample"] as const satisfies readonly (keyof Plan)[];
const PARTY = ["id", "name", "sortOrder"] as const satisfies readonly (keyof Party)[];
const PERSON = ["id", "partyId", "name", "role", "ageGroup", "team", "jobTitle", "room", "lodgingBookingId", "rsvpStatus"] as const satisfies readonly (keyof Person)[];
const ARRIVAL = [
  "id", "partyId", "personIds", "direction", "mode", "bookingId", "segmentIndex", "carrier", "number", "fromLabel", "toPlace",
  "scheduledAt", "tz", "expectedAt", "rideNeed", "driverPersonId", "rideBookingId", "status", "statusAt",
] as const satisfies readonly (keyof Arrival)[];
const BOOKING = ["id", "kind", "status", "title", "personIds", "vendorName", "startsAt", "startTz", "endsAt", "endTz"] as const satisfies readonly (keyof Booking)[];
const ITEM = [
  "id", "type", "title", "startsAt", "startTz", "endsAt", "endTz", "localDate", "allDay", "place", "personIds", "visibility",
  "isKeyMoment", "description", "link", "owner", "room", "track", "status", "changedAt",
] as const satisfies readonly (keyof ItineraryItem)[];
const TASK = ["id", "kind", "title", "quantity", "claimedByPersonId", "claimedByName", "done", "sortOrder"] as const satisfies readonly (keyof Task)[];
const SITE = [
  "id", "slug", "status", "access", "theme", "accent", "colorScheme", "title", "subtitle", "hostLine", "announcement", "repliesOpen",
  "replyDeadline", "replyByParty", "allowMaybe", "whoIsComing", "publishedAt", "unpublishOn", "rsvpQuestions",
] as const satisfies readonly (keyof Site)[];

export type PublicPlan = Pick<Plan, (typeof PLAN)[number]>;
export type PublicParty = Pick<Party, (typeof PARTY)[number]>;
export type PublicPerson = Pick<Person, (typeof PERSON)[number]>;
export type PublicArrival = Pick<Arrival, (typeof ARRIVAL)[number]>;
export type PublicItem = Pick<ItineraryItem, (typeof ITEM)[number]>;
export type PublicTask = Pick<Task, (typeof TASK)[number]> & {
  /**
   * True when someone who is still coming has said they will bring it. Read this, not the two
   * `claimedBy` fields: for anyone with only the address those are always null, because who is
   * bringing what names a guest; and a thing taken by someone who has since said they can't
   * make it is open again (`claimed` false) while `claimedByPersonId` still names them.
   */
  claimed: boolean;
};
export type PublicSite = Pick<Site, (typeof SITE)[number]> & { sections: SiteSection[] };
/** A booking as a page may show it: no code, no price, no payer, no notes, and public details only. */
export type PublicBooking = Pick<Booking, (typeof BOOKING)[number]> & { details: BookingDetails };

/** A place without what the organizer typed for themselves: a home or a stay loses its notes and phone. */
export function toPublicPlace(place: PlaceRef): PlaceRef;
export function toPublicPlace(place: PlaceRef | null | undefined): PlaceRef | null;
export function toPublicPlace(place: PlaceRef | null | undefined): PlaceRef | null {
  if (!place) return null;
  if (place.kind !== "home" && place.kind !== "lodging" && place.kind !== "address") return place;
  const { notes: _notes, phone: _phone, ...rest } = place;
  void _notes;
  void _phone;
  return rest;
}

/** A part that ends with a street's word, with or without a compass point after it: "Elm Street", "Lakeshore Dr.", "21st Ave E". */
const ENDS_LIKE_A_STREET = /\b(street|st|avenue|ave|road|rd|lane|ln|drive|dr|boulevard|blvd|court|ct|terrace|parkway|pkwy|highway|hwy|apartment|apt|unit|suite|po box)\.?(\s+(n|s|e|w|ne|nw|se|sw|north|south|east|west))?$/i;

/**
 * What a place someone typed, or the name of a home, may be called in front of anyone: the
 * parts between its commas that are not a street, a number or a postal code.
 *
 *   "Grandma Ruth's house, 12 Elm Street, Springfield"   "Grandma Ruth's house, Springfield"
 *   "412 N 21st Ave E, Duluth, MN 55812"                 "Duluth"
 *   "Lakeside house"                                     "Lakeside house"
 *   "St. Mary's hall, Elm Street"                        "St. Mary's hall"
 *   "12 Elm Street"                                      "" (the caller falls back to the town)
 *
 * It errs on the side of saying less: a part with any digit in it goes ("Pier 39" too). A guest
 * with their own link reads the whole line.
 */
export function safePlaceName(name: string): string {
  return name
    .split(/[,;\n]/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter((part) => part && !/\d/.test(part) && !ENDS_LIKE_A_STREET.test(part))
    .join(", ");
}

/** True for a place whose name may hold a street address: a home, a stay, an address, or anything typed by hand. */
function mayHoldAnAddress(place: PlaceRef): boolean {
  if (place.kind === "home" || place.kind === "lodging" || place.kind === "address") return true;
  if (place.kind === "city" || place.kind === "airport" || place.kind === "station") return false;
  // A venue or a meeting point chosen from the list has coordinates and a public name. One
  // without was typed by hand ("Grandma Ruth's house, 12 Elm Street"): the Where box of a
  // get-together invites exactly that (finding S2).
  return place.lat === undefined || place.lon === undefined;
}

/**
 * A home, a stay, a street address or a place typed by hand, as anyone with only the address
 * may hold it: what it is called (never its street, see safePlaceName) and the town it is in.
 * No street, no postal code, no coordinates, no link. Any other kind of place (a city, an
 * airport, a venue chosen from the list) is already public and comes back as it is.
 */
export function toAnyonesPlace(place: PlaceRef): PlaceRef;
export function toAnyonesPlace(place: PlaceRef | null | undefined): PlaceRef | null;
export function toAnyonesPlace(place: PlaceRef | null | undefined): PlaceRef | null {
  if (!place) return null;
  if (!mayHoldAnAddress(place)) return place;
  const kept = pick(place, ["kind", "name", "locality", "region", "countryCode", "tz"]) as PlaceRef;
  // Nothing of the name is safe to say: the town, or nothing. Callers leave an empty name out.
  return { ...kept, name: safePlaceName(place.name) || place.locality || "" };
}

/** The part of a booking's details a page may show, or null for a kind that never appears (shipments). */
export function toPublicBookingDetails(details: BookingDetails): BookingDetails | null {
  switch (details.kind) {
    case "flight":
      return {
        kind: "flight",
        // Flight number, airports, times and terminals. Not who sits where, not the search.
        segments: details.segments.map((segment) =>
          pick(segment, ["airlineIata", "airlineName", "flightNumber", "originIata", "destinationIata", "departsAt", "originTz", "arrivesAt", "destinationTz", "terminal", "arrivalTerminal", "statusNote", "expectedArrivalAt"]),
        ),
      };
    case "lodging":
      return {
        ...pick(details, ["kind", "lodgingType", "propertyName", "checkInDate", "checkInTime", "checkOutDate", "checkOutTime", "rooms", "roomBlock"]),
        // Not accessNotes (door code, Wi-Fi), contactName, contactPhone or the package policy.
        ...(details.place ? { place: toPublicPlace(details.place) } : {}),
      };
    case "car":
      return {
        ...pick(details, ["kind", "company", "vehicleClass", "seats", "pickupAt", "returnAt", "driverPersonIds"]),
        ...(details.pickupPlace ? { pickupPlace: toPublicPlace(details.pickupPlace) } : {}),
        ...(details.returnPlace ? { returnPlace: toPublicPlace(details.returnPlace) } : {}),
      };
    case "ride":
      return {
        ...pick(details, ["kind", "rideType", "pickupAt", "passengerIds", "driverPersonId", "vehicleSeats", "arrivalIds"]),
        ...(details.fromPlace ? { fromPlace: toPublicPlace(details.fromPlace) } : {}),
        ...(details.toPlace ? { toPlace: toPublicPlace(details.toPlace) } : {}),
      };
    case "meal":
      return {
        // When and where the food arrives. Not the order number, the total, the tip or the list.
        ...pick(details, ["kind", "mealType", "vendorName", "windowStart", "windowEnd", "headcount"]),
        list: [],
        ...(details.deliverToPlace ? { deliverToPlace: toPublicPlace(details.deliverToPlace) } : {}),
      };
    case "shipment":
      return null;
  }
}

/**
 * The Contact section as anyone with the address may hold it: names and roles, no phone numbers.
 * The host typed those numbers for the people coming; they go to a guest (a personal link, or
 * the passcode) and to nobody else. Every other section is returned as it is.
 */
function withoutContactPhones(section: SiteSection): SiteSection {
  if (section.type !== "contact") return section;
  const people = (section.content as { people?: unknown }).people;
  if (!Array.isArray(people)) return section;
  return {
    ...section,
    content: {
      ...section.content,
      people: people.map((person: unknown) => {
        if (!person || typeof person !== "object") return person;
        const { phone: _phone, ...rest } = person as Record<string, unknown>;
        void _phone;
        return rest;
      }),
    },
  };
}

/**
 * A share page's own row as a visitor may hold it: the listed fields, and only the sections
 * this visitor may see (the Contact section's phone numbers only for a guest).
 */
export function toPublicSite(site: Site, viewer: Viewer): PublicSite {
  const guest = viewer === "guest";
  return {
    ...pick(site, SITE),
    // Only the sections this visitor may see are handed over at all, and the Contact section's
    // phone numbers only to a guest (sectionContentSchemas.contact: "shown to guests only").
    sections: site.sections.filter((section) => sectionIsVisibleTo(section, viewer)).map((section) => (guest ? section : withoutContactPhones(section))),
  };
}

/** The plan's own row as a visitor may hold it. `whole` keeps a home's or a stay's street address (for a guest). */
export function toPublicPlan(plan: Plan, whole = true): PublicPlan {
  const place = whole ? toPublicPlace : (value: PlaceRef | null | undefined) => toAnyonesPlace(toPublicPlace(value));
  return {
    ...pick(plan, PLAN),
    destination: place(plan.destination),
    stops: plan.stops.map((stop) => ({ ...stop, place: place(stop.place) as PlaceRef })),
  };
}

/** A household as a visitor may hold it: its id, its name and its place in the list. */
export function toPublicParty(party: Party): PublicParty {
  return pick(party, PARTY);
}

/** A person as a visitor may hold them. Never their email, phone, notes or token. */
export function toPublicPerson(person: Person): PublicPerson {
  return pick(person, PERSON);
}

export type PublicPlanData = {
  viewer: Viewer;
  plan: PublicPlan;
  site: PublicSite;
  /** Empty for "everyone": who is coming is for guests. `counts` is always filled. */
  parties: PublicParty[];
  people: PublicPerson[];
  /** How many people the plan has and how many have said yes, for "12 coming". */
  counts: { people: number; yes: number; maybe: number; no: number };
  /** Empty for "everyone": arrivals are guests-only and cannot be made public. */
  arrivals: PublicArrival[];
  /**
   * Bookings a page can show something of. Shipments never; cancelled and not-needed ones left
   * out. For "everyone": only the stay, and only when the Stay section is shown to everyone
   * (then without its room list, and titled by the property's name); never a flight, a ride, a
   * car or a delivery.
   */
  bookings: PublicBooking[];
  /** Hand-made schedule items: never the private ones, and the guests-only ones only for a guest. */
  items: PublicItem[];
  /** "Things to bring" and the packing list. Never to-dos. */
  tasks: PublicTask[];
};

/**
 * The copy of a plan that a share page works with. Give it the PlanData of a plan whose page
 * exists (`data.site` is not null), and who is looking; from then on, hold only what it returns.
 *
 * For "everyone" (only the address), also left out: every flight, ride, car and delivery, the
 * stay unless its section is shown to everyone, room lists, and the street address and
 * coordinates of any home, stay or hand-typed place (see the note at the top of this file).
 *
 * Left out entirely: hand-offs, expenses, settlements, shipments, to-dos, and every field not on
 * the lists at the top of this file (guest tokens, the passcode hash, emails, phones, private
 * notes, dietary and access notes, replies' answers and messages to the host, confirmation
 * codes, prices, payers, booking notes, lodging access notes, order numbers and totals).
 */
export function toPublicPlanData(data: PlanData, viewer: Viewer): PublicPlanData {
  if (!data.site) throw new Error("toPublicPlanData: this plan has no share page");
  const guest = viewer === "guest";
  // Whether anyone with only the address may know where people are staying: the organizer's
  // choice, made on the Stay section.
  const stayForEveryone = data.site.sections.some((section) => section.type === "stay" && sectionIsVisibleTo(section, "everyone"));
  const bringForEveryone = data.site.sections.some((section) => section.type === "bring" && sectionIsVisibleTo(section, "everyone"));

  const bookings: PublicBooking[] = [];
  for (const booking of data.bookings) {
    if (booking.status === "cancelled" || booking.status === "not_needed") continue;
    const details = toPublicBookingDetails(booking.details);
    if (!details) continue;
    if (guest) {
      bookings.push({ ...pick(booking, BOOKING), details });
      continue;
    }
    // Anyone with only the address: flights, rides, cars and deliveries are what the Arrivals
    // section is made of, and that is for guests. The stay only when its section is public,
    // and then with no room list, nobody named on it, and the property's name as its title.
    if (details.kind !== "lodging" || !stayForEveryone) continue;
    // … and with no street, postal code or coordinates of the place: the object itself must
    // not hold them, whatever a page does with it today (finding S10).
    const propertyName = details.propertyName ? safePlaceName(details.propertyName) || undefined : undefined;
    const { place: stayPlace, propertyName: _typed, ...rest } = details;
    void _typed;
    bookings.push({
      ...pick(booking, BOOKING),
      title: propertyName ?? "Stay",
      personIds: [],
      details: { ...rest, rooms: [], ...(propertyName ? { propertyName } : {}), ...(stayPlace ? { place: toAnyonesPlace(stayPlace) } : {}) },
    });
  }

  // A street address inside the plan's place or a public schedule item is for guests too.
  const place = guest ? toPublicPlace : (value: PlaceRef | null | undefined) => toAnyonesPlace(toPublicPlace(value));
  const reply = (status: Person["rsvpStatus"]) => data.people.filter((person) => person.rsvpStatus === status).length;
  const saidNo = new Set(data.people.filter((person) => person.rsvpStatus === "no").map((person) => person.id));
  return {
    viewer,
    plan: toPublicPlan(data.plan, guest),
    site: toPublicSite(data.site, viewer),
    parties: guest ? data.parties.map(toPublicParty) : [],
    people: guest ? data.people.map(toPublicPerson) : [],
    counts: { people: data.people.length, yes: reply("yes"), maybe: reply("maybe"), no: reply("no") },
    arrivals: guest ? data.arrivals.map((arrival) => ({ ...pick(arrival, ARRIVAL), toPlace: toPublicPlace(arrival.toPlace) })) : [],
    bookings,
    items: data.items
      .filter((item) => item.visibility === "public" || (guest && item.visibility === "guests"))
      .map((item) => ({ ...pick(item, ITEM), place: place(item.place) })),
    // What to bring and to pack. Anyone with only the address holds it when the organizer shows
    // the Bring section to everyone, and then without who has taken what.
    tasks: data.tasks
      .filter((task) => (task.kind === "bring" || task.kind === "packing") && (guest || bringForEveryone))
      .map((task) => {
        // Taken means taken by someone still coming. What a guest who has since said "Can't
        // make it" was bringing is open again for another household (decision 9, finding F4).
        const claimed = (task.claimedByPersonId !== null && !saidNo.has(task.claimedByPersonId)) || Boolean(task.claimedByName);
        return guest ? { ...pick(task, TASK), claimed } : { ...pick(task, TASK), claimedByPersonId: null, claimedByName: null, claimed };
      }),
  };
}
