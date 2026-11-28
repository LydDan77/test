import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import {
  STAR_COLOURS,
  STAR_GRADIENTS,
  burstShape,
  dottedOpacity,
  lineStrokes,
  nameShape,
  starShape,
  type ConstellationLayout,
  type PlacedLink,
  type PlacedName,
  type PlacedStar,
} from "@/lib/constellation";

// The drawing of a constellation: one <svg> from a layout (src/lib/constellation).
//
// Used by <Constellation> (the live picture, fitted to its box in the browser) and by
// <ConstellationFigure> (a small still picture, drawn once on the server). It has no state and
// no effects, so it can be either. The markup is the design generator's, element for element:
// the classes (`cs-star`, `cs-line`, `cs-name` …) are what sky.css animates.
//
// A star you can press is a real link: the star and its name together, with a target of at
// least 44px. A lit star is never one.

export type ConstellationDrawingProps = {
  layout: ConstellationLayout;
  /** Unique within the page: the gradients are named after it. */
  id: string;
  /** One sentence naming what is lit and what is not. Left out (with nothing to press), the picture is decoration. */
  label?: string;
  /** The whole picture as one link, lying under the tag (Home: the trip). */
  href?: string;
  hrefLabel?: string;
  /** Add the class that makes the figure draw itself in. */
  draw?: boolean;
  /** Scale the drawing to its box instead of drawing it at its own size (a still picture). */
  scale?: boolean;
};

const vars = (values: Record<string, string | number>) => values as CSSProperties;

function Stops({ list }: { list: readonly (readonly [number, string, number])[] }) {
  return list.map(([offset, colour, opacity]) => <stop key={offset} offset={offset} stopColor={colour} stopOpacity={opacity === 1 ? undefined : opacity} />);
}

/** A link inside the app goes through the router; anything else is a plain link. */
function StarLink({ href, label, className, children }: { href: string; label: string; className: string; children: ReactNode }) {
  if (href.startsWith("/") && !href.startsWith("//")) {
    return (
      <Link className={className} href={href as Route} aria-label={label}>
        {children}
      </Link>
    );
  }
  return (
    <a className={className} href={href} aria-label={label}>
      {children}
    </a>
  );
}

function Star({ star, size, id }: { star: PlacedStar; size: number; id: string }) {
  const shape = starShape(star, size);
  const burst = star.fresh ? burstShape(star, size) : null;
  return (
    <>
      <g className={`cs-star is-${star.state}${star.fresh ? " is-fresh" : ""}${star.you ? " is-you" : ""}`} data-star={star.id} style={vars({ "--at": star.order })}>
        {shape.kind === "gone" ? <circle cx={shape.cx} cy={shape.cy} r={shape.r} fill={STAR_COLOURS.white} opacity="0.5" /> : null}
        {shape.kind === "lit" ? (
          <>
            <circle className="cs-halo" cx={shape.cx} cy={shape.cy} r={shape.haloR} fill={`url(#${id}${shape.lead ? "g" : "h"})`} />
            {shape.flare ? <path d={shape.flare} fill={STAR_COLOURS.flare} opacity="0.62" /> : null}
            <path className="cs-body" d={shape.body} fill={shape.lead ? `url(#${id}b)` : STAR_COLOURS.lit} />
            {shape.heartR != null ? <circle cx={shape.cx} cy={shape.cy} r={shape.heartR} fill={STAR_COLOURS.heart} /> : null}
          </>
        ) : null}
        {shape.kind === "hollow" ? (
          <>
            {shape.ring ? (
              <>
                <circle className="cs-pulse" cx={shape.cx} cy={shape.cy} r={shape.ring.r} fill="none" stroke={STAR_COLOURS.gold} strokeWidth={shape.ring.width} />
                <circle className="cs-pulse cs-pulse-2" cx={shape.cx} cy={shape.cy} r={shape.ring.r} fill="none" stroke={STAR_COLOURS.gold} strokeWidth={shape.ring.width2} />
              </>
            ) : null}
            <path className="cs-body" d={shape.body} fill={STAR_COLOURS.hollowFill} stroke={shape.stroke} strokeWidth={shape.strokeWidth} strokeLinejoin="round" />
          </>
        ) : null}
      </g>
      {burst ? <circle className="cs-burst is-fresh" cx={burst.cx} cy={burst.cy} r={burst.r} fill="none" stroke={STAR_COLOURS.lit} strokeWidth={burst.width} /> : null}
    </>
  );
}

function Name({ name }: { name: PlacedName }) {
  const shape = nameShape(name);
  return (
    <>
      {name.leader ? (
        <line className="cs-leader" x1={name.leader.x1} y1={name.leader.y1} x2={name.leader.x2} y2={name.leader.y2} stroke={name.leader.gold ? STAR_COLOURS.gold : STAR_COLOURS.white} strokeWidth="1.2" strokeLinecap="round" opacity="0.8" />
      ) : null}
      {shape.rect ? (
        <g className={`cs-name is-tag ${name.gold ? "is-gold" : "is-glass"}${name.you ? " is-you" : ""}`}>
          <rect x={shape.rect.x} y={shape.rect.y} width={shape.rect.width} height={shape.rect.height} rx={shape.rect.rx} fill={name.gold ? STAR_COLOURS.gold : STAR_COLOURS.glass} />
          <text x={shape.text.x} y={shape.text.y} fontSize={shape.text.fontSize} fontWeight="700" fill={name.gold ? STAR_COLOURS.onGold : STAR_COLOURS.white}>
            {name.text}
          </text>
          {shape.arrow ? <path d={shape.arrow} fill="none" stroke={STAR_COLOURS.onGold} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /> : null}
        </g>
      ) : (
        <text className={`cs-name is-${name.state}`} x={shape.text.x} y={shape.text.y} fontSize={shape.text.fontSize} fontWeight="600" fill={STAR_COLOURS.white} style={vars({ "--at": name.order })}>
          {name.text}
        </text>
      )}
    </>
  );
}

