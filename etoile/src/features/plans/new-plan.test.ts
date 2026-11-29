import { describe, expect, it } from "vitest";
import {
  MAX_NAMES,
  NEW_PLAN_STEPS,
  SAVED_ANSWERS_MAX_AGE_MS,
  dateMistakes,
  nameList,
  parseNameLines,
  planDate,
  readSavedAnswers,
  savedAnswersKey,
  stepWithMistake,
  suggestPlanTitle,
  timeDifferenceSentence,
} from "./new-plan";

describe("parseNameLines", () => {
  it("reads one name per line and skips the blank ones", () => {
    expect(parseNameLines("Rob Hartley\n\n  Theo Hartley  \r\nJune\n")).toEqual([
      { name: "Rob Hartley", email: null },
      { name: "Theo Hartley", email: null },
      { name: "June", email: null },
    ]);
    expect(parseNameLines("")).toEqual([]);
    expect(parseNameLines("   \n \n")).toEqual([]);
  });

  it("understands Name <email>, and the other ways people write the pair", () => {
    expect(parseNameLines("Dana Hartley <Dana@Example.com>")).toEqual([{ name: "Dana Hartley", email: "dana@example.com" }]);
    expect(parseNameLines("Dana Hartley, dana@example.com")).toEqual([{ name: "Dana Hartley", email: "dana@example.com" }]);
    expect(parseNameLines("Dana Hartley dana@example.com")).toEqual([{ name: "Dana Hartley", email: "dana@example.com" }]);
    expect(parseNameLines("Dana Hartley;dana@example.com")).toEqual([{ name: "Dana Hartley", email: "dana@example.com" }]);
    expect(parseNameLines('"Dana Hartley" <dana@example.com>')).toEqual([{ name: "Dana Hartley", email: "dana@example.com" }]);
    expect(parseNameLines("- Dana Hartley <dana@example.com>")).toEqual([{ name: "Dana Hartley", email: "dana@example.com" }]);
  });

  it("makes a name from an address given alone", () => {
    expect(parseNameLines("dana.hartley@example.com")).toEqual([{ name: "Dana Hartley", email: "dana.hartley@example.com" }]);
    expect(parseNameLines("<chris_okafor+family@example.com>")).toEqual([{ name: "Chris Okafor", email: "chris_okafor+family@example.com" }]);
  });

  it("keeps a line as a name when what follows is not an address", () => {
    expect(parseNameLines("Grandma Ruth (maybe)")).toEqual([{ name: "Grandma Ruth (maybe)", email: null }]);
    expect(parseNameLines("Walt <not an email>")).toEqual([{ name: "Walt <not an email>", email: null }]);
    expect(parseNameLines("Mary-Jane O'Neil")).toEqual([{ name: "Mary-Jane O'Neil", email: null }]);
  });

  it("keeps a name given twice once, and stops at the limit", () => {
    expect(parseNameLines("Rob\nrob\nROB <rob@example.com>")).toEqual([{ name: "Rob", email: null }]);
    const many = Array.from({ length: MAX_NAMES + 50 }, (_, index) => `Guest ${index}`).join("\n");
    expect(parseNameLines(many)).toHaveLength(MAX_NAMES);
    expect(parseNameLines("x".repeat(500))[0].name).toHaveLength(120);
  });
});

