// The page a plan shares, worked out: everything it shows, from the public copy of a plan.
//
//   const page = sharePageModel({ data: toPublicPlanData(planData, viewer), party, personId, now });
//   page.plate      the invitation: greeting, title, dates, the people as stars, the moon line
//   page.reply      who in this household has said what, and what is asked when they reply
//   page.sections   the parts the organizer switched on that have something to show, in her order
//   page.yours      a guest's own part: how they arrive, what they cannot eat, the calendar
//
// Pure: no database, no request, no clock (`now` comes in). It takes a PublicPlanData and
// nothing else of the plan, so nothing private can be worked into a page from here: a
// confirmation code, a price, a phone number of a guest or a private note is not in its input.
// The same function draws the real page and the preview in the Share page tool.

import { planPeopleStars, seedFromId, type ConstellationStar, type StarMagnitude } from "@/lib/constellation";
import { mapsLinks } from "@/lib/booking/links";
import { readSectionContent, sectionIsVisibleTo, type PlaceRef, type RsvpQuestion, type SiteSection, type SiteSectionType } from "@/lib/domain";
import type { PublicArrival, PublicBooking, PublicItem, PublicParty, PublicPerson, PublicPlanData } from "@/lib/guest/public-data";
import { firstNameOf, firstNames, listOf } from "@/lib/people/text";
import { placeShortLabel } from "@/lib/places/labels";
import { firstNightAt, moonName, moonPhase, placePictureAt, skyPlace, type SkyPlace } from "@/lib/sky";
import { templateConfig, type TemplateWords } from "@/lib/templates";
import { compareDates, formatDate, formatDateRange, localDateOf, utcToZoned, type LocalDate } from "@/lib/time";
import type { Household, Member, Reply } from "./reply-words";

// --- who is looking ---------------------------------------------------------------------------------

export type { Household, Member, Reply } from "./reply-words";
export { replyNote } from "./reply-words";

const replyOf = (status: PublicPerson["rsvpStatus"]): Reply => (status === "yes" || status === "no" || status === "maybe" ? status : "none");

// --- the invitation ---------------------------------------------------------------------------------

export type PlateModel = {
  /** "Tom, you're invited" */
  greeting: string;
  /** "Not Tom?": back to the page without anybody's name on it. Null when nobody is named. */
  notYou: string | null;
  title: string;
  /** "Dec 19–27 · Orlando, Florida" */
  when: string;
  seed: number;
  stars: ConstellationStar[];
  /** The ids of the stars that belong to this household. */
  ownStarIds: string[];
  place: SkyPlace;
  /** The evening the sky is drawn for, as an ISO instant. */
  night: string;
  /** "There'll be a full moon on Thu Dec 24." Null when there is nothing worth saying. */
  moonLine: string | null;
  /** How many are coming, and of how many. */
  coming: number;
  total: number;
};

// --- replying ---------------------------------------------------------------------------------------

export type ReplyModel = {
  /** True while the page takes replies: they are switched on and the plan is not over. */
  open: boolean;
  /** "Lydia asked for replies by Sat Nov 28." Null with no day, or once it has passed. */
  byLine: string | null;
  /** The same day by itself, for the line under the reply buttons: "Sat Nov 28". Null with no day, or once it has passed. */
  byDay: string | null;
  /**
   * True when a visitor without a link may reply by typing their name ("Which one are you?").
   * Never with names hidden on the page: the form would confirm a guess at the guest list.
   */
  byName: boolean;
  allowMaybe: boolean;
  /** The questions of her own that are asked with a reply (the built-in ones have their own screens). */
  questions: RsvpQuestion[];
  /** Which built-in questions she asks. */
  asks: { diet: boolean; arrival: boolean; ride: boolean };
};

// --- the sections -----------------------------------------------------------------------------------

export type DayKind = "arrive" | "food" | "gift" | "water" | "outdoors" | "music" | "work" | "day";

export type ScheduleRow = {
  id: string;
  date: LocalDate;
  /** "Sat" */
  weekday: string;
  /** "Dec 19" */
  day: string;
  title: string;
  /** When it starts, and when it ends, for something with a time. */
  at: { at: string; tz: string } | null;
  until: { at: string; tz: string } | null;
  /**
   * Where it is: the place she gave it, as this visitor may read it (a guest reads the whole
   * line; anyone else never a street), or the room. Null when she gave none.
   */
  where: string | null;
  /** The line she wrote about it, shown under the name. Null when she wrote none. */
  sub: string | null;
  kind: DayKind;
};

export type BringItem = {
  id: string;
  title: string;
  /** "taken": someone else has it. "yours": this household has it. "open": nobody yet. */
  state: "open" | "taken" | "yours";
  /** "Ruth’s bringing these", "Someone’s bringing this", "You’re bringing this", "Nobody yet". */
  line: string;
};

export type ArrivalLine = {
  id: string;
  who: string;
  at: { at: string; tz: string } | null;
  /** "AS 1054 from Seattle", "Driving from Atlanta". */
  how: string;
  /** "Rob is picking them up", "Needs a ride". Null when nothing is known. */
  ride: string | null;
  yours: boolean;
};

