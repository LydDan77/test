import { useId } from "react";
import { cx } from "@/components/ui/cx";
import { layoutConstellation, layoutPending, type ConstellationOptions, type ConstellationStar, type Frame } from "@/lib/constellation";
import { ConstellationDrawing } from "./constellation-drawing";
import "./sky.css";

// <ConstellationFigure>: a plan's figure as a small still picture (DESIGN.md section 8.1).
//
//   <ConstellationFigure seed={seed} stars={stars} {...PRESETS.thumbnail} />
//   <ConstellationFigure seed={seed} stars={kept} {...PRESETS.past} label="Duluth, July Fourth, kept: six stars, all lit" />
//
// For the sizes that carry no names: a thumbnail, the after-card in a flow, travel day's
// figure, a kept trip in the gallery, the Your sky strip. It is drawn once, on the server, at
// the size it was designed for, and scales with its box (which grows with the person's text),
// so it needs no script. Give its box a height (or place it over one): the picture is laid
// over the box and never sizes it. Nothing in it can be pressed: wrap it in a link if the whole picture
// is one. (Names are drawn if the settings ask for them: only do that in a box of a fixed
// size, as the keepsake card is, because the picture is scaled as one piece.)
//
// For a figure with names, links or motion, use <Constellation>.

type LayoutSettings = Partial<Omit<ConstellationOptions, "width" | "height" | "seed" | "stars" | "fresh">>;

export type ConstellationFigureProps = {
  seed: number;
  stars: readonly ConstellationStar[];
  /** The size it is designed for, in px. Spread a preset: {...PRESETS.thumbnail}. */
  width: number;
  height: number;
  options?: LayoutSettings;
  frame?: Frame;
  /** What it is, for a screen reader. Left out, the picture is decoration (the words beside it say what it is). */
  label?: string;
  /** The plan's things are not known yet: every slot is a faint point (see <Constellation pending>). */
  pending?: boolean;
  /**
   * The id of a star that was lit just before this screen opened: it blooms once, with its
   * ring and its lines, when the page arrives (see <Constellation fresh>). The one thing a
   * still picture ever does; it needs no script. Ignored unless that star is lit.
   */
  fresh?: string | null;
  className?: string;
};

export function ConstellationFigure({ seed, stars, width, height, options, frame, label, pending = false, fresh = null, className }: ConstellationFigureProps) {
  const id = "c" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const blooming = !pending && fresh && stars.some((star) => star.id === fresh && star.state === "lit") ? fresh : null;
  // Links belong to the live picture. Names are drawn only where the box is a fixed size (the keepsake card):
  // a still picture is scaled with its box, and names must not be.
  const layout = pending ? layoutPending({ ...options, width, height, seed, stars, frame }) : layoutConstellation({ ...options, links: undefined, width, height, seed, stars, frame, fresh: blooming });
  return (
    // A still picture is still: the ring of the star that needs you is drawn once and does not breathe.
    <div className={cx("sk-stars is-seen", blooming && "is-arriving", className)} data-still="">
      <ConstellationDrawing layout={layout} id={id} label={label} scale />
    </div>
  );
}