describe("suggestPlanTitle", () => {
  const orlando = { kind: "city" as const, name: "Orlando", countryCode: "US" };

  it("names the plan after a holiday its dates include", () => {
    expect(suggestPlanTitle({ template: "family_event", destination: orlando, startDate: "2026-12-19", endDate: "2026-12-27" })).toBe("Christmas in Orlando");
    expect(suggestPlanTitle({ template: "trip", destination: orlando, startDate: "2026-11-25", endDate: "2026-11-29" })).toBe("Thanksgiving in Orlando");
    expect(suggestPlanTitle({ template: "family_event", destination: orlando, startDate: "2026-12-30", endDate: "2027-01-02" })).toBe("New Year's in Orlando");
    expect(suggestPlanTitle({ template: "family_event", destination: orlando, startDate: "2027-07-02", endDate: "2027-07-05" })).toBe("Fourth of July in Orlando");
    expect(suggestPlanTitle({ template: "family_event", startDate: "2026-12-25", endDate: "2026-12-25" })).toBe("Christmas");
  });

  it("keeps American holidays to America, and holidays out of work", () => {
    const lisbon = { kind: "city" as const, name: "Lisbon", countryCode: "PT" };
    expect(suggestPlanTitle({ template: "trip", destination: lisbon, startDate: "2026-11-25", endDate: "2026-11-29" })).toBe("Trip to Lisbon");
    expect(suggestPlanTitle({ template: "trip", destination: lisbon, startDate: "2026-12-20", endDate: "2026-12-28" })).toBe("Christmas in Lisbon");
    expect(suggestPlanTitle({ template: "work", workMode: "travel", destination: orlando, startDate: "2026-12-20", endDate: "2026-12-28" })).toBe("Work trip to Orlando");
  });

  it("otherwise says what it is and where", () => {
    expect(suggestPlanTitle({ template: "family_event", destination: orlando, startDate: "2027-05-01", endDate: "2027-05-04" })).toBe("Family get-together in Orlando");
    expect(suggestPlanTitle({ template: "trip", destination: orlando })).toBe("Trip to Orlando");
    expect(suggestPlanTitle({ template: "work", workMode: "event", destination: { kind: "city", name: "Austin", countryCode: "US" } })).toBe("Work event in Austin");
    expect(suggestPlanTitle({ template: "work", workMode: "travel" })).toBe("Work trip");
    expect(suggestPlanTitle({ template: "family_event" })).toBe("Family get-together");
    expect(suggestPlanTitle({ template: "trip", destination: null })).toBe("Trip");
  });

  it("uses an airport's city rather than its name", () => {
    expect(suggestPlanTitle({ template: "trip", destination: { kind: "airport", name: "Orlando International Airport", locality: "Orlando", countryCode: "US" } })).toBe("Trip to Orlando");
  });
});

describe("the steps of the new-plan flow", () => {
  it("asks three numbered questions", () => {
    expect(NEW_PLAN_STEPS).toEqual(["Where", "When", "Who"]);
  });

  it("shows a mistake the server found on the step where it was made", () => {
    expect(stepWithMistake({ place: ["Say where it is"] })).toBe(1);
    expect(stepWithMistake({ title: ["Use a shorter name"], endDate: ["The last day cannot be before the first"] })).toBe(2);
    expect(stepWithMistake({ people: ["Count at least yourself"], names: undefined })).toBe(3);
    expect(stepWithMistake({ title: ["Use a shorter name"] })).toBe(4);
    expect(stepWithMistake({ template: ["Choose what you are planning"] })).toBe(4);
    expect(stepWithMistake(undefined)).toBe(4);
    expect(stepWithMistake({ place: [] })).toBe(4);
  });

  it("accepts dates in order, a single day, and no dates when she says so", () => {
    const today = "2026-11-28";
    expect(dateMistakes({ startDate: "2026-12-19", endDate: "2026-12-27", unsure: false }, today)).toEqual({});
    expect(dateMistakes({ startDate: "2026-12-19", endDate: "", unsure: false }, today)).toEqual({});
    expect(dateMistakes({ startDate: today, endDate: today, unsure: false }, today)).toEqual({});
    expect(dateMistakes({ startDate: "", endDate: "", unsure: true }, today)).toEqual({});
    // Ticking "Not sure yet" wins over whatever is still in the fields.
    expect(dateMistakes({ startDate: "2020-01-01", endDate: "2019-01-01", unsure: true }, today)).toEqual({});
  });

  it("says what to do about dates that cannot be right", () => {
    const today = "2026-11-28";
    expect(dateMistakes({ startDate: "", endDate: "", unsure: false }, today)).toEqual({ startDate: "Choose the first day, or tick “Not sure yet”." });
    expect(dateMistakes({ startDate: "", endDate: "2026-12-27", unsure: false }, today)).toEqual({ startDate: "Choose the first day too." });
    expect(dateMistakes({ startDate: "2026-12-27", endDate: "2026-12-19", unsure: false }, today)).toEqual({ endDate: "The last day cannot be before the first." });
    // A mistyped year: the whole plan would already be over.
    expect(dateMistakes({ startDate: "2025-12-19", endDate: "2025-12-27", unsure: false }, today)).toEqual({ endDate: "That day has already passed. Check the year." });
    expect(dateMistakes({ startDate: "2026-11-27", endDate: "", unsure: false }, today)).toEqual({ startDate: "That day has already passed. Check the year." });
    // A plan that began yesterday and is still going is fine.
    expect(dateMistakes({ startDate: "2026-11-27", endDate: "2026-11-30", unsure: false }, today)).toEqual({});
  });

  it("says how far the place's clocks are from home's", () => {
    expect(timeDifferenceSentence("Orlando", "Minneapolis", 60)).toBe("Orlando is 1 hour ahead of Minneapolis.");
    expect(timeDifferenceSentence("Tokyo", "Minneapolis", 900)).toBe("Tokyo is 15 hours ahead of Minneapolis.");
    expect(timeDifferenceSentence("Seattle", "Minneapolis", -120)).toBe("Seattle is 2 hours behind Minneapolis.");
    expect(timeDifferenceSentence("Mumbai", "London", 330)).toBe("Mumbai is 5 hours 30 minutes ahead of London.");
    expect(timeDifferenceSentence("Kathmandu", "Delhi", 15)).toBe("Kathmandu is 15 minutes ahead of Delhi.");
    expect(timeDifferenceSentence("Austin", "Minneapolis", 0)).toBe("Austin keeps the same time as Minneapolis.");
  });

  it("lists a few names and counts the rest", () => {
    expect(nameList([])).toBe("");
    expect(nameList(["Megan"])).toBe("Megan");
    expect(nameList(["Megan", "Tom"])).toBe("Megan and Tom");
    expect(nameList(["Megan", "Tom", "Ben"])).toBe("Megan, Tom and Ben");
    expect(nameList(["A", "B", "C", "D", "E", "F"])).toBe("A, B, C and 3 more");
  });
});

