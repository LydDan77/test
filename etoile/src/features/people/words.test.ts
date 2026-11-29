import { describe, expect, it } from "vitest";
import type { PlanData } from "@/lib/plan-data";
import {
  comingSentence,
  dietFieldText,
  dietText,
  firstName,
  firstNamesOf,
  householdNameFor,
  inviteMessage,
  nudgeMessage,
  plainName,
  readContact,
  readDiet,
  readFlight,
  replyWords,
  splitPastedNames,
  whatGoesWith,
} from "./words";

const WORDS = { people: "guests" };

describe("comingSentence", () => {
  const person = (name: string, reply: "yes" | "no" | "maybe" | "invited" | "not_invited") => ({ name, reply });

  it("says how many are coming and who has not replied", () => {
    const people = [
      ...["Lydia", "Rob", "Theo", "June", "Wes", "Ruth", "Walt"].map((name) => person(`${name} Hartley`, "yes")),
      person("Dana Hartley", "invited"),
      person("Chris Okafor", "invited"),
    ];
    expect(comingSentence(people, WORDS)).toEqual({ title: "7 of 9 are coming.", lead: "Dana and Chris haven’t replied." });
  });

  it("uses one person's grammar for one person", () => {
    expect(comingSentence([person("Lydia", "yes"), person("Tom", "invited"), person("Ben", "no")], WORDS)).toEqual({
      title: "1 of 3 is coming.",
      lead: "Tom hasn’t replied. Ben can’t make it.",
    });
  });

  it("tells people who were never sent the page from people who have not answered", () => {
    const sentence = comingSentence([person("Lydia", "yes"), person("Ruth", "not_invited"), person("Walt", "not_invited")], WORDS);
    expect(sentence.lead).toBe("Ruth and Walt haven’t been sent the page yet.");
  });

  it("counts instead of naming a long list, and has words for nobody and for everyone", () => {
    const many = [person("Lydia", "yes"), ...["A", "B", "C", "D"].map((name) => person(name, "invited"))];
    expect(comingSentence(many, WORDS).lead).toBe("4 people haven’t replied.");
    expect(comingSentence([], WORDS).title).toBe("Nobody is on the list yet.");
    expect(comingSentence([person("Lydia", "yes")], WORDS).title).toBe("It’s just you so far.");
    expect(comingSentence([person("Lydia", "yes")], WORDS, { justOne: true }).title).toBe("It’s just you.");
    expect(comingSentence([person("Lydia", "yes"), person("Rob", "yes"), person("Theo", "yes")], WORDS)).toEqual({ title: "All 3 are coming.", lead: "Everyone has replied." });
    expect(comingSentence([person("Lydia", "yes"), person("Rob", "maybe")], WORDS).lead).toBe("Rob is a maybe.");
  });
});

describe("replyWords", () => {
  it("gives every reply a word and a shape", () => {
    expect(replyWords("yes")).toEqual({ label: "Coming", shape: "done", waiting: false });
    expect(replyWords("no")).toMatchObject({ label: "Can’t make it", shape: "none" });
    expect(replyWords("maybe")).toMatchObject({ label: "Maybe", shape: "going" });
    expect(replyWords("invited")).toMatchObject({ label: "No reply yet", shape: "wait", waiting: true });
    // Not sent the page yet is its own state, with the trip's own words for it (F31).
    expect(replyWords("not_invited")).toMatchObject({ label: "Not asked yet", shape: "wait", waiting: true });
  });
});

describe("splitPastedNames", () => {
  it("leaves one name per line alone", () => {
    expect(splitPastedNames("Ruth Hartley\nWalt Hartley\n")).toBe("Ruth Hartley\nWalt Hartley");
  });

  it("keeps a line one person, whatever punctuation is in it (T10)", () => {
    // A semicolon is never a separator: this used to become three people.
    expect(splitPastedNames('Robert"); DROP TABLE people;--')).toBe('Robert"); DROP TABLE people;--');
    expect(splitPastedNames("John Smith, Jr.")).toBe("John Smith Jr.");
    expect(splitPastedNames("Dana Hartley, dana@example.com")).toBe("Dana Hartley, dana@example.com");
    expect(splitPastedNames("Dana Hartley; dana@example.com")).toBe("Dana Hartley; dana@example.com");
  });

  it("turns “Last, First” round, and takes two first names at a family get-together as two people", () => {
    expect(splitPastedNames("Hartley, Megan")).toBe("Megan Hartley");
    expect(splitPastedNames("Hartley, Megan Anne\nOkafor, Chris")).toBe("Megan Anne Hartley\nChris Okafor");
    expect(splitPastedNames("Ruth, Walt", { family: true })).toBe("Ruth\nWalt");
    expect(splitPastedNames("Hartley, Megan Anne", { family: true })).toBe("Megan Anne Hartley");
  });

  it("reads three or more parts, and two whole names, as a list of people", () => {
    expect(splitPastedNames("Ruth, Walt, Dana")).toBe("Ruth\nWalt\nDana");
    expect(splitPastedNames("Ruth Hartley, Walt Hartley")).toBe("Ruth Hartley\nWalt Hartley");
  });

  it("reads 'Ruth and Walt Hartley' as two Hartleys, and drops numbering", () => {
    expect(splitPastedNames("Ruth and Walt Hartley")).toBe("Ruth Hartley\nWalt Hartley");
    expect(splitPastedNames("Dana Hartley & Chris Okafor")).toBe("Dana Hartley\nChris Okafor");
    expect(splitPastedNames("1. Ruth\n2) Walt")).toBe("Ruth\nWalt");
  });
});

