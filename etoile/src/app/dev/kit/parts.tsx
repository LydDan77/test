import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";

// The frame of the gallery: groups, and labelled specimens on paper or on a square of night.
// Only /dev/kit uses these.

export function Group({ id, title, note, children }: { id: string; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="mt-14 scroll-mt-6 border-t border-line pt-7">
      <h2 id={`${id}-h`} className="moment text-28">
        {title}
      </h2>
      {note ? <p className="mt-1.5 max-w-[44rem] text-17 text-ink-2">{note}</p> : null}
      <div className="mt-6 grid grid-cols-1 items-start gap-x-10 gap-y-8 rail:grid-cols-2">{children}</div>
    </section>
  );
}

/**
 * One specimen. `sky` puts it on night: only what may stand on a sky is ever shown that way.
 * `wide` lets it span both columns on a wide screen.
 */
export function Specimen({
  label,
  note,
  sky = false,
  wide = false,
  bare = false,
  className,
  children,
}: {
  label: string;
  note?: ReactNode;
  sky?: boolean;
  wide?: boolean;
  /** No width limit: the specimen is not meant for a phone column. */
  bare?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cx("min-w-0", wide && "rail:col-span-2")}>
      <p className="mb-2.5 flex flex-wrap items-baseline gap-x-2 text-13 font-bold text-ink-3">
        <span className="text-ink">{label}</span>
        {sky ? <span>on a sky</span> : null}
      </p>
      <div className={cx(!bare && !wide && "max-w-[398px]", sky && "rounded-card bg-plate p-4 text-on-plate shadow-sky", className)}>{children}</div>
      {note ? <p className="mt-2.5 max-w-[398px] text-15 text-ink-2">{note}</p> : null}
    </div>
  );
}

/** A few small things in a row, wrapping. */
export function Row({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("flex flex-wrap items-center gap-3", className)}>{children}</div>;
}

/** A few things stacked, 12 apart. */
export function Stack({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("flex flex-col gap-3", className)}>{children}</div>;
}
