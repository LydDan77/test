"use client";

import type { Route } from "next";
import { useEffect, useId, useRef, useState } from "react";
import { cx } from "@/components/ui/cx";
import { STAR_COLOURS, constellationList, describeConstellation, layoutConstellation, layoutPending, starShape, type ConstellationOptions, type ConstellationStar, type Frame } from "@/lib/constellation";
import { ConstellationDrawing } from "./constellation-drawing";
import { watchOnScreen } from "./on-screen";
import "./sky.css";

// <Constellation>: a plan's figure, live (DESIGN.md sections 8.1 and 11).
//
//   <Constellation seed={seed} stars={stars} {...PRESETS.home} caption="Each thing you book lights a star."
//     label="Your Christmas trip as a constellation" href={tripHref} hrefLabel="Open Hartley Family Christmas" draw />
//
// It is a client component because a picture with names in it cannot simply be scaled: names
// are 13 or 15px whatever the size of the box, and they grow with the person's text. So the
// figure is fitted to its real box in the browser. On the server, and until the box has been
// measured, it is drawn at the size it was designed for (`width` by `height`), which on a
// phone is its real size: nothing moves when the page comes alive.
//
// What it does:
//  - fits the figure to its box, and to the person's text size, and again when either changes.
//    Its box is given its size by whoever places it (a height, or a flex basis): the picture
//    is laid over the box and never sizes it. Until it has been fitted on a wide screen, where
//    the box is not the designed one, its names are held back rather than shown at a scale;
//  - draws itself in the first time it scrolls into view (`draw`), star by star;
//  - when a star that was hollow arrives lit (she booked it; a guest said yes), that star
//    blooms and its lines draw in. Nothing else moves: the figure is fixed in its box.
//    That covers a change while the picture is on screen. When she arrives on a screen just
//    after lighting a star (she saved the booking on another screen and came back), say which
//    one with `fresh`: the figure stands complete, and that star blooms the moment the picture
//    is seen;
//  - makes the gold tag and each named hollow star real links, with targets of 44px or more
//    (`options.links`), and the whole picture one link under them (`href`);
//  - lets the star that needs you breathe. Once the figure stands, the two rings are small
//    elements of their own behind the drawing, so only the compositor moves them; and nothing
//    moves at all while the picture is off screen;
//  - while the plan's things are still on their way (`pending`), shows every slot as a faint
//    point: the shape comes from the seed, which is known first. When the things arrive the
//    stars take their states at once, with no animation. A lit star is never shown before it
//    is known to be lit.
//
// For a small picture with no names (a thumbnail, a kept trip in the gallery) use
// <ConstellationFigure>: it is drawn once on the server and needs no script.
//
// All motion is in sky.css behind `.motion`; with reduced motion the picture is simply complete.

type LayoutSettings = Partial<Omit<ConstellationOptions, "width" | "height" | "seed" | "stars" | "em" | "fresh">>;

