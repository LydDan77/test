import { describe, expect, it } from "vitest";
import {
  NO_DATES,
  coverCount,
  coverWhere,
  curly,
  keepsItsDates,
  kindChoice,
  kindTitle,
  kindValue,
  leftSentence,
  litStar,
  losingSentence,
  pageName,
  replyMark,
  rowWhere,
  sayName,
  todaySentence,
  shownFirst,
  tileMark,
  tileWords,
  travelMark,
  tripsSentence,
} from "./words";

const family = { template: "family_event", workMode: null } as const;
const trip = { template: "trip", workMode: null } as const;
const workTrip = { template: "work", workMode: "travel" } as const;
const workEvent = { template: "work", workMode: "event" } as const;

describe("what a plan is called", () => {
  it("says a short name and falls back to the kind of plan for a long one", () => {
    expect(sayName({ ...family, title: "Christmas" })).toBe("Christmas");
    expect(sayName({ ...family, title: "Hartley Family Christmas" })).toBe("the get-together");
    expect(sayName({ ...trip, title: "A very long name for a trip to Lisbon" })).toBe("the trip");
    expect(sayName({ ...workTrip, title: "" })).toBe("the trip");
    expect(sayName({ ...workEvent, title: "The 2027 all-hands kickoff in Austin" })).toBe("the event");
  });

  it("never uses family words for work", () => {
    for (const kind of [workTrip, workEvent]) {
      const said = [sayName({ ...kind, title: "x".repeat(40) }), pageName(kind), kindTitle(kind), leftSentence({ ...kind, title: "x".repeat(40) }, { count: 3, needsYouNow: 3 })].join(" ");
      expect(said).not.toMatch(/family|get-together|guest|household/i);
    }
    expect(pageName(family)).toBe("The family’s page");
    expect(pageName(workEvent)).toBe("The team’s page");
    expect(pageName(trip)).toBe("The trip’s page");
  });

  it("maps each kind of plan to its template and back", () => {
    expect(kindValue(family)).toBe("family_event");
    expect(kindValue(workTrip)).toBe("work_travel");
    expect(kindValue(workEvent)).toBe("work_event");
    expect(kindChoice("work_event")).toMatchObject({ template: "work", workMode: "event" });
    expect(kindChoice("nonsense")).toBeNull();
    expect(kindTitle(trip)).toBe("A trip");
  });
});

describe("the cover", () => {
  const dated = { startDate: "2026-12-19", endDate: "2026-12-27" };

  it("counts down, then counts the days, then says it is finished", () => {
    expect(coverCount({ ...dated, status: "upcoming", daysToGo: 23 })).toEqual({ figure: "23", words: "days to go" });
    expect(coverCount({ ...dated, status: "upcoming", daysToGo: 1 })).toEqual({ figure: "Tomorrow", words: "" });
    expect(coverCount({ ...dated, status: "in_progress", daysToGo: 0 })).toEqual({ figure: "Day 1", words: "of 9" });
    expect(coverCount({ ...dated, status: "in_progress", daysToGo: -8 })).toEqual({ figure: "Day 9", words: "of 9" });
    expect(coverCount({ ...dated, status: "past", daysToGo: -14 })).toEqual({ figure: "Finished", words: "Dec 27" });
  });

  it("has words for a single day, no dates and a plan that is put away", () => {
    expect(coverCount({ startDate: "2026-12-19", endDate: "2026-12-19", status: "in_progress", daysToGo: 0 })).toEqual({ figure: "Today", words: "" });
    expect(coverCount({ startDate: null, endDate: null, status: "draft", daysToGo: null })).toEqual({ figure: NO_DATES, words: "" });
    expect(coverCount({ ...dated, status: "archived", daysToGo: 23 })).toEqual({ figure: "Put away", words: "" });
  });

  it("says how many are coming once, and only for an event at work", () => {
    const base = { placeText: "Austin, Texas", datesText: "Jan 12–15", people: 14 };
    expect(coverWhere({ ...workEvent, ...base }, { person: "attendee", people: "attendees" })).toBe("Austin, Texas · Jan 12–15 · 14 attendees");
    expect(coverWhere({ ...family, ...base }, { person: "guest", people: "guests" })).toBe("Austin, Texas · Jan 12–15");
    expect(coverWhere({ ...trip, placeText: null, datesText: null, people: 2 }, { person: "traveler", people: "travelers" })).toBe(NO_DATES);
    expect(rowWhere({ placeText: "Lisbon, Portugal", datesText: null })).toBe(`Lisbon, Portugal · ${NO_DATES}`);
    // The three words never break across two lines.
    expect(NO_DATES).toBe("No\u00A0dates\u00A0yet");
  });
});