export type ContactPerson = { name: string; role: string | null; phone: string | null };

export type PageSection =
  | { type: "announcement"; key: string; text: string; postedAt: string }
  | { type: "details"; key: string; title: string; text: string | null; dressCode: string | null; hostLine: string | null }
  | { type: "schedule"; key: string; title: string; rows: ScheduleRow[] }
  | {
      type: "stay";
      key: string;
      title: string;
      name: string;
      /** One sentence about the place: where it is and the days. */
      sentence: string | null;
      /** "You’re in the Garden room." for a guest whose room is on record. */
      room: string | null;
      directionsUrl: string | null;
      picture: { place: SkyPlace; noon: string };
      /** A block of rooms guests book themselves: the code and the day to book by. Never a price. */
      block: { code: string | null; bookBy: string | null; url: string | null } | null;
    }
  | { type: "getting_there"; key: string; title: string; text: string | null; parking: string | null; directionsUrl: string | null }
  | { type: "who"; key: string; title: string; coming: number; total: number; people: { name: string; waiting: boolean }[]; sentence: string }
  | { type: "arrivals"; key: string; title: string; rows: ArrivalLine[] }
  | { type: "bring"; key: string; title: string; note: string | null; items: BringItem[]; packing: string[] }
  | { type: "weather"; key: string; title: string }
  | { type: "faq"; key: string; title: string; items: { question: string; answer: string }[] }
  | { type: "contact"; key: string; people: ContactPerson[] }
  | { type: "text"; key: string; title: string; text: string | null; links: { label: string; url: string }[] };

// --- a guest's own part -----------------------------------------------------------------------------

/** How a household gets there, or home: what is on record, in words. */
export type Travel = {
  /** True when it comes from a flight the organizer saved: it is shown, not typed again. */
  fromBooking: boolean;
  mode: PublicArrival["mode"];
  /** "UA 2041 from Portland", "Driving from Atlanta", "You live nearby". */
  line: string;
  at: { at: string; tz: string } | null;
  flight: string | null;
  from: string | null;
  rideNeed: PublicArrival["rideNeed"];
  /** "Rob is picking you up." */
  rideLine: string | null;
};

export type YoursModel = {
  /** How this household gets there. Null while nothing is on record. */
  there: Travel | null;
  /** And home again. */
  home: Travel | null;
  /** True when she asks what people cannot eat. */
  dietAsked: boolean;
  /** True when she asks how people are arriving. */
  arrivalAsked: boolean;
  /** True when she asks whether people need a ride. */
  rideAsked: boolean;
};

// --- the whole page ---------------------------------------------------------------------------------

export type SharePageModel = {
  slug: string;
  planId: string;
  title: string;
  template: PublicPlanData["plan"]["template"];
  words: TemplateWords;
  /** "everyone": only the address. "guest": a personal link, or the passcode. */
  viewer: "everyone" | "guest";
  /** The household whose link this is. Null for anyone with the address, and after the passcode. */
  household: Household | null;
  /** The organizer's first name, for a guest ("Text Lydia"). Null for anyone else. */
  host: string | null;
  plate: PlateModel;
  reply: ReplyModel;
  /**
   * "Right now in Orlando": the place, the words over the time, and whether the weather is
   * shown beside it. Null with no place, or with "The time there" switched off.
   */
  clock: { place: SkyPlace; label: string; weather: boolean; where: Pick<PlaceRef, "lat" | "lon" | "tz"> } | null;
  sections: PageSection[];
  yours: YoursModel | null;
  /** The zone the plan's days are counted in. */
  tz: string;
  /** The plan's first and last day, and today there. */
  startDate: LocalDate | null;
  endDate: LocalDate | null;
  today: LocalDate;
  /** True once the last day has passed. */
  over: boolean;
  /** Where the plan is, for the forecast. Null without coordinates. */
  forecastPlace: { lat: number; lon: number; tz: string; name: string } | null;
};

export type SharePageInput = {
  data: PublicPlanData;
  /** The household a personal link belongs to. */
  party?: PublicParty | null;
  /** The one person, when the link is theirs alone. */
  personId?: string | null;
  now: Date;
  /**
   * For someone with only the address: one entry per star, lit or not, with no id and no name
   * (they hold no list of people). Left out, every star is a faint point.
   */
  shape?: readonly { lit: boolean; mag: StarMagnitude }[];
};

/** The longest "Ruth and Walt" the invitation's greeting carries beside its corner link. */
const GREETING_NAMES_MAX = 16;

const SECTION_TITLES: Partial<Record<SiteSectionType, string>> = {
  details: "The details",
  getting_there: "Getting there",
  who: "Who’s coming",
  arrivals: "Who lands when",
  bring: "What to bring",
  weather: "What to pack",
  faq: "Good to know",
  costs: "Costs",
  links: "Links",
  gifts: "Gifts",
  photos: "Photos",
};

