import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import { schema } from "@/db";
import { createTestDb, type TestDb } from "@/db/testing";
import { findPlanData } from "@/features/plans/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import { planViewFrom } from "@/features/plans/view";
import { toPublicParty, toPublicPlanData } from "@/lib/guest/public-data";
import type { PlanData } from "@/lib/plan-data";
import { anonymousShape, previewSharePage } from "./load";
import { replyNote, sharePageModel, type PageSection, type SharePageModel } from "./model";

// The page's model, worked out from the example plan every account starts with: nine people in
// three households, seven coming, the page up.

const NOW = new Date("2026-11-26T21:30:00Z");
const home = { kind: "home" as const, name: "Minneapolis", tz: "America/Chicago" };

let t: TestDb;
let rows: PlanData;
let ownerId: string;

const types = (page: SharePageModel) => page.sections.map((section) => section.type);
const section = <T extends PageSection["type"]>(page: SharePageModel, type: T) => page.sections.find((candidate) => candidate.type === type) as Extract<PageSection, { type: T }> | undefined;
const party = (name: string) => toPublicParty(rows.parties.find((candidate) => candidate.name === name)!);

function guestPage(household: string, change?: (data: PlanData) => PlanData) {
  const data = change ? change(structuredClone(rows)) : rows;
  return sharePageModel({ data: toPublicPlanData(data, "guest"), party: party(household), now: NOW });
}
function anyonesPage(change?: (data: PlanData) => PlanData) {
  const data = change ? change(structuredClone(rows)) : rows;
  return sharePageModel({ data: toPublicPlanData(data, "everyone"), now: NOW, shape: anonymousShape(data) });
}

beforeAll(async () => {
  t = await createTestDb();
  const [user] = await t.db.insert(schema.users).values({ email: "lydia@example.com", name: "Lydia Hartley", passwordHash: "x", home }).returning();
  await t.db.insert(schema.clocks).values({ userId: user.id, place: home, isHome: true });
  ownerId = user.id;
  const seeded = await seedExamplePlan({ id: user.id, home }, { now: NOW });
  rows = (await findPlanData({ id: user.id }, seeded.planId!))!;
});
afterAll(() => t.close());

