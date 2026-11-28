import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SKY_PRESETS, contrast as skyContrast, drawSky } from "@/lib/sky";

// The tokens in src/app/globals.css against DESIGN.md sections 4 to 6: the values of the colour
// table, the two dark sets holding the same values, the ten sizes and nothing else, and the
// contrast the document promises (WCAG: text needs 4.5, shapes and large type need 3).

const css = readFileSync(path.join(process.cwd(), "src", "app", "globals.css"), "utf8");

/** The declarations of the first block that opens with `opener`, as { "--bg": "#F3F5F9", … }. */
function block(opener: string): Record<string, string> {
  const start = css.indexOf(opener);
  if (start < 0) throw new Error(`No block opens with ${opener}`);
  const open = css.indexOf("{", start + opener.length - 1);
  let depth = 1;
  let end = open + 1;
  for (; end < css.length && depth > 0; end++) {
    if (css[end] === "{") depth += 1;
    else if (css[end] === "}") depth -= 1;
  }
  const body = css.slice(open + 1, end - 1).replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Record<string, string> = {};
  for (const match of body.matchAll(/(--[a-z0-9-]+|color-scheme)\s*:\s*([^;]+);/g)) out[match[1]] = match[2].trim();
  return out;
}

const light = block(":root {");
const darkChosen = block(':root[data-theme="dark"] {');
const darkSystem = block(':root:not([data-theme="light"]) {');

describe("colour tokens", () => {
  it("light is DESIGN.md's light column", () => {
    expect(light).toMatchObject({
      "--bg": "#F3F5F9",
      "--surface": "#FFFFFF",
      "--surface-2": "#EBEFF6",
      "--surface-3": "#DFE5EF",
      "--line": "#D9DFEA",
      "--ink": "#0E1730",
      "--ink-2": "#434D68",
      "--ink-3": "#5C6782",
      "--primary": "#0E1730",
      "--on-primary": "#FFFFFF",
      "--star": "#F4B942",
      "--on-star": "#0E1730",
      "--star-ink": "#A86400",
      "--star-ring": "#A86400",
      "--star-sky": "#0E1730",
      "--next-bg": "#FFF6DF",
      "--next-line": "#EBCB84",
      "--next-ink": "#6F4300",
      "--plate": "#0B1130",
      "--on-plate": "#FFFFFF",
      "--on-plate-2": "#C9D0EA",
      "--tint-dawn": "#FBE2D8",
      "--tint-day": "#D9E9FB",
      "--tint-dusk": "#E5DFF7",
      "--tint-gold": "#FBEAC4",
      "--on-tint": "#0E1730",
      "--on-sky": "#FFFFFF",
      "--glass": "rgba(6, 10, 30, 0.56)",
      "--veil": "rgba(6, 10, 30, 0.56)",
      "--bar": "#FFFFFF",
    });
    expect(light["color-scheme"]).toBe("light");
  });

  it("dark is DESIGN.md's dark column", () => {
    expect(darkChosen).toMatchObject({
      "--bg": "#070B1A",
      "--surface": "#121935",
      "--surface-2": "#1C2548",
      "--surface-3": "#283359",
      "--line": "#2A345C",
      "--ink": "#F3F5FB",
      "--ink-2": "#C3CADF",
      "--ink-3": "#9CA6C4",
      "--primary": "#F3F5FB",
      "--on-primary": "#0E1730",
      "--star": "#F4B942",
      "--star-ink": "#F4B942",
      "--star-ring": "#F4B942",
      "--star-sky": "#2A3563",
      "--next-bg": "#2B2410",
      "--next-line": "#6B5519",
      "--next-ink": "#FFD98A",
      "--tint-dawn": "#F3CDBD",
      "--tint-day": "#BFD8F5",
      "--tint-dusk": "#CFC6EE",
      "--tint-gold": "#F1D9A0",
      "--veil": "rgba(2, 4, 14, 0.7)",
      "--bar": "#0D132A",
    });
    expect(darkChosen["color-scheme"]).toBe("dark");
  });

  it("the dark set chosen under You and the dark set from the system hold the same values", () => {
    expect(darkSystem).toEqual(darkChosen);
    expect(Object.keys(darkChosen).length).toBeGreaterThan(30);
  });

  it("every colour and shadow that dark changes exists in light too", () => {
    for (const name of Object.keys(darkChosen)) expect(light, name).toHaveProperty(name);
  });
});