describe("what is left", () => {
  it("says one sentence under the count", () => {
    expect(leftSentence({ ...family, title: "Christmas" }, { count: 3, needsYouNow: 3 })).toBe("Do these and Christmas is all set.");
    expect(leftSentence({ ...family, title: "Christmas" }, { count: 1, needsYouNow: 1 })).toBe("Do this and Christmas is all set.");
    // "Do these" counts what she can do now, not what is only waiting on a date (finding D12).
    expect(leftSentence({ ...family, title: "Christmas" }, { count: 3, needsYouNow: 1 })).toBe("Do this and Christmas is all set.");
    expect(leftSentence({ ...family, title: "Christmas" }, { count: 3, needsYouNow: 2 })).toBe("Do these and Christmas is all set.");
    expect(leftSentence({ ...trip, title: "Trip to Lisbon" }, { count: 2, needsYouNow: 0 })).toBe("Nothing needs you right now. These are on their way.");
    expect(leftSentence({ ...workEvent, title: "Q1 Sales Kickoff" }, { count: 0, needsYouNow: 0 })).toBe("Nothing left to do. Q1 Sales Kickoff is all set.");
    expect(leftSentence({ ...family, title: "Hartley Family Christmas" }, { count: 0, needsYouNow: 0 })).toBe("Nothing left to do. The get-together is all set.");
  });

  it("shows a short list whole and folds a long one after three", () => {
    expect([0, 1, 3, 4, 5, 9].map((count) => shownFirst(count))).toEqual([0, 1, 3, 4, 3, 3]);
  });
});

describe("during the stay", () => {
  it("opens with the day and what is on it (finding D7)", () => {
    const day4 = { figure: "Day 4", words: "of 9" };
    expect(todaySentence(day4, [{ title: "A day at the parks", key: true }])).toBe("Day 4 of 9. Today: A day at the parks.");
    // The key moment is named, not just the first thing on the list.
    expect(todaySentence(day4, [{ title: "Groceries arrive", key: false }, { title: "Christmas Eve dinner", key: true }])).toBe("Day 4 of 9. Today: Christmas Eve dinner.");
    expect(todaySentence(day4, [{ title: "Pick up the car.", key: false }])).toBe("Day 4 of 9. Today: Pick up the car.");
    expect(todaySentence(day4, [])).toBe("Day 4 of 9. Nothing is planned for today.");
    // A plan of one day has no "Day 1 of 1".
    expect(todaySentence({ figure: "Today", words: "" }, [{ title: "Grandma June's 80th", key: true }])).toBe("Today: Grandma June’s 80th.");
  });
});

describe("a star carried back in the address", () => {
  it("takes a star's id and nothing else", () => {
    expect(litStar("car")).toBe("car");
    expect(litStar("send-ahead")).toBe("send-ahead");
    expect(litStar("food:abc123def456")).toBe("food:abc123def456");
    expect(litStar(["car", "stay"])).toBe("car");
    for (const junk of [undefined, "", " car", "<script>", "car?x=1", "a".repeat(80), "../etc"]) expect(litStar(junk)).toBeNull();
  });
});

describe("tiles", () => {
  it("gives the ringed star to the next tool only, and no shape to Money", () => {
    expect(tileMark({ tool: "car", tone: "needs_you", isNext: true })).toBe("next");
    expect(tileMark({ tool: "stay", tone: "needs_you", isNext: false })).toBe("wait");
    expect(tileMark({ tool: "flights", tone: "done", isNext: false })).toBe("done");
    expect(tileMark({ tool: "food", tone: "waiting", isNext: false })).toBe("going");
    expect(tileMark({ tool: "car", tone: "off", isNext: false })).toBe("none");
    expect(tileMark({ tool: "money", tone: "underway", isNext: false })).toBe("plain");
  });

  it("says Needs you once, on the next tool", () => {
    expect(tileWords({ state: "Needs you", note: null, tone: "needs_you", isNext: true })).toBe("Needs you");
    expect(tileWords({ state: "11 of 14 booked", note: null, tone: "underway", isNext: true })).toBe("11 of 14 booked. Needs you");
    expect(tileWords({ state: "Needs you", note: null, tone: "needs_you", isNext: false })).toBe("Not started");
    expect(tileWords({ state: "7 of 9", note: "2 haven't replied", tone: "underway", isNext: false })).toBe("7 of 9, 2 haven’t replied");
  });

  it("says one fact, short enough for two lines of a tile (finding D34)", () => {
    const quiet = { tone: "underway" as const, isNext: false };
    // Who's coming reads as the drawn tile does.
    expect(tileWords({ ...quiet, tool: "people", state: "7 of 9", note: "2 have not replied" })).toBe("7 of 9 have replied");
    expect(tileWords({ ...quiet, tool: "people", state: "1 of 2", note: "1 to add" })).toBe("1 of 2, 1 to add");
    // A schedule says what it still needs; money says the total; a box says where it is.
    expect(tileWords({ ...quiet, tool: "schedule", state: "5 things planned", note: "3 need a time or place" })).toBe("3 need a time");
    expect(tileWords({ ...quiet, tool: "money", state: "$4,280 so far", note: "$1,858 left of $6,500" })).toBe("$4,280 so far");
    expect(tileWords({ ...quiet, tool: "send-ahead", state: "1 box on its way, arrives Dec 21", note: null, tone: "done" })).toBe("1 box on its way");
    expect(tileWords({ ...quiet, tool: "food", state: "2 deliveries set", note: "1 more planned", tone: "waiting" })).toBe("2 deliveries set");
    // Short enough already: nothing is cut.
    expect(tileWords({ ...quiet, tool: "stay", state: "Booked: Lakeside house", note: null, tone: "done" })).toBe("Booked: Lakeside house");
    expect(tileWords({ ...quiet, tool: "flights", state: "All 9 booked", note: null, tone: "done" })).toBe("All 9 booked");
    for (const words of ["7 of 9 have replied", "3 need a time", "$4,280 so far", "1 box on its way", "2 deliveries set"]) expect(words.length).toBeLessThanOrEqual(22);
  });
});

