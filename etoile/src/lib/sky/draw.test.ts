// The sky, held to the reference generator's own output (design-final/sky.js), picture for
// picture, and to the rules of DESIGN.md section 8.2.

import { describe, expect, it } from "vitest";
import reference from "./__fixtures__/reference.json";
import { drawSky, horizonFromLand, horizonUnderWords, skyStops, type SkyDrawOptions } from "./draw";
import { HORIZON_KINDS, type HorizonKind, type SkyExtras } from "./horizons";
import { SKY_WEATHERS, palette, type SkyWeather } from "./palette";
import { SKY_PRESETS, clockSettings } from "./presets";

/** FNV-1a over a string, as eight hex digits. */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** The reference's options, in its own short names. */
type Ref = {
  w: number;
  h: number;
  name?: string;
  lat?: number;
  lon?: number;
  kind?: string;
  seed?: number;
  extras?: SkyExtras;
  date?: string;
  alt?: number;
  morning?: boolean;
  weather?: string;
  horizon?: number;
  unit?: number;
  lift?: number;
  safe?: number;
  clouds?: number;
  cloudBand?: number[];
  words?: number;
  deep?: number;
  moonX?: number;
  moonY?: number;
  moonScale?: number;
  sunX?: number;
  field?: number;
  sun?: boolean;
  moon?: boolean;
  fall?: boolean;
};

const optionsOf = (o: Ref): SkyDrawOptions => ({
  id: "SKY",
  width: o.w,
  height: o.h,
  name: o.name,
  lat: o.lat,
  lon: o.lon,
  kind: o.kind as HorizonKind,
  seed: o.seed,
  extras: o.extras,
  at: o.date,
  alt: o.alt,
  morning: o.morning,
  weather: o.weather as SkyWeather,
  horizon: o.horizon,
  unit: o.unit,
  lift: o.lift,
  safe: o.safe,
  clouds: o.clouds,
  cloudBand: o.cloudBand as SkyDrawOptions["cloudBand"],
  words: o.words,
  deep: o.deep,
  moonX: o.moonX,
  moonY: o.moonY,
  moonScale: o.moonScale,
  sunX: o.sunX,
  field: o.field,
  sun: o.sun,
  moon: o.moon,
  fall: o.fall,
});

/** The reference returns one string: the picture, then (for rain and snow) the layer that falls. */
function whole(o: SkyDrawOptions): string {
  const sky = drawSky(o);
  return sky.svg + (sky.falling ? `<div class="wx wx-${sky.falling.kind}" aria-hidden="true"><div class="wx-fall">${sky.falling.tile}${sky.falling.tile}</div></div>` : "");
}

const PLACES: Record<string, Ref> = {
  minneapolis: { w: 0, h: 0, name: "Minneapolis", lat: 44.98, lon: -93.27, kind: "pines", seed: 4 },
  orlando: { w: 0, h: 0, name: "Orlando", lat: 28.54, lon: -81.38, kind: "palms", seed: 7 },
  london: { w: 0, h: 0, name: "London", lat: 51.51, lon: -0.13, kind: "city", seed: 12, extras: { landmark: "london" } },
  tokyo: { w: 0, h: 0, name: "Tokyo", lat: 35.68, lon: 139.69, kind: "city", seed: 21, extras: { landmark: "tokyo" } },
  austin: { w: 0, h: 0, name: "Austin", lat: 30.27, lon: -97.74, kind: "city", seed: 33, extras: { landmark: "austin" } },
};
const CLOCK = { horizon: 0.8, unit: 0.72, safe: 0.62, clouds: 2, cloudBand: [0.5, 1.05, 0.8, 0.94], words: 0.92, moonX: 0.86, field: 0.8 };
const KINDS = ["none", "palms", "pines", "lake", "city", "mountains", "desert", "snow"];
const WX = ["clear", "partly", "overcast", "rain", "snow"];
const ALTS = [-30, -18, -12, -9, -7, -4, -1, 0, 0.5, 3, 6, 12, 15, 22, 34, 60];

