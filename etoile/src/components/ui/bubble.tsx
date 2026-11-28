import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "./cx";

// The icon circle that leads a tile, a card or a row: 44px with a 22px icon. Quiet grey
// everywhere, starlight for the one thing that needs you (`next`).

const SIZES = { s: "size-10", m: "size-11", l: "size-14" } as const;

export function Bubble({
  icon: Icon,
  next = false,
  size = "m",
  className,
  children,
}: {
  icon?: LucideIcon;
  /** The gold circle: only on the first thing that needs you. */
  next?: boolean;
  /** `s` 40 (a filled-in answer), `m` 44, `l` 56 (a failure, an empty state). */
  size?: keyof typeof SIZES;
  className?: string;
  /** Instead of an icon: a letter, a number. */
  children?: ReactNode;
}) {
  return (
    <span className={cx("grid flex-none place-items-center rounded-full", SIZES[size], next ? "bg-star text-on-star" : "bg-surface-2 text-ink", className)}>
      {Icon ? <Icon className="size-[22px]" strokeWidth={2} aria-hidden="true" /> : children}
    </span>
  );
}
