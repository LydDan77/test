// What the sky's components put in the document, and that the server's markup is exactly what
// the browser draws first.
//
// A hydration mismatch is the browser's first render differing from the HTML the server sent.
// These components would differ if anything in a first render read the wall clock, the
// machine's time zone or locale, or a random number. So every component here is rendered in
// three "worlds" (three wall-clock moments, in three time zones) and must give the same markup
// in each: the server is one world and the browser is another. A ticking clock uses
// useSyncExternalStore, whose server snapshot (what React also uses for the hydrating render)
// is the `now` it was given, never the machine's time.
//
// How they look is checked by eye, against the drawings, at /dev/sky.

import { readFileSync } from "node:fs";
import type { Route } from "next";
import { fileURLToPath } from "node:url";
import { createElement as h, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOME_TZ, KEPT, NOW, PLACES, SEEDS, WHEN, christmasPeople, christmasThings, kickoffThings, proofThings, reading } from "@/app/dev/sky/samples";
import { PRESETS, pendingStars } from "@/lib/constellation";
import { SKY_PRESETS, drawSky } from "@/lib/sky";
import {
  AddPlacePane,
  AfterCard,
  ClockPane,
  Constellation,
  ConstellationFigure,
  FigurePlate,
  FirstRunPlate,
  HomePlate,
  InvitationPlate,
  KeepsakeCard,
  LeavePlate,
  NowClock,
  PlacePicture,
  PlanThumbnail,
  Sky,
  SkyStill,
  SmallSky,
  TripCover,
  WorldClock,
  YourSky,
  YourSkyEmpty,
  YourSkyStrip,
  afterCardLine,
} from "./index";
import { KEEPSAKE_SIZE, keepsakeSvg } from "./keepsake-image";

/** Three machines: where the drawn screens are pinned, a phone in Tokyo years later, and the far side of the date line on a leap day. */
const WORLDS: [string, string][] = [
  ["2026-11-26T20:41:30Z", "America/Chicago"],
  ["2031-06-03T03:07:10Z", "Asia/Tokyo"],
  ["2024-02-29T10:59:59Z", "Pacific/Kiritimati"],
];
const ZONE_AT_START = process.env.TZ;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  if (ZONE_AT_START === undefined) delete process.env.TZ;
  else process.env.TZ = ZONE_AT_START;
});

/** The markup in each world. */
function everywhere(make: () => ReactElement): string[] {
  return WORLDS.map(([now, zone]) => {
    vi.setSystemTime(new Date(now));
    process.env.TZ = zone;
    return renderToString(make());
  });
}
/** Rendered in every world, the markup is the same; returns it. */
function same(make: () => ReactElement): string {
  const [first, ...rest] = everywhere(make);
  for (const other of rest) expect(other).toBe(first);
  return first;
}
const count = (html: string, piece: string) => html.split(piece).length - 1;

const things = christmasThings();
const people = christmasPeople({ viewer: "tom" });
const allLit = christmasPeople({ tom: "lit", ben: "lit" });

