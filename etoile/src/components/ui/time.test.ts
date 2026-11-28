import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { clockOptionsFor } from "@/lib/time";
import { Time, timeParts } from "./time";

// 9:30 AM in Minneapolis on Sat Dec 19, 2026 (CST, UTC−6); 4:30 PM in Orlando.
const AT = "2026-12-19T15:30:00Z";
const AFTERNOON = "2026-12-19T21:30:00Z";
const HOME = "America/Chicago";
const ORLANDO = "America/New_York";

const user = (timeStyle: "12h_with_24h" | "12h" | "24h", militaryStyle: "1441" | "14:41" = "1441", show24hEverywhere = false) => ({ timeStyle, militaryStyle, show24hEverywhere });

describe("timeParts", () => {
  it("a time standing on its own is shown both ways", () => {
    expect(timeParts(AT, HOME, clockOptionsFor(null, "clock"))).toEqual({
      time: "9:30",
      period: "AM",
      military: "0930",
      zone: "CST",
      spoken: "9:30 AM, 0930 in 24-hour time",
      iso: "2026-12-19T15:30:00.000Z",
    });
    expect(timeParts(AFTERNOON, ORLANDO, clockOptionsFor(null, "clock"))).toMatchObject({ time: "4:30", period: "PM", military: "1630", zone: "EST" });
  });

  it("a time inside a sentence is written once, unless the person asked for 24-hour time everywhere", () => {
    expect(timeParts(AT, HOME, clockOptionsFor(null, "elsewhere"))).toMatchObject({ time: "9:30", period: "AM", military: null, spoken: "9:30 AM" });
    expect(timeParts(AT, HOME, clockOptionsFor(user("12h_with_24h", "1441", true), "elsewhere"))).toMatchObject({ military: "0930" });
  });

  it("follows the person's time style", () => {
    expect(timeParts(AFTERNOON, ORLANDO, clockOptionsFor(user("12h_with_24h", "14:41"), "clock"))).toMatchObject({ time: "4:30", period: "PM", military: "16:30" });
    expect(timeParts(AFTERNOON, ORLANDO, clockOptionsFor(user("12h"), "clock"))).toMatchObject({ time: "4:30", period: "PM", military: null });
    expect(timeParts(AFTERNOON, ORLANDO, clockOptionsFor(user("24h", "14:41"), "clock"))).toMatchObject({ time: "16:30", period: null, military: null, spoken: "16:30" });
    expect(timeParts(AFTERNOON, ORLANDO, clockOptionsFor(user("24h", "1441"), "clock"))).toMatchObject({ time: "1630", period: null, military: null });
  });

  it("midnight is 12:00 AM and 0000", () => {
    expect(timeParts("2026-12-20T06:00:00Z", HOME, clockOptionsFor(null, "clock"))).toMatchObject({ time: "12:00", period: "AM", military: "0000" });
  });

  it("refuses a time with no zone information, like the time library", () => {
    expect(() => timeParts("2026-12-19T09:30", HOME)).toThrow(RangeError);
  });
});

describe("<Time>", () => {
  const html = (props: Parameters<typeof Time>[0]) => renderToStaticMarkup(createElement(Time, props));
  /** What a screen reader is given: the element's text without anything inside an aria-hidden element. */
  const spokenText = (markup: string) => {
    let hidden = 0;
    const depth: boolean[] = [];
    let out = "";
    for (const piece of markup.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi)) {
      const [, closing, , attributes, text] = piece;
      if (text !== undefined) {
        if (hidden === 0) out += text;
      } else if (closing) {
        if (depth.pop()) hidden -= 1;
      } else {
        const hides = /aria-hidden="true"/.test(attributes);
        depth.push(hides);
        if (hides) hidden += 1;
      }
    }
    return out.replace(/\u00a0/g, " ").trim();
  };

  it("inline: one <time>, the words joined so they cannot break", () => {
    const out = html({ at: AT, tz: HOME });
    expect(out).toMatch(/^<time datetime="2026-12-19T15:30:00\.000Z"/i);
    expect(out.match(/<time/g)?.length).toBe(1);
    expect(out).toContain("9:30 AM");
    expect(out).not.toContain("0930");
    // the words are the element's own text: nothing is hidden, nothing needs a label
    expect(out).not.toContain("aria-");
  });

  it("inline, for someone who asked for the 24-hour time everywhere: beside it, in the mono face", () => {
    const out = html({ at: AT, tz: HOME, user: user("12h_with_24h", "1441", true) });
    expect(out).toContain("9:30 AM");
    expect(out).toMatch(/font-code[^>]*>0930</);
    // one of the ten sizes, in supporting ink: never an eleventh size, never a faded colour
    expect(out).toMatch(/font-code text-15 [^"]*text-ink-2/);
    expect(out).not.toMatch(/text-\[|opacity/);
    // said once, as a sentence, in words a screen reader can reach
    expect(spokenText(out)).toBe("9:30 AM, 0930 in 24-hour time");
  });

  it("lockup: the 12-hour time, AM or PM, and the 24-hour time beneath in the mono face", () => {
    const out = html({ at: AT, tz: HOME, variant: "lockup", size: "l" });
    // the one lockup, at the size of the one big time (the rules are in sky.css)
    expect(out).toMatch(/^<time class="sk-lockup sk-lockup-xl sk-lockup-fixed/);
    expect(out).toMatch(/>AM</);
    expect(out).toMatch(/class="sk-mil">0930</);
    // What is drawn is hidden from a screen reader: both rows of digits.
    expect(out.match(/aria-hidden="true"/g)?.length).toBe(2);
  });

  it("a time standing on its own is said in words inside the <time>, never by a label", () => {
    for (const size of ["s", "m", "l"] as const) {
      const out = html({ at: AT, tz: HOME, variant: "lockup", size });
      // aria-label is not allowed on <time>: a reader that follows the rules would say nothing
      expect(out).not.toContain("aria-label");
      expect(spokenText(out)).toBe("9:30 AM, 0930 in 24-hour time");
      expect(out).toContain('<span class="sr-only">9:30 AM, 0930 in 24-hour time</span>');
    }
    // in a style with no second line, the words are the 12-hour time alone
    expect(spokenText(html({ at: AFTERNOON, tz: ORLANDO, variant: "lockup", user: user("12h") }))).toBe("4:30 PM");
  });

  it("lockup with the zone, and a lockup in a style with no second line", () => {
    expect(html({ at: AFTERNOON, tz: ORLANDO, variant: "lockup", zone: true })).toMatch(/>1630 EST</);
    const only12 = html({ at: AFTERNOON, tz: ORLANDO, variant: "lockup", user: user("12h") });
    expect(only12).not.toContain("sk-mil");
    const only24 = html({ at: AFTERNOON, tz: ORLANDO, variant: "lockup", user: user("24h", "14:41") });
    expect(only24).toContain("16");
    expect(only24).not.toMatch(/>PM</);
  });
});