describe("the reference generator (design-final/sky.js)", () => {
  it("draws 1,280 clocks exactly as the reference does: every horizon, every weather, sixteen heights of the sun, morning and evening, three sizes", () => {
    const hashes: string[] = [];
    let i = 0;
    for (const kind of KINDS) {
      for (const weather of WX) {
        for (const alt of ALTS) {
          for (const morning of [false, true]) {
            i++;
            const size = i % 3 === 0 ? { w: 292, h: 240 } : i % 3 === 1 ? { w: 173, h: 172 } : { w: 158, h: 196 };
            hashes.push(fnv(whole(optionsOf({ name: "Here", kind, weather, alt, morning, seed: 1 + (i % 37), date: "2026-11-26T20:41:00Z", ...size, ...CLOCK }))));
          }
        }
      }
    }
    expect(hashes.length).toBe(reference.grid.length);
    const wrong = hashes.map((hash, n) => (hash === reference.grid[n] ? -1 : n)).filter((n) => n >= 0);
    expect(wrong).toEqual([]);
  });

  it("draws five real places at real instants (every two hours, at both solstices and an equinox) exactly as the reference does", () => {
    const hashes: string[] = [];
    for (const key of Object.keys(PLACES)) {
      for (const day of ["2026-06-21", "2026-12-21", "2026-03-20"]) {
        for (let hour = 0; hour < 24; hour += 2) {
          const date = `${day}T${String(hour).padStart(2, "0")}:41:00Z`;
          hashes.push(fnv(whole(optionsOf({ ...PLACES[key], w: 173, h: 172, date, weather: WX[(hour / 2) % 5], ...CLOCK, ...(PLACES[key].kind === "palms" ? { sunX: 0.5, moonX: 0.5 } : {}) }))));
        }
      }
    }
    expect(hashes).toEqual(reference.live);
  });

  it.each(Object.entries(reference.screens))("draws the sky of the drawn screen %s exactly as the reference does", (_name, screen) => {
    expect(fnv(whole(optionsOf(screen.o as Ref)))).toBe(screen.hash);
  });

  it.each(Object.entries(reference.scenes))("draws the %s horizon of the proof sheet exactly as the reference does", (_name, scene) => {
    expect(fnv(whole(optionsOf(scene.o as Ref)))).toBe(scene.hash);
  });

  it("writes the same markup, to the letter, for a small sky, a thumbnail and a snowy clock", () => {
    expect(whole(optionsOf(reference.screens.smallSky.o as Ref))).toBe(reference.samples.smallSky);
    expect(whole(optionsOf(reference.screens.thumbnail.o as Ref))).toBe(reference.samples.thumbnail);
    expect(whole(optionsOf(reference.screens.clockMinneapolis.o as Ref))).toBe(reference.samples.clockMinneapolis);
  });

  it("writes the falling layer for snow and for rain as the reference does", () => {
    const fall = (weather: SkyWeather) => {
      const sky = drawSky({ id: "SKY", width: 60, height: 60, alt: 10, weather, kind: "none", seed: 3, at: "2026-11-26T20:41:00Z" });
      return `<div class="wx wx-${sky.falling!.kind}" aria-hidden="true"><div class="wx-fall">${sky.falling!.tile}${sky.falling!.tile}</div></div>`;
    };
    expect(fall("snow")).toBe(reference.samples.fallingSnow);
    expect(fall("rain")).toBe(reference.samples.fallingRain);
  });

  it("blends the same colours at every height of the sun", () => {
    for (const { alt, morning, p } of reference.palette) expect(palette(alt, morning), `${alt} ${morning ? "am" : "pm"}`).toEqual(p);
  });

  it("uses the settings table of DESIGN.md for a clock", () => {
    // …and lets three of its stars twinkle, not eight: a page holds four clocks.
    expect(SKY_PRESETS.clock).toEqual({ ...CLOCK, twinkle: 3 });
    expect(clockSettings("palms")).toMatchObject({ sunX: 0.5, moonX: 0.5 });
  });
});