const DAY_WORDS: [DayKind, RegExp][] = [
  ["arrive", /\b(arriv\w*|land\w*|check.?in|welcome|flights?|depart\w*|leav\w*|check.?out|head home)\b/i],
  ["gift", /\b(christmas morning|presents?|gifts?|stockings?|birthday|anniversary)\b/i],
  ["food", /\b(dinner|lunch|brunch|breakfast|supper|pizza|bbq|barbecue|cookout|potluck|toast|drinks?|happy hour|reception|banquet|meal)\b/i],
  ["water", /\b(beach|lake|pool|swim\w*|boat\w*|kayak\w*|surf\w*|dock|river|snorkel\w*)\b/i],
  ["outdoors", /\b(hike|hiking|park|parks|trail|picnic|ski\w*|golf|walk|garden|zoo|tour)\b/i],
  ["music", /\b(party|dance|dancing|concert|show|music|game night|games?|movie)\b/i],
  ["work", /\b(session|keynote|workshop|meeting|kickoff|kick-off|stand.?up|review|planning|offsite|training|demo|panel|talk)\b/i],
];

function dayKind(title: string): DayKind {
  for (const [kind, pattern] of DAY_WORDS) if (pattern.test(title)) return kind;
  return "day";
}

const shortDay = (date: LocalDate) => formatDate(date, { weekday: true }).replace(",", "");

/** The most of her line a row carries: past this the row shows the first sentence, or the words up to here. */
const LINE_MAX = 160;

/**
 * The line she wrote about something on the plan, as a row shows it: all of it when it is
 * short, otherwise its first sentence, otherwise as many whole words as fit. Never nothing
 * when she wrote something: the form says the line "shows under the name" (finding F12).
 */
function lineOf(text: string | null | undefined): string | null {
  const clean = text?.replace(/\s+/g, " ").trim();
  if (!clean) return null;
  if (clean.length <= LINE_MAX) return clean;
  const end = clean.search(/[.!?](\s|$)/);
  if (end >= 0 && end + 1 <= LINE_MAX) return clean.slice(0, end + 1);
  return `${clean.slice(0, LINE_MAX).replace(/\s+\S*$/, "")}…`;
}

/** A place in one line, as much of it as this visitor holds: "Grandma June’s house, 412 N 21st Ave E". */
function placeLine(place: PlaceRef | null | undefined): string | null {
  if (!place) return null;
  const name = place.name.trim();
  // A street that came from the list sits in its own lines; one that was typed is already in the name.
  const street = (place.addressLines ?? []).map((line) => line.trim()).filter((line) => line && !name.toLowerCase().includes(line.toLowerCase()));
  const line = [name, ...street].filter(Boolean).join(", ");
  return line || null;
}

function scheduleRows(items: readonly PublicItem[]): ScheduleRow[] {
  return items
    .filter((item) => item.status !== "cancelled" && item.type !== "note")
    .map((item): ScheduleRow => {
      const tz = item.startTz;
      const timed = item.startsAt && !item.allDay ? { at: new Date(item.startsAt).toISOString(), tz } : null;
      const until = timed && item.endsAt ? { at: new Date(item.endsAt).toISOString(), tz: item.endTz ?? tz } : null;
      const [weekday, ...rest] = shortDay(item.localDate).split(" ");
      return {
        id: item.id,
        date: item.localDate,
        weekday,
        day: rest.join(" "),
        title: item.title,
        at: timed,
        until,
        where: placeLine(item.place) ?? (item.room?.trim() || null),
        sub: lineOf(item.description),
        kind: dayKind(item.title),
      };
    })
    .sort((a, b) => compareDates(a.date, b.date) || (a.at?.at ?? "").localeCompare(b.at?.at ?? ""));
}

/** The stay a page shows: a booked one first, then whichever has a name. */
function stayOf(bookings: readonly PublicBooking[]): (PublicBooking & { details: Extract<PublicBooking["details"], { kind: "lodging" }> }) | null {
  const stays = bookings.filter((booking): booking is PublicBooking & { details: Extract<PublicBooking["details"], { kind: "lodging" }> } => booking.details.kind === "lodging");
  const named = stays.filter((stay) => stay.details.propertyName || stay.details.place?.name);
  return named.find((stay) => stay.status === "booked" || stay.status === "done") ?? named[0] ?? null;
}

const hasStreet = (place: PlaceRef | null | undefined) => Boolean(place && ((place.addressLines && place.addressLines.length > 0) || (place.lat !== undefined && place.lon !== undefined)));

function directionsTo(place: PlaceRef | null | undefined): string | null {
  if (!place || !hasStreet(place)) return null;
  return mapsLinks(null, place, "driving", { platform: "other" })[0]?.url ?? null;
}