describe("a guest’s page", () => {
  it("greets the household, rings one of their stars and names everyone else’s", () => {
    const page = guestPage("Dana and Chris");
    expect(page.viewer).toBe("guest");
    expect(page.household).toMatchObject({ who: "Chris and Dana", members: [{ first: "Chris", reply: "none" }, { first: "Dana", reply: "none" }] });
    expect(page.plate).toMatchObject({ greeting: "Chris and Dana, you’re invited", notYou: "Not Chris?", title: "Hartley Family Christmas", when: "Dec 19–27 · Orlando, Florida", coming: 7, total: 9 });
    expect(page.plate.stars).toHaveLength(9);
    // The organizer is the first and brightest star; one of this household's is "you".
    expect(page.plate.stars[0]).toMatchObject({ name: "Lydia", state: "lit", mag: 1 });
    expect(page.plate.stars.filter((star) => star.you)).toHaveLength(1);
    expect(page.plate.stars.find((star) => star.you)).toMatchObject({ state: "next" });
    expect(page.plate.stars.filter((star) => star.state === "lit")).toHaveLength(7);
    expect(page.plate.ownStarIds).toHaveLength(2);
    expect(page.host).toBe("Lydia");
  });

  it("shows the parts she switched on, in her order", () => {
    const page = guestPage("The Seattle Hartleys");
    expect(types(page)).toEqual(["announcement", "details", "schedule", "stay", "getting_there", "who", "bring", "weather", "faq", "contact"]);
    expect(section(page, "schedule")).toMatchObject({ title: "The plan" });
    expect(section(page, "schedule")!.rows.map((row) => [row.weekday, row.day, row.title])).toEqual([
      ["Sat", "Dec 19", "Everyone arrives, pizza night"],
      ["Tue", "Dec 22", "A day at the parks"],
      ["Thu", "Dec 24", "Christmas Eve dinner"],
      ["Fri", "Dec 25", "Christmas morning brunch"],
      ["Sat", "Dec 26", "Beach day"],
    ]);
    // A timed day carries its time, and every day the line she wrote about it.
    expect(section(page, "schedule")!.rows[2]).toMatchObject({ at: { tz: "America/New_York" }, sub: expect.stringContaining("long table"), kind: "food" });
    expect(section(page, "schedule")!.rows[4]).toMatchObject({ at: null, kind: "water" });
    expect(page.reply).toMatchObject({ open: true, asks: { diet: true, arrival: true, ride: true }, questions: [] });
  });

  it("says where they are staying, with their own room and directions", () => {
    const stay = section(guestPage("The Seattle Hartleys"), "stay")!;
    expect(stay).toMatchObject({ title: "Where we’re staying", name: "Lakeside house", room: "You’re in the Garden room (ground floor)." });
    expect(stay.sentence).toBe("In Windermere, Dec 19–27.");
    expect(stay.directionsUrl).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\//);
    // The picture is of the town, not of the house: its coordinates are in no part of the page.
    expect(JSON.stringify(stay.picture)).not.toMatch(/28\.49|81\.53/);
  });

  it("lists who is coming by first name, and who the page is still waiting on", () => {
    const who = section(guestPage("The Seattle Hartleys"), "who")!;
    expect(who).toMatchObject({ coming: 7, total: 9 });
    expect(who.sentence).toMatch(/^Lydia, .* are coming\. Still waiting on (Dana and Chris|Chris and Dana)\.$/);
    expect(who.people.filter((person) => person.waiting).map((person) => person.name).sort()).toEqual(["Chris", "Dana"]);
  });

  it("says who is bringing what, and what this household has taken", () => {
    const ruth = rows.people.find((person) => person.name === "Ruth Hartley")!;
    const bring = section(guestPage("The Seattle Hartleys"), "bring")!;
    const games = bring.items.find((item) => item.title === "Board games")!;
    expect(rows.tasks.find((task) => task.title === "Board games")!.claimedByPersonId).toBe(ruth.id);
    expect(games).toMatchObject({ state: "yours", line: "You’re bringing these" });
    expect(bring.items.find((item) => item.title === "Beach towels (9)")).toMatchObject({ state: "open", line: "Nobody yet" });
    // Another household sees the same thing as taken, by name.
    expect(section(guestPage("Dana and Chris"), "bring")!.items.find((item) => item.title === "Board games")).toMatchObject({ state: "taken", line: "Ruth’s bringing these" });
    expect(bring.packing).toEqual(["Swimsuits and sunscreen", "Phone chargers and the long HDMI cable"]);
  });

  it("opens a thing again once whoever was bringing it has said they can’t make it (F4)", () => {
    const ruthSaysNo = (data: PlanData) => ({ ...data, people: data.people.map((person) => (person.name === "Ruth Hartley" ? { ...person, rsvpStatus: "no" as const } : person)) });
    // Another household can take it now, and nobody is named beside it.
    const theirs = section(guestPage("Dana and Chris", ruthSaysNo), "bring")!.items.find((item) => item.title === "Board games")!;
    expect(theirs).toMatchObject({ state: "open", line: "Nobody yet" });
    // Her own household still sees it as theirs, with the way to hand it back.
    expect(section(guestPage("The Seattle Hartleys", ruthSaysNo), "bring")!.items.find((item) => item.title === "Board games")).toMatchObject({ state: "yours" });
    // What Walt is bringing is untouched.
    expect(section(guestPage("Dana and Chris", ruthSaysNo), "bring")!.items.find((item) => item.title === "Christmas cookies (3)")).toMatchObject({ state: "taken", line: "Walt’s bringing these" });
  });

  it("knows the flight the organizer saved for them, both ways", () => {
    const yours = guestPage("The Seattle Hartleys").yours!;
    expect(yours.there).toMatchObject({ fromBooking: true, mode: "flight", line: "AS 1054 from Seattle", rideNeed: "needs_ride" });
    expect(yours.there!.at).toMatchObject({ tz: "America/New_York" });
    expect(yours.home).toMatchObject({ fromBooking: true, line: "AS 1055 to Seattle" });
    expect(yours).toMatchObject({ dietAsked: true, arrivalAsked: true, rideAsked: true });
  });

  it("shows the host’s phone for a “Text” button, and never a guest’s", () => {
    const contact = section(guestPage("The Seattle Hartleys"), "contact")!;
    expect(contact.people).toEqual([
      { name: "Lydia", role: "Host", phone: "612-555-0142" },
      { name: "Rob", role: "Airport runs", phone: "612-555-0167" },
    ]);
    expect(JSON.stringify(guestPage("The Seattle Hartleys"))).not.toContain("206-555-0113");
  });

  it("holds nothing private, whatever is switched on", () => {
    const everythingOn = (data: PlanData) => ({ ...data, site: { ...data.site!, sections: data.site!.sections.map((part) => ({ ...part, enabled: true })) } });
    const text = JSON.stringify(guestPage("The Seattle Hartleys", everythingOn));
    for (const secret of ["HA-4417K29", "KXLPQD", "384000", "heron-dock-22", "4417, then the star key", "dana.hartley@example.com", "206-555-0113", "Offered to do the evening airport run", "Dana said yes in the family chat", "EpiPen"]) expect(text).not.toContain(secret);
    // And no guest's token, nor the passcode's hash.
    for (const household of rows.parties) expect(text).not.toContain(household.guestToken);
  });

  it("leaves names off the stars and the list when she shows only a count", () => {
    const page = guestPage("The Seattle Hartleys", (data) => ({ ...data, site: { ...data.site!, whoIsComing: "count" } }));
    // Their own two stars keep their names; nobody else's does.
    expect(page.plate.stars.filter((star) => star.name).map((star) => star.id).sort()).toEqual([...page.plate.ownStarIds].sort());
    expect(section(page, "who")).toMatchObject({ people: [], sentence: "7 of 9 are coming." });
    const hidden = guestPage("The Seattle Hartleys", (data) => ({ ...data, site: { ...data.site!, whoIsComing: "hidden" } }));
    expect(section(hidden, "who")).toBeUndefined();
  });

  it("closes replies when the replies part is off, and when the plan is over", () => {
    const off = guestPage("Dana and Chris", (data) => ({ ...data, site: { ...data.site!, sections: data.site!.sections.map((part) => (part.type === "rsvp" ? { ...part, enabled: false } : part)) } }));
    expect(off.reply.open).toBe(false);
    // Nothing to answer here, so no day to answer by either.
    expect(off.reply.byLine).toBeNull();
    const later = sharePageModel({ data: toPublicPlanData(rows, "guest"), party: party("Dana and Chris"), now: new Date("2027-01-05T12:00:00Z") });
    expect(later).toMatchObject({ over: true, reply: { open: false }, clock: null });
    expect(later.plate.moonLine).toBeNull();
    expect(section(later, "weather")).toBeUndefined();
  });
});

