// The sizes a constellation is drawn at, and the settings each use passes to the layout
// (DESIGN.md sections 7 and 8.1). One table, so no screen invents its own.

import type { ConstellationOptions } from "./layout";

export type ConstellationPreset = {
  /** The box it is designed for, in px at the usual text size. The live picture is fitted to its real box. */
  width: number;
  height: number;
  options: Partial<Omit<ConstellationOptions, "width" | "height" | "seed" | "stars">>;
  /** Used instead when the box is at least `minWidth` wide (Home's plate on a wide screen names what is left, as a cover does). */
  wide?: { minWidth: number; options: Partial<Omit<ConstellationOptions, "width" | "height" | "seed" | "stars">> };
};

export const PRESETS = {
  /** Home's plate: only the tag is named, and only the tag (and the whole picture) can be pressed. */
  home: {
    width: 330,
    height: 188,
    options: { labels: "next", links: "tag", pad: [12, 18, 44, 18], size: 1.14, line: 1.1, maxLine: 74 },
    wide: { minWidth: 440, options: { labels: "left", labelSize: 15, pad: [24, 76, 48, 76], size: 1.28, maxLine: 124 } },
  },
  /** A trip's cover: what is left is named at 15px; the tag and each named hollow star can be pressed. */
  cover: { width: 390, height: 228, options: { labels: "left", labelSize: 15, links: "named", bleed: 14, pad: [18, 60, 44, 60], maxLine: 74, size: 1.08 } },
  /** A trip's cover when every star is lit: nothing to name, nothing to press. */
  coverDone: { width: 390, height: 228, options: { labels: "none", pad: [18, 60, 44, 60], maxLine: 74, size: 1.08 } },
  /** An invitation: people as named stars (up to twelve; past that only the viewer's own), "You" in glass. Nothing can be pressed. */
  invitation: { width: 358, height: 196, options: { labels: "auto", labelSize: 15, youWord: "You", pad: [22, 66, 24, 66], maxLine: 66, size: 1.05 } },
  /** The newest kept figure in Your sky, large, with its names. */
  kept: { width: 358, height: 272, options: { kept: true, labels: "auto", labelSize: 15, pad: [30, 58, 30, 58], size: 1.3, line: 1.2, maxLine: 84 } },
  /** The keepsake card that is sent to the family. */
  keepsake: { width: 432, height: 222, options: { kept: true, labels: "auto", labelSize: 15, pad: [20, 46, 20, 46], size: 1.2, line: 1.15, maxLine: 86 } },
  /** An earlier trip in the Your sky gallery: no names. */
  past: { width: 174, height: 104, options: { kept: true, pad: [10, 12, 10, 12], size: 0.66, maxLine: 44 } },
  /** One of the six figures in the Your sky strip on Home. */
  strip: { width: 53, height: 50, options: { kept: true, pad: [6, 5, 6, 5], size: 0.34 } },
  /** The 92px thumbnail of another plan ("Also coming up", the Trips list). */
  thumbnail: { width: 92, height: 92, options: { pad: [10, 10, 34, 10], size: 0.4 } },
  /** The 112 by 152 thumbnail on the family's page card: the guests' view. */
  pageThumbnail: { width: 112, height: 152, options: { pad: [14, 12, 62, 12], size: 0.4, alignY: 0.3 } },
  /** The after-card in a flow: "When it's booked, the car's star comes on." */
  after: { width: 112, height: 76, options: { pad: [10, 10, 10, 10], size: 0.5, maxLine: 30 } },
  /** Travel day's "Leave home by" plate: the plan's figure, all lit. */
  leave: { width: 166, height: 112, options: { pad: [8, 6, 8, 6], size: 0.66, maxLine: 36 } },
} as const satisfies Record<string, ConstellationPreset>;

export type PresetName = keyof typeof PRESETS;
