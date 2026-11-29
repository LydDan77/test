import { describe, expect, it } from "vitest";
import { matchName } from "./names";

const people = [{ name: "Ruth Hartley" }, { name: "Walt Hartley" }, { name: "Chris Okafor" }, { name: "Christine Élan" }, { name: "Chris Hartley" }, { name: "Dana" }];

describe("matchName", () => {
  it("finds a person by their whole name, whatever the capitals, accents, order and spaces", () => {
    expect(matchName("ruth hartley", people)).toEqual({ kind: "one", person: people[0] });
    expect(matchName("  WALT   hartley ", people)).toEqual({ kind: "one", person: people[1] });
    expect(matchName("Hartley, Ruth", people)).toEqual({ kind: "one", person: people[0] });
    expect(matchName("christine elan", people)).toEqual({ kind: "one", person: people[3] });
    expect(matchName("Chris Okafor", people)).toEqual({ kind: "one", person: people[2] });
  });

  it("never matches a prefix, and never a first name alone when the list has the whole name (S1)", () => {
    for (const typed of ["ru", "rut", "ruth", "Ruth H", "chris o", "wa", "hartley", "chris", "christine"]) {
      expect(matchName(typed, people), typed).toEqual({ kind: "none" });
    }
  });

  it("takes a first name when that is all the list has, with or without a family name after it", () => {
    expect(matchName("Dana", people)).toEqual({ kind: "one", person: people[5] });
    expect(matchName("dana hartley", people)).toEqual({ kind: "one", person: people[5] });
    // … but never as one guess among several in the same try.
    expect(matchName("mary dana", people)).toEqual({ kind: "none" });
    expect(matchName("da", people)).toEqual({ kind: "none" });
  });

  it("does not let one try carry a list of guesses", () => {
    expect(matchName("ruth hartley okafor", people)).toEqual({ kind: "none" });
    expect(matchName("ruth walt chris dana june lydia hartley", people)).toEqual({ kind: "none" });
  });

  it("prefers the person whose whole name was typed over one known by a first name", () => {
    const two = [{ name: "Ruth" }, { name: "Ruth Hartley" }];
    expect(matchName("Ruth Hartley", two)).toEqual({ kind: "one", person: two[1] });
    expect(matchName("ruth", two)).toEqual({ kind: "one", person: two[0] });
  });

  it("asks for more when a name fits several people", () => {
    const twins = [{ name: "Chris" }, { name: "Chris" }, { name: "Dana" }];
    expect(matchName("chris", twins)).toEqual({ kind: "several" });
  });

  it("ignores an emoji, punctuation and a title in front of the name (F30)", () => {
    const family = [{ name: "Grandma June 🎂" }, { name: "D’Arcy O'Neil" }, { name: "Dr. Omar Haddad" }];
    expect(matchName("June", family)).toEqual({ kind: "one", person: family[0] });
    expect(matchName("grandma june", family)).toEqual({ kind: "one", person: family[0] });
    expect(matchName("d'arcy o’neil", family)).toEqual({ kind: "one", person: family[1] });
    expect(matchName("Omar Haddad", family)).toEqual({ kind: "one", person: family[2] });
    expect(matchName("grandma", family)).toEqual({ kind: "none" });
  });

  it("finds nobody for a stranger, a single letter or nothing", () => {
    expect(matchName("Ignatius", people)).toEqual({ kind: "none" });
    expect(matchName("r", people)).toEqual({ kind: "none" });
    expect(matchName("   ", people)).toEqual({ kind: "none" });
    expect(matchName("!!!", people)).toEqual({ kind: "none" });
  });
});
