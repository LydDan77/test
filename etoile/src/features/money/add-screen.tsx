import { Fragment, type ReactNode } from "react";
import { StandaloneScreen } from "@/components/shell/page";
import { FlowBar, FlowIntro, Steps } from "@/components/ui/flow";
import { CostForm } from "./cost-form";
import type { MoneyScreen } from "./load";
import { localDateOf } from "@/lib/time";
import { costFormContext } from "./model";
import { barOf } from "./parts";

// Add a cost, in two steps: "Add a cost" (the amount, what it was for, who paid and the day),
// then "Split it" with the usual answer for this kind of plan already chosen. Together they
// are the one question of this tool: "What did it cost, and who's sharing it?"
//
// The bar, the step line and the question of each step are drawn here, on the server, and the
// form (a client component, which keeps what was typed) shows the one for the step it is on.

export const ADD_STEPS = ["Add a cost", "Split it"] as const;

export function AddCostScreen({ screen, bookingId }: { screen: MoneyScreen; /** The booking whose price is being added, from the address. */ bookingId?: string }) {
  const { view, model, user, now } = screen;
  const { routes } = model;
  const booking = bookingId ? view.data.bookings.find((row) => row.id === bookingId) : undefined;
  // A cost is dated the day she paid it, where she is: not by the calendar of the place she is going.
  const context = costFormContext(view, undefined, { today: localDateOf(now, user.home.tz), booking });
  const priced = context.bookingId !== undefined;
  const work = model.mode === "expense_report";
  const usual = view.template.money.split === "by_party" ? `evenly by ${view.words.party}` : "evenly";

  const questions = [
    { title: "What did it cost?", lead: priced ? "We filled this in from what you booked. Change anything that looks off." : "The amount and what it was for. We filled in the rest: change anything that looks off." },
    work
      ? { title: "Who’s covering it?", lead: "Usually the company. Change it if this one was shared." }
      : {
          title: "Who’s sharing it?",
          lead:
            context.units.length < 2
              ? "Add more people to the plan and it can be shared with them."
              : priced
                ? "We chose the people it was booked for. Change it if they’re sharing it another way."
                : `Usually everyone, ${usual}. Change it if this one’s different.`,
        },
  ];
  const heads = questions.map((question, index): ReactNode => {
    const step = index + 1;
    return (
      <Fragment key={step}>
        <FlowBar {...barOf(view)} backHref={step === 1 ? routes.list : context.hrefs.step1} backLabel={step === 1 ? "Back to Money" : "Back one step"} closeHref={routes.list} closeLabel="Close without saving" />
        <Steps names={ADD_STEPS} step={step} />
        <FlowIntro title={question.title}>{question.lead}</FlowIntro>
      </Fragment>
    );
  }) as [ReactNode, ReactNode];

  return (
    // Names are shown as typed and never cut: a very long one wraps and never pushes the screen sideways.
    <StandaloneScreen className="[overflow-wrap:anywhere]">
      <CostForm context={context} heads={heads} />
    </StandaloneScreen>
  );
}