/** Every component, as a screen would use it. */
const EVERY: Record<string, () => ReactElement> = {
  "ClockPane, live": () => h(ClockPane, { place: PLACES.minneapolis, home: true, homeTz: HOME_TZ, who: "You and the girls", reading: reading("Light snow", 27), now: NOW }),
  "ClockPane, frozen": () => h(ClockPane, { place: PLACES.tokyo, homeTz: HOME_TZ, who: "Ben", reading: reading("A few clouds", 48), now: NOW, frozen: true, href: "/you/clocks" as Route }),
  "ClockPane, last known": () => h(ClockPane, { place: PLACES.london, homeTz: HOME_TZ, who: "Megan", reading: reading("Light rain", 46, NOW, 51), now: NOW }),
  "ClockPane, estimated": () => h(ClockPane, { place: PLACES.orlando, homeTz: HOME_TZ, reading: null, now: NOW }),
  "ClockPane, before the time is known": () => h(ClockPane, { place: PLACES.tokyo, homeTz: HOME_TZ, who: "Ben" }),
  WorldClock: () =>
    h(
      WorldClock,
      null,
      h(ClockPane, { place: PLACES.minneapolis, home: true, homeTz: HOME_TZ, reading: reading("Light snow", 27), now: NOW }),
      h(ClockPane, { place: PLACES.orlando, homeTz: HOME_TZ, reading: reading("Clear", 74), now: NOW }),
      h(AddPlacePane, { href: "/you/clocks" as Route }),
    ),
  NowClock: () => h(NowClock, { place: PLACES.orlando, reading: reading("Clear", 74), now: NOW }),
  Constellation: () => h(Constellation, { seed: SEEDS.christmas, stars: things, ...PRESETS.home, caption: "Each thing you book lights a star.", href: "/trip" as Route, hrefLabel: "Open the trip", draw: true }),
  "Constellation, people": () => h(Constellation, { seed: SEEDS.christmas, stars: people, ...PRESETS.invitation, yours: "Yours" }),
  ConstellationFigure: () => h(ConstellationFigure, { seed: SEEDS.christmas, stars: things, ...PRESETS.thumbnail }),
  Sky: () => h(Sky, { width: 390, height: 468, options: { ...SKY_PRESETS.cover, name: "Orlando", kind: "palms", lat: 28.54, lon: -81.38, seed: 7, at: WHEN.christmasFirstNight, horizon: 0.8 } }),
  SkyStill: () => h(SkyStill, { width: 292, height: 208, options: { name: "Ely", kind: "pines", lat: 47.9, lon: -91.87, seed: 4, at: "2026-07-04T02:26:00Z", horizon: 0.74 } }),
  HomePlate: () =>
    h(HomePlate, {
      place: PLACES.orlando,
      night: WHEN.christmasFirstNight,
      seed: SEEDS.christmas,
      stars: things,
      href: "/hartley-christmas" as Route,
      name: "Hartley Family Christmas",
      where: "Orlando, Florida · Dec 19–27",
      meta: "9 people · 23 days to go",
      left: "3 things left",
      caption: "Each thing you book lights a star.",
      subject: "Your Christmas trip as a constellation",
      action: h("a", { href: "/car" }, "Find a minivan"),
      headingId: "h-hero",
    }),
  TripCover: () =>
    h(TripCover, { place: PLACES.orlando, night: WHEN.christmasFirstNight, seed: SEEDS.christmas, stars: things, name: "Hartley Family Christmas", where: "Orlando, Florida · Dec 19–27", count: { figure: 23, words: "days to go" } }),
  "TripCover, a city": () => h(TripCover, { place: PLACES.austin, night: WHEN.kickoffFirstNight, seed: SEEDS.kickoff, stars: kickoffThings(), name: "Q1 Sales Kickoff", where: "Austin, Texas · Jan 12–15", count: { figure: 47, words: "days to go" } }),
  InvitationPlate: () =>
    h(InvitationPlate, {
      place: { ...PLACES.orlando, extras: { house: true, lights: true } },
      night: WHEN.christmasEve,
      seed: SEEDS.christmas,
      stars: people,
      greeting: "Tom, you’re invited",
      title: "Hartley Family Christmas",
      when: "Dec 19–27 · Orlando, Florida",
      reply: h("button", { type: "button" }, "I’m coming"),
      note: "7 of 9 are coming so far.",
      moonLine: "There’ll be a full moon on Christmas Eve.",
    }),
  AfterCard: () => h(AfterCard, { place: PLACES.orlando, night: WHEN.christmasFirstNight, seed: SEEDS.christmas, stars: things, href: "/trip" as Route, label: "Your Christmas trip", title: "When it’s booked, the car’s star comes on." }, "That leaves two things."),
  LeavePlate: () => h(LeavePlate, { place: PLACES.orlando, night: WHEN.christmasFirstNight, seed: SEEDS.christmas, stars: allLit, at: "2026-12-19T15:30:00Z", tz: HOME_TZ, fromNow: "1 hr 18 min from now", reason: "Snow on the roads, so we added 15 minutes." }),
  FirstRunPlate: () => h(FirstRunPlate, { place: PLACES.minneapolis, night: WHEN.firstRunTonight }),
  PlanThumbnail: () => h(PlanThumbnail, { place: PLACES.austin, night: WHEN.kickoffFirstNight, seed: SEEDS.kickoff, stars: kickoffThings(), label: "Q1 Sales Kickoff" }),
  "PlanThumbnail, the family's page": () => h(PlanThumbnail, { size: "page", place: PLACES.orlando, night: WHEN.christmasEve, seed: SEEDS.christmas, stars: people }),
  PlacePicture: () => h(PlacePicture, { place: PLACES.orlando, noon: WHEN.christmasNoon }),
  SmallSky: () => h(SmallSky, { place: PLACES.minneapolis, at: NOW, weather: "snow" }, h("i", null)),
  KeepsakeCard: () => h(KeepsakeCard, { place: { ...PLACES.orlando, extras: { house: true, lights: true } }, night: WHEN.christmasEve, seed: SEEDS.christmas, stars: allLit, name: "Hartley Family Christmas", where: "Orlando, Florida · Dec 19–27, 2026", facts: "Nine of us." }),
  YourSky: () =>
    h(YourSky, {
      home: PLACES.minneapolis,
      kicker: "Welcome home, Lydia.",
      title: "Christmas is in your sky.",
      newest: { name: "Hartley Family Christmas", where: "Orlando, Florida · Dec 19–27, 2026", seed: SEEDS.christmas, stars: allLit },
      earlierTitle: "That makes seven.",
      earlier: KEPT,
    }),
  YourSkyEmpty: () => h(YourSkyEmpty, { home: PLACES.minneapolis }, "When a trip is over, its constellation is kept here for good."),
  YourSkyStrip: () => h(YourSkyStrip, { href: "/sky" as Route, home: PLACES.minneapolis, trips: KEPT, children: "Six trips so far." }),
};