describe("what a row of the plan says (F12)", () => {
  const withParty = (data: PlanData): PlanData => {
    const base = data.items.find((item) => item.title === "Christmas Eve dinner")!;
    const party = {
      ...base,
      id: "item-party-01",
      title: "Grandma June’s 80th birthday party",
      startsAt: new Date("2026-12-20T19:00:00Z"),
      endsAt: new Date("2026-12-20T22:00:00Z"),
      localDate: "2026-12-20",
      allDay: false,
      visibility: "public" as const,
      place: { kind: "venue" as const, name: "Grandma June’s house, 412 N 21st Ave E, Duluth", tz: "America/New_York" },
      description: "Cake at 3. Bring a photo of you and June for the board.",
    };
    return { ...data, items: [...data.items, party] };
  };
  const partyRow = (page: SharePageModel) => section(page, "schedule")!.rows.find((row) => row.id === "item-party-01")!;

  it("gives a guest the place, the end time and her line", () => {
    const row = partyRow(guestPage("Dana and Chris", withParty));
    expect(row).toMatchObject({
      at: { at: "2026-12-20T19:00:00.000Z", tz: "America/New_York" },
      until: { at: "2026-12-20T22:00:00.000Z" },
      where: "Grandma June’s house, 412 N 21st Ave E, Duluth",
      sub: "Cake at 3. Bring a photo of you and June for the board.",
    });
  });

  it("gives anyone with only the address the place by name and town, never its street (S2)", () => {
    const page = anyonesPage(withParty);
    expect(partyRow(page)).toMatchObject({ where: "Grandma June’s house, Duluth", sub: expect.stringContaining("Cake at 3") });
    expect(JSON.stringify(page)).not.toContain("412");
    expect(JSON.stringify(page)).not.toContain("21st");
  });

  it("keeps a long line to its first sentence, and never drops it", () => {
    const long = (data: PlanData): PlanData => {
      const made = withParty(data);
      return { ...made, items: made.items.map((item) => (item.id === "item-party-01" ? { ...item, description: `Cake at 3. ${"Then a very long afternoon of stories. ".repeat(8)}` } : item)) };
    };
    expect(partyRow(guestPage("Dana and Chris", long)).sub).toBe("Cake at 3.");
  });
});