function arrivalFacts(arrival: PublicArrival, bookings: readonly PublicBooking[]): { at: { at: string; tz: string } | null; flight: string | null; from: string | null } {
  if (arrival.bookingId) {
    const booking = bookings.find((candidate) => candidate.id === arrival.bookingId);
    if (booking && booking.details.kind === "flight") {
      const segment = booking.details.segments[arrival.segmentIndex ?? 0] ?? booking.details.segments[0];
      if (segment) {
        const arriving = arrival.direction === "arrival";
        const at = arriving ? segment.arrivesAt : segment.departsAt;
        const tz = arriving ? segment.destinationTz : segment.originTz;
        const flight = [segment.airlineIata, segment.flightNumber].filter(Boolean).join(" ") || null;
        return { at: at && tz ? { at: new Date(at).toISOString(), tz } : null, flight, from: arrival.fromLabel ?? (arriving ? segment.originIata : segment.destinationIata) ?? null };
      }
    }
  }
  const instant = arrival.expectedAt ?? arrival.scheduledAt;
  return {
    at: instant && arrival.tz ? { at: new Date(instant).toISOString(), tz: arrival.tz } : null,
    flight: [arrival.carrier, arrival.number].filter(Boolean).join(" ") || null,
    from: arrival.fromLabel ?? null,
  };
}

function howWords(arrival: PublicArrival, facts: { flight: string | null; from: string | null }): string {
  const toward = arrival.direction === "arrival" ? "from" : "to";
  const end = facts.from ? ` ${toward} ${facts.from}` : "";
  switch (arrival.mode) {
    case "flight":
      return facts.flight ? `${facts.flight}${end}` : `Flying${end}`;
    case "drive":
      return `Driving${end}`;
    case "train":
      return `By train${end}`;
    case "bus":
      return `By bus${end}`;
    case "local":
      return "Lives nearby";
    default:
      return `By train or bus${end}`;
  }
}

/**
 * What is arranged for a household's ride, in a few words. `named(person)` says whether this
 * visitor may read that person's name (finding S5): otherwise it is "Someone".
 */
function rideWords(arrival: PublicArrival, data: Pick<PublicPlanData, "people" | "bookings">, who: "you" | "them", named: (person: PublicPerson) => boolean): string | null {
  const them = who === "you" ? "you" : "them";
  // A pickup the organizer planned in Rides is a booking of its own: it says who is driving,
  // whatever the arrival's own answer still reads (finding F43).
  const ride = arrival.rideBookingId ? data.bookings.find((booking) => booking.id === arrival.rideBookingId) : null;
  const planned = ride && ride.details.kind === "ride" ? ride.details : null;
  const driverId = arrival.driverPersonId ?? (planned?.rideType === "personal_pickup" || planned?.driverPersonId ? (planned.driverPersonId ?? null) : null);
  const driver = driverId ? data.people.find((person) => person.id === driverId) : null;
  const pickingUp = arrival.direction === "arrival" ? `picking ${them} up` : `taking ${them} to the airport`;
  const byDriver = driver ? `${named(driver) ? firstNameOf(driver.name) : "Someone"} is ${pickingUp}` : null;
  switch (arrival.rideNeed) {
    case "driver_assigned":
      return byDriver ?? `Someone is ${pickingUp}`;
    case "needs_ride":
      if (byDriver) return byDriver;
      if (planned && planned.rideType !== "personal_pickup" && (ride?.status === "booked" || ride?.status === "done")) return who === "you" ? "A car is booked for you" : "A car is booked";
      return arrival.rideBookingId ? "A ride is being arranged" : who === "you" ? "You asked for a ride" : "Needs a ride";
    case "rideshare":
      return who === "you" ? "A car is booked for you" : "A car is booked";
    case "rental_car":
      return who === "you" ? "You’re in the rental car" : "In the rental car";
    case "own_car":
    case "not_needed":
      return "No ride needed";
    default:
      return byDriver;
  }
}

const lowerThe = (name: string) => name.replace(/^The\b/, "the");

/** The main night of the plan: the first timed key moment in the evening, else its first night. */
function mainNight(items: readonly PublicItem[], startDate: LocalDate | null): LocalDate | null {
  const evenings = items.filter((item) => item.isKeyMoment && item.status !== "cancelled" && item.startsAt && utcToZoned(item.startsAt, item.startTz).hour >= 16);
  evenings.sort((a, b) => compareDates(a.localDate, b.localDate));
  return evenings[0]?.localDate ?? startDate;
}

function moonLineFor(night: Date, date: LocalDate | null, over: boolean): string | null {
  if (!date || over) return null;
  const name = moonName(moonPhase(night));
  const day = shortDay(date);
  if (name === "full moon") return `There’ll be a full moon on ${day}.`;
  if (name === "new moon") return `No moon on ${day}: a good night for stars.`;
  return `There’ll be a ${name} on ${day}.`;
}

/**
 * The words over the page's clock: "Right now in Orlando" for a town, "Right now at Grandma
 * Ruth’s house" for a house or a place she typed (its name alone, not the whole address line).
 */
function clockLabel(place: PlaceRef): string {
  if (place.kind === "city" || place.kind === "station") return `Right now in ${place.name}`;
  if (place.kind === "airport") return `Right now in ${place.locality ?? place.name}`;
  const name = place.name.split(",")[0].trim() || place.name;
  return `Right now at ${name}`;
}

/**
 * Everything the page shows this visitor. See the top of this file.
 */
