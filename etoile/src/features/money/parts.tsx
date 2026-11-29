import type { ComponentProps } from "react";
import { StandaloneScreen, type ScreenLayout } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { FlowBar, FlowScaffold } from "@/components/ui/flow";
import { Loading, SkeletonRows, SkeletonTitle } from "@/components/ui/states";
import { toolMeta } from "@/components/ui/tools";
import type { MoneyScreen } from "./load";
import type { MoneyView } from "./model";

// The pieces the screens of Money share: the flow's bar, what shows while a screen loads, and
// what is said when a cost is no longer there.

const MONEY = toolMeta("money");

/**
 * The bar of every screen in this tool: its name, the trip's name, and the tool's own icon in
 * the square of night. Money never has a star (it is a running total, not a yes), so the
 * square never holds one.
 */
export function barOf(view: MoneyView) {
  return { tool: view.words.tools.money, trip: view.plan.title, mark: MONEY.icon };
}

/**
 * A screen of this tool: the flow's scaffold with the bar filled in. `back` is where the back
 * arrow goes (the trip from Money itself, Money from everything else); close always goes to
 * the trip.
 */
export function MoneyFlow({
  screen,
  back = "list",
  ...rest
}: { screen: MoneyScreen; back?: "trip" | "list" } & Omit<ComponentProps<typeof FlowScaffold>, "tool" | "trip" | "mark" | "backHref" | "backLabel" | "closeHref" | "closeLabel">) {
  const { routes } = screen.model;
  return (
    <FlowScaffold
      // Names are shown as typed and never cut: a very long one (or any word at twice the text
      // size) wraps inside its card and never pushes the screen sideways.
      className="[overflow-wrap:anywhere]"
      {...barOf(screen.view)}
      backHref={back === "trip" ? routes.hub : routes.list}
      backLabel={back === "trip" ? "Back to the trip" : "Back to Money"}
      closeHref={routes.hub}
      closeLabel="Close and go to the trip"
      {...rest}
    />
  );
}

/**
 * A cost that is no longer in Money (removed in another tab, or an old address): said plainly
 * inside the tool, with the way back. The plan itself is hers, or this screen would not have
 * loaded.
 */
export function GoneScreen({ screen }: { screen: MoneyScreen }) {
  return (
    <MoneyFlow
      screen={screen}
      title="That cost is no longer in Money."
      lead="It may have been removed since you were last here. Everything else is where you left it."
      action={
        <Button kind="primary" size="main" href={screen.model.routes.list}>
          Back to Money
        </Button>
      }
    />
  );
}

/**
 * While a screen of this tool loads: its bar, and paper where its words and cards will be.
 * `layout` is the screen's own ("list" for Money itself), so on a computer the rail is there,
 * or not, from the first frame.
 */
export function MoneyLoading({ label = "Loading Money", cards = 2, layout = "step" }: { label?: string; cards?: number; layout?: ScreenLayout }) {
  return (
    <StandaloneScreen layout={layout}>
      <FlowBar tool={MONEY.name} mark={MONEY.icon} backHref="/plans" backLabel="Back to Trips" />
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