describe("householdNameFor", () => {
  it("names a family household after its family name", () => {
    expect(householdNameFor(["Ruth Hartley", "Walt Hartley"], { party: "household", family: true })).toBe("Hartley household");
  });

  it("names everyone else after the people", () => {
    expect(householdNameFor(["Megan Cole"], { party: "household", family: true })).toBe("Megan Cole");
    expect(householdNameFor(["Dana Hartley", "Chris Okafor"], { party: "household", family: true })).toBe("Dana and Chris");
    expect(householdNameFor(["Ruth Hartley", "Walt Hartley"], { party: "group", family: false })).toBe("Ruth and Walt");
    expect(householdNameFor(["A One", "B Two", "C Three", "D Four"], { party: "team", family: false })).toBe("A’s team");
  });
});

describe("a name with a picture or a title in it (F30)", () => {
  it("never names a household after an emoji", () => {
    expect(householdNameFor(["Grandma June 🎂"], { party: "household", family: true })).toBe("Grandma June");
    expect(householdNameFor(["June Kowalski 🎂", "Dan Kowalski"], { party: "household", family: true })).toBe("Kowalski household");
    expect(householdNameFor(["Mia 🦄", "Sam ⚽"], { party: "household", family: true })).toBe("Mia and Sam");
  });

  it("calls “Grandma June” Grandma June, not Grandma", () => {
    expect(firstName("Grandma June 🎂")).toBe("Grandma June");
    expect(firstName("Ruth Hartley")).toBe("Ruth");
    expect(firstName("Dr. Omar Haddad")).toBe("Dr. Omar");
    expect(firstName("Grandma")).toBe("Grandma");
    expect(firstNamesOf([{ name: "Grandma June 🎂" }, { name: "Grandma Rose" }])).toEqual(["Grandma June", "Grandma Rose"]);
    expect(plainName("Grandma June 🎂")).toBe("Grandma June");
    expect(plainName("D’Arcy O'Neil")).toBe("D’Arcy O'Neil");
  });
});

describe("readContact", () => {
  it("tells a phone number from an email", () => {
    expect(readContact(" 206-555-0113 ")).toEqual({ email: null, phone: "206-555-0113" });
    expect(readContact("Ruth@Example.com")).toEqual({ email: "ruth@example.com", phone: null });
    expect(readContact("")).toEqual({ email: null, phone: null });
  });

  it("refuses what is neither", () => {
    expect(readContact("call me")).toBe("invalid");
    expect(readContact("ruth@")).toBe("invalid");
    expect(readContact("12")).toBe("invalid");
  });
});

describe("readDiet", () => {
  it("turns the needs the food tools know into tags", () => {
    expect(readDiet("nuts, vegetarian")).toEqual({ tags: ["nut_allergy", "vegetarian"], note: null });
    expect(readDiet("Gluten-free")).toEqual({ tags: ["gluten_free"], note: null });
    expect(readDiet("allergic to shellfish")).toEqual({ tags: ["shellfish_allergy"], note: null });
  });

  it("keeps anything more in the person's own words", () => {
    expect(readDiet("Tree nuts and peanuts. Carries an EpiPen.")).toEqual({ tags: ["nut_allergy"], note: "Tree nuts and peanuts. Carries an EpiPen." });
    expect(readDiet("No cilantro")).toEqual({ tags: ["other"], note: "No cilantro" });
  });

  it("reads nothing as nothing", () => {
    expect(readDiet("  ")).toEqual({ tags: [], note: null });
    expect(readDiet("None")).toEqual({ tags: [], note: null });
  });

  it("comes back the same after being shown and saved again", () => {
    for (const text of ["nuts, vegetarian", "Tree nuts and peanuts. Carries an EpiPen.", "No cilantro", "kosher"]) {
      const first = readDiet(text);
      const again = readDiet(dietFieldText({ dietaryTags: first.tags, dietaryNote: first.note }));
      expect(again).toEqual(first);
    }
  });
});

