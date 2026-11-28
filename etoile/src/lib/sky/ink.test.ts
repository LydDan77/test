// Words over a sky stay legible: the contrast of the word ink against the sky it sits on,
// computed for every hour of the day, in every kind of weather, at places from the equator to
// the poles, at both solstices and both equinoxes (DESIGN.md sections 5 and 8.2).

import { describe, expect, it, vi } from "vitest";
import { WORD_LUMINANCE, contrast, luminance, mix } from "./colour";
import { drawSky, horizonUnderWords, type SkyDrawOptions } from "./draw";
import { INK_NIGHT, INK_ON_SKY, behindAt, clockWordRegions, inkFor, worstContrast } from "./ink";
import { SKY_WEATHERS } from "./palette";
import { SKY_PRESETS, clockSettings } from "./presets";

const PLACES = [
  { name: "Minneapolis", lat: 44.98, lon: -93.27 },
  { name: "Orlando", lat: 28.54, lon: -81.38 },
  { name: "London", lat: 51.51, lon: -0.13 },
  { name: "Tokyo", lat: 35.68, lon: 139.69 },
  { name: "Sydney", lat: -33.87, lon: 151.21 },
  { name: "Singapore", lat: 1.35, lon: 103.82 },
  { name: "Reykjavik", lat: 64.15, lon: -21.94 },
  { name: "Longyearbyen", lat: 78.22, lon: 15.65 },
  { name: "Suva", lat: -18.14, lon: 178.44 },
  { name: "McMurdo", lat: -77.85, lon: 166.67 },
];
const DAYS = ["2026-03-20", "2026-06-21", "2026-09-22", "2026-12-21"];

// Tens of thousands of skies, each sampled at a few hundred points.
vi.setConfig({ testTimeout: 120_000 });

/**
 * A clock's sky as it is drawn on a phone (173 by 172, the horizon 16px under words that end at
 * 122px), without its land: the land is below the words and is not what this measures.
 */
const clockSky = (extra: Partial<SkyDrawOptions>, palms = false) =>
  drawSky({ id: "s", width: 173, height: 172, kind: "none", seed: 4, ...clockSettings(palms ? "palms" : "pines"), ...horizonUnderWords(122, 172), ...extra });
/** The same on a wide screen, where a clock is 292 by 240 with the 56px time; its words end at 176px. */
const wideClockSky = (extra: Partial<SkyDrawOptions>, palms = false) =>
  drawSky({ id: "s", width: 292, height: 240, kind: "none", seed: 4, ...clockSettings(palms ? "palms" : "pines"), ...horizonUnderWords(176, 240), ...extra });

describe("the word line", () => {
  it("never lets the sky behind words be lighter than a luminance of 0.112, before anything is laid over it", () => {
    for (let alt = -40; alt <= 90; alt += 0.5) {
      for (const morning of [false, true]) {
        for (const weather of SKY_WEATHERS) {
          const { state } = clockSky({ alt, morning, weather });
          // the three stops inside the word band are the capped ones
          for (const [offset, colour] of state.stops.slice(0, 3)) {
            expect(luminance(colour), `sun at ${alt}, ${weather}, stop at ${offset}`).toBeLessThanOrEqual(WORD_LUMINANCE + 1e-9);
            // white on that colour alone: 6.5 to 1 or better
            expect(contrast(INK_ON_SKY, colour)).toBeGreaterThanOrEqual(6.4);
          }
        }
      }
    }
  });

  it("lets the sun's glow through only weakly where words sit, and fully only in the strip above the horizon", () => {
    const { state } = clockSky({ alt: 0, sunX: 0.5 });
    const noGlow = clockSky({ alt: 0, sunX: 0.5, sun: false }).state;
    const x = 173 / 2;
    // straight above the setting sun, halfway up the clock: the glow barely shows
    expect(luminance(behindAt(state, x, 60)) - luminance(behindAt(noGlow, x, 60))).toBeLessThan(0.04);
    // on the horizon it is in full
    expect(luminance(behindAt(state, x, state.horizonY - 1)) - luminance(behindAt(noGlow, x, state.horizonY - 1))).toBeGreaterThan(0.2);
  });
});

