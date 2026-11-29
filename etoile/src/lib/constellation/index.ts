// Constellations (DESIGN.md section 8.1). Import from "@/lib/constellation".
//
// Every trip is a constellation; every yes lights a star. This is the pure half: the shape of
// a plan's figure, where everything sits in a box of a given size, the words that stand for
// the picture, and the two readings of a plan's real data (its things, its people).
// The React half is src/components/sky.
//
//   const seed = seedFromId(plan.id);
//   const { stars } = planThingStars({ seed, readiness, tools });
//   const layout = layoutConstellation({ width: 330, height: 188, seed, stars, labels: "next", links: "tag" });
//
// Pure and deterministic: the same input gives the same picture on a server and in a browser.

export { rng, seedFromId } from "./rng";
export { sparkle, type Box, type Point } from "./geometry";
export { ASPECT, MAX_LINES_PER_STAR, MIN_ANGLE, MIN_CLEAR, MIN_GAP, figure, figureFrame, type Edge, type Figure, type Frame } from "./figure";
export { clipName, textWidth } from "./metrics";
export {
  layoutConstellation,
  type ConstellationLayout,
  type ConstellationOptions,
  type ConstellationStar,
  type LabelMode,
  type LayoutReport,
  type LineSegment,
  type LinkMode,
  type PlacedLine,
  type PlacedLink,
  type PlacedName,
  type PlacedStar,
  type SeatSide,
  type StarMagnitude,
  type StarState,
} from "./layout";
export { BRAND_MARK, GLYPH, STAR_COLOURS, STAR_GRADIENTS, burstShape, dottedOpacity, lineStrokes, nameShape, starShape, type StarShape } from "./shapes";
export { constellationSvg, escapeXml, type SvgOptions } from "./svg";
export { afterCardLines, constellationList, countWord, describeConstellation, starCaption, type DescribeOptions, type StarListItem } from "./describe";
export {
  TO_DO_STAR_NAME,
  allLit,
  layoutPending,
  pendingStars,
  planPeopleStars,
  planThingStars,
  slotMagnitude,
  type PeopleStars,
  type PeopleStarsInput,
  type PersonForStar,
  type ThingStar,
  type ThingStars,
  type ThingStarsInput,
} from "./plan-stars";
export { PRESETS, type ConstellationPreset, type PresetName } from "./presets";