describe("names hidden on the page (S5)", () => {
  const hiddenWithArrivals = (data: PlanData): PlanData => {
    const has = data.site!.sections.some((part) => part.type === "arrivals");
    const sections = has ? data.site!.sections.map((part) => (part.type === "arrivals" ? { ...part, enabled: true } : part)) : [...data.site!.sections, { type: "arrivals" as const, enabled: true, visibility: "guests" as const, content: {} }];
    return { ...data, site: { ...data.site!, whoIsComing: "hidden", sections } };
  };

  it("names this household’s own people and the host, and nobody else, anywhere on the page", () => {
    const page = guestPage("Dana and Chris", hiddenWithArrivals);
    expect(section(page, "who")).toBeUndefined();
    const bring = section(page, "bring")!;
    expect(bring.items.find((item) => item.title === "Board games")).toMatchObject({ state: "taken", line: "Someone’s bringing these" });
    const arrivals = section(page, "arrivals")!;
    expect(arrivals.rows.length).toBeGreaterThan(0);
    expect(arrivals.rows.map((row) => row.who)).toContain("A household from Seattle");
    // Everything this page works out from the guest list. (What the host typed herself, "Hosted by
    // Lydia and Rob" and "Who to ask", is hers to say.)
    const text = JSON.stringify({ ...page, sections: page.sections.filter((part) => part.type !== "contact" && part.type !== "details") });
    for (const other of ["Ruth", "Walt", "Rob", "Theo", "June", "Wes"]) expect(text, other).not.toContain(other);
    // Their own names and the host's are still there.
    expect(page.plate.stars.filter((star) => star.name).map((star) => star.name).sort()).toEqual(["Chris", "Dana"]);
    expect(page.host).toBe("Lydia");
  });

  it("offers no name form to a visitor without a link: it would confirm a guess", () => {
    expect(guestPage("Dana and Chris", hiddenWithArrivals).reply.byName).toBe(false);
    expect(anyonesPage((data) => ({ ...data, site: { ...data.site!, whoIsComing: "hidden" } })).reply.byName).toBe(false);
    expect(anyonesPage().reply.byName).toBe(true);
  });

  it("still names everyone where names are shown", () => {
    const page = guestPage("Dana and Chris", (data) => ({ ...hiddenWithArrivals(data), site: { ...hiddenWithArrivals(data).site!, whoIsComing: "first_names" } }));
    expect(section(page, "arrivals")!.rows.map((row) => row.who)).toContain("Ruth and Walt");
    expect(section(page, "bring")!.items.find((item) => item.title === "Board games")!.line).toBe("Ruth’s bringing these");
  });
});

