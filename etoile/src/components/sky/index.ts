// The sky, the constellations and the world clock: the React half (DESIGN.md sections 7 to 9).
// Import from "@/components/sky". See them all at /dev/sky.
//
//   plates          <HomePlate> <TripCover> <InvitationPlate> <AfterCard> <LeavePlate> <FirstRunPlate> <FigurePlate>
//                   <PlanThumbnail> <KeepsakeCard> <PlacePicture> <SmallSky>
//   the world clock <WorldClock> <ClockPane> <AddPlacePane> <NowClock>
//   Your sky        <YourSky> <YourSkyEmpty> <YourSkyStrip>
//   the two parts   <Constellation> / <ConstellationFigure>, <Sky> / <SkyStill>
//
// What to give them comes from the pure halves: src/lib/constellation (a plan's stars, from its
// readiness or its people) and src/lib/sky (a place as a sky is drawn for it, and the moment).

export { Constellation, type ConstellationProps } from "./constellation";
export { ConstellationFigure, type ConstellationFigureProps } from "./constellation-figure";
export { Sky, type SkyMeasure, type SkyProps } from "./sky";
export { SkyStill, type SkyStillProps } from "./sky-still";
export { ChangingTag } from "./changing-tag";
export {
  AfterCard,
  CornerLink,
  FigurePlate,
  FirstRunPlate,
  HomePlate,
  InvitationPlate,
  KeepsakeCard,
  LeavePlate,
  MoonDot,
  PlacePicture,
  PlanThumbnail,
  SmallSky,
  TripCover,
  afterCardLine,
  type AfterCardProps,
  type FigurePlateProps,
  type FirstRunPlateProps,
  type HomePlateProps,
  type InvitationPlateProps,
  type KeepsakeCardProps,
  type LeavePlateProps,
  type PlacePictureProps,
  type PlanThumbnailProps,
  type SmallSkyProps,
  type TripCoverProps,
} from "./plates";
export { AddPlacePane, ClockPane, NowClock, WeatherGlyph, WorldClock, useMinute, type ClockPaneProps, type NowClockProps } from "./clock";
export { YourSky, YourSkyEmpty, YourSkyStrip, type KeptTrip, type YourSkyEmptyProps, type YourSkyProps, type YourSkyStripProps } from "./your-sky";
