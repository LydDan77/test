import { describe, expect, it } from "vitest";
import { replySaid } from "./reply-words";

// What is said, once, the moment a guest's reply has been saved (finding A6): the words of the
// toast, and whether it leads with the lit star (somebody is coming) or a tick.

const members = [
  { id: "ruth", first: "Ruth" },
  { id: "walt", first: "Walt" },
];

describe("replySaid", () => {
  it("says who is coming, with the star, when everyone said yes", () => {
    expect(replySaid(members, { ruth: "yes", walt: "yes" })).toEqual({ text: "You’re coming, Ruth and Walt.", star: true });
    expect(replySaid([members[0]], { ruth: "yes" })).toEqual({ text: "You’re coming, Ruth.", star: true });
  });

  it("says it kindly, with a tick and no star, when nobody can make it", () => {
    expect(replySaid(members, { ruth: "no", walt: "no" })).toEqual({ text: "Sorry you can’t make it, Ruth and Walt.", star: false });
  });

  it("names whoever is coming when the household is split, and only says it is saved for a maybe", () => {
    expect(replySaid(members, { ruth: "yes", walt: "no" })).toEqual({ text: "Ruth is coming. Your reply is saved.", star: true });
    expect(replySaid(members, { ruth: "maybe", walt: "maybe" })).toEqual({ text: "Your reply is saved.", star: false });
  });

  it("only speaks for the people who were answered for, and never fails on an id it does not know", () => {
    expect(replySaid(members, { ruth: "yes" })).toEqual({ text: "You’re coming, Ruth.", star: true });
    expect(replySaid(members, { stranger: "yes" })).toEqual({ text: "Your reply is saved.", star: false });
    expect(replySaid([], {})).toEqual({ text: "Your reply is saved.", star: false });
  });
});
