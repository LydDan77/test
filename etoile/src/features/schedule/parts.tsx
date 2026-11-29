import type { ComponentProps } from "react";
import { StandaloneScreen, type ScreenLayout } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { FlowBar, FlowScaffold } from "@/components/ui/flow";
import { Loading, SkeletonRows, SkeletonTitle } from "@/components/ui/states";
import { toolMeta } from "@/components/ui/tools";
import type { ScheduleScreen } from "./load";
import type { ScheduleView } from "./model";

// The pieces the screens of Schedule share: the flow's bar, what shows while a screen loads, and
// what is said when a thing is no longer there. (The schedule is a list she opens every day:
// it carries no card about its star.)

const SCHEDULE = toolMeta("schedule");

/** The bar of every screen in this tool: its name on this plan, the trip's name, and the mark in the square of night. */
export function barOf(view: ScheduleView) {
  const tool = view.tools.find((entry) => entry.tool === "schedule");
  const mark = tool?.isNext ? ("next" as const) : tool?.tone === "done" ? ("lit" as const) : SCHEDULE.icon;
  return { tool: view.words.tools.schedule, trip: view.plan.title, mark };
}

/**
 * A screen of this tool: the flow's scaffold with the bar filled in. `back` is where the back
 * arrow goes (the trip from the schedule itself, the schedule from everything else); close
 * always goes to the trip.
 */
export function ScheduleFlow({
  screen,
  back = "list",
  ...rest
}: { screen: ScheduleScreen; back?: "trip" | "list" | "pick" } & Omit<ComponentProps<typeof FlowScaffold>, "tool" | "trip" | "mark" | "backHref" | "backLabel" | "closeHref" | "closeLabel">) {
  const { routes, name } = screen.model;
  return (
    <FlowScaffold
      // Names are shown as typed and never cut: a very long one (or any word at twice the text
      // size) wraps inside its card and never pushes the screen sideways.
      className="[overflow-wrap:anywhere]"
      {...barOf(screen.view)}
      backHref={back === "trip" ? routes.hub : back === "pick" ? routes.add() : routes.list}
      backLabel={back === "trip" ? "Back to the trip" : back === "pick" ? "Back to pick a day" : `Back to the ${name.toLowerCase()}`}
      closeHref={routes.hub}
      closeLabel="Close and go to the trip"
      {...rest}
    />
  );
}

/**
 * Something that is no longer on the schedule (removed in another tab, or an old address):
 * said plainly inside the tool, with the way back. The plan itself is hers, or this screen
 * would not have loaded.
 */
export function GoneScreen({ screen }: { screen: ScheduleScreen }) {
  const name = screen.model.name.toLowerCase();
  return (
    <ScheduleFlow
      screen={screen}
      title={`That’s no longer on the ${name}.`}
      lead="It may have been removed since you were last here. Everything else is where you left it."
      action={
        <Button kind="primary" size="main" href={screen.model.routes.list}>
          Back to the {name}
        </Button>
      }
    />
  );
}

/**
 * While a screen of this tool loads: its bar, and paper where its words and cards will be.
 * `layout` is the screen's own ("list" for the schedule itself and the things to do), so on a
 * computer the rail is there, or not, from the first frame.
 */
export function ScheduleLoading({ label = "Loading the schedule", cards = 2, layout = "step" }: { label?: string; cards?: number; layout?: ScreenLayout }) {
  return (
    <StandaloneScreen layout={layout}>
      <FlowBar tool={SCHEDULE.name} mark={SCHEDULE.icon} backHref="/plans" backLabel="Back to Trips" />
      <Loading label={label}>
        <SkeletonTitle className="mt-[22px]" />
        <div className="mt-7 flex flex-col gap-7">
          {Array.from({ length: cards }, (_, index) => (
            <SkeletonRows key={index} rows={index === 0 ? 3 : 2} />
          ))}
        </div>
      </Loading>
    </StandaloneScreen>
  );
}