export type ConstellationProps = {
  /** The plan's own number: seedFromId(plan.id). */
  seed: number;
  /** In slot order: from planThingStars() or planPeopleStars(). While `pending`: pendingStars(seed, count). */
  stars: readonly ConstellationStar[];
  /** The size it is designed for, in px: what is drawn until the box is measured. Spread a preset: {...PRESETS.home}. */
  width: number;
  height: number;
  /** How it is laid out: labels, links, padding, size. */
  options?: LayoutSettings;
  /** Used instead when the box is at least `minWidth` wide. */
  wide?: { minWidth: number; options: LayoutSettings };
  /** The frame the plan stored, if it has one. */
  frame?: Frame;
  /** One quiet line in the lane along the bottom. A tag with no seat beside its star takes the lane instead. */
  caption?: string;
  /** What the picture is of, for a screen reader: "The trip as a constellation". The sentence naming the stars is added. */
  subject?: string;
  /** The whole sentence, if you would rather write it. */
  label?: string;
  /** The word for the viewer's own star in that sentence and list ("Yours"), on a guest's page. */
  yours?: string;
  /** The whole picture as one link, under the tag (Home: the trip). */
  href?: Route;
  hrefLabel?: string;
  /** Draw itself in the first time it is seen. */
  draw?: boolean;
  /**
   * The id of a star that was lit just before this screen opened (the thing she has just
   * booked: a tool's key, or a person's id). The figure does not draw itself in: it stands
   * complete, and that one star blooms, with its ring and its lines, when the picture is first
   * seen. Ignored unless that star is lit. With reduced motion the star is simply lit.
   *
   *   <Constellation seed={seed} stars={stars} {...PRESETS.cover} fresh="car" />
   */
  fresh?: string | null;
  /**
   * The plan's things (or people) are not known yet: every slot is a faint point, with no
   * lines, names, tag or caption, and nothing to press. When it turns false the stars take
   * their states with no animation.
   */
  pending?: boolean;
  /**
   * The same picture as a plain list for a screen reader. It is only added when the sentence
   * could not name every star (more than twelve lit, or more than twelve dark): otherwise the
   * sentence has already said it all, once. False to leave it out whatever the count (the
   * same list is on the page right under the picture, with buttons).
   */
  list?: boolean;
  className?: string;
};

const clean = (id: string) => "c" + id.replace(/[^a-zA-Z0-9]/g, "");
const signatureOf = (stars: readonly ConstellationStar[], pending: boolean) => (pending ? "pending" : stars.map((star) => `${star.id}:${star.state}`).join("|"));

/** The star to bloom on arrival: only one that is there and lit. */
const arrivingStar = (stars: readonly ConstellationStar[], id: string | null | undefined, pending: boolean) => (!pending && id && stars.some((star) => star.id === id && star.state === "lit") ? id : null);

