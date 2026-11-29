import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { FinePrint } from "@/components/ui/asides";
import { CostForm } from "./cost-form";
import type { MoneyScreen } from "./load";
import { costFormContext, costSummary } from "./model";
import { GoneScreen, MoneyFlow } from "./parts";
import { RemoveCost } from "./remove-cost";

// One cost, on its own screen: what it was and where it stands, the same form to change it
// (the split included), the booking it came from when there is one, and the way to remove it
// (behind a sheet).

export function CostScreen({ screen, expenseId }: { screen: MoneyScreen; expenseId: string }) {
  const { view, model } = screen;
  const expense = view.data.expenses.find((row) => row.id === expenseId);
  if (!expense) return <GoneScreen screen={screen} />;

  const summary = costSummary(expense, view);
  const booking = expense.bookingId ? view.data.bookings.find((row) => row.id === expense.bookingId) : undefined;
  const shared = expense.split.method !== "none";

  return (
    <MoneyFlow screen={screen} title={summary.what} lead={`${summary.line}. ${summary.shared}${summary.planned ? ", and not paid yet" : ""}.`}>
      {/* A different cost is a different form: nothing typed for one carries into another. */}
      <CostForm key={expense.id} context={costFormContext(view, expense)} />

      {booking ? (
        <Section aria-label="Where it came from">
          <Button href={model.routes.booking(booking.kind, booking.id)} block iconEnd={ArrowRight}>
            Open the booking it came from
          </Button>
          <FinePrint>The price was recorded with the booking. Changing the cost here leaves the booking as it is.</FinePrint>
        </Section>
      ) : null}

      <Section aria-label="Remove it">
        <RemoveCost
          planId={view.plan.id}
          expenseId={expense.id}
          title={summary.what}
          lines={[shared ? "It leaves Money, and who owes whom is worked out again without it." : "It leaves Money and the total.", booking ? "The booking keeps its price." : "Nothing you booked is touched."]}
          after={booking ? "Money will offer to add it again" : undefined}
        />
      </Section>
    </MoneyFlow>
  );
}
