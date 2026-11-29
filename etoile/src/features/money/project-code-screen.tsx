import { Button } from "@/components/ui/button";
import type { MoneyScreen } from "./load";
import { MoneyFlow } from "./parts";
import { ProjectCodeForm } from "./project-code-form";

// "What's the project code?": the one thing finance asks of a work trip that nobody else can
// fill in. Typed once here, it goes on the plan, on every expense and into the file, and the
// plan's own to-do ("Note the project code") is ticked.

export function ProjectCodeScreen({ screen }: { screen: MoneyScreen }) {
  const { view, model } = screen;
  // Only a work plan has one: anywhere else this address is a way back to Money.
  if (!model.work) {
    return (
      <MoneyFlow
        screen={screen}
        title="This plan has no project code."
        lead="A project code is for work trips, where costs are claimed back."
        action={
          <Button kind="primary" size="main" href={model.routes.list}>
            Back to Money
          </Button>
        }
      />
    );
  }
  return (
    <MoneyFlow screen={screen} title="What’s the project code?" lead="The code finance files these costs under. It goes on every expense, and in the file you download.">
      <ProjectCodeForm planId={view.plan.id} code={model.work.projectCode ?? ""} />
    </MoneyFlow>
  );
}