export function Constellation({ seed, stars, width, height, options, wide, frame, caption, subject, label, yours, href, hrefLabel, draw = false, fresh: freshOnArrival = null, pending = false, list = true, className }: ConstellationProps) {
  const id = clean(useId());
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: width, h: height, em: 1, fitted: false });
  const [seen, setSeen] = useState(false);
  // A star lit just before this screen opened: it blooms when the picture is seen, and the
  // figure does not also draw itself in (one thing moves at a time).
  const [arriving, setArriving] = useState<string | null>(() => arrivingStar(stars, freshOnArrival, pending));
  const [asked, setAsked] = useState(freshOnArrival);
  const [drawing, setDrawing] = useState(draw && !pending && !arriving);
  const [fresh, setFresh] = useState<string | null>(arriving);
  if (asked !== freshOnArrival) {
    // told about another star while on screen: the same moment, again
    setAsked(freshOnArrival);
    const next = arrivingStar(stars, freshOnArrival, pending);
    if (next) {
      setArriving(next);
      setFresh(next);
      setDrawing(false);
    }
  }

  // A star that was not lit and now is: it blooms. Worked out while rendering, from the stars
  // this picture last drew, so the very first frame of the new picture already carries it.
  const signature = signatureOf(stars, pending);
  const [last, setLast] = useState({ signature, pending, states: new Map(stars.map((star) => [star.id, star.state])) });
  if (last.signature !== signature) {
    // Coming out of `pending` nothing blooms: those stars were never shown as anything.
    const lit = last.pending || pending ? undefined : stars.find((star) => star.state === "lit" && last.states.has(star.id) && last.states.get(star.id) !== "lit");
    setLast({ signature, pending, states: new Map(stars.map((star) => [star.id, star.state])) });
    setFresh(lit ? lit.id : null);
    setArriving(null);
    setDrawing(false); // the figure has been drawn (or its place held): from now on only what changes moves
  }

  // The box, and the person's text size. The observer answers once at the start and again whenever the box changes.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const em = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      setBox((now) => (now.fitted && now.w === w && now.h === h && now.em === em ? now : { w, h, em, fitted: true }));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Seen: the figure draws itself the first time it comes into view.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      const timer = setTimeout(() => setSeen(true), 0);
      return () => clearTimeout(timer);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { threshold: 0.35 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Off screen, nothing in it moves.
  useEffect(() => {
    const el = ref.current;
    return watchOnScreen(el, (on) => el?.toggleAttribute("data-away", !on));
  }, []);

  // Once it has drawn itself, it is simply the picture.
  const count = stars.length;
  useEffect(() => {
    if (!seen || !drawing) return;
    const timer = setTimeout(() => setDrawing(false), 2400 + count * 130);
    return () => clearTimeout(timer);
  }, [seen, drawing, count]);

  // The bloom lasts a little over a second; then the star is simply lit. A star that blooms
  // on arrival waits to be seen first (sky.css holds it), so its time starts then.
  useEffect(() => {
    if (!fresh || (arriving && !seen)) return;
    const timer = setTimeout(
      () => {
        setFresh(null);
        setArriving(null);
      },
      arriving ? 2600 : 1800,
    );
    return () => clearTimeout(timer);
  }, [fresh, arriving, seen]);

  const settings = wide && box.w >= wide.minWidth ? { ...options, ...wide.options } : options;
  // Worked out on every render: a picture takes about a millisecond (its shape is remembered by
  // src/lib/constellation), and this component renders only when its box, its stars or its own
  // motion change.
  const layout = pending
    ? layoutPending({ ...settings, width: box.w, height: box.h, em: box.em, seed, stars, frame })
    : layoutConstellation({ ...settings, width: box.w, height: box.h, em: box.em, seed, stars, frame, caption, fresh });

  const kept = !!settings?.kept;
  const sentence = pending ? `${subject ?? "This plan as a constellation"}. Its stars are on their way.` : (label ?? describeConstellation(stars, { subject, kept, yours }));
  // The sentence names up to twelve stars of each kind (describeConstellation). When that was
  // all of them, a list after it would say the same thing a second time.
  const named = stars.filter((star) => star.state !== "gone" && star.name);
  const sentenceNamesAll = !label && named.filter((star) => star.state === "lit").length <= 12 && named.filter((star) => star.state !== "lit").length <= 12;
  const items = list && !pending && !sentenceNamesAll ? constellationList(stars, { kept, yours }) : [];

  // The star that needs you, once the figure stands in its real box: its two rings as elements
  // of their own, placed in the picture's own px (the drawing is 1:1 with the box by then).
  const next = !pending && box.fitted && seen && !drawing ? layout.stars.find((star) => star.visible && star.state === "next") : undefined;
  const shape = next ? starShape(next, layout.size) : null;
  const ring = shape && shape.kind === "hollow" ? shape.ring : null;

  return (
    <div ref={ref} className={cx("sk-stars", seen && "is-seen", box.fitted && "is-fitted", arriving && "is-arriving", className)} data-live="" data-rings={ring ? "" : undefined} aria-busy={pending || undefined}>
      {shape && ring ? (
        <span className="sk-rings" aria-hidden="true">
          {[ring.width, ring.width2].map((stroke, i) => {
            // each ring is a small picture of its own (so its stroke is drawn exactly as the
            // drawing's is), moved as one element
            const half = ring.r + stroke;
            return (
              <svg key={i} className={i === 0 ? "sk-ring" : "sk-ring sk-ring-2"} width={half * 2} height={half * 2} viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`} style={{ left: shape.cx - half, top: shape.cy - half }} focusable="false">
                <circle r={ring.r} fill="none" stroke={STAR_COLOURS.gold} strokeWidth={stroke} />
              </svg>
            );
          })}
        </span>
      ) : null}
      <ConstellationDrawing layout={layout} id={id} label={sentence} href={pending ? undefined : href} hrefLabel={hrefLabel} draw={drawing} />
      {items.length > 0 ? (
        <ul className="sr-only">
          {items.map((item) => (
            <li key={item.id}>
              {item.name}: {item.words}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