describe("white words on a clock", () => {
  it("clear 4.5 to 1 at every hour of the day, in every kind of weather, from the equator to the poles", () => {
    let lowest = { ratio: 99, where: "" };
    let skies = 0;
    for (const place of PLACES) {
      for (const day of DAYS) {
        for (let hour = 0; hour < 24; hour++) {
          for (const half of ["00", "30"]) {
            const at = `${day}T${String(hour).padStart(2, "0")}:${half}:00Z`;
            for (const weather of SKY_WEATHERS) {
              const { state } = clockSky({ at, lat: place.lat, lon: place.lon, weather });
              const ink = inkFor(state, clockWordRegions(state));
              skies++;
              if (ink.ink !== INK_ON_SKY) throw new Error("words on a clock are white");
              if (ink.contrast < lowest.ratio) lowest = { ratio: ink.contrast, where: `${place.name} ${at} ${weather}` };
            }
          }
        }
      }
    }
    expect(skies).toBe(PLACES.length * DAYS.length * 48 * SKY_WEATHERS.length);
    // text needs 4.5; the design measured 6.0 as its lowest from real pixels
    expect(lowest.ratio, lowest.where).toBeGreaterThanOrEqual(4.5);
    expect(lowest.ratio, lowest.where).toBeGreaterThanOrEqual(6);
  });

  it("clear 4.5 to 1 at every height of the sun, morning and evening, on a narrow clock and a wide one, with the sun at the side or between the palms", () => {
    const lowestOf: Record<string, number> = {};
    for (const [label, make, big, palms] of [
      ["phone", clockSky, false, false],
      ["phone, palms", clockSky, false, true],
      ["wide", wideClockSky, true, false],
      ["wide, palms", wideClockSky, true, true],
    ] as const) {
      for (const weather of SKY_WEATHERS) {
        let lowest = 99;
        for (let alt = -40; alt <= 90; alt += 0.5) {
          for (const morning of [false, true]) {
            const { state } = make({ alt, morning, weather }, palms);
            lowest = Math.min(lowest, worstContrast(state, INK_ON_SKY, clockWordRegions(state, { big }), 6));
          }
        }
        lowestOf[`${label}, ${weather}`] = lowest;
        expect(lowest, `${label}, ${weather}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    // What this arithmetic gives (text needs 4.5; the design measured 6.0 as its lowest from real pixels):
    //   sun at the side:        clear 6.9, a few clouds 7.2, overcast, rain and snow 8.0
    //   sun between the palms:  clear 5.7 to 5.9, a few clouds 6.1 to 6.3, overcast, rain and snow 7.3 to 7.7
    // Held here with a little room, so that a change to the palette or the word line shows up.
    for (const [label, lowest] of Object.entries(lowestOf)) expect(lowest, label).toBeGreaterThanOrEqual(label.includes("palms") ? 5.5 : 6.5);
  });

  it("the larger lockup on \"Right now in …\" holds too", () => {
    let lowest = 99;
    for (let alt = -40; alt <= 90; alt += 0.5) {
      for (const morning of [false, true]) {
        // 358 by 176: the time ends at 110px and the horizon sits 18px under it
        const { state } = drawSky({ id: "s", width: 358, height: 176, kind: "none", alt, morning, ...SKY_PRESETS.now, ...horizonUnderWords(110, 176, { gap: 18 }) });
        lowest = Math.min(lowest, worstContrast(state, INK_ON_SKY, [[18, 10, 250, 110]]));
      }
    }
    expect(lowest).toBeGreaterThanOrEqual(4.5);
  });
});

describe("words on a plate", () => {
  it("are white on the deep top of the first night's sky, anywhere and in any season", () => {
    for (const preset of [SKY_PRESETS.plate, SKY_PRESETS.cover, SKY_PRESETS.invitation, SKY_PRESETS.keepsake]) {
      for (const alt of [-8, -8.6, -9]) {
        const { state } = drawSky({ id: "s", width: 358, height: 343, ...preset, alt, kind: "none" });
        // names, the title and the tag sit in the top 70% of a plate, where it is held at its deepest
        const top = [[0, 0, 358, state.horizonY * 0.7]] as const;
        expect(inkFor(state, top).ink).toBe(INK_ON_SKY);
        expect(worstContrast(state, INK_ON_SKY, top)).toBeGreaterThanOrEqual(7);
        // the quieter words on night (#C9D0EA) clear 4.5 there as well
        expect(worstContrast(state, "#C9D0EA", top)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("are white over Your sky at deep night, all the way down", () => {
    const { state } = drawSky({ id: "s", width: 390, height: 1650, ...SKY_PRESETS.yourSky, kind: "none" });
    const all = [[0, 0, 390, state.horizonY]] as const;
    expect(inkFor(state, all).ink).toBe(INK_ON_SKY);
    expect(worstContrast(state, INK_ON_SKY, all)).toBeGreaterThanOrEqual(8);
    expect(worstContrast(state, "#C9D0EA", all)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("a sky with no word line", () => {
  it("says which ink reads better: night ink on a bright day, white at night", () => {
    const day = drawSky({ id: "s", width: 358, height: 140, alt: 40, kind: "none", ...SKY_PRESETS.placePicture });
    const dayInk = inkFor(day.state, [[0, day.state.horizonY * 0.7, 358, day.state.horizonY]]);
    expect(dayInk.ink).toBe(INK_NIGHT);
    expect(dayInk.contrast).toBeGreaterThan(4.5);
    const night = drawSky({ id: "s", width: 358, height: 140, alt: -30, kind: "none", ...SKY_PRESETS.placePicture });
    expect(inkFor(night.state).ink).toBe(INK_ON_SKY);
  });

  it("a small sky carries a white icon at 3 to 1 or better, by day and by night, clear or grey", () => {
    // DESIGN.md measured 4.51 as the lowest icon on a sky: the white icon on a small daytime sky
    let lowest = 99;
    for (const weather of ["clear", "partly", "overcast", "rain", "snow"] as const) {
      for (let alt = -40; alt <= 90; alt += 1) {
        for (const morning of [false, true]) {
          const sky = drawSky({ id: "s", width: 44, height: 44, alt, morning, weather, ...SKY_PRESETS.small });
          // the icon is 22px, in the middle
          lowest = Math.min(lowest, worstContrast(sky.state, INK_ON_SKY, [[11, 11, 33, 33]], 2));
        }
      }
    }
    expect(lowest).toBeGreaterThanOrEqual(3);
  });
});

describe("colour arithmetic", () => {
  it("measures contrast as WCAG does", () => {
    expect(contrast("#FFFFFF", "#000000")).toBeCloseTo(21, 6);
    expect(contrast("#FFFFFF", "#FFFFFF")).toBe(1);
    // the design's own table: main text on a card, 17.74
    expect(contrast("#0E1730", "#FFFFFF")).toBeCloseTo(17.74, 1);
    // words on a plate, 18.47
    expect(contrast("#FFFFFF", "#0B1130")).toBeCloseTo(18.47, 1);
    expect(mix("#000000", "#FFFFFF", 0.5)).toBe("#808080");
  });
});