describe("people", () => {
  it("says a reply in plain words", () => {
    expect(replyMark("yes")).toEqual({ kind: "done", words: "Coming", coming: true });
    expect(replyMark("invited")).toMatchObject({ kind: "wait", words: "No reply yet" });
    expect(replyMark("no")).toMatchObject({ kind: "none", words: "Can’t make it" });
    expect(replyMark("maybe")).toMatchObject({ kind: "going", words: "Maybe" });
    // Short enough for three to stand side by side under their initials (finding D29).
    expect(replyMark("not_invited")).toMatchObject({ kind: "wait", words: "Not asked" });
  });

  it("says how each person at work is getting there", () => {
    expect(travelMark({ reply: "yes", arrivalMissing: false, byAir: true, arrivalLabel: "AS 1054, Mon 4:10 PM" })).toMatchObject({ kind: "done", words: "Flight booked" });
    expect(travelMark({ reply: "yes", arrivalMissing: true, byAir: false, arrivalLabel: "Missing" })).toMatchObject({ kind: "wait", words: "Needs a flight" });
    expect(travelMark({ reply: "yes", arrivalMissing: false, byAir: false, arrivalLabel: "Driving" })).toMatchObject({ kind: "done", words: "Driving" });
    expect(travelMark({ reply: "no", arrivalMissing: true, byAir: false, arrivalLabel: "Missing" })).toMatchObject({ kind: "none", words: "Not coming" });
  });
});

describe("Trips and settings", () => {
  it("says how many are coming up and how many are kept", () => {
    expect(tripsSentence(2, 6)).toBe("Two coming up. Six in your sky.");
    expect(tripsSentence(1, 0)).toBe("One coming up.");
    expect(tripsSentence(0, 3)).toBe("Nothing coming up. Three in your sky.");
    expect(tripsSentence(30, 14)).toBe("30 coming up. 14 in your sky.");
  });

  it("says exactly what deleting a plan removes", () => {
    const words = { person: "guest", people: "guests" };
    expect(losingSentence({ people: 9, bookings: 7, scheduled: 5, toDos: 6, costs: 12, pageAddress: "etoile.app/hartley-christmas" }, words)).toBe(
      "the plan with 9 guests and their replies, 7 bookings, 5 things on the schedule, 6 to-dos, 12 costs and its page at etoile.app/hartley-christmas",
    );
    expect(losingSentence({ people: 1, bookings: 1, scheduled: 0, toDos: 1, costs: 0, pageAddress: null }, words)).toBe("the plan with 1 booking and 1 to-do");
    expect(losingSentence({ people: 1, bookings: 0, scheduled: 0, toDos: 0, costs: 0, pageAddress: null }, words)).toBe("the plan");
  });

  it("says what keeps its dates when the plan's change", () => {
    expect(keepsItsDates({ bookings: 9, scheduled: 5 })).toBe("9 bookings and 5 things on the schedule keep the dates they have. Change those in their own tools.");
    expect(keepsItsDates({ bookings: 1, scheduled: 0 })).toBe("1 booking keeps the date it has. Change that in its own tool.");
    expect(keepsItsDates({ bookings: 0, scheduled: 0 })).toBeNull();
  });

  it("uses the typographic apostrophe", () => {
    expect(curly("Who's coming")).toBe("Who’s coming");
  });
});