export function sharePageModel(input: SharePageInput): SharePageModel {
  const { data, now } = input;
  const { plan, site } = data;
  const guest = data.viewer === "guest";
  const config = templateConfig(plan);
  const words = config.words;
  const family = plan.template === "family_event";
  const today = localDateOf(now, plan.tz);
  const over = Boolean((plan.endDate ?? plan.startDate) && compareDates(today, (plan.endDate ?? plan.startDate) as LocalDate) > 0);

  // --- who is looking
  const party = guest ? (input.party ?? null) : null;
  const ownPeople = party ? data.people.filter((person) => person.partyId === party.id && (!input.personId || person.id === input.personId)) : [];
  const ownFirsts = firstNames(ownPeople);
  const members: Member[] = ownPeople.map((person, index) => ({ id: person.id, name: person.name, first: ownFirsts[index], reply: replyOf(person.rsvpStatus), child: person.ageGroup !== "adult" }));
  const household: Household | null = party && members.length > 0 ? { partyId: party.id, name: party.name, members, who: members.length <= 3 ? listOf(members.map((member) => member.first)) : lowerThe(party.name) } : null;
  const organizer = data.people.find((person) => person.role === "organizer") ?? null;
  const host = organizer ? firstNameOf(organizer.name) : null;

  // --- the invitation
  const seed = seedFromId(plan.id);
  const namesShown = guest && (site.whoIsComing === "first_names" || site.whoIsComing === "names");
  let stars: ConstellationStar[];
  if (guest) {
    // "You" is the first of this link's people who has not answered: that star is ringed, it
    // is the one waiting. Once everyone has answered it is the first who is coming (lit), and
    // failing that the first of them. A star whose person said no or maybe is hollow, never
    // ringed: the ring means "not replied yet" (finding F43).
    const viewer = members.find((member) => member.reply === "none") ?? members.find((member) => member.reply === "yes") ?? members[0] ?? null;
    stars = planPeopleStars({ seed, people: data.people, viewerId: viewer?.id ?? null }).stars.map((star) => {
      const mine = members.find((member) => member.id === star.id);
      const settled = mine && star.state === "next" && mine.reply !== "none" ? { ...star, state: "hollow" as const } : star;
      const named = namesShown || Boolean(mine);
      return named ? settled : { id: settled.id, state: settled.state, mag: settled.mag };
    });
  } else {
    // Only the address: the same figure, with nobody's name and nobody's id.
    stars = (input.shape ?? []).map((slot, index) => ({ id: `s${index}`, state: slot.lit ? "lit" : "hollow", mag: slot.mag }));
  }
  /** May this visitor read this person's name: names are shown, or it is one of their own, or the host. */
  const mayName = (person: PublicPerson) => guest && (namesShown || person.role === "organizer" || members.some((member) => member.id === person.id));
  const destination = plan.destination;
  const skyAt: PlaceRef = destination ?? { kind: "city", name: "", tz: plan.tz };
  const nightDate = mainNight(data.items, plan.startDate);
  const place = skyPlace(skyAt, { date: nightDate ?? undefined, ...(family ? { gathering: true, house: 1.3, houseX: 0.42 } : {}) });
  const night = firstNightAt(place, nightDate, now);
  // A place with nothing safe to call it (a bare street address, for someone with only the page's address) is left out.
  const whenParts = [plan.startDate ? formatDateRange(plan.startDate, plan.endDate ?? plan.startDate) : null, destination?.name ? placeShortLabel(destination) : null].filter(Boolean);
  const total = data.counts.people;
  const coming = data.counts.yes;
  const plate: PlateModel = {
    // Names go in the greeting while they fit on its one line beside "Not Tom?"; a long name,
    // or a household of several, is greeted without them (their star still says "You").
    greeting: household ? (members.length <= 2 && household.who.length <= GREETING_NAMES_MAX ? `${household.who}, you’re invited` : members.length === 2 ? "You’re both invited" : members.length > 2 ? "You’re all invited" : "You’re invited") : plan.template === "work" ? "You’re on the list" : "You’re invited",
    notYou: household ? (members.length <= 2 && household.who.length <= GREETING_NAMES_MAX && members[0].first.length <= 10 ? `Not ${members[0].first}?` : "Not you?") : null,
    title: site.title || plan.title,
    when: whenParts.join(" · "),
    seed,
    stars,
    ownStarIds: members.map((member) => member.id),
    place,
    night: night.toISOString(),
    moonLine: moonLineFor(night, nightDate, over),
    coming,
    total,
  };

  // --- replying
  const rsvpOn = site.sections.some((section) => section.type === "rsvp" && section.enabled);
  const deadline = site.replyDeadline ?? plan.replyDeadline ?? null;
  const builtIn = (name: NonNullable<RsvpQuestion["builtIn"]>) => site.rsvpQuestions.some((question) => question.builtIn === name);
  const repliesOpen = site.repliesOpen && rsvpOn && !over;
  // A day to reply by is only said while this page takes replies: with Replies switched off there is nothing here to answer.
  const byDay = repliesOpen && deadline && compareDates(deadline, today) >= 0 ? formatDate(deadline, { weekday: true }) : null;
  const reply: ReplyModel = {
    open: repliesOpen,
    byLine: byDay ? `${host ?? "The host"} asked for replies by ${byDay}.` : null,
    byDay,
    byName: repliesOpen && site.whoIsComing !== "hidden" && total > 0,
    allowMaybe: site.allowMaybe,
    questions: site.rsvpQuestions.filter((question) => !question.builtIn),
    asks: { diet: builtIn("dietary"), arrival: builtIn("arrival"), ride: builtIn("needs_ride") },
  };

  // --- the sections, in her order
  const sections: PageSection[] = [];
  const shown = (section: SiteSection) => sectionIsVisibleTo(section, data.viewer);
  const titleOf = (section: SiteSection, fallback: string) => section.titleOverride || fallback;
  let notes = 0;
  const stay = stayOf(data.bookings);
  for (const section of site.sections) {
    if (!shown(section)) continue;
    const key = section.type === "notes" ? `notes-${notes++}` : section.type;
    switch (section.type) {
      case "announcement": {
        const text = site.announcement?.text?.trim();
        if (text && site.announcement) sections.push({ type: "announcement", key, text, postedAt: site.announcement.postedAt });
        break;
      }
      case "details": {
        const content = readSectionContent("details", section.content);
        const text = content?.text?.trim() || site.subtitle?.trim() || null;
        const dressCode = content?.dressCode?.trim() || null;
        const hostLine = site.hostLine?.trim() || null;
        if (text || dressCode || hostLine) sections.push({ type: "details", key, title: titleOf(section, SECTION_TITLES.details!), text, dressCode, hostLine });
        break;
      }
      case "schedule": {
        const rows = scheduleRows(data.items);
        if (rows.length > 0) sections.push({ type: "schedule", key, title: titleOf(section, plan.template === "work" ? words.timeline : "The plan"), rows });
        break;
      }
      case "stay": {
        if (!stay) break;
        const details = stay.details;
        const name = details.propertyName || details.place?.name || stay.title;
        const town = details.place?.locality && details.place.locality !== name ? details.place.locality : null;
        const days = details.checkInDate && details.checkOutDate ? `${formatDateRange(details.checkInDate, details.checkOutDate)}` : null;
        const sentence = [town ? `In ${town}` : null, days ? (town ? `, ${days}` : days) : null].filter(Boolean).join("") || null;
        const mine = members.map((member) => data.people.find((person) => person.id === member.id)?.room).filter((room): room is string => Boolean(room));
        const room = mine.length > 0 && new Set(mine).size === 1 ? `You’re in the ${mine[0].replace(/^the\s+/i, "")}.` : null;
        // The picture is the place by day, drawn for the plan's town: the stay's own coordinates are
        // never worked into a page, not even into a picture.
        const picturePlace = skyPlace(skyAt, { date: plan.startDate ?? undefined, ...(details.lodgingType !== "hotel" && details.lodgingType !== "room_block" ? { house: 1.7, houseX: 0.4 } : {}) });
        const block = details.roomBlock && (details.roomBlock.code || details.roomBlock.bookBy || details.roomBlock.bookingUrl) ? { code: details.roomBlock.code ?? null, bookBy: details.roomBlock.bookBy ?? null, url: details.roomBlock.bookingUrl ?? null } : null;
        sections.push({
          type: "stay",
          key,
          title: titleOf(section, plan.template === "work" ? "Where to stay" : "Where we’re staying"),
          name,
          sentence: sentence ? `${sentence}.` : null,
          room,
          directionsUrl: guest ? directionsTo(details.place) : null,
          picture: { place: picturePlace, noon: placePictureAt(picturePlace, plan.startDate, now).toISOString() },
          block,
        });
        break;
      }
      case "getting_there": {
        const content = readSectionContent("getting_there", section.content);
        const text = content?.text?.trim() || null;
        const parking = content?.parking?.trim() || null;
        if (text || parking) sections.push({ type: "getting_there", key, title: titleOf(section, SECTION_TITLES.getting_there!), text, parking, directionsUrl: guest && stay ? directionsTo(stay.details.place) : null });
        break;
      }
      case "who": {
        if (site.whoIsComing === "hidden" || total === 0) break;
        const title = titleOf(section, SECTION_TITLES.who!);
        const comingWord = `${coming} of ${total} ${coming === 1 ? "is" : "are"} coming.`;
        if (!namesShown || data.people.length === 0) {
          sections.push({ type: "who", key, title, coming, total, people: [], sentence: comingWord });
          break;
        }
        const full = site.whoIsComing === "names";
        // The organizer first, then everyone in the order of the stars.
        const order = planPeopleStars({ seed, people: data.people }).slots.map((id) => data.people.find((person) => person.id === id)).filter((person): person is PublicPerson => Boolean(person));
        const shownNames = full ? order.map((person) => person.name) : firstNames(order);
        const yes = order.map((person, index) => ({ person, name: shownNames[index] })).filter((entry) => entry.person.rsvpStatus === "yes");
        const no = order.map((person, index) => ({ person, name: shownNames[index] })).filter((entry) => entry.person.rsvpStatus === "no");
        const waiting = order.map((person, index) => ({ person, name: shownNames[index] })).filter((entry) => entry.person.rsvpStatus !== "yes" && entry.person.rsvpStatus !== "no");
        const parts: string[] = [];
        if (yes.length > 0) parts.push(`${listOf(yes.map((entry) => entry.name))} ${yes.length === 1 ? "is" : "are"} coming.`);
        if (waiting.length > 0) parts.push(`Still waiting on ${listOf(waiting.map((entry) => entry.name))}.`);
        if (no.length > 0) parts.push(`${listOf(no.map((entry) => entry.name))} can’t make it.`);
        sections.push({ type: "who", key, title, coming, total, people: [...yes, ...waiting].map((entry) => ({ name: entry.name, waiting: entry.person.rsvpStatus !== "yes" })), sentence: parts.join(" ") || comingWord });
        break;
      }
      case "arrivals": {
        const rows = data.arrivals
          .filter((arrival) => arrival.direction === "arrival" && arrival.status !== "cancelled" && arrival.mode !== "local")
          .map((arrival): ArrivalLine => {
            const facts = arrivalFacts(arrival, data.bookings);
            const of = data.parties.find((candidate) => candidate.id === arrival.partyId);
            const people = data.people.filter((person) => person.partyId === arrival.partyId);
            const yours = Boolean(party && arrival.partyId === party.id);
            // With names hidden, a household's page names its own people and the host, nobody
            // else: another household is "A household from Seattle" (finding S5).
            const hosts = people.some((person) => person.role === "organizer");
            const who = namesShown || yours || hosts ? (people.length > 0 && people.length <= 3 ? listOf(firstNames(people)) : (of?.name ?? "Guests")) : facts.from ? `A household from ${facts.from}` : "Another household";
            return { id: arrival.id, who, at: facts.at, how: howWords(arrival, facts), ride: rideWords(arrival, data, yours ? "you" : "them", mayName), yours };
          })
          .sort((a, b) => (a.at?.at ?? "9").localeCompare(b.at?.at ?? "9"));
        if (rows.length > 0) sections.push({ type: "arrivals", key, title: titleOf(section, SECTION_TITLES.arrivals!), rows });
        break;
      }
      case "bring": {
        const note = typeof section.content.note === "string" && section.content.note.trim() ? section.content.note.trim() : null;
        const mineIds = new Set(members.map((member) => member.id));
        const items = data.tasks
          .filter((task) => task.kind === "bring" && !task.done)
          .map((task): BringItem => {
            const title = task.quantity && task.quantity > 1 ? `${task.title} (${task.quantity})` : task.title;
            const many = /s$/i.test(task.title.trim()) || (task.quantity ?? 1) > 1;
            // Their own first: a household that has since said no still sees what it took, with "Not me" to hand it back.
            if (task.claimedByPersonId && mineIds.has(task.claimedByPersonId)) return { id: task.id, title, state: "yours", line: `You’re bringing ${many ? "these" : "this"}` };
            // Not taken, or taken by someone who has since said they can't make it: open again.
            if (!task.claimed) return { id: task.id, title, state: "open", line: "Nobody yet" };
            const by = task.claimedByPersonId ? data.people.find((person) => person.id === task.claimedByPersonId) : null;
            // Who is bringing a thing is a guest's name: said only where names are shown, or when it is the host (finding S5).
            const name = by ? (mayName(by) ? firstNameOf(by.name) : null) : task.claimedByName && namesShown ? firstNameOf(task.claimedByName) : null;
            return { id: task.id, title, state: "taken", line: name && guest ? `${name}’s bringing ${many ? "these" : "this"}` : `Someone’s bringing ${many ? "these" : "this"}` };
          });
        const packing = data.tasks.filter((task) => task.kind === "packing" && !task.done).map((task) => task.title);
        if (items.length > 0 || packing.length > 0 || note) sections.push({ type: "bring", key, title: titleOf(section, SECTION_TITLES.bring!), note, items, packing });
        break;
      }
      case "weather":
        if (destination?.lat !== undefined && destination.lon !== undefined && plan.startDate && !over) sections.push({ type: "weather", key, title: titleOf(section, SECTION_TITLES.weather!) });
        break;
      case "faq": {
        const items = (readSectionContent("faq", section.content)?.items ?? []).filter((item) => item.question.trim() && item.answer.trim());
        if (items.length > 0) sections.push({ type: "faq", key, title: titleOf(section, SECTION_TITLES.faq!), items });
        break;
      }
      case "contact": {
        const people = (readSectionContent("contact", section.content)?.people ?? []).filter((person) => person.name.trim()).map((person) => ({ name: person.name.trim(), role: person.role?.trim() || null, phone: guest ? person.phone?.trim() || null : null }));
        if (people.length > 0) sections.push({ type: "contact", key, people });
        break;
      }
      case "costs": {
        const text = readSectionContent("costs", section.content)?.text?.trim() || null;
        if (text) sections.push({ type: "text", key, title: titleOf(section, config.key === "work_event" ? "What’s covered" : SECTION_TITLES.costs!), text, links: [] });
        break;
      }
      case "links": {
        const links = readSectionContent("links", section.content)?.items ?? [];
        if (links.length > 0) sections.push({ type: "text", key, title: titleOf(section, SECTION_TITLES.links!), text: null, links });
        break;
      }
      case "gifts": {
        const content = readSectionContent("gifts", section.content);
        const text = content?.text?.trim() || null;
        const links = content?.items ?? [];
        if (text || links.length > 0) sections.push({ type: "text", key, title: titleOf(section, SECTION_TITLES.gifts!), text, links });
        break;
      }
      case "photos": {
        const content = readSectionContent("photos", section.content);
        if (content?.albumUrl) sections.push({ type: "text", key, title: titleOf(section, SECTION_TITLES.photos!), text: content.text?.trim() || null, links: [{ label: "Open the album", url: content.albumUrl }] });
        break;
      }
      case "notes": {
        const content = readSectionContent("notes", section.content);
        const text = content?.text?.trim() || null;
        if (text) sections.push({ type: "text", key, title: titleOf(section, content?.title?.trim() || "A note"), text, links: [] });
        break;
      }
      // The cover is the invitation, the reply is on it, the time is the clock under it, and
      // the map and the travel notes are not built: none of them is a card of its own.
      default:
        break;
    }
  }

  // One way to the door is enough: when the stay has its directions, "Getting there" keeps its words.
  if (sections.some((section) => section.type === "stay" && section.directionsUrl)) {
    for (const section of sections) if (section.type === "getting_there") section.directionsUrl = null;
  }

  // --- a guest's own part
  let yours: YoursModel | null = null;
  if (household && party) {
    const own = (direction: "arrival" | "departure") => data.arrivals.find((arrival) => arrival.partyId === party.id && arrival.direction === direction && arrival.status !== "cancelled") ?? null;
    const travel = (arrival: PublicArrival | null): Travel | null => {
      if (!arrival) return null;
      const facts = arrivalFacts(arrival, data.bookings);
      return {
        fromBooking: Boolean(arrival.bookingId),
        mode: arrival.mode,
        line: howWords(arrival, facts).replace(/^Lives nearby$/, "You live nearby"),
        at: facts.at,
        flight: facts.flight,
        from: facts.from,
        rideNeed: arrival.rideNeed,
        rideLine: rideWords(arrival, data, "you", mayName),
      };
    };
    yours = { there: travel(own("arrival")), home: travel(own("departure")), dietAsked: reply.asks.diet, arrivalAsked: reply.asks.arrival, rideAsked: reply.asks.ride };
  }

  const timeOn = site.sections.some((section) => section.type === "local_time" && shown(section));
  const weatherOn = site.sections.some((section) => section.type === "weather" && shown(section));
  const hasPoint = destination?.lat !== undefined && destination.lon !== undefined;
  return {
    slug: site.slug,
    planId: plan.id,
    title: plate.title,
    template: plan.template,
    words,
    viewer: data.viewer,
    household,
    host,
    plate,
    reply,
    // The clock follows its own switch, "The time there", and nothing else (finding F40). The
    // weather beside the time is the forecast's: it shows only while "What to pack" is on too.
    clock: destination?.name && timeOn && !over ? { place: skyPlace(destination), label: clockLabel(destination), weather: weatherOn, where: { lat: destination.lat, lon: destination.lon, tz: destination.tz } } : null,
    sections,
    yours,
    tz: plan.tz,
    startDate: plan.startDate,
    endDate: plan.endDate,
    today,
    over,
    forecastPlace: destination?.name && hasPoint ? { lat: destination.lat as number, lon: destination.lon as number, tz: destination.tz, name: destination.name } : null,
  };
}

