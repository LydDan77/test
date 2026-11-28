import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { BrandLink } from "@/components/shell/top-bar";
import { cx } from "@/components/ui/cx";
import { Tag } from "@/components/ui/tag";

// Small pieces the sky gallery is laid out with. Not part of the design system.

/** The links between the gallery's pages. */
export function GalleryNav({ current }: { current: string }) {
  const pages: [string, string][] = [
    ["/dev/sky", "Plates"],
    ["/dev/sky/clocks", "Clocks"],
    ["/dev/sky/horizons", "Horizons"],
    ["/dev/sky/constellations", "Constellations"],
    ["/dev/sky/home", "Home"],
    ["/dev/sky/trip", "A trip"],
    ["/dev/sky/page", "The family’s page"],
    ["/dev/sky/your-sky", "Your sky"],
    ["/dev/sky/your-sky/empty", "Your sky, empty"],
    ["/dev/sky/keepsake", "Keepsake"],
    ["/dev/sky/proof-constellations", "Proof: constellations"],
    ["/dev/sky/proof-skies", "Proof: skies"],
    ["/dev/sky/proof-text", "Proof: larger text"],
  ];
  return (
    <nav aria-label="Sky gallery" className="flex flex-wrap gap-x-4 gap-y-1 text-15 font-bold">
      {pages.map(([href, label]) => (
        <Link key={href} href={href as Route} aria-current={href === current ? "page" : undefined} className={cx("inline-flex min-h-11 items-center underline decoration-star-ink decoration-2 underline-offset-4", href === current ? "text-ink" : "text-ink-2")}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** One page of the gallery: the brand, what this page shows, and the links to the others. */
export function GalleryPage({ current, title, lead, children }: { current: string; title: string; lead: string; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-[430px] px-4 pt-[env(safe-area-inset-top)] pb-24 rail:max-w-[1340px] rail:px-12 rail:pt-6">
      <header className="flex h-[52px] items-center justify-between">
        <BrandLink />
        <Tag>Not in production</Tag>
      </header>
      <h1 className="moment mt-2 text-32 text-ink">{title}</h1>
      <p className="mt-1.5 max-w-[760px] text-18 text-ink-2">{lead}</p>
      <div className="mt-3">
        <GalleryNav current={current} />
      </div>
      {children}
    </main>
  );
}

/** A heading and one sentence, as the proof sheets write them. */
export function Chapter({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mt-11">
      <h2 className="text-20 font-bold text-ink">{title}</h2>
      {children ? <p className="mt-1 mb-4 max-w-[820px] text-15 text-ink-2">{children}</p> : null}
    </div>
  );
}

/** A row of pictures with a label at its head. On a phone the label stands above, and a picture wider than the screen scrolls in its row. */
export function Row({ label, children, className }: { label?: string; children: ReactNode; className?: string }) {
  return (
    <div className="mt-3 rail:flex rail:items-start rail:gap-3.5">
      {label !== undefined ? <span className="block w-[92px] flex-none pb-2 text-15 leading-[1.3] font-bold text-ink rail:pt-3.5 rail:pb-0">{label}</span> : null}
      <div className={cx("flex min-w-0 flex-1 flex-wrap items-start gap-3 rail:gap-3.5 max-rail:-mx-4 max-rail:overflow-x-auto max-rail:px-4 max-rail:pb-4", className)}>{children}</div>
    </div>
  );
}

/** One picture and the words under it. */
export function Fig({ width, caption, children, className }: { width?: number; caption?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <figure className={cx("m-0 max-w-full flex-none", className)} style={width ? { width } : undefined}>
      {children}
      {caption ? <figcaption className="mt-[7px] max-w-full text-13 leading-[1.35] font-medium text-ink-2 [&_b]:text-ink">{caption}</figcaption> : null}
    </figure>
  );
}

/** The box a proof sheet draws a constellation in: a piece of night, with no sky of its own. */
export function NightBox({ width, height, children, className, style }: { width: number; height: number; children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={cx("relative isolate overflow-hidden rounded-[18px] text-on-plate [&>.sk-stars]:absolute [&>.sk-stars]:inset-0", className)} style={{ width, height, background: "linear-gradient(#0B1130, #1B1F58 70%, #33265F)", ...style }}>
      {children}
    </div>
  );
}

/** A phone-wide column: 390px, the width the screens are drawn at. */
export function Phone({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <figure className="m-0 w-[390px] max-w-full flex-none">
      <div className={cx("overflow-hidden rounded-[28px] bg-bg shadow-float", className)}>{children}</div>
      {label ? <figcaption className="mt-2 text-13 font-medium text-ink-2">{label}</figcaption> : null}
    </figure>
  );
}