describe("what a sky shows", () => {
  const clock = (extra: Partial<SkyDrawOptions>) => drawSky({ id: "s", width: 173, height: 172, name: "Minneapolis", lat: 44.98, lon: -93.27, kind: "pines", seed: 4, at: "2026-11-26T20:41:00Z", ...SKY_PRESETS.clock, ...extra });

  it("colours the sky from the sun's real height: night, dusk, day", () => {
    // Minneapolis, Nov 26 2026: 2:41 PM is a low afternoon sun; 6:41 AM is before first light; midnight is night
    const afternoon = clock({});
    expect(afternoon.state.alt).toBeGreaterThan(10);
    expect(afternoon.state.alt).toBeLessThan(22);
    expect(afternoon.state.morning).toBe(false);
    expect(afternoon.label).toBe("The sky over Minneapolis, afternoon");
    const night = clock({ at: "2026-11-27T06:00:00Z" });
    expect(night.state.alt).toBeLessThan(-18);
    expect(night.label).toBe("The sky over Minneapolis, night");
    expect(night.state.palette.top).toBe("#050919");
    const dawn = clock({ at: "2026-11-26T13:05:00Z" });
    expect(dawn.state.morning).toBe(true);
    expect(dawn.label).toMatch(/dawn|first light|sunrise/);
  });

  it("shows stars as it darkens, and none by day", () => {
    expect(clock({ alt: 30 }).state.stars).toEqual({ visibility: 0, count: 0 });
    expect(clock({ alt: 30 }).svg).not.toContain('fill="#FFFFFF"><circle');
    const dusk = clock({ alt: -6 });
    expect(dusk.state.stars.visibility).toBeGreaterThan(0.3);
    expect(dusk.state.stars.visibility).toBeLessThan(0.8);
    expect(clock({ alt: -30 }).state.stars.visibility).toBe(1);
  });

  it("draws the same picture however many of its stars twinkle", () => {
    const night = (twinkle?: number) => drawSky({ id: "s", width: 358, height: 343, alt: -30, kind: "pines", seed: 4, field: 1, twinkle }).svg;
    const still = (svg: string) => svg.replace(/ class="twinkle" style="animation-delay:[^"]*"/g, "");
    const count = (svg: string) => (svg.match(/class="twinkle"/g) ?? []).length;
    expect(count(night())).toBe(8);
    expect(count(night(3))).toBe(3);
    expect(count(night(0))).toBe(0);
    expect(count(night(40))).toBe(8);
    expect(still(night(3))).toBe(still(night()));
    expect(night(0)).toBe(still(night()));
  });

  it("gives a picture drawn once on the server no twinkle at all, and a clock three", () => {
    for (const name of ["thumbnail", "pageThumbnail", "small", "skyStrip", "after", "keepsake"] as const) expect(SKY_PRESETS[name].twinkle, name).toBe(0);
    expect(SKY_PRESETS.clock.twinkle).toBe(3);
    expect(SKY_PRESETS.plate.twinkle).toBe(6);
  });

  it("lets at most eight stars twinkle, however large the sky", () => {
    for (const [width, height] of [[173, 172], [390, 1650], [1128, 700]]) {
      const svg = drawSky({ id: "s", width, height, alt: -30, kind: "none", horizon: 1, field: 1, seed: 9 }).svg;
      expect((svg.match(/class="twinkle"/g) ?? []).length).toBeLessThanOrEqual(8);
    }
  });

  it("shows the sun's disc only above the horizon, and never under heavy cloud", () => {
    expect(clock({ alt: 20 }).state.sun.visible).toBe(true);
    expect(clock({ alt: -5 }).state.sun.visible).toBe(false);
    for (const weather of ["overcast", "rain", "snow"] as const) expect(clock({ alt: 20, weather }).state.sun.visible).toBe(false);
    expect(clock({ alt: 20, weather: "partly" }).state.sun.visible).toBe(true);
    expect(clock({ alt: 20, sun: false }).state.sun.visible).toBe(false);
  });

  it("shows the moon once it is properly dark, in its real phase, and hides it under heavy cloud", () => {
    // Christmas Eve 2026: full moon
    const eve = clock({ at: "2026-12-25T05:00:00Z", lat: 28.54, lon: -81.38 });
    expect(eve.state.moon.visible).toBe(true);
    expect(eve.state.moon.illuminated).toBeGreaterThan(0.97);
    expect(clock({ at: "2026-12-25T05:00:00Z", weather: "overcast" }).state.moon.visible).toBe(false);
    expect(clock({ alt: 10 }).state.moon.visible).toBe(false);
    expect(clock({ at: "2026-12-25T05:00:00Z", moon: false }).state.moon.visible).toBe(false);
    // a new moon is drawn almost wholly dark: its mask covers the disc
    const newMoon = clock({ at: "2026-12-09T06:00:00Z" });
    expect(newMoon.state.moon.illuminated).toBeLessThan(0.05);
  });

  it("on a clock, keeps the sun and the moon in the strip under the words", () => {
    const under = horizonUnderWords(122, 172);
    expect(under.horizon).toBeCloseTo(138 / 172, 6);
    for (const alt of [0, 5, 20, 50, 90]) {
      const sky = clock({ alt, ...under });
      const hy = sky.state.horizonY;
      // never more than 12px above the horizon: the words end 16px above it
      expect(hy - sky.state.sun.y).toBeLessThanOrEqual(12.001);
    }
    const night = clock({ at: "2026-12-25T05:00:00Z", ...under });
    expect(night.state.horizonY - night.state.moon.y).toBeCloseTo(9, 6);
  });

  it("greys the sky under weather, and lays down more cloud", () => {
    const clear = clock({ alt: 22 });
    const overcast = clock({ alt: 22, weather: "overcast" });
    expect(overcast.state.palette.top).not.toBe(clear.state.palette.top);
    expect(overcast.state.clouds).toBeGreaterThan(clear.state.clouds);
    expect(clock({ alt: -30, weather: "overcast" }).state.stars.visibility).toBe(0);
  });

  it("draws something falling only for rain and snow, and never on a small sky", () => {
    expect(clock({ weather: "clear" }).falling).toBeNull();
    expect(clock({ weather: "partly" }).falling).toBeNull();
    expect(clock({ weather: "overcast" }).falling).toBeNull();
    expect(clock({ weather: "rain" }).falling?.kind).toBe("rain");
    expect(clock({ weather: "snow" }).falling?.kind).toBe("snow");
    expect(drawSky({ id: "s", width: 44, height: 44, at: "2026-11-26T20:41:00Z", lat: 44.98, lon: -93.27, weather: "snow", ...SKY_PRESETS.small }).falling).toBeNull();
  });

  it("draws every kind of horizon, and every one in every weather, without failing", () => {
    for (const kind of HORIZON_KINDS) {
      for (const weather of SKY_WEATHERS) {
        for (const alt of [-30, -7, 0, 22]) {
          const sky = drawSky({ id: "s", width: 292, height: 208, alt, kind, weather, seed: 5, at: "2026-11-26T20:41:00Z", horizon: 0.74 });
          expect(sky.svg.startsWith("<svg")).toBe(true);
          expect(sky.svg.endsWith("</svg>")).toBe(true);
          expect(sky.svg).not.toContain("NaN");
          expect(sky.svg).not.toContain("undefined");
          expect(sky.svg).not.toContain("Infinity");
        }
      }
    }
  });

  it("draws open plains with land below the horizon and nothing above the sky", () => {
    const plains = drawSky({ id: "s", width: 292, height: 208, alt: -8, kind: "plains", seed: 5, horizon: 0.74, clouds: 0, moon: false });
    const none = drawSky({ id: "s", width: 292, height: 208, alt: -8, kind: "none", seed: 5, horizon: 0.74, clouds: 0, moon: false });
    expect(plains.svg.length).toBeGreaterThan(none.svg.length + 500);
    expect(plains.svg).toBe(drawSky({ id: "s", width: 292, height: 208, alt: -8, kind: "plains", seed: 5, horizon: 0.74, clouds: 0, moon: false }).svg);
  });

  it("puts a lit house on the land for a get-together, on any kind of land", () => {
    for (const kind of ["palms", "pines", "lake", "mountains", "desert", "snow", "plains"] as const) {
      const without = drawSky({ id: "s", width: 390, height: 400, alt: -8, kind, seed: 7, lift: 40 }).svg;
      const withHouse = drawSky({ id: "s", width: 390, height: 400, alt: -8, kind, seed: 7, lift: 40, extras: { house: 1.3 } }).svg;
      expect(withHouse.length, kind).toBeGreaterThan(without.length);
      // windows are lit after dark
      expect(withHouse).toContain("#FFD68A");
    }
  });

  it("is the same picture for the same input, and a different one for a different seed", () => {
    const a = clock({ weather: "snow" });
    const b = clock({ weather: "snow" });
    expect(a.svg).toBe(b.svg);
    expect(a.falling?.tile).toBe(b.falling?.tile);
    expect(clock({ weather: "snow", seed: 5 }).svg).not.toBe(a.svg);
  });

  it("escapes the place's name in the label", () => {
    const sky = drawSky({ id: "s", width: 100, height: 100, alt: 0, name: 'Tom & Jerry\'s <b>"bar"</b>' });
    expect(sky.svg).toContain('aria-label="The sky over Tom &amp; Jerry\'s &lt;b&gt;&quot;bar&quot;&lt;/b&gt;, sunset"');
    expect(sky.label).toBe('The sky over Tom & Jerry\'s <b>"bar"</b>, sunset');
  });

  it("needs a moment, or the sun's height", () => {
    expect(() => drawSky({ id: "s", width: 10, height: 10 })).toThrow(RangeError);
    expect(() => drawSky({ id: "s", width: 10, height: 10, at: "2026-11-26T20:41:00Z" })).toThrow(RangeError);
    // a place with no coordinates is drawn by its clock
    const byClock = drawSky({ id: "s", width: 173, height: 172, at: "2026-11-26T20:41:00Z", tz: "America/Chicago" });
    expect(byClock.state.alt).toBeGreaterThan(0);
    expect(drawSky({ id: "s", width: 173, height: 172, at: "2026-11-27T06:41:00Z", tz: "America/Chicago" }).state.alt).toBeLessThan(-18);
  });
});

describe("the gradient", () => {
  it("has four stops from top to horizon, or six when the top is held deep", () => {
    const p = palette(-8.5, false);
    expect(skyStops(p, {}).map(([offset]) => offset)).toEqual([0, 0.46, 0.82, 1]);
    const deep = skyStops(p, { deep: 0.7 });
    expect(deep).toHaveLength(6);
    expect(deep[2][0]).toBe(0.7);
    // a plate: the same deep top down to 70%, then the ember
    expect(deep[5][1]).toBe(p.hor);
  });

  it("measures a cover's horizon from the words that stand on the land, and a clock's from its words", () => {
    // a cover 468 tall whose countdown is 83px tall: the horizon is 8px above it, over 34px of flat ground
    expect(horizonFromLand(468, 83 + 8, 34)).toBeCloseTo((468 - 91) / (468 - 34), 9);
    expect(horizonFromLand(100, 95, 0)).toBe(0.3);
    expect(horizonUnderWords(300, 172).horizon).toBe(0.94);
    expect(horizonUnderWords(100, 200, { gap: 18 }).horizon).toBeCloseTo(118 / 200, 9);
  });
});
