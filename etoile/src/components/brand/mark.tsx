import { useId } from "react";
import { cx } from "@/components/ui/cx";
import { BRAND } from "@/lib/brand";

// The brand mark: one north star and three small stars, joined. The first constellation.
//
// It is the logo, not a status. It stands with the wordmark, before a guest's greeting, and
// before the one closing line at the foot of a screen, and nowhere else (DESIGN.md section 1,
// rule 1). Never use it, or any lone sparkle, as decoration.
//
// The shapes are the ones the design's builder computes (build.js: MARK, sparkle()).

const STARS =
  "M12,4.02Q13.34,14.75 21.6,16.5Q13.34,18.25 12,28.98Q10.66,18.25 2.4,16.5Q10.66,14.75 12,4.02Z" +
  "M26.4,2.17Q26.9,5.6 29.7,6.2Q26.9,6.8 26.4,10.23Q25.9,6.8 23.1,6.2Q25.9,5.6 26.4,2.17Z" +
  "M34.4,11.31Q34.81,14.11 37.1,14.6Q34.81,15.09 34.4,17.89Q33.99,15.09 31.7,14.6Q33.99,14.11 34.4,11.31Z" +
  "M27.6,22.32Q27.93,24.6 29.8,25Q27.93,25.4 27.6,27.68Q27.27,25.4 25.4,25Q27.27,24.6 27.6,22.32Z";
const BIG_STAR = "M12,4.02Q13.34,14.75 21.6,16.5Q13.34,18.25 12,28.98Q10.66,18.25 2.4,16.5Q10.66,14.75 12,4.02Z";
const SMALL_STARS =
  "M26.4,2.17Q26.9,5.6 29.7,6.2Q26.9,6.8 26.4,10.23Q25.9,6.8 23.1,6.2Q25.9,5.6 26.4,2.17Z" +
  "M34.4,11.31Q34.81,14.11 37.1,14.6Q34.81,15.09 34.4,17.89Q33.99,15.09 31.7,14.6Q33.99,14.11 34.4,11.31Z" +
  "M27.6,22.32Q27.93,24.6 29.8,25Q27.93,25.4 27.6,27.68Q27.27,25.4 25.4,25Q27.27,24.6 27.6,22.32Z";
const LINES = "M17.21,12.78L21.70,9.56M30.38,10.38L31.14,11.18M31.81,18.55L29.71,21.78";
const FLARE =
  "M12,-0.4Q12.65,8.05 13.3,16.5Q12.65,24.95 12,33.4Q11.35,24.95 10.7,16.5Q11.35,8.05 12,-0.4Z" +
  "M12,15.74Q20.5,16.12 29,16.5Q20.5,16.88 12,17.27Q3.5,16.88 -5,16.5Q3.5,16.12 12,15.74Z";
const SMALL_CENTRES: readonly [number, number, number][] = [
  [26.4, 6.2, 3.3],
  [34.4, 14.6, 2.7],
  [27.6, 25, 2.2],
];

const SIZES = {
  /** Before a closing line, before a guest's greeting: 23 by 18. */
  s: "h-[18px] w-[23px]",
  /** With the wordmark in the top bar: 36 by 28. */
  m: "h-7 w-9",
  /** With the wordmark on the rail: 42 by 33. */
  l: "h-[33px] w-[42px]",
} as const;

/**
 * The mark, in starlight drawn on paper (`--star-ink`). On a sky or a plate pass `onNight`:
 * there it is the gold of a lit star.
 */
export function Mark({ size = "m", onNight = false, className }: { size?: keyof typeof SIZES; onNight?: boolean; className?: string }) {
  return (
    <svg className={cx("flex-none", SIZES[size], onNight ? "text-star" : "text-star-ink", className)} viewBox="0 0 38.5 30" aria-hidden="true">
      <path d={LINES} fill="none" stroke="currentColor" strokeWidth="0.95" strokeLinecap="round" opacity="0.7" />
      <path d={STARS} fill="currentColor" />
    </svg>
  );
}

/**
 * The mark and the name, in the moment face. 24px in the top bar, 28px on the rail.
 * The name comes from BRAND; never write it inline.
 */
export function Wordmark({ size = "m", onNight = false, className }: { size?: "m" | "l"; onNight?: boolean; className?: string }) {
  return (
    <span className={cx("inline-flex min-h-11 items-center", size === "l" ? "gap-2.5 text-28" : "gap-2 text-24", className)}>
      <Mark size={size} onNight={onNight} />
      <span className="moment leading-none font-semibold">{BRAND.name}</span>
    </span>
  );
}

/**
 * The mark drawn large and lit, as the brightest star of a figure is drawn (a white heart, gold
 * tips, a four-way flare). It is the picture on the first-run plate and on the landing page:
 * the first constellation, before a person has one of their own. Only on night.
 */
export function MarkLit({ className, label }: { className?: string; /** What it is, for a screen reader. Left out, it is decoration. */ label?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const halo = `mark-halo-${id}`;
  const body = `mark-body-${id}`;
  return (
    <svg className={cx("h-[152px] w-[190px] flex-none", className)} viewBox="-5 -8 48.5 46" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : "true"}>
      <defs>
        <radialGradient id={halo}>
          <stop offset="0" stopColor="#FFF1C9" stopOpacity="0.7" />
          <stop offset="0.25" stopColor="#FFDB8E" stopOpacity="0.3" />
          <stop offset="1" stopColor="#FFD98A" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={body} gradientUnits="userSpaceOnUse" cx="12" cy="16.5" r="12.5">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.3" stopColor="#FFF6DC" />
          <stop offset="0.72" stopColor="#FFDE8E" />
          <stop offset="1" stopColor="#F4B942" />
        </radialGradient>
      </defs>
      <circle cx="12" cy="16.5" r="19" fill={`url(#${halo})`} />
      {SMALL_CENTRES.map(([cx0, cy0, r]) => (
        <circle key={`${cx0}-${cy0}`} cx={cx0} cy={cy0} r={r * 2.6} fill={`url(#${halo})`} />
      ))}
      <path d={FLARE} fill="#FFF4D6" opacity="0.55" />
      <path d={LINES} fill="none" stroke="#F8CE78" strokeWidth="0.6" strokeLinecap="round" opacity="0.9" />
      <path d={BIG_STAR} fill={`url(#${body})`} />
      <path d={SMALL_STARS} fill="#FFE3A0" />
    </svg>
  );
}