// --- the tool's own words about a section -----------------------------------------------------------

/** What each part of the page is called in the Share page tool, and what it is filled from. */
export function sectionLabel(type: SiteSectionType, words: TemplateWords, template: PublicPlanData["plan"]["template"]): { name: string; from: string } | null {
  switch (type) {
    case "details":
      return { name: "Your welcome", from: "The words you write below" };
    case "schedule":
      return { name: template === "work" ? words.timeline : "The plan", from: "The days and what’s on" };
    case "rsvp":
      return { name: "Replies", from: "“I’m coming” or “Can’t make it”" };
    case "stay":
      return { name: template === "work" ? "Where to stay" : "Where we’re staying", from: "From Stay, never the door code" };
    case "getting_there":
      return { name: "Getting there", from: "Your directions, where to park" };
    case "who":
      return { name: "Who’s coming", from: "Names and who has replied" };
    case "arrivals":
      return { name: "Who lands when", from: "Flights and who meets whom" };
    case "bring":
      return { name: "What to bring", from: "A list people take things from" };
    case "weather":
      return { name: "What to pack", from: "The forecast, in words" };
    case "local_time":
      return { name: "The time there", from: "A clock for the place" };
    case "faq":
      return { name: "Good to know", from: "Your questions and answers" };
    case "contact":
      return { name: "Who to ask", from: "Your name and number" };
    case "costs":
      return { name: template === "work" ? "What’s covered" : "Costs", from: "Your own words" };
    case "links":
      return { name: "Links", from: "Your own links" };
    case "gifts":
      return { name: "Gifts", from: "Your own words" };
    case "photos":
      return { name: "Photos", from: "A link to your album" };
    default:
      return null;
  }
}
