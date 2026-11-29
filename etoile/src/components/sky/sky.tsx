"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cx } from "@/components/ui/cx";
import { drawSky, horizonFromLand, horizonUnderWords, type SkyDrawOptions } from "@/lib/sky";
import { watchOnScreen } from "./on-screen";
import "./sky.css";

// <Sky>: a real sky behind the words of a plate, a cover or a clock (DESIGN.md section 8.2).
//
//   <div className="sk-plate …">
//     <Sky width={358} height={343} options={{ ...placeOptions(place), ...SKY_PRESETS.plate, at: firstNight }} />
//     … words …
//   </div>
//
// It fills its parent (which must be `position: relative; isolation: isolate`: every plate and
// pane in sky.css is) and sits behind what follows it.
//
// It is a client component because a sky is drawn for its box: the number and size of its
// stars, its land and its horizon all depend on how large the picture really is, and on some
// screens the horizon is measured from the words that stand on it. On the server, and until
// the box has been measured, it is drawn at the size it was designed for, which on a phone is
// its real size, so nothing changes when the page comes alive. It is static SVG: nothing here
// runs per frame. Twinkling and falling are CSS, behind `.motion`, and both are paused while
// the picture is off screen.
//
// For a small fixed picture (a thumbnail, a small sky, the keepsake card) use <SkyStill>: it
// is drawn once on the server and needs no script.

export type SkyMeasure = {
  /**
   * A clock: the horizon sits `gap` px (16) under the last line of this element (a selector,
   * looked up in the sky's parent), and the sun and moon ride in that strip.
   */
  under?: string;
  gap?: number;
  /** A cover: the words that stand below the horizon (a selector). The horizon is `landPad` px above them. */
  landFor?: string;
  landPad?: number;
  /** An invitation: the flat ground is as deep as this line of words (a selector) plus `liftPad`. */
  liftFor?: string;
  liftPad?: number;
  /** … and the horizon is this far above that flat ground. */
  landAbove?: number;
  /** Your sky: the horizon starts this many px up from the bottom. */
  land?: number;
};

export type SkyProps = {
  /** Everything the sky is drawn from but its box: the place, the moment, the weather, and a preset from SKY_PRESETS. */
  options: Omit<SkyDrawOptions, "id" | "width" | "height">;
  /** The size it is designed for, in px: what is drawn on the server and until the box is measured. */
  width: number;
  height: number;
  /** Where the horizon is measured from, when it follows the words. */
  measure?: SkyMeasure;
  /**
   * Used instead once the box is at least `minWidth` wide. The land and the stars are drawn in
   * proportion to the box, which suits a card; a sky that fills a whole window (Your sky on a
   * computer) would get trees as tall as a house and stars like snow, so it asks for less.
   */
  wide?: { minWidth: number; options: Partial<SkyProps["options"]> };
  className?: string;
};

type Measured = { w: number; h: number; under?: number; lift?: number; land?: number };

/** The options a sky is drawn with once its box and its words have been measured. */
function settle(options: SkyProps["options"], measure: SkyMeasure | undefined, m: Measured): Omit<SkyDrawOptions, "id"> {
  const out: Omit<SkyDrawOptions, "id"> = { ...options, width: m.w, height: m.h };
  if (m.lift != null) out.lift = m.lift;
  if (m.land != null) out.horizon = horizonFromLand(m.h, m.land, out.lift || 0);
  if (m.under != null) Object.assign(out, horizonUnderWords(m.under, m.h, { gap: measure?.gap, lift: out.lift }));
  return out;
}

export function Sky({ options, width, height, measure, wide, className }: SkyProps) {
  const id = "s" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const ref = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<Measured>({ w: width, h: height });
  const measureKey = JSON.stringify(measure ?? null);

  useEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent || typeof ResizeObserver === "undefined") return;
    const spec: SkyMeasure = JSON.parse(measureKey) ?? {};
    const find = (selector: string | undefined) => (selector ? parent.querySelector(selector) : null);
    const read = () => {
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const next: Measured = { w: Math.round(box.width), h: Math.round(box.height) };
      const liftFor = find(spec.liftFor);
      if (liftFor) next.lift = Math.round(liftFor.getBoundingClientRect().height) + (spec.liftPad || 0);
      const landFor = find(spec.landFor);
      if (landFor) next.land = Math.round(landFor.getBoundingClientRect().height) + (spec.landPad || 0);
      if (spec.landAbove != null) next.land = (next.lift || 0) + spec.landAbove;
      if (spec.land != null) next.land = spec.land;
      const under = find(spec.under);
      if (under) next.under = Math.round((under.getBoundingClientRect().bottom - box.top) * 10) / 10;
      setMeasured((now) => (now.w === next.w && now.h === next.h && now.under === next.under && now.lift === next.lift && now.land === next.land ? now : next));
    };
    // The observer answers once at the start, and again when the box or the words that set the
    // horizon change size (a long city name wraps, the person's text grows, the window is resized).
    let timer: ReturnType<typeof setTimeout> | undefined;
    let first = true;
    const observer = new ResizeObserver(() => {
      if (first) {
        first = false;
        read();
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(read, 120);
    });
    observer.observe(el);
    for (const selector of [spec.under, spec.landFor, spec.liftFor]) {
      const words = find(selector);
      if (words) observer.observe(words);
    }
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [measureKey]);

  // Off screen, nothing in it moves.
  useEffect(() => {
    const el = ref.current;
    return watchOnScreen(el, (on) => el?.toggleAttribute("data-away", !on));
  }, []);

  const optionsKey = JSON.stringify(wide && measured.w >= wide.minWidth ? { ...options, ...wide.options } : options);
  const html = useMemo(() => {
    const sky = drawSky({ ...settle(JSON.parse(optionsKey), JSON.parse(measureKey) ?? undefined, measured), id });
    return sky.svg + (sky.falling ? `<div class="sk-wx sk-wx-${sky.falling.kind}" aria-hidden="true"><div class="sk-wx-fall">${sky.falling.tile}${sky.falling.tile}</div></div>` : "");
  }, [optionsKey, measureKey, measured, id]);

  // suppressHydrationWarning: the picture is arithmetic, and a browser's sine may differ from
  // the server's in the last digit; whatever the server drew is replaced on the first measure.
  return <div ref={ref} className={cx("sk-sky", className)} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />;
}
