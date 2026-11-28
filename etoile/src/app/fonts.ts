import localFont from "next/font/local";

// The three families of DESIGN.md section 3, self-hosted from the @fontsource-variable packages
// (versions pinned in package.json), so nothing is fetched from another site, at build time or
// in the browser. next/font/local
//   - copies each file to /_next/static/media with a content hash (immutable caching),
//   - sends a preload header for the faces painted above the fold,
//   - generates a metric-adjusted fallback face, so text does not jump when the font arrives.
// Paths are relative to this file.
//
// `declarations` gives each family its real name ("Figtree", "Fraunces", "Geist Mono"), so it
// can be written the way DESIGN.md writes it, and the constellation generator, which puts
// font-family="Figtree" into its SVG, gets the real font. In CSS use the tokens (font-text,
// font-moment, font-code in globals.css): they name the family and then the variable below,
// which carries the adjusted fallback face. The variable alone is not enough: next/font
// derives its family name from the constant's name, which for "Geist Mono" is not the name.

/** Everything you read and press. Weights 400 to 800. */
export const figtree = localFont({
  src: "../../node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2",
  variable: "--font-figtree",
  weight: "300 900",
  style: "normal",
  display: "swap",
  declarations: [{ prop: "font-family", value: "Figtree" }],
});

/**
 * Moments: the greeting, a trip's name, the question in a step. 20px and up, weights 500 and
 * 600, with "SOFT" 100 and "WONK" 0 (the `moment` class sets both). The italic is for the name
 * of a kept trip only. The "full" files carry the opsz, SOFT and WONK axes as well as weight.
 */
export const fraunces = localFont({
  src: "../../node_modules/@fontsource-variable/fraunces/files/fraunces-latin-full-normal.woff2",
  variable: "--font-fraunces",
  weight: "100 900",
  style: "normal",
  display: "swap",
  adjustFontFallback: "Times New Roman",
  declarations: [{ prop: "font-family", value: "Fraunces" }],
});

/**
 * The italic of the same family (it declares the same name, so `font-style: italic` on moment
 * text picks it up). Its own call so that it is not preloaded: only Your sky uses it.
 */
export const frauncesItalic = localFont({
  src: "../../node_modules/@fontsource-variable/fraunces/files/fraunces-latin-full-italic.woff2",
  variable: "--font-fraunces-italic",
  weight: "100 900",
  style: "italic",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: "font-family", value: "Fraunces" }],
});

/** The 24-hour time and web addresses. Weight 500. Not preloaded: no auth page uses it. */
export const geistMono = localFont({
  src: "../../node_modules/@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
  style: "normal",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: "font-family", value: "Geist Mono" }],
});

/** Put on <html>: defines --font-figtree, --font-fraunces and --font-geist-mono (and loads the italic). */
export const fontVariables = [figtree, fraunces, frauncesItalic, geistMono].map((font) => font.variable).join(" ");
