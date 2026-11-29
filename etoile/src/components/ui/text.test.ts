import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { countWord, keepTogether, thingsLeft, tidy } from "./text";

const NBSP = " ";

describe("keepTogether", () => {
  it("joins a month to its day and a time to AM or PM", () => {
    expect(keepTogether("Book by Dec 5. Leave before 10 AM or after 8 PM.")).toBe(`Book by Dec${NBSP}5. Leave before 10${NBSP}AM or after 8${NBSP}PM.`);
    expect(keepTogether("Sat Dec 19, 4:30 PM")).toBe(`Sat${NBSP}Dec${NBSP}19, 4:30${NBSP}PM`);
    expect(keepTogether("Thu Jan 28 to Sun Jan 31")).toBe(`Thu${NBSP}Jan${NBSP}28 to Sun${NBSP}Jan${NBSP}31`);
    expect(keepTogether("The Sun Dec crossword, and Mon May be late")).toBe("The Sun Dec crossword, and Mon May be late");
    expect(keepTogether("Jan 12–15 and March 3")).toBe(`Jan${NBSP}12–15 and March${NBSP}3`);
  });

  it("leaves everything else alone", () => {
    expect(keepTogether("Decide later. 3 people are coming. AM radio.")).toBe("Decide later. 3 people are coming. AM radio.");
    expect(keepTogether("")).toBe("");
  });
});

describe("tidy", () => {
  it("reaches into plain elements and fragments, and leaves components alone", () => {
    const Component = ({ text }: { text: string }) => createElement("i", null, text);
    const node = createElement(Fragment, null, createElement("strong", null, "Book the minivan by Dec 5."), " Ordering opens Dec 12 at 9 AM.", createElement(Component, { text: "Dec 5" }));
    expect(renderToStaticMarkup(createElement("p", null, tidy(node)))).toBe(
      `<p><strong>Book the minivan by Dec${NBSP}5.</strong> Ordering opens Dec${NBSP}12 at 9${NBSP}AM.<i>Dec 5</i></p>`,
    );
  });

  it("passes through what is not text", () => {
    expect(tidy(null)).toBeNull();
    expect(tidy(undefined)).toBeUndefined();
    expect(tidy(7)).toBe(7);
    expect(tidy(false)).toBe(false);
  });
});

describe("counts in words", () => {
  it("spells small counts and gives digits past twelve", () => {
    expect(countWord(0)).toBe("No");
    expect(countWord(2)).toBe("Two");
    expect(countWord(9)).toBe("Nine");
    expect(countWord(12)).toBe("Twelve");
    expect(countWord(13)).toBe("13");
    expect(countWord(-1)).toBe("-1");
    expect(countWord(2.5)).toBe("2.5");
  });

  it("says how many things are left", () => {
    expect(thingsLeft(1)).toBe("1 thing left");
    expect(thingsLeft(3)).toBe("3 things left");
    expect(thingsLeft(0)).toBe("0 things left");
  });
});