describe("a guest who has answered (F42, F43)", () => {
  const replies = (answers: Record<string, "yes" | "no" | "maybe">) => (data: PlanData): PlanData => ({ ...data, people: data.people.map((person) => (answers[person.name] ? { ...person, rsvpStatus: answers[person.name] } : person)) });

  it("rings the star of whoever has not answered, and only theirs", () => {
    const page = guestPage("Dana and Chris", replies({ "Chris Okafor": "yes" }));
    const you = page.plate.stars.filter((star) => star.you);
    expect(you).toHaveLength(1);
    expect(you[0]).toMatchObject({ name: "Dana", state: "next" });
  });

  it("never rings the star of someone who said no or maybe: the ring means “not replied yet”", () => {
    const mixed = guestPage("Dana and Chris", replies({ "Chris Okafor": "yes", "Dana Hartley": "no" }));
    // "You" stays on the one who is coming; the other's star is plain hollow.
    expect(mixed.plate.stars.find((star) => star.you)).toMatchObject({ name: "Chris", state: "lit" });
    expect(mixed.plate.stars.find((star) => star.name === "Dana")).toMatchObject({ state: "hollow" });
    expect(mixed.plate.stars.some((star) => star.state === "next")).toBe(false);
    for (const answer of ["no", "maybe"] as const) {
      const page = guestPage("Dana and Chris", replies({ "Chris Okafor": answer, "Dana Hartley": answer }));
      expect(page.plate.stars.some((star) => star.state === "next"), answer).toBe(false);
      expect(page.plate.stars.filter((star) => star.you)).toHaveLength(1);
    }
  });

  it("says the day to reply by before they answer, beside the buttons", () => {
    const withDay = (data: PlanData): PlanData => ({ ...data, site: { ...data.site!, replyDeadline: "2026-12-10" } });
    const page = guestPage("Dana and Chris", withDay);
    expect(page.reply.byDay).toBe("Thu Dec 10");
    expect(replyNote({ members: page.household!.members, coming: 7, total: 9, open: true, identified: true, byDay: page.reply.byDay })).toEqual(["7 of 9 are coming so far.", "Say yes by Thu Dec 10 and your star comes on."]);
    expect(replyNote({ members: [], coming: 7, total: 9, open: true, identified: false, byDay: "Thu Dec 10" })[1]).toBe("Tell us who you are to reply by Thu Dec 10.");
    expect(replyNote({ members: [], coming: 7, total: 9, open: true, identified: false, byName: false })[1]).toBe("Open your own link to reply.");
    // Once the day has passed it is not said.
    expect(guestPage("Dana and Chris", (data) => ({ ...data, site: { ...data.site!, replyDeadline: "2026-11-20" } })).reply.byDay).toBeNull();
  });

  it("shows the pickup the organizer planned, not “a ride is being arranged”", () => {
    const planned = (data: PlanData): PlanData => {
      const lydia = data.people.find((person) => person.role === "organizer")!;
      const seattle = data.parties.find((candidate) => candidate.name === "The Seattle Hartleys")!;
      const arrival = data.arrivals.find((row) => row.partyId === seattle.id && row.direction === "arrival")!;
      const base = data.bookings[0];
      const ride = { ...base, id: "ride-pickup-01", kind: "ride" as const, status: "planned" as const, title: "Airport pickup", personIds: [], details: { kind: "ride" as const, rideType: "personal_pickup" as const, driverPersonId: lydia.id, passengerIds: [], arrivalIds: [arrival.id] } };
      return { ...data, bookings: [...data.bookings, ride], arrivals: data.arrivals.map((row) => (row.id === arrival.id ? { ...row, rideNeed: "needs_ride" as const, driverPersonId: null, rideBookingId: ride.id } : row)) };
    };
    expect(guestPage("The Seattle Hartleys", planned).yours!.there!.rideLine).toBe("Lydia is picking you up");
  });
});