describe("dietText", () => {
  it("shows the tags, with the person's own words under them", () => {
    expect(dietText({ dietaryTags: ["vegetarian"], dietaryNote: null })).toEqual({ value: "Vegetarian", note: null });
    expect(dietText({ dietaryTags: ["nut_allergy"], dietaryNote: "Carries an EpiPen." })).toEqual({ value: "Nut allergy", note: "Carries an EpiPen." });
    expect(dietText({ dietaryTags: ["other"], dietaryNote: "No cilantro" })).toEqual({ value: "No cilantro", note: null });
    expect(dietText({ dietaryTags: [], dietaryNote: null })).toBeNull();
  });
});

describe("readFlight", () => {
  it("splits an airline and a number however they were typed", () => {
    expect(readFlight("AS 1054")).toEqual({ carrier: "AS", number: "1054" });
    expect(readFlight("as1054")).toEqual({ carrier: "AS", number: "1054" });
    expect(readFlight("Alaska 1054")).toEqual({ carrier: "Alaska", number: "1054" });
    expect(readFlight("the morning one")).toEqual({ carrier: null, number: "the morning one" });
    expect(readFlight("")).toEqual({ carrier: null, number: null });
  });
});

describe("the words to send", () => {
  const input = { template: "family_event" as const, title: "Hartley Family Christmas", names: ["Dana Hartley", "Chris Okafor"], url: "https://example.test/hartley-christmas/g/abc" };

  it("writes the invitation with the household's own link on its own line", () => {
    const text = inviteMessage(input);
    expect(text).toContain("Hi Dana and Chris, here’s our page for Hartley Family Christmas.");
    expect(text.endsWith("\nhttps://example.test/hartley-christmas/g/abc")).toBe(true);
    expect(text).not.toContain("!");
  });

  it("writes a nudge, with the day replies are wanted by", () => {
    const text = nudgeMessage({ ...input, replyBy: "2026-12-05" });
    expect(text).toContain("a quick nudge about Hartley Family Christmas");
    expect(text).toContain("by Dec 5");
    expect(text.endsWith("\nhttps://example.test/hartley-christmas/g/abc")).toBe(true);
  });

  it("has no family language at work, and greets a large household as one", () => {
    const text = inviteMessage({ ...input, template: "work", names: ["A", "B", "C", "D"] });
    expect(text.startsWith("Hi all, here’s the page for")).toBe(true);
    expect(text).not.toMatch(/family|our page/);
  });
});

describe("whatGoesWith", () => {
  const person = (id: string, name: string) => ({ id, name }) as PlanData["people"][number];
  const base = {
    people: [person("p1", "Ruth Hartley"), person("p2", "Walt Hartley")],
    bookings: [] as PlanData["bookings"],
    arrivals: [] as PlanData["arrivals"],
    tasks: [] as PlanData["tasks"],
    expenses: [] as PlanData["expenses"],
    settlements: [] as PlanData["settlements"],
  };

  it("says what leaves with a person, and nothing blocks it", () => {
    const data = {
      ...base,
      bookings: [
        { status: "booked", personIds: ["p1", "p2"], details: { kind: "flight", segments: [] } },
        { status: "booked", personIds: [], details: { kind: "lodging", rooms: [{ label: "Garden room", personIds: ["p1"] }] } },
        { status: "cancelled", personIds: ["p1"], details: { kind: "meal" } },
      ] as unknown as PlanData["bookings"],
      tasks: [{ assigneePersonId: "p1", claimedByPersonId: null }] as unknown as PlanData["tasks"],
      arrivals: [{ driverPersonId: "p1" }] as unknown as PlanData["arrivals"],
    };
    const goes = whatGoesWith(data, ["p1"]);
    expect(goes.blocked).toBeNull();
    expect(goes.lines).toEqual([
      "Their reply and everything you noted about them.",
      "Ruth comes off 2 bookings. The bookings themselves stay.",
      "1 thing Ruth was doing or bringing goes back to nobody.",
      "1 airport pickup loses its driver.",
    ]);
  });

  it("is blocked by money, and names who", () => {
    const data = {
      ...base,
      expenses: [{ paidByPersonId: "p2", split: { method: "none", parts: [] } }] as unknown as PlanData["expenses"],
    };
    const goes = whatGoesWith(data, ["p1", "p2"], { household: true });
    expect(goes.blocked).toBe("Walt has payments recorded in Money. Sort those out there first.");
    expect(goes.lines[0]).toBe("Their replies, their private link and how they arrive.");
  });
});
