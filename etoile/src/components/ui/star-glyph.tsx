import { cx } from "./cx";

// The two small stars that are allowed outside a sky (DESIGN.md section 1, rule 1):
//   next  the ringed star, beside the words "needs you" and in a flow bar's square of night
//   lit   the lit star, in a toast, on a guest's "You're coming" button and in a flow bar
// Stars live in the sky and ticks live on paper: never use either as a bullet, a badge, a
// rating or a decoration. The shapes are the ones the constellation generator draws
// (stars.js, glyph()).

const NEXT_PATH = "M12,4.19Q13.09,10.67 18.4,12Q13.09,13.33 12,19.81Q10.91,13.33 5.6,12Q10.91,10.67 12,4.19Z";
const LIT_PATH = "M12,1.75Q13.43,10.26 20.4,12Q13.43,13.74 12,22.25Q10.57,13.74 3.6,12Q10.57,10.26 12,1.75Z";

export type StarGlyphKind = "next" | "lit";

export function StarGlyph({
  kind,
  className,
  onNight = false,
}: {
  kind: StarGlyphKind;
  /** Size it with a class (`size-5` is the default, 20px). */
  className?: string;
  /** In a square of night (a flow bar): the ring is drawn in starlight in both themes. */
  onNight?: boolean;
}) {
  const classes = cx("flex-none overflow-visible", className ?? "size-5");
  if (kind === "lit") {
    return (
      <svg className={classes} viewBox="0 0 24 24" aria-hidden="true">
        {onNight ? null : <circle cx="12" cy="12" r="12" fill="var(--star-sky)" />}
        <path d={LIT_PATH} fill="var(--star)" />
      </svg>
    );
  }
  const stroke = onNight ? "var(--star)" : "var(--star-ring)";
  return (
    <svg className={classes} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.6" fill="none" stroke={stroke} strokeWidth="1.8" />
      <path d={NEXT_PATH} fill="none" stroke={stroke} strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}