describe("the clock (F40)", () => {
  const switches = (on: Record<string, boolean>) => (data: PlanData): PlanData => {
    let sections = data.site!.sections.map((part) => (part.type in on ? { ...part, enabled: on[part.type] } : part));
    for (const type of Object.keys(on)) if (!sections.some((part) => part.type === type)) sections = [...sections, { type: type as "local_time", enabled: on[type], visibility: "everyone" as const, content: {} }];
    return { ...data, site: { ...data.site!, sections } };
  };

  it("is headed by the town, or by a house’s own name, never by a whole address line", () => {
    const on = switches({ local_time: true });
    expect(guestPage("Dana and Chris", on).clock).toMatchObject({ label: "Right now in Orlando" });
    const typed = (data: PlanData): PlanData => ({ ...on(data), plan: { ...data.plan, destination: { kind: "venue", name: "Grandma Ruth’s house, 12 Elm Street, Springfield", tz: "America/Chicago" } } });
    expect(guestPage("Dana and Chris", typed).clock).toMatchObject({ label: "Right now at Grandma Ruth’s house" });
    expect(anyonesPage(typed).clock).toMatchObject({ label: "Right now at Grandma Ruth’s house" });
    expect(JSON.stringify(anyonesPage(typed))).not.toContain("12 Elm");
  });

  it("follows its own switch, “The time there”, and nothing else", () => {
    expect(anyonesPage(switches({ local_time: false, weather: true })).clock).toBeNull();
    expect(section(anyonesPage(switches({ local_time: false, weather: true })), "weather")).toBeDefined();
    expect(anyonesPage(switches({ local_time: true, weather: false })).clock).toMatchObject({ weather: false });
    expect(anyonesPage(switches({ local_time: true, weather: true })).clock).toMatchObject({ weather: true });
  });
});

describe("the page for anyone with the address", () => {
  it("has the invitation with nobody’s name, and only the parts open to everyone", () => {
    const page = anyonesPage();
    expect(page.viewer).toBe("everyone");
    expect(page.household).toBeNull();
    expect(page.host).toBeNull();
    expect(page.yours).toBeNull();
    expect(page.plate).toMatchObject({ greeting: "You’re invited", notYou: null, coming: 7, total: 9 });
    // The same figure: nine stars, seven lit, in the places a guest sees them; no names, no ids.
    expect(page.plate.stars).toHaveLength(9);
    expect(page.plate.stars.every((star) => !star.name && !star.you && /^s\d+$/.test(star.id))).toBe(true);
    const guest = guestPage("The Seattle Hartleys");
    expect(page.plate.stars.map((star) => star.state === "lit")).toEqual(guest.plate.stars.map((star) => star.state === "lit"));
    expect(page.plate.stars.map((star) => star.mag)).toEqual(guest.plate.stars.map((star) => star.mag));
    // Where everyone is staying and who is coming are for guests.
    expect(types(page)).toEqual(["announcement", "details", "schedule", "getting_there", "bring", "weather", "faq", "contact"]);
  });

  it("says a thing is taken without saying by whom, and names the host without a number", () => {
    const page = anyonesPage();
    expect(section(page, "bring")!.items.find((item) => item.title === "Board games")).toMatchObject({ state: "taken", line: "Someone’s bringing these" });
    expect(section(page, "contact")!.people).toEqual([
      { name: "Lydia", role: "Host", phone: null },
      { name: "Rob", role: "Airport runs", phone: null },
    ]);
  });

  it("holds no guest’s name and nothing private", () => {
    const text = JSON.stringify(anyonesPage());
    for (const word of ["Walt", "Dana", "Theo", "Okafor", "612-555-0142", "HA-4417K29", "384000", "Windermere", "heron-dock-22"]) expect(text).not.toContain(word);
    for (const person of rows.people) expect(text).not.toContain(person.id);
  });

  it("shows the stay without its street once she opens it to everyone", () => {
    const page = anyonesPage((data) => ({ ...data, site: { ...data.site!, sections: data.site!.sections.map((part) => (part.type === "stay" ? { ...part, visibility: "everyone" as const } : part)) } }));
    expect(section(page, "stay")).toMatchObject({ name: "Lakeside house", directionsUrl: null, room: null });
    expect(JSON.stringify(page)).not.toMatch(/Lakeshore|34786|28\.49|81\.53/);
  });
});