describe("the type scale and the breakpoints", () => {
  const theme = css.slice(css.indexOf("@theme {"), css.indexOf("@theme inline {"));

  it("has the ten sizes and no others", () => {
    const sizes = [...theme.matchAll(/--text-(\d+):\s*([\d.]+)rem/g)].map((m) => [Number(m[1]), Number(m[2]) * 16]);
    expect(sizes.map(([name]) => name)).toEqual([13, 15, 17, 18, 20, 24, 28, 32, 40, 56]);
    for (const [name, px] of sizes) expect(px, `text-${name}`).toBe(name);
    expect(theme).toContain("--text-*: initial");
    expect(theme).toContain("--color-*: initial");
  });

  it("has two breakpoints: the rail at 960 and Home's two columns at 1340", () => {
    expect(theme).toContain("--breakpoint-*: initial");
    expect([...theme.matchAll(/--breakpoint-([a-z]+):\s*(\d+)px/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(["rail 960", "wide 1340"]);
  });

  it("has the five radii", () => {
    expect([...theme.matchAll(/--radius-([a-z]+):\s*(\d+)px/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(["sheet 28", "card 24", "tile 20", "chip 14", "pill 999"]);
  });

  it("maps every colour token to a utility", () => {
    for (const name of ["bg", "surface", "surface-2", "surface-3", "line", "ink", "ink-2", "ink-3", "primary", "on-primary", "star", "on-star", "star-ink", "star-ring", "star-sky", "next-bg", "next-line", "next-ink", "plate", "on-plate", "on-plate-2", "plate-line", "plate-glass", "on-sky", "glass", "veil", "bar", "tint-dawn", "tint-day", "tint-dusk", "tint-gold", "on-tint"]) {
      expect(css, name).toContain(`--color-${name}: var(--${name});`);
    }
  });
});

// --- contrast --------------------------------------------------------------------------------

function luminance(hex: string): number {
  const value = hex.replace("#", "");
  const channel = (index: number) => {
    const c = parseInt(value.slice(index, index + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe.each([
  ["light", light],
  ["dark", darkChosen],
])("contrast in %s", (_name, t) => {
  const TEXT = 4.5;
  const SHAPE = 3;
  it.each([
    ["main text on the page", "--ink", "--bg", TEXT],
    ["main text on a card", "--ink", "--surface", TEXT],
    ["supporting text on the page", "--ink-2", "--bg", TEXT],
    ["supporting text on a card", "--ink-2", "--surface", TEXT],
    ["supporting text on a quiet fill", "--ink-2", "--surface-2", TEXT],
    ["the quietest text on the page", "--ink-3", "--bg", TEXT],
    ["the quietest text on a card", "--ink-3", "--surface", TEXT],
    ["the main button's label", "--on-primary", "--primary", TEXT],
    ["a soft button's label", "--ink", "--surface-2", TEXT],
    ["'needs you' words on the glow", "--next-ink", "--next-bg", TEXT],
    ["main text on the glow", "--ink", "--next-bg", TEXT],
    ["supporting text on the glow", "--ink-2", "--next-bg", TEXT],
    ["words on the gold circle", "--on-star", "--star", TEXT],
    ["words on a plate", "--on-plate", "--plate", TEXT],
    ["quieter words on a plate", "--on-plate-2", "--plate", TEXT],
    ["initials on the dawn tint", "--on-tint", "--tint-dawn", TEXT],
    ["initials on the day tint", "--on-tint", "--tint-day", TEXT],
    ["initials on the dusk tint", "--on-tint", "--tint-dusk", TEXT],
    ["initials on the gold tint", "--on-tint", "--tint-gold", TEXT],
    ["a tick on a card (shape)", "--ink", "--surface", SHAPE],
    ["a dashed circle on a card (shape)", "--ink-3", "--surface", SHAPE],
    ["the ringed star on a card (shape)", "--star-ring", "--surface", SHAPE],
    ["the ringed star on the glow (shape)", "--star-ring", "--next-bg", SHAPE],
    ["the brand mark on the page (shape)", "--star-ink", "--bg", SHAPE],
    ["a field's outline on the page (shape)", "--ink-3", "--bg", SHAPE],
    ["the focus ring on the page (shape)", "--star-ink", "--bg", SHAPE],
    ["a disabled button's words are still readable as shapes", "--ink-3", "--surface-3", SHAPE],
  ])("%s", (_what, fg, bg, needed) => {
    const fgValue = t[fg] ?? light[fg];
    const bgValue = t[bg] ?? light[bg];
    expect(contrast(fgValue, bgValue)).toBeGreaterThanOrEqual(needed);
  });
});

// The focus ring where it is really drawn. On paper it is --star-ink (checked above, in both
// themes). Inside a sky it is --focus-sky, in both themes, and what lies behind it is never one
// flat colour: a plate runs from deep night at its top to a band of ember at its foot, which is
// exactly where Home's one main button sits. So the ring is measured against the sky itself.
describe("the focus ring on a sky", () => {
  const ring = light["--focus-sky"];

  it("is one pale starlight in both themes, and the page's ring is paper's starlight", () => {
    expect(ring).toBe("#FFE3A0");
    expect(darkChosen["--focus-sky"]).toBeUndefined(); // not redefined: the same on night whatever the theme
    expect(light["--focus"]).toBe("var(--star-ink)");
  });

  const SKIES: [string, Parameters<typeof drawSky>[0]][] = [
    ["Home's plate over Orlando in December", { id: "a", width: 358, height: 343, lat: 28.54, lon: -81.38, tz: "America/New_York", at: "2026-12-19T23:12:00Z", ...SKY_PRESETS.plate }],
    ["Home's plate over Minneapolis in June", { id: "b", width: 358, height: 343, lat: 44.98, lon: -93.27, tz: "America/Chicago", at: "2026-06-21T02:45:00Z", ...SKY_PRESETS.plate }],
    ["a plate with no place, the sun 8.6 degrees down", { id: "c", width: 358, height: 226, alt: -8.6, ...SKY_PRESETS.plate }],
    ["a trip's cover", { id: "d", width: 390, height: 468, lat: 28.54, lon: -81.38, tz: "America/New_York", kind: "palms", at: "2026-12-19T23:12:00Z", ...SKY_PRESETS.cover }],
    ["Your sky, deep night", { id: "e", width: 390, height: 900, lat: 44.98, lon: -93.27, tz: "America/Chicago", kind: "pines", ...SKY_PRESETS.yourSky }],
  ];
  it.each(SKIES)("shows against every colour of %s, from its top to its horizon", (_name, options) => {
    const { stops } = drawSky(options).state;
    expect(stops.length).toBeGreaterThan(2);
    for (const [, colour] of stops) expect(skyContrast(ring, colour), colour).toBeGreaterThanOrEqual(3);
  });

  it("which paper's ring would not: that is why a sky has its own", () => {
    const { stops } = drawSky(SKIES[0][1]).state;
    const ember = stops[stops.length - 1][1];
    expect(skyContrast(light["--star-ink"], ember)).toBeLessThan(3);
  });
});