describe("a date as a date field reports it, one keystroke at a time (finding A1)", () => {
  // Typing 01/15/2026 into a date field: the month and the day land at once, then the year grows a digit at a time.
  const WHILE_TYPING = ["0002-01-15", "0020-01-15", "0202-01-15", "2026-01-15"];

  it("only counts a real day in a year a plan can have", () => {
    expect(WHILE_TYPING.map((value) => planDate(value))).toEqual([null, null, null, "2026-01-15"]);
    expect(planDate("2026-12-19")).toBe("2026-12-19");
    expect(planDate("2028-02-29")).toBe("2028-02-29");
    for (const value of ["", null, undefined, "soon", "2026-02-30", "2026-13-01", "12/19/2026", "1999-12-31", "2200-01-01", "9999-12-31", "0000-00-00"]) {
      expect(planDate(value), String(value)).toBeNull();
    }
  });

  it("suggests a name for every one of those values without ever throwing", () => {
    const orlando = { name: "Orlando", countryCode: "US", kind: "city" as const };
    for (const startDate of WHILE_TYPING) {
      for (const endDate of ["", ...WHILE_TYPING, "0002-02-30", "nonsense"]) {
        const title = suggestPlanTitle({ template: "trip", destination: orlando, startDate, endDate });
        expect(title, `${startDate} to ${endDate}`).toBe("Trip to Orlando");
      }
    }
    // The crash the review reproduced: the first digit of the year.
    expect(() => suggestPlanTitle({ template: "family_event", destination: orlando, startDate: "0002-01-15", endDate: null })).not.toThrow();
    // And once the year is whole, the holiday is found again.
    expect(suggestPlanTitle({ template: "family_event", destination: orlando, startDate: "2026-12-19", endDate: "2026-12-27" })).toBe("Christmas in Orlando");
    expect(suggestPlanTitle({ template: "family_event", destination: orlando, startDate: "2026-12-19", endDate: "0002-12-27" })).toBe("Family get-together in Orlando");
  });

  it("says so, on the field, when Next is pressed with the year unfinished", () => {
    expect(dateMistakes({ startDate: "0202-01-15", endDate: "", unsure: false }, "2026-11-29")).toEqual({ startDate: "Check the first day. The year looks unfinished." });
    expect(dateMistakes({ startDate: "2027-01-15", endDate: "0020-01-20", unsure: false }, "2026-11-29")).toEqual({ endDate: "Check the last day. The year looks unfinished." });
    expect(dateMistakes({ startDate: "0202-01-15", endDate: "", unsure: true }, "2026-11-29")).toEqual({});
    expect(dateMistakes({ startDate: "2027-01-15", endDate: "2027-01-20", unsure: false }, "2026-11-29")).toEqual({});
  });
});

