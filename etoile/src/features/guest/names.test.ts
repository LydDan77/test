import { describe, expect, it } from "vitest";
import { matchName } from "./names";

const people = [{ name: "Ruth Hartley" }, { name: "Walt Hartley" }, { name: "Chris Okafor" }, { name: "Christine Élan" }, { name: "Chris Hartley" }, { name: "Dana" }];

describe("matchName", () => {
  it("finds one person by first name, whatever the capitals, accents and spaces", () => {
    expect(matchName("ruth", people)).toEqual({ kind: "one", person: people[0] });
    expect(matchName("  WALT   hartley ", people)).toEqual({ kind: "one", person: people[1] });
    expect(matchName("christine elan", people)).toEqual({ kind: "one", person: people[3] });
    expect(matchName("Dana", people)).toEqual({ kind: "one", person: people[5] });
  });

  it("takes a first name and the start of the last", () => {
    expect(matchName("Ruth H", people)).toEqual({ kind: "one", person: people[0] });
    expect(matchName("chris o", people)).toEqual({ kind: "one", person: people[2] });
  });

  it("asks for more when a name fits several people", () => {
    expect(matchName("chris", people)).toEqual({ kind: "several" });
    expect(matchName("hartley", people)).toEqual({ kind: "none" });
  });

  it("means Chris, not Christine, when only one person is called exactly that", () => {
    const two = [{ name: "Chris Okafor" }, { name: "Christine Élan" }];
    expect(matchName("chris", two)).toEqual({ kind: "one", person: two[0] });
  });

  it("finds nobody for a stranger, a single letter or nothing", () => {
    expect(matchName("Ignatius", people)).toEqual({ kind: "none" });
    expect(matchName("r", people)).toEqual({ kind: "none" });
    expect(matchName("   ", people)).toEqual({ kind: "none" });
    expect(matchName("!!!", people)).toEqual({ kind: "none" });
  });
});
