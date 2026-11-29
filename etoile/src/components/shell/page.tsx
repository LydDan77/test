import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { Standalone } from "./chrome";
import { TabTitle } from "./tab-title";
import { TopBar } from "./top-bar";

// The column a screen is laid out in (DESIGN.md section 10, "Wider screens").
//
//   up to 959      the phone layout, in a column at most 430 wide, above the tab bar
//   960 to 1339    beside the 264px rail: one column 720 wide (Home: one wide column, at most 1128)
//   1340 and up    the same (Home: two columns, a flexible one and a fixed 496px one, 40 apart)
//
// A screen that stands alone (a tool, a guided step) has no tabs on a phone. On a computer it
// is one of two things (<StandaloneScreen layout>): a guided step, 430 wide on a card in the
// middle of the window; or a list tool, which keeps the rail and the 720 column.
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
 *   <Page tab={[plan.title]}>      names the browser's tab: "Grandma June's 80th · Étoile".
 *                                  When the plan is only known inside a <Suspense>, render
 *                                  <TabTitle parts={[plan.title]} /> there instead.
 */
export function Page({
  bar = true,
  bleed = false,
  roomy = false,
  tab,
  className,
  children,
}: {
  bar?: boolean;
  bleed?: boolean;
  roomy?: boolean;
  /** The browser tab's name, most specific first; the app's name is added: ["Heads up"], [plan.title]. */
  tab?: readonly (string | null | undefined | false)[];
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
      {tab ? <TabTitle parts={tab} /> : null}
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

/** How a screen that stands alone is laid out on a computer (from 960 wide). On a phone both are the same. */
export type ScreenLayout = "step" | "list";

/**
 * A screen that stands alone, with no tabs on a phone: a guided flow, anything opened over a
 * trip. <FlowScaffold> is built on this; use it directly only for a standalone screen that is
 * not a flow, and for a flow's loading skeleton.
 *
 * On a computer (from 960 wide), `layout` says which of two things it is:
 *
 *   "step"  (the default) a guided step: 430 wide, on a card of its own in the middle of the
 *           window, with no rail. One question and its one button.
 *   "list"  a list tool (Schedule, Who's coming, Money, a booking's own screen): the rail
 *           stays, and the screen lays out in the 720 column beside it, as the tabs do.
 *
 * Give a screen and its loading skeleton the same `layout`: the rail is there, or not, from
 * the first frame.
 */
export function StandaloneScreen({
  flushBottom = false,
  layout = "step",
  className,
  children,
}: {
  /** No padding under the content: the screen ends with something pinned to the bottom. */
  flushBottom?: boolean;
  layout?: ScreenLayout;
  className?: string;
  children: ReactNode;
}) {
  return (
    <main
      data-layout={layout}
      className={cx(
        "mx-auto w-full max-w-[430px] pt-[env(safe-area-inset-top)] pr-[max(16px,env(safe-area-inset-right))] pl-[max(16px,env(safe-area-inset-left))]",
        // With something pinned to the bottom the screen is at least as tall as the window.
        flushBottom ? "min-h-dvh" : "pb-[calc(40px+env(safe-area-inset-bottom))]",
        layout === "list"
          ? // Beside the rail, in the column a tab's screen has.
            cx("rail:mx-0 rail:ml-[264px] rail:w-auto rail:max-w-none rail:px-[max(48px,calc((100vw_-_264px_-_720px)_/_2))] rail:pt-3", !flushBottom && "rail:pb-[72px]")
          : // A card in the middle of the window: 430 of column and 32 of padding either side.
            // overflow-clip (not hidden): it rounds the pinned button's backing without becoming
            // the thing that button sticks to.
            cx("rail:my-10 rail:max-w-[494px] rail:overflow-clip rail:rounded-sheet rail:px-8 rail:pt-4 rail:shadow-float", flushBottom ? "rail:min-h-[calc(100dvh_-_80px)]" : "rail:pb-8"),
        className,
      )}
    >
      <Standalone list={layout === "list"} />
      {children}
    </main>
  );
}