describe("other kinds of plan", () => {
  it("uses a work plan’s own words, and never family ones", () => {
    const page = guestPage("The Seattle Hartleys", (data) => ({ ...data, plan: { ...data.plan, template: "work", workMode: "event" } }));
    expect(section(page, "schedule")!.title).toBe("Agenda");
    expect(section(page, "stay")!.title).toBe("Where to stay");
    // No house and no string lights on a work invitation.
    expect(page.plate.place.extras?.house).toBeUndefined();
    expect(anyonesPage((data) => ({ ...data, plan: { ...data.plan, template: "work", workMode: "event" } })).plate.greeting).toBe("You’re on the list");
  });

  it("holds up with nothing: no people, no dates, no place, no words", () => {
    const bare = (data: PlanData): PlanData => ({
      ...data,
      plan: { ...data.plan, destination: null, startDate: null, endDate: null },
      people: [],
      parties: [],
      arrivals: [],
      bookings: [],
      items: [],
      tasks: [],
      site: { ...data.site!, announcement: null, subtitle: null, hostLine: null, sections: data.site!.sections.map((part) => ({ ...part, content: {} })) },
    });
    const page = anyonesPage(bare);
    expect(page.sections).toEqual([]);
    expect(page.clock).toBeNull();
    expect(page.plate).toMatchObject({ when: "", stars: [], coming: 0, total: 0, moonLine: null });
    expect(replyNote({ members: [], coming: 0, total: 0, open: true, identified: false })[0]).toBe("Nobody is on the list yet.");
  });

  it("holds up with thirty people and very long names", () => {
    const crowd = (data: PlanData): PlanData => {
      const first = data.people[1];
      const extra = Array.from({ length: 21 }, (_, index) => ({ ...first, id: `x${String(index).padStart(11, "0")}`, name: index === 0 ? "Maximiliana Bartholomea Wolfeschlegelsteinhausenbergerdorff" : `Guest ${index}`, rsvpStatus: index % 3 === 0 ? ("invited" as const) : ("yes" as const), role: "guest" as const }));
      return { ...data, people: [...data.people, ...extra] };
    };
    const page = guestPage("The Seattle Hartleys", crowd);
    expect(page.plate.stars).toHaveLength(30);
    expect(page.plate.total).toBe(30);
    const who = section(page, "who")!;
    expect(who.people).toHaveLength(30);
    expect(who.sentence).toContain("Maximiliana");
  });
});

