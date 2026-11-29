import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import "@/components/sky/sky.css";
import { cx } from "./cx";
import { tidy } from "./text";

// Chips and tags (DESIGN.md section 7). None of these can be pressed.
// The gold tag ("Car · needs you") is not here: it is drawn by the constellation, it is always
// a link, and it is the only gold tag there is. A tag on a sky that cannot be pressed is glass.

/**
 * A tag on a sky: "+1 hr", "3 things left", "Clear, 74°". 26 tall (22 on a clock), 13px bold.
 * Never gold, never outlined. `live` announces it politely when its words change.
 *
 * There is one glass tag: this draws the rule the sky's own parts use (`.sk-glass` in
 * src/components/sky/sky.css). Its height is in rem, so it grows with the person's text.
 */
export function GlassTag({
  icon: Icon,
  size = "m",
  live = false,
  className,
  children,
}: {
  icon?: LucideIcon;
  /** `m` 26 tall; `s` 22 tall, on a clock; `l` 34 tall at 15px, on Home's wide plate. */
  size?: "s" | "m" | "l";
  live?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span aria-live={live ? "polite" : undefined} data-size={size === "m" ? undefined : size} className={cx("sk-glass", className)}>
      {Icon ? <Icon strokeWidth={2} aria-hidden="true" /> : null}
      {tidy(children)}
    </span>
  );
}

/** How long from now, on the "Leave home by" plate: "1 hr 18 min from now". Glass, 15px bold. */
export function FromNowTag({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cx("sk-fromnow", className)}>{tidy(children)}</span>;
}

/**
 * A reason, beside a filled-in answer: "30 minutes after you land". 13px bold on a quiet fill,
 * with a 16px icon. It says why the app chose what it chose.
 */
export function Hint({ icon: Icon, className, children }: { icon?: LucideIcon; className?: string; children: ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 self-start rounded-pill bg-surface-2 py-[5px] pr-3 text-13 font-bold text-ink", Icon ? "pl-[9px]" : "pl-3", className)}>
      {Icon ? <Icon className="size-4 flex-none" strokeWidth={2} aria-hidden="true" /> : null}
      {tidy(children)}
    </span>
  );
}

/**
 * A small label on paper: "Example", "Optional", "Draft". 13px bold on a quiet fill. It is a
 * word about a thing, not a status: a status is <Status>, a word plus a shape.
 */
export function Tag({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cx("inline-flex min-h-[1.625rem] flex-none items-center rounded-pill bg-surface-2 px-2.5 py-0.5 text-13 font-bold whitespace-nowrap text-ink-2", className)}>{children}</span>;
}

/**
 * A web address or a code, in the mono face: "etoile.app/hartley-christmas". It may break
 * anywhere: an address has no spaces, and one with no hyphen either must still wrap inside its card.
 */
export function Mono({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cx("font-code text-15 leading-[1.35] font-medium [overflow-wrap:anywhere]", className)}>{children}</span>;
}
