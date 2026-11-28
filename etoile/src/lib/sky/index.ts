// The sky (DESIGN.md section 8.2). Import from "@/lib/sky".
//
// A real sky for any place and moment, as static SVG: colour from the sun's real height, the
// moon in its real phase, weather in the clocks, a horizon by kind of place, and a word line
// that keeps white words legible at every hour. This is the pure half; the React half is
// src/components/sky.
//
//   const place = skyPlace(plan.destination, { date: plan.startDate });
//   const at = firstNightAt(place, plan.startDate, now);
//   const sky = drawSky({ id, width: 358, height: 343, at, ...placeOptions(place), ...SKY_PRESETS.plate });
//
// Pure and deterministic: the same input gives the same picture on a server and in a browser.

export { WORD_LUMINANCE, capLuminance, contrast, hexToRgb, layer, luminance, mix, rgbToHex } from "./colour";
export { eveningAt, moonIllumination, moonName, moonPhase, phaseWord, solarNoonAt, sunByClock, sunOver, sunPosition, type MoonName, type SunAt, type SunPosition } from "./sun";
export { SKY_KEYS, SKY_WEATHERS, WEATHER, palette, weathered, type SkyPalette, type SkyWeather, type WeatherLook } from "./palette";
export { HORIZON_KINDS, type HorizonKind, type Landmark, type SkyExtras } from "./horizons";
export { drawSky, horizonFromLand, horizonUnderWords, skyStops, type SkyDrawOptions, type SkyDrawing, type SkyState } from "./draw";
export { INK_NIGHT, INK_ON_SKY, behindAt, clockWordRegions, inkFor, worstContrast, type SkyInk, type WordRegion } from "./ink";
export { CLOCK_WEATHER_KEPT_MS, clockSkyAt, clockWeather, conditionWords, weatherIcon, weatherOf, weatherOfCode, weatherOfSky, weatherWords, type ClockWeather, type WeatherIcon } from "./weather";
export { horizonFor, placeSeed, skyPlace, type HorizonChoice, type KnownPlace, type SkyPlace } from "./place";
export { DEEP_NIGHT_ALT, PLATE_SUN_BELOW, SKY_MEASURES, SKY_PRESETS, clockSettings, coverSettings, type SkyPresetName } from "./presets";
export { clockSkyOptions, firstNightAt, placeOptions, placePictureAt, type MomentPlace } from "./moments";
export { clockSentence, differenceFromHome } from "./clock-words";
