import { useId } from "react";
import { cx } from "@/components/ui/cx";
import { drawSky, type SkyDrawOptions } from "@/lib/sky";
import "./sky.css";

// <SkyStill>: a sky drawn once, on the server, at a fixed size (DESIGN.md section 8.2).
//
//   <SkyStill width={92} height={92} options={{ ...placeOptions(place), ...SKY_PRESETS.thumbnail, at: firstNight }} />
//
// For pictures whose size is known: a thumbnail, a small sky behind an icon, a place picture,
// the keepsake card, the Your sky strip. No script, no measuring: the picture covers its box
// and is cut to it, anchored at the bottom so the land stays in view.
//
// It fills its parent, which must be `position: relative; isolation: isolate` (as every plate,
// chip and pane in sky.css is), and sits behind what follows it.
//
// A sky with weather in it still falls (CSS only); for one whose horizon follows the words, or
// that must be redrawn for a box of any size, use <Sky>.

export type SkyStillProps = {
  options: Omit<SkyDrawOptions, "id" | "width" | "height">;
  /** The size it is drawn at, in px. */
  width: number;
  height: number;
  /** False to hide it from screen readers (the words beside it say what it is). Default: it is labelled "The sky over …". */
  labelled?: boolean;
  className?: string;
};

export function SkyStill({ options, width, height, labelled = true, className }: SkyStillProps) {
  const id = "s" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const sky = drawSky({ ...options, id, width, height });
  const svg = labelled ? sky.svg : sky.svg.replace(/ role="img" aria-label="[^"]*"/, ' aria-hidden="true"');
  const html = svg + (sky.falling ? `<div class="sk-wx sk-wx-${sky.falling.kind}" aria-hidden="true"><div class="sk-wx-fall">${sky.falling.tile}${sky.falling.tile}</div></div>` : "");
  return <div className={cx("sk-sky", className)} dangerouslySetInnerHTML={{ __html: html }} />;
}