describe("the server's markup is the browser's first render", () => {
  it("the worlds really are different machines", () => {
    const offsets = WORLDS.map(([now, zone]) => {
      vi.setSystemTime(new Date(now));
      process.env.TZ = zone;
      return `${Date.now()} ${new Date().getTimezoneOffset()}`;
    });
    // three different wall clocks, in three different zones
    expect(new Set(offsets.map((o) => o.split(" ")[0])).size).toBe(3);
    expect(new Set(offsets.map((o) => o.split(" ")[1])).size).toBe(3);
  });

  for (const [name, make] of Object.entries(EVERY)) {
    it(`${name}: the same markup whatever the machine's clock and time zone`, () => {
      const html = same(make);
      expect(html.length).toBeGreaterThan(40);
    });
  }

  it("no first render asks for a random number", () => {
    const random = vi.spyOn(Math, "random");
    for (const make of Object.values(EVERY)) renderToString(make());
    expect(random).not.toHaveBeenCalled();
  });

  it("rendering twice gives the same ids and the same picture", () => {
    for (const [name, make] of Object.entries(EVERY)) expect(renderToString(make()), name).toBe(renderToString(make()));
  });
});

describe("a clock", () => {
  it("shows the moment it was given, in the place's own zone: 2:41 PM, with 1441 beneath", () => {
    const html = same(EVERY["ClockPane, live"]);
    expect(html).toContain("Minneapolis");
    expect(html).toContain("You and the girls");
    expect(html).toMatch(/>2<span class="sk-colon">:<\/span>41</);
    expect(html).toContain(">PM<");
    expect(html).toContain(">1441<");
    expect(html).toContain("Light snow, 27°");
    // one sentence for a screen reader; the pieces themselves are hidden from it
    expect(html).toMatch(/aria-label="Minneapolis, home[^"]*2:41 PM[^"]*Light snow, 27°/);
  });

  it("says how far it is from home, and the day when the day differs", () => {
    const tokyo = same(EVERY["ClockPane, frozen"]);
    expect(tokyo).toContain("+15 hrs");
    expect(tokyo).toMatch(/>5<span class="sk-colon">:<\/span>41</);
    expect(tokyo).toContain(">0541<");
    expect(tokyo).toContain("Tomorrow");
    // it is a link when it is given somewhere to go
    expect(tokyo).toMatch(/^<a [^>]*href="\/you\/clocks"/);
  });

  it("says when a reading is last known, and leaves the weather out when there is none", () => {
    const lastKnown = same(EVERY["ClockPane, last known"]);
    expect(lastKnown).toContain("Light rain, 46°");
    expect(lastKnown).toMatch(/as of 7:50\sPM/);
    const estimated = same(EVERY["ClockPane, estimated"]);
    expect(estimated).not.toContain("sk-pane-wx");
    expect(estimated).not.toContain("°");
  });

  it("holds its place, with no time, until it knows the time", () => {
    const html = same(EVERY["ClockPane, before the time is known"]);
    expect(html).toContain("Tokyo");
    expect(html).toContain("––––");
    expect(html).not.toMatch(/\d<span class="sk-colon">/);
    // the lockup is there at its full size, so nothing moves when the time arrives
    expect(html).toContain("sk-lockup-12");
    expect(html).toContain("sk-lockup-24");
  });

  it("draws its sky as one still picture: no script runs per frame", () => {
    const html = same(EVERY["ClockPane, live"]);
    expect(count(html, "<svg")).toBeGreaterThanOrEqual(1);
    expect(html).not.toContain("<canvas");
    expect(html).not.toContain("<img");
    // nothing is fetched: no address but the SVG namespace
    expect(html.replace(/http:\/\/www\.w3\.org\/[a-z0-9/]+/g, "")).not.toMatch(/https?:\/\//);
  });

  it("'Right now in Orlando' carries its weather in a glass tag", () => {
    const html = same(EVERY.NowClock);
    expect(html).toContain("Right now in Orlando");
    expect(html).toContain("Clear, 74°");
    expect(html).toMatch(/>3<span class="sk-colon">:<\/span>41</);
    expect(html).toContain(">1541<");
  });
});

describe("a constellation", () => {
  it("is drawn on the server at the size it was designed for, with a star for each thing", () => {
    const html = same(EVERY.Constellation);
    expect(html).toContain('viewBox="0 0 330 188"');
    expect(count(html, "cs-star")).toBeGreaterThanOrEqual(things.length);
    // the gold tag is a real link to the thing that needs her, and the picture is a link to the trip
    expect(html).toContain("Car · needs you");
    expect(html).toContain('href="#car"');
    expect(html).toContain('href="/trip"');
    // and a screen reader gets one sentence that names every star
    expect(html).toContain("Seven stars are lit: Flights, Stay, Rides, Food, Send ahead, Schedule and Share page. Three are still dark: Car, Groceries and Who’s coming.");
    // something in it can be pressed, so it is a group, not one image
    expect(html).toMatch(/<svg[^>]*role="group"/);
    // …and is not told the same thing a second time as a list (finding A22)
    expect(count(html, "<li>")).toBe(0);
  });

  it("adds the plain list only when the sentence could not name every star", () => {
    const many = proofThings(11, 20, 14); // twenty things, fourteen still to do: more than a sentence names
    const html = renderToString(h(Constellation, { seed: 11, stars: many, ...PRESETS.cover }));
    expect(html).toContain("14 are still dark.");
    expect(count(html, "<li>")).toBe(20);
    // and never when the screen says the same list is right under the picture
    expect(count(renderToString(h(Constellation, { seed: 11, stars: many, ...PRESETS.cover, list: false })), "<li>")).toBe(0);
  });

  it("a guest's picture names people and has nothing to press", () => {
    const html = same(EVERY["Constellation, people"]);
    for (const name of ["Lydia", "Nora", "Ruth", "Megan", "Ben"]) expect(html).toContain(`>${name}<`);
    expect(html).toContain(">You<");
    expect(html).not.toContain("<a ");
  });

  it("a thumbnail has no names, no links and no script", () => {
    const html = same(EVERY.ConstellationFigure);
    expect(html).not.toContain("<text");
    expect(html).not.toContain("<a ");
  });
});

describe("a sky", () => {
  it("is the picture src/lib/sky draws, sent as markup", () => {
    const html = same(EVERY.SkyStill);
    const drawn = drawSky({ id: "x", width: 292, height: 208, name: "Ely", kind: "pines", lat: 47.9, lon: -91.87, seed: 4, at: "2026-07-04T02:26:00Z", horizon: 0.74 });
    // the same gradient stops, whatever id React gave it
    for (const [, colour] of drawn.state.stops) expect(html.toLowerCase()).toContain(colour.toLowerCase());
    expect(html).toContain('viewBox="0 0 292 208"');
  });

  it("is labelled for a screen reader, on a plate as on a clock", () => {
    const html = same(EVERY.HomePlate);
    expect(html).toContain("Hartley Family Christmas");
    expect(html).toContain("3 things left");
    expect(html).toContain("Find a minivan");
    expect(html).toContain('role="img" aria-label="The sky over Orlando, dusk"');
    expect(same(EVERY["ClockPane, live"])).toContain('aria-label="The sky over Minneapolis, afternoon"');
    // the falling snow is decoration
    expect(same(EVERY["ClockPane, live"])).toMatch(/class="sk-wx sk-wx-snow" aria-hidden="true"/);
  });
});

describe("every plate", () => {
  it("carries the words it was given", () => {
    expect(same(EVERY.TripCover)).toContain(">23<");
    expect(same(EVERY.TripCover)).toContain("days to go");
    expect(same(EVERY.InvitationPlate)).toContain("Tom, you’re invited");
    expect(same(EVERY.InvitationPlate)).toContain("There’ll be a full moon on Christmas Eve.");
    expect(same(EVERY.AfterCard)).toContain("When it’s booked, the car’s star comes on.");
    expect(same(EVERY.FirstRunPlate)).toContain("Every plan starts as a few stars.");
    expect(same(EVERY.KeepsakeCard)).toContain("Orlando, Florida · Dec 19–27, 2026");
    expect(same(EVERY.YourSkyStrip)).toContain("Six trips so far.");
    // a headline of two sentences stands on two lines (it used to break as "Nothing here / yet. It’s waiting.")
    expect(same(EVERY.YourSkyEmpty)).toContain('<h1><span class="sk-line">Nothing here yet. </span><span class="sk-line">It’s waiting. </span></h1>');
  });

  it("the after-card says one fixed line, and makes no promise about the count", () => {
    const card = (props: Record<string, unknown>, second?: string) => renderToString(h(AfterCard, { place: PLACES.orlando, night: WHEN.christmasFirstNight, seed: SEEDS.christmas, stars: things, href: "/trip" as Route, ...props }, second));
    // before the act: the line, and nothing after it
    const before = card({ tool: "Car" });
    expect(before).toContain("<b>This lights the car’s star.</b>");
    expect(before).not.toMatch(/things? left/);
    expect(before).not.toContain("is-fresh");
    // the link is named by its own words unless a label is given
    expect(before).not.toMatch(/<a[^>]*aria-label/);
    // a name of several words reads after "for", as afterCardLines() of the constellation library has it
    expect(afterCardLine({ tool: "Who’s coming" }, false)).toBe("This lights the star for Who’s coming.");
    expect(afterCardLine({ tool: "Who’s coming" }, true)).toBe("The star for Who’s coming is lit.");
    expect(afterCardLine({ whose: "your page’s" }, false)).toBe("This lights your page’s star.");
    expect(afterCardLine({ whose: "your page’s" }, true)).toBe("Your page’s star is lit.");
    expect(afterCardLine({}, false)).toBeUndefined();
  });

  it("after the act the same card shows it done: the line changes, the count is said, the star blooms", () => {
    const booked = christmasThings(["lit", "lit", "lit", "lit", "lit", "hollow", "lit", "next", "lit", "lit"]);
    const after = renderToString(h(AfterCard, { place: PLACES.orlando, night: WHEN.christmasFirstNight, seed: SEEDS.christmas, stars: booked, href: "/trip" as Route, tool: "Car", fresh: "car" }, "2 things left."));
    expect(after).toContain("<b>The car’s star is lit.</b>");
    expect(after).toContain("2 things left.");
    // the car's own star carries the bloom, and no other does
    expect(after).toMatch(/class="cs-star is-lit is-fresh" data-star="car"/);
    expect(count(after, "cs-star is-lit is-fresh")).toBe(1);
    expect(after).toContain("is-arriving");
  });
});

describe("a star lit just before the screen opened (fresh)", () => {
  const booked = christmasThings(["lit", "lit", "lit", "lit", "lit", "hollow", "lit", "next", "lit", "lit"]);
  const cover = (props: Record<string, unknown>) => renderToString(h(TripCover, { place: PLACES.orlando, night: WHEN.christmasFirstNight, seed: SEEDS.christmas, stars: booked, name: "Hartley Family Christmas", where: "Orlando, Florida · Dec 19–27", ...props }));

  it("a cover stands complete and blooms that one star: it does not also draw itself in", () => {
    const html = cover({ fresh: "car" });
    expect(html).toMatch(/class="cs-star is-lit is-fresh" data-star="car"/);
    expect(count(html, "cs-star is-lit is-fresh")).toBe(1);
    expect(html).toMatch(/class="sk-stars[^"]*is-arriving/);
    expect(html).not.toContain("cs-draw");
    // its lines draw in with it
    expect(html).toContain("cs-line is-fresh");
    // without it, the figure draws itself as it always has
    const plain = cover({});
    expect(plain).toContain("cs-draw");
    expect(plain).not.toContain("is-fresh");
  });

  it("is ignored unless that star is there and lit: nothing blooms for a thing that is not booked", () => {
    for (const id of ["groceries", "people", "no-such-thing"]) {
      const html = cover({ fresh: id });
      expect(html, id).not.toContain("is-fresh");
      expect(html, id).not.toContain("is-arriving");
      expect(html, id).toContain("cs-draw");
    }
    expect(renderToString(h(ConstellationFigure, { seed: SEEDS.christmas, stars: booked, ...PRESETS.after, fresh: "groceries" }))).not.toContain("is-fresh");
  });

  it("Home's plate passes it on, and a still figure blooms with no script", () => {
    const plate = renderToString(h(HomePlate, { place: PLACES.orlando, night: WHEN.christmasFirstNight, seed: SEEDS.christmas, stars: booked, href: "/trip" as Route, name: "Christmas", where: "Orlando", fresh: "car" }));
    expect(plate).toMatch(/class="cs-star is-lit is-fresh" data-star="car"/);
    const still = renderToString(h(ConstellationFigure, { seed: SEEDS.christmas, stars: booked, ...PRESETS.after, fresh: "car" }));
    expect(still).toMatch(/class="sk-stars is-seen is-arriving/);
    expect(still).toContain("cs-burst is-fresh");
  });

  it("waits to be seen, a beat after the picture arrives (the stylesheet holds it)", () => {
    const sheet = readFileSync(fileURLToPath(new URL("./sky.css", import.meta.url)), "utf8");
    expect(sheet).toMatch(/\.motion \.sk-stars\.is-arriving:not\(\.is-seen\) :is\(\.cs-star, \.cs-burst, \.cs-line\)\.is-fresh \{\s*animation-play-state: paused;/);
    expect(sheet).toMatch(/\.motion \.sk-stars\.is-arriving \.cs-star\.is-fresh,\s*\.motion \.sk-stars\.is-arriving \.cs-burst\.is-fresh \{\s*animation-delay: 450ms;/);
  });
});

describe("a plate that only shows a figure (the landing page)", () => {
  it("names everyone, joins the ones who said yes, and has nothing to press", () => {
    const html = renderToString(h(FigurePlate, { seed: SEEDS.christmas, stars: christmasPeople(), subject: "A family get-together as a constellation", title: "Every yes lights a star." }));
    for (const name of ["Lydia", "Nora", "Elsie", "June", "Ruth", "Dale", "Megan", "Tom", "Ben"]) expect(html).toContain(`>${name}<`);
    expect(html).toContain("<b>Every yes lights a star.</b>");
    expect(html).toContain("A family get-together as a constellation. Seven stars are lit");
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("<button");
    // a figure with lines and names: never the lone brand sparkle
    expect(count(html, "cs-line")).toBeGreaterThan(4);
  });

  it("'Leave home by' is a time that does not tick: 9:30 AM at home, with 0930 beneath", () => {
    const html = same(EVERY.LeavePlate);
    expect(html).toContain("Leave home by");
    expect(html).toContain("9:30");
    expect(html).toContain("0930");
    expect(html).toContain("1 hr 18 min from now");
    // the one lockup, fixed: its colon does not blink (sky.css stops it for .sk-lockup-fixed)
    expect(html).toMatch(/<time class="sk-lockup sk-lockup-xl sk-lockup-fixed/);
    // and it is said in words inside the <time>, not by a label a <time> may not carry
    expect(html).toContain('<span class="sr-only">9:30 AM, 0930 in 24-hour time</span>');
    expect(html).not.toMatch(/<time[^>]*aria-label/);
  });

  it("Your sky keeps every earlier trip, each one a link by name", () => {
    const html = same(EVERY.YourSky);
    for (const trip of KEPT) expect(html).toContain(trip.name);
    expect(html).toContain("Christmas is in your sky.");
    for (const name of ["Lydia", "Tom", "Ben"]) expect(html).toContain(`>${name}<`);
  });
});

describe("the keepsake as the picture that is sent", () => {
  const picture = (extra: Partial<Parameters<typeof keepsakeSvg>[0]> = {}) =>
    keepsakeSvg({
      place: { ...PLACES.orlando, extras: { house: 1.25, houseX: 0.5, lights: true } },
      night: WHEN.christmasEve,
      seed: SEEDS.christmas,
      stars: christmasPeople({ tom: "lit", ben: "lit" }),
      name: "Hartley Family Christmas",
      where: "Orlando, Florida · Dec 19–27, 2026",
      facts: ["Nine of us.", "A full moon on Christmas Eve."],
      ...extra,
    });

  it("is one self-contained picture, 1080 by 1350: the card at two and a half times", () => {
    const svg = picture();
    expect(KEEPSAKE_SIZE).toEqual({ width: 1080, height: 1350 });
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1080" height="1350" viewBox="0 0 432 540"/);
    expect(svg.endsWith("</svg>")).toBe(true);
    // nothing in it points anywhere else: no address but the SVG namespace
    expect(svg.replace(/http:\/\/www\.w3\.org\/[a-z0-9/]+/g, "")).not.toMatch(/https?:\/\//);
    // every element that opens is closed, and no tag carries an attribute twice (a picture must be strict XML)
    for (const tag of svg.match(/<[a-zA-Z][^>]*>/g) ?? []) {
      const names = [...tag.matchAll(/ ([a-zA-Z:-]+)="/g)].map((m) => m[1]);
      expect(new Set(names).size, tag.slice(0, 80)).toBe(names.length);
    }
    expect(count(svg, "<svg")).toBe(count(svg, "</svg>"));
    expect(count(svg, "<g")).toBe(count(svg, "</g>"));
  });

  it("carries the brand, every name, the trip's name in italic 400, the place and dates, and the facts", () => {
    const svg = picture();
    expect(svg).toContain(">Étoile</text>");
    for (const name of ["Lydia", "Nora", "Elsie", "June", "Ruth", "Dale", "Megan", "Tom", "Ben"]) expect(svg, name).toContain(`>${name}</text>`);
    expect(svg).toMatch(/font-style="italic" font-weight="400"[^>]*>Hartley Family Christmas<\/text>/);
    expect(svg).toContain(">Orlando, Florida · Dec 19–27, 2026</text>");
    expect(svg).toContain(">Nine of us.</text>");
    expect(svg).toContain(">A full moon on Christmas Eve.</text>");
  });

  it("keeps only who came, and nothing typed into a name can break out of the picture", () => {
    const some = picture({ stars: christmasPeople({ tom: "lit" }), name: "Tom & Jerry's <b>big</b> \"do\"" });
    expect(some).not.toContain(">Ben</text>");
    expect(some).toContain("Tom &amp; Jerry's &lt;b&gt;big&lt;/b&gt; &quot;do&quot;");
    expect(some).not.toContain("<b>");
  });

  it("takes its typefaces along when it is given them, and is still a picture without", () => {
    expect(picture()).not.toContain("@font-face");
    const withFonts = picture({ fonts: { text: "data:font/woff2;base64,AAAA", momentItalic: "data:font/woff2;base64,BBBB" } });
    expect(count(withFonts, "@font-face")).toBe(2);
    expect(withFonts).toContain('font-family:"Fraunces";font-style:italic');
  });
});

describe("a constellation whose things are still on their way (DESIGN.md section 7, Loading)", () => {
  const pendingHome = () => h(Constellation, { seed: SEEDS.christmas, stars: pendingStars(SEEDS.christmas, 10), ...PRESETS.home, caption: "Each thing you book lights a star.", href: "/trip" as Route, subject: "Your Christmas trip as a constellation", pending: true, draw: true });

  it("draws every slot as a faint point: no lit star, no line, no name, no tag, nothing to press", () => {
    const html = same(pendingHome);
    expect(count(html, 'class="cs-star is-gone"')).toBe(10);
    expect(html).not.toContain("is-lit");
    expect(html).not.toContain("is-next");
    expect(html).not.toMatch(/class="cs-line[" ]/);
    expect(html).not.toContain("cs-gap");
    expect(html).not.toContain("cs-name");
    expect(html).not.toContain("cs-caption");
    expect(html).not.toContain("<a ");
    // it says so, and it does not draw itself in: there is nothing to draw yet
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Its stars are on their way.");
    expect(html).not.toContain("cs-draw");
  });

  it("stands exactly where the real stars will: the shape comes from the seed", () => {
    const at = (html: string) => [...html.matchAll(/data-star="[^"]*"[^>]*><(?:circle|path)[^>]* (?:cx="([\d.]+)" cy="([\d.]+)"|d="M([\d.]+),([\d.]+))/g)].length;
    const centres = (html: string) => [...html.matchAll(/class="cs-star is-gone"[^>]*><circle cx="([\d.]+)" cy="([\d.]+)"/g)].map((m) => `${m[1]},${m[2]}`);
    const faint = centres(renderToString(pendingHome()));
    expect(faint).toHaveLength(10);
    // the same ten places as the same plan with every thing deleted (which is how a slot is kept)
    const gone = renderToString(h(Constellation, { seed: SEEDS.christmas, stars: christmasThings().map((star) => ({ ...star, state: "gone" as const })), ...PRESETS.home }));
    expect(centres(gone)).toEqual(faint);
    expect(at(gone)).toBeGreaterThanOrEqual(0);
  });

  it("a thumbnail can wait the same way", () => {
    const html = renderToString(h(PlanThumbnail, { place: PLACES.austin, night: WHEN.kickoffFirstNight, seed: SEEDS.kickoff, stars: pendingStars(SEEDS.kickoff, 8), pending: true }));
    expect(count(html, 'class="cs-star is-gone"')).toBe(8);
    expect(html).not.toContain("is-lit");
  });
});

describe("motion (DESIGN.md section 11)", () => {
  const css = readFileSync(fileURLToPath(new URL("./sky.css", import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  /** Every innermost rule: its selector and its declarations. */
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }));

  it("every animation is behind .motion, which is left off for a person who asked for reduced motion", () => {
    const moving = rules.filter((rule) => /(^|[;\s])(animation|transition)\s*:(?!\s*none)/.test(rule.body));
    expect(moving.length).toBeGreaterThan(8);
    for (const rule of moving) {
      for (const selector of rule.selector.split(",")) expect(selector.trim(), rule.body.trim()).toMatch(/^\.motion\s/);
    }
  });

  it("a figure that has not been seen yet is held at its first frame: the pause is as heavy as every rule it pauses, and comes after them", () => {
    // How heavy a selector is: its classes, attributes and pseudo-classes (:not() and :is() weigh what is inside them).
    const weight = (selector: string): number => {
      let inner = 0;
      const flat = selector.replace(/:(?:not|is|where)\(([^()]*)\)/g, (whole, list: string) => {
        if (!whole.startsWith(":where")) inner += Math.max(...list.split(",").map((part) => weight(part)));
        return "";
      });
      return inner + (flat.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length;
    };
    const drawing = rules.map((rule, index) => ({ ...rule, index })).filter((rule) => rule.selector.includes(".cs-draw"));
    const starts = drawing.filter((rule) => /(^|[;\s])animation\s*:/.test(rule.body));
    const pause = drawing.filter((rule) => /animation-play-state\s*:\s*paused/.test(rule.body));
    expect(starts.length).toBeGreaterThanOrEqual(4);
    expect(pause).toHaveLength(1);
    expect(pause[0].selector).toContain(":not(.is-seen)");
    // it names every part that draws in: stars, lines, names, the dotted lines, the leader, the caption
    for (const part of [".cs-star", ".cs-line", ".cs-name", ".cs-gap", ".cs-leader", ".cs-caption"]) expect(pause[0].selector).toContain(part);
    for (const rule of starts) {
      expect(pause[0].index, rule.selector).toBeGreaterThan(rule.index);
      for (const selector of rule.selector.split(",")) expect(weight(pause[0].selector), selector.trim()).toBeGreaterThanOrEqual(weight(selector));
    }
  });

  it("nothing goes on moving off screen: a sky and a figure that are away hold still", () => {
    const paused = rules.filter((rule) => /animation-play-state\s*:\s*paused/.test(rule.body)).map((rule) => rule.selector);
    expect(paused.some((selector) => /\.sk-sky\[data-away\] \.twinkle/.test(selector) && /\.sk-sky\[data-away\] \.sk-wx-fall/.test(selector))).toBe(true);
    expect(paused.some((selector) => /\.sk-stars\[data-away\] \.sk-ring/.test(selector))).toBe(true);
  });

  it("a still picture is still: only a live figure's ring breathes, and once it stands the rings are elements of their own", () => {
    const pulse = rules.filter((rule) => /animation\s*:\s*sk-pulse/.test(rule.body)).map((rule) => rule.selector);
    expect(pulse.length).toBe(2);
    expect(pulse).toContain(".motion .sk-stars[data-live]:not([data-rings]) .cs-pulse");
    expect(pulse).toContain(".motion .sk-stars > .sk-rings > .sk-ring");
    // a thumbnail is drawn by <ConstellationFigure>, which is marked still and never live
    const thumb = renderToString(h(PlanThumbnail, { place: PLACES.austin, night: WHEN.kickoffFirstNight, seed: SEEDS.kickoff, stars: kickoffThings() }));
    expect(thumb).toContain('data-still=""');
    expect(thumb).not.toContain("data-live");
    // and the server never sends the rings: they are placed once the figure has been fitted to its real box
    expect(renderToString(EVERY.Constellation())).not.toContain("sk-ring");
  });

  it("animates only transform and opacity (and a line's dash offset): nothing that lays the page out again", () => {
    const frames = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];
    expect(frames.length).toBeGreaterThan(8);
    for (const [, name, body] of frames) {
      const properties = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      for (const property of properties) expect(["transform", "opacity", "stroke-dashoffset"], `@keyframes ${name}`).toContain(property);
    }
  });

  it("is all in the stylesheet: no component sets a style that moves", () => {
    for (const make of Object.values(EVERY)) {
      const html = renderToString(make());
      expect(html).not.toMatch(/style="[^"]*(animation|transition)\s*:/);
      expect(html).not.toContain("<animate");
    }
  });
});