describe("replyNote", () => {
  const tom = { first: "Tom", reply: "none" as const };
  it("is always two lines, before a reply and after", () => {
    expect(replyNote({ members: [tom], coming: 7, total: 9, open: true, identified: true })).toEqual(["7 of 9 are coming so far.", "Say yes and your star comes on."]);
    expect(replyNote({ members: [{ ...tom, reply: "yes" }], coming: 8, total: 9, open: true, identified: true })).toEqual(["You’re coming, Tom.", "That makes eight of nine."]);
    expect(replyNote({ members: [{ ...tom, reply: "no" }], coming: 7, total: 9, open: true, identified: true })).toEqual(["Sorry you can’t make it, Tom.", "7 of 9 are coming so far."]);
    expect(replyNote({ members: [{ ...tom, reply: "maybe" }], coming: 7, total: 9, open: true, identified: true })).toEqual(["You said maybe, Tom.", "Tell us when you know."]);
    expect(replyNote({ members: [], coming: 1, total: 9, open: true, identified: false })).toEqual(["1 of 9 is coming so far.", "Tell us who you are to reply."]);
    expect(replyNote({ members: [tom], coming: 7, total: 9, open: false, identified: true })[1]).toBe("This page isn’t taking replies.");
  });

  it("says who of a household is coming and who is not", () => {
    const pair = [
      { first: "Ruth", reply: "yes" as const },
      { first: "Walt", reply: "no" as const },
    ];
    expect(replyNote({ members: pair, coming: 8, total: 9, open: true, identified: true })).toEqual(["Ruth is coming. Walt can’t make it.", "That makes eight of nine."]);
    expect(replyNote({ members: pair.map((member) => ({ ...member, reply: "yes" as const })), coming: 9, total: 9, open: true, identified: true })).toEqual(["You’re coming, Ruth and Walt.", "That’s everyone: all nine."]);
  });
});

describe("previewSharePage", () => {
  it("shows the tool the same page a guest and anyone would get", () => {
    const view = planViewFrom(rows, { id: ownerId, home, homeAirportIata: null, units: "imperial", timeStyle: "12h_with_24h", militaryStyle: "1441" }, { now: NOW, include: ["sharePage"] });
    const asGuest = previewSharePage(view, "guest", NOW)!;
    // Through the first household that is not the organizer's own.
    expect(asGuest.household).toMatchObject({ name: "The Seattle Hartleys" });
    expect(asGuest).toEqual(guestPage("The Seattle Hartleys"));
    expect(previewSharePage(view, "anyone", NOW)).toEqual(anyonesPage());
  });

  it("is null for a plan with no page", async () => {
    const view = planViewFrom({ ...rows, site: null }, { id: ownerId, home, homeAirportIata: null, units: "imperial", timeStyle: "12h_with_24h", militaryStyle: "1441" }, { now: NOW, include: ["sharePage"] });
    expect(previewSharePage(view, "guest", NOW)).toBeNull();
    // (The row itself is untouched.)
    expect((await t.db.select().from(schema.sites).where(eq(schema.sites.planId, rows.plan.id))).length).toBe(1);
  });
});

describe("the page as words (A18)", () => {
  it("says every part of a guest’s page, in order, for someone who reads it instead of looking", async () => {
    const { pageOutline } = await import("./outline");
    const parts = pageOutline(guestPage("The Seattle Hartleys"));
    expect(parts.map((part) => part.title)).toEqual(["The invitation", "Right now in Orlando", "Your part", "A note pinned to the top, from Lydia", "The details", "The plan", "Where we’re staying", "Getting there", "Who’s coming", "What to bring", "What to pack", "Good to know", "Questions?"]);
    const text = JSON.stringify(parts);
    for (const shown of ["Ruth and Walt, you’re invited", "Hartley Family Christmas", "Christmas Eve dinner", "Lakeside house", "You’re bringing these", "A button: “Text Lydia”."]) expect(text, shown).toContain(shown);
    // Words only: no phone number behind the button, and nothing the page itself does not hold.
    for (const secret of ["612-555-0142", "HA-4417K29", "heron-dock-22", "4417", "206-555-0113"]) expect(text, secret).not.toContain(secret);
  });

  it("says no more to anyone with only the address than their page does", async () => {
    const { pageOutline } = await import("./outline");
    const parts = pageOutline(anyonesPage());
    expect(parts.map((part) => part.title)).toContain("Which one are you?");
    expect(parts.map((part) => part.title)).not.toContain("Who’s coming");
    const text = JSON.stringify(parts);
    for (const name of ["Walt", "Dana", "Theo", "Okafor", "Windermere"]) expect(text, name).not.toContain(name);
  });
});