describe("the answers a flow keeps for its tab (findings F26 and T32)", () => {
  const NOW_MS = Date.parse("2026-11-29T18:00:00Z");
  const duluth = { kind: "city", name: "Duluth", region: "Minnesota", countryCode: "US", lat: 46.78667, lon: -92.10049, tz: "America/Chicago" };
  const kept = (more: Record<string, unknown> = {}) =>
    JSON.stringify({ at: NOW_MS - 60_000, place: duluth, placeText: "", origin: null, unsure: false, startDate: "2026-12-19", endDate: "2026-12-24", people: 6, names: "Dan Kowalski\nPaul Lind", title: null, ...more });

  it("reads back the place, the dates, who and the name as they were", () => {
    expect(readSavedAnswers(kept(), NOW_MS)).toEqual({
      at: NOW_MS - 60_000,
      place: duluth,
      placeText: "",
      origin: null,
      unsure: false,
      startDate: "2026-12-19",
      endDate: "2026-12-24",
      people: 6,
      names: "Dan Kowalski\nPaul Lind",
      title: null,
    });
    expect(readSavedAnswers(kept({ place: null, placeText: "Grandma June’s house", title: "June’s 80th", unsure: true }), NOW_MS)).toMatchObject({ place: null, placeText: "Grandma June’s house", title: "June’s 80th", unsure: true });
  });

  it("keeps one set per kind of plan", () => {
    expect(savedAnswersKey("trip", null)).not.toBe(savedAnswersKey("family_event", null));
    expect(savedAnswersKey("work", "travel")).not.toBe(savedAnswersKey("work", "event"));
  });

  it("opens empty for nothing, for junk, and for a flow she walked away from, and never throws", () => {
    for (const text of [null, undefined, "", "{", "null", "[]", "42", '"words"']) expect(readSavedAnswers(text, NOW_MS), String(text)).toBeNull();
    // Half a day old, or dated in the future: not the flow she is in.
    expect(readSavedAnswers(kept({ at: NOW_MS - SAVED_ANSWERS_MAX_AGE_MS - 1 }), NOW_MS)).toBeNull();
    expect(readSavedAnswers(kept({ at: NOW_MS + 60_000 }), NOW_MS)).toBeNull();
    expect(readSavedAnswers(kept({ at: "yesterday" }), NOW_MS)).toBeNull();
  });

  it("drops whatever is not what it should be, one answer at a time", () => {
    const read = readSavedAnswers(kept({ place: { name: "", tz: 5 }, origin: "Chicago", startDate: "0002-01-15", endDate: "not a date", people: 9_999, names: 12, title: 7, unsure: "yes" }), NOW_MS)!;
    expect(read).toMatchObject({ place: null, origin: null, startDate: "", endDate: "", people: null, names: "", title: null, unsure: false });
    // Text is cut to what the fields hold.
    expect(readSavedAnswers(kept({ placeText: "x".repeat(500), title: "y".repeat(500) }), NOW_MS)).toMatchObject({ placeText: "x".repeat(200), title: "y".repeat(120) });
  });
});

describe("the time difference while home is only a guess (decision 12)", () => {
  it("does not name a city she has not said is hers", () => {
    expect(timeDifferenceSentence("Orlando", null, 60)).toBe("Orlando is 1 hour ahead of where you are now.");
    expect(timeDifferenceSentence("Denver", null, -60)).toBe("Denver is 1 hour behind where you are now.");
    expect(timeDifferenceSentence("Milwaukee", null, 0)).toBe("Milwaukee keeps the same time as where you are now.");
    expect(timeDifferenceSentence("Orlando", "Minneapolis", 60)).toBe("Orlando is 1 hour ahead of Minneapolis.");
  });
});
