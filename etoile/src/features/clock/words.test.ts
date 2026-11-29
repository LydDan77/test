import { describe, expect, it } from "vitest";
import { ordinal, placeRowWords, reasonNow, reasonSaved, tripAnswerWords, type PlaceFacts } from "./words";

// The words of the world-clock screen: the row under each clock, and its sheet.

const place = (facts: Partial<PlaceFacts>): PlaceFacts => ({ name: "London", reason: "keep", note: null, who: null, trip: null, ...facts });

describe("the row under a clock", () => {
  it("says home is home, with who her plans put there", () => {
    expect(placeRowWords(place({ name: "Minneapolis", reason: "home" }))).toEqual({ icon: "home", label: "Home", value: "You’re here", sub: "Always first. It follows your home city." });
    expect(placeRowWords(place({ reason: "home", who: "You and 4 others" })).value).toBe("You and 4 others");
  });

  it("shows her own words for who is there, and nothing more", () => {
    expect(placeRowWords(place({ reason: "people", note: "Megan · until June", who: "All 9 of you, Dec 19" }))).toEqual({ icon: "people", label: "Who’s there", value: "Megan · until June", sub: null });
  });

  it("says which trip a plan's place is here for, and that it leaves a week after", () => {
    const row = placeRowWords(place({ name: "Orlando", reason: "trip", who: "All 9 of you, Dec 19", trip: { title: "Hartley Family Christmas", over: false } }));
    expect(row).toEqual({ icon: "trip", label: "Who’s there", value: "All 9 of you, Dec 19", sub: "Here for Hartley Family Christmas, and for a week after." });
    // A trip with nobody in it yet still says why the place is there.
    expect(placeRowWords(place({ reason: "trip", trip: { title: "Lisbon", over: false } })).value).toBe("Nobody yet");
  });

  it("says a kept place has people from her plans, or nobody named yet", () => {
    expect(placeRowWords(place({ who: "Megan" }))).toEqual({ icon: "people", label: "Who’s there", value: "Megan", sub: "From your plans" });
    expect(placeRowWords(place({}))).toEqual({ icon: "keep", label: "Who’s there", value: "Nobody named yet", sub: null });
  });
});

describe("the sheet", () => {
  it("says how things stand now, in one sentence", () => {
    expect(reasonNow(place({ reason: "people", note: "Megan" }))).toBe("Right now it says “Megan”.");
    expect(reasonNow(place({ reason: "trip", trip: { title: "Christmas", over: false } }))).toBe("Right now it is here for Christmas, and leaves a week after it.");
    expect(reasonNow(place({}))).toBe("Right now it is a place you keep.");
  });

  it("offers the trip that goes there, warns when that trip is over, and points to planning one when none does", () => {
    expect(tripAnswerWords(place({ trip: { title: "Christmas", over: false } }))).toEqual({ sub: "Christmas. It leaves a week after the trip", canTie: true });
    expect(tripAnswerWords(place({ trip: { title: "Christmas", over: true } }))).toEqual({ sub: "Christmas is over, so it would leave your clocks now", canTie: true });
    expect(tripAnswerWords(place({}))).toEqual({ sub: "None goes there yet. Plan one", canTie: false });
  });

  it("says what was saved, beside the row", () => {
    expect(reasonSaved("London", "people", "Megan")).toBe("Saved. The London clock now says Megan.");
    expect(reasonSaved("Orlando", "trip", "Christmas")).toBe("Saved. Orlando is here for Christmas, and leaves a week after it.");
    expect(reasonSaved("Orlando", "keep")).toBe("Saved. Orlando stays until you remove it.");
  });
});

it("counts places as people say them", () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(ordinal)).toEqual(["first", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st"]);
});
