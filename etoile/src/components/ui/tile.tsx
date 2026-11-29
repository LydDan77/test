import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Bubble } from "./bubble";
import { cx } from "./cx";
import { Pressable, type PressableProps } from "./pressable";
import { Status, type StatusKind } from "./status";

// A tool, as a tile (DESIGN.md section 7): a 44px icon circle, the tool's name, then where it
// stands as a word plus a shape. The whole tile is one link. A tile sums up its tool: with one
// thing it shows that thing's status; with several, a tick only when every one is settled, the
// ringed star if one of them is the plan's next thing, otherwise a half circle and words that
// say which part is left ("2 deliveries set, groceries to go").

type TileOwn = {
  icon: LucideIcon;
  /** The tool's plain name: "Flights", "Who's coming". From TOOLS in ./tools. */
  name: string;
  /** `next` turns the tile gold: only for the tool that holds the plan's next thing. */
  status: StatusKind;
  /** The words of the status: "All 9 booked", "Needs you". */
  words: ReactNode;
  /**
   * Just done: a gold inner edge that fades over 1.6 seconds as the screen arrives. For the
   * tile of the tool she has just settled, on the trip she comes back to:
   *
   *   <ToolTile … status="done" words="Booked" fresh={lit === tool.key} />
   */
  fresh?: boolean;
  className?: string;
};

export function ToolTile({ icon, name, status, words, fresh = false, className, ...rest }: TileOwn & PressableProps) {
  const next = status === "next";
  return (
    <Pressable
      {...rest}
      className={cx(
        "flex min-h-[132px] flex-col rounded-tile pt-3.5 pr-3 pb-3.5 pl-3.5 text-left",
        next ? "bg-next-bg edge-next" : "bg-surface shadow-card",
        fresh && !next && "motion:animate-glow",
        className,
      )}
    >
      <Bubble icon={icon} next={next} className="mb-2.5" />
      <span className="text-17 leading-[1.25] font-bold">{name}</span>
      <Status kind={status} className="mt-1">
        {words}
      </Status>
    </Pressable>
  );
}

/**
 * The grid of tiles: columns at least 9.5rem wide, 12 apart. Two to a row on a phone, one to a
 * row when the text is large. `roomy` is Home's wide layout: three to a row, 16 apart.
 */
export function Tiles({ roomy = false, className, children }: { roomy?: boolean; className?: string; children: ReactNode }) {
  return (
    <div
      className={cx(
        "grid grid-cols-[repeat(auto-fill,minmax(min(9.5rem,100%),1fr))] gap-3",
        roomy && "rail:grid-cols-3 rail:gap-4 wide:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]",
        className,
      )}
    >
      {children}
    </div>
  );
}