export function ConstellationDrawing({ layout, id, label, href, hrefLabel, draw = false, scale = false }: ConstellationDrawingProps) {
  const { width: w, height: h, size } = layout;
  const strokes = lineStrokes(layout);
  const interactive = layout.links.length > 0 || !!href;
  const nameOf = new Map<number, PlacedName>(layout.names.map((name) => [name.star, name]));
  const linkOf = new Map<number, PlacedLink>(layout.links.map((link) => [link.star, link]));
  const litLines = layout.lines.filter((line) => line.lit);
  const shown = layout.stars.filter((star) => star.visible);

  return (
    <svg
      className={`cs${draw ? " cs-draw" : ""}`}
      viewBox={`0 0 ${w} ${h}`}
      width={scale ? undefined : w}
      height={scale ? undefined : h}
      role={interactive ? "group" : label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={!interactive && !label ? "true" : undefined}
      focusable={interactive ? undefined : "false"}
    >
      <defs>
        <radialGradient id={`${id}h`}>
          <Stops list={STAR_GRADIENTS.halo} />
        </radialGradient>
        <radialGradient id={`${id}b`}>
          <Stops list={STAR_GRADIENTS.body} />
        </radialGradient>
        <radialGradient id={`${id}g`}>
          <Stops list={STAR_GRADIENTS.glow} />
        </radialGradient>
      </defs>

      {/* lines: gold between two lit stars, with a soft glow (two wider strokes underneath, the outer one fainter: no filter); dotted to a hollow star */}
      <g fill="none" strokeLinecap="round" className="cs-lines">
        {strokes.haze != null && litLines.length > 0 ? (
          <g stroke={STAR_COLOURS.lineGlow} opacity="0.08">
            {litLines.map((line) => (
              <line key={`${line.a}-${line.b}`} className={`cs-line${line.fresh ? " is-fresh" : ""}`} {...line.parts[0]} style={vars({ "--len": line.length, "--at": line.order })} strokeDasharray={line.length} strokeWidth={strokes.haze as number} />
            ))}
          </g>
        ) : null}
        <g stroke={STAR_COLOURS.lineGlow} opacity="0.17">
          {strokes.glow != null
            ? litLines.map((line) => (
                <line key={`${line.a}-${line.b}`} className={`cs-line${line.fresh ? " is-fresh" : ""}`} {...line.parts[0]} style={vars({ "--len": line.length, "--at": line.order })} strokeDasharray={line.length} strokeWidth={strokes.glow as number} />
              ))
            : null}
        </g>
        <g stroke={STAR_COLOURS.line} opacity="0.92">
          {layout.lines.map((line) =>
            line.lit ? (
              <line key={`${line.a}-${line.b}`} className={`cs-line${line.fresh ? " is-fresh" : ""}`} {...line.parts[0]} style={vars({ "--len": line.length, "--at": line.order })} strokeDasharray={line.length} strokeWidth={strokes.line} />
            ) : (
              line.parts.map((part, i) => (
                <line key={`${line.a}-${line.b}-${i}`} className="cs-gap" {...part} stroke={STAR_COLOURS.white} strokeWidth={strokes.dotted} strokeDasharray={`0.1 ${strokes.dotGap}`} opacity={dottedOpacity(line)} />
              ))
            ),
          )}
        </g>
      </g>

      <g>
        {/* what cannot be pressed: lit stars, and hollow ones with no address */}
        {shown.map((star) => {
          if (linkOf.has(star.index)) return null;
          const name = nameOf.get(star.index);
          return (
            <g key={star.id}>
              <Star star={star} size={size} id={id} />
              {name ? <Name name={name} /> : null}
            </g>
          );
        })}
        {layout.caption ? (
          <text className="cs-caption" x={layout.caption.x} y={layout.caption.y} textAnchor="middle" fontSize={Math.round(layout.caption.fontSize * 100) / 100} fontWeight="600" fill={STAR_COLOURS.caption}>
            {layout.caption.text}
          </text>
        ) : null}
        {/* the whole picture as one link. It lies over the drawing and under the tag. */}
        {href ? (
          <StarLink className="cs-link cs-all" href={href} label={hrefLabel || "Open"}>
            <rect className="cs-hit" x="0" y="0" width={w} height={h} rx="16" fill="#fff" fillOpacity="0" />
          </StarLink>
        ) : null}
        {/* what can be pressed: the star and its name are one link */}
        {shown.map((star) => {
          const link = linkOf.get(star.index);
          if (!link) return null;
          const name = nameOf.get(star.index);
          return (
            <StarLink key={star.id} className="cs-link" href={link.href} label={link.label}>
              {link.targets.map((t) => (
                <rect key={t.kind} className="cs-hit" x={t.x} y={t.y} width={t.width} height={t.height} rx="12" fill="#fff" fillOpacity="0" />
              ))}
              <Star star={star} size={size} id={id} />
              {name ? <Name name={name} /> : null}
            </StarLink>
          );
        })}
      </g>
    </svg>
  );
}
