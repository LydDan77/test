import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { Standalone } from "./chrome";
import { TopBar } from "./top-bar";

// The column a screen is laid out in (DESIGN.md section 10, "Wider screens").
//
//   up to 959      the phone layout, in a column at most 430 wide, above the tab bar
//   960 to 1339    beside the 264px rail: one column 720 wide (Home: one wide column, at most 1128)
//   1340 and up    the same (Home: two columns, a flexible one and a fixed 496px one, 40 apart)
//
// The page's side margin is 16. It pads itself for the notch and the home indicator.

/**
 * A screen with tabs.
 *
 *   <Page>                         the top bar, then the screen in one column
 *   <Page bar={false} bleed>       a screen that opens with a cover (a trip): no top bar, and
 *                                  the cover runs edge to edge on a phone
 *   <Page roomy>                   Home: one wide column from 960, two columns from 1340.
 *                                  In two columns the top bar and <ScreenTitle roomy> span both;
 *                                  place everything else with wide:col-start-1 / wide:col-start-2.
 */
export function Page({
  bar = true,
  bleed = false,
  roomy = false,
  className,
  children,
}: {
  bar?: boolean;
  bleed?: boolean;
  roomy?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <main
      className={cx(
        "mx-auto w-full max-w-[430px] pt-[env(safe-area-inset-top)] pb-[calc(116px+env(safe-area-inset-bottom))]",
        bleed ? "px-0" : "pr-[max(16px,env(safe-area-inset-right))] pl-[max(16px,env(safe-area-inset-left))]",
        // Beside the rail.
        "rail:mx-0 rail:ml-[264px] rail:w-auto rail:max-w-none rail:pt-5 rail:pb-[72px]",
        roomy
          ? "rail:px-[max(48px,calc((100vw_-_264px_-_1128px)_/_2))] wide:grid wide:grid-cols-[minmax(0,1fr)_496px] wide:items-start wide:gap-x-10"
          : "rail:px-[max(48px,calc((100vw_-_264px_-_720px)_/_2))]",
        className,
      )}
    >
      {bar ? <TopBar className={cx(bleed && "px-4 rail:px-0", roomy && "wide:col-span-full")} /> : null}
      {children}
    </main>
  );
}

/**
 * The paper that slides up over a cover: a trip's screen and the family's page open with a sky
 * (the cover) and everything you read and press sits on this, which overlaps the cover's last
 * 28px with rounded top corners. Use it right after the cover, inside <Page bar={false} bleed>.
 *
 *   <Page bar={false} bleed>
 *     <TripCover … />               from src/components/sky
 *     <PaperOverCover>…sections…</PaperOverCover>
 *   </Page>
 */
export function PaperOverCover({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("relative -mt-7 rounded-t-sheet bg-bg px-4 pt-1.5 rail:px-0", className)}>{children}</div>;
}

/**
 * A screen that stands alone, with no tabs: a guided flow, Your sky, anything opened over a
 * trip. 430 wide and centred at every width. <FlowScaffold> is built on this; use it directly
 * only for a standalone screen that is not a flow.
 */
export function StandaloneScreen({
  flushBottom = false,
  className,
  children,
}: {
  /** No padding under the content: the screen ends with something pinned to the bottom. */
  flushBottom?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <main
      className={cx(
        "mx-auto w-full max-w-[430px] pt-[env(safe-area-inset-top)] pr-[max(16px,env(safe-area-inset-right))] pl-[max(16px,env(safe-area-inset-left))]",
        !flushBottom && "pb-[calc(40px+env(safe-area-inset-bottom))]",
        className,
      )}
    >
      <Standalone />
      {children}
    </main>
  );
}
