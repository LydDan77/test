import { Archive, Bell, CalendarClock, CalendarDays, Check, Copy, MapPin, PencilLine, Settings2, Shapes, Ticket, Trash2, Wallet } from "lucide-react";
import type { Route } from "next";
import type { ReactNode } from "react";
import { StandaloneScreen } from "@/components/shell/page";
import { ItemCard } from "@/components/ui/card";
import { Assure, FlowScaffold } from "@/components/ui/flow";
import { LookList, LookRow } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { Loading, SkeletonRows, SkeletonTitle } from "@/components/ui/states";
import { sitePublicAddress } from "@/lib/brand";
import { formatMoney } from "@/lib/domain";
import { formatMoneyShort } from "@/lib/money";
import { formatDate, nightsBetween } from "@/lib/time";
import { BringBackButton, CopyPlanButton, DeletePlanButton, PutAwayButton } from "./plan-buttons";
import { ChangeBudgetForm, ChangeDatesForm, ChangeKindForm, ChangeNameForm, ChangePlaceForm } from "./settings-forms";
import type { PlanView } from "./view-types";
import { NO_DATES, keepsItsDates, kindTitle, kindValue, losingSentence, type PlanContents } from "./words";

// A trip's settings (`/plans/<id>/settings`, reached from the trip): what the app knows about
// this plan, each with Change beside it, one thing changed at a time; then making a copy,
// putting it away or bringing it back, and deleting it behind a sheet that says exactly what
// would be lost. It opens over the trip like a tool: no tabs, back and close in its bar.
//
//   /plans/<id>/settings                 the list
//   /plans/<id>/settings?change=dates    one question: name, place, dates, kind or budget
//   /plans/<id>/settings?saved=dates     the list again, saying what was saved

export const SETTINGS_CHANGES = ["name", "place", "dates", "kind", "budget"] as const;
export type SettingsChange = (typeof SETTINGS_CHANGES)[number];

export function readChange(value: string | string[] | undefined): SettingsChange | null {
  const one = Array.isArray(value) ? value[0] : value;
  return (SETTINGS_CHANGES as readonly string[]).includes(one ?? "") ? (one as SettingsChange) : null;
}

export function SettingsLoading() {
  return (
    <StandaloneScreen>
      <Loading label="Loading the settings" className="pt-6">
        <SkeletonTitle />
        <SkeletonRows rows={5} className="mt-7" />
      </Loading>
    </StandaloneScreen>
  );
}

/** A plan with a budget of its own: everything but a work trip, where costs are claimed back. */
function hasBudget(view: PlanView): boolean {
  return !(view.plan.template === "work" && view.plan.workMode !== "event");
}

/** What is in the plan, counted: for the sheet that asks before deleting, and for "what keeps its dates". */
function contentsOf(view: PlanView): PlanContents {
  const { data } = view;
  return {
    people: data.people.length,
    bookings: data.bookings.filter((booking) => booking.status !== "needed" && booking.status !== "not_needed" && booking.status !== "cancelled").length,
    scheduled: data.items.length,
    toDos: data.tasks.length,
    costs: data.expenses.length + data.settlements.length,
    pageAddress: data.site ? sitePublicAddress(data.site.slug) : null,
  };
}

function Bar({ view, backHref, children, ...rest }: { view: PlanView; backHref: Route; title: ReactNode; lead?: ReactNode; backLabel?: string; children: ReactNode }) {
  return (
    <FlowScaffold tool="Trip settings" trip={view.plan.title} mark={Settings2} backHref={backHref} closeHref={view.plan.href as Route} closeLabel="Close the settings" {...rest}>
      {children}
    </FlowScaffold>
  );
}

/* ---------- the list ---------- */

const SAVED: Record<SettingsChange, (view: PlanView) => string> = {
  name: (view) => `Saved. It is called ${view.plan.title} now.`,
  place: (view) => (view.plan.placeText ? `Saved. It is in ${view.plan.placeText} now, and its times follow.` : "Saved."),
  dates: (view) =>
    view.plan.datesText
      ? `Saved. The dates are ${view.plan.datesText} now. The book-by dates, the to-do dates and the reply-by date moved with them.`
      : "Saved. This plan has no dates for now, so it waits as a draft.",
  kind: (view) => `Saved. It is ${kindTitle(view.plan).replace(/^A /, "a ").replace(/^Work travel$/, "work travel")} now. Nothing in it was lost.`,
  budget: (view) => (view.data.plan.budgetTotal !== null ? `Saved. The budget is ${formatMoneyShort(view.data.plan.budgetTotal, view.plan.currency)}.` : "Saved. This plan has no budget."),
};

export function TripSettings({ view, saved }: { view: PlanView; saved: SettingsChange | null }) {
  const { plan, data } = view;
  const here = `${plan.href}/settings`;
  const change = (what: SettingsChange) => ({ href: `${here}?change=${what}` as Route });
  const last = plan.endDate ?? plan.startDate;
  const nights = plan.startDate && last ? nightsBetween(plan.startDate, last) : 0;
  const away = plan.status === "archived";
  const budget = data.plan.budgetTotal;

  return (
    <Bar view={view} backHref={plan.href as Route} title="About this trip" lead="Here’s what we know. Change one thing at a time; everything else stays as it is.">
      {saved ? (
        <div role="status">
          <Assure icon={Check}>{SAVED[saved](view)}</Assure>
        </div>
      ) : null}

      <Section gap="tight" aria-labelledby="h-know">
        <SectionHead id="h-know" title="The basics" />
        <LookList>
          <LookRow icon={PencilLine} label="Name" value={plan.title} change={change("name")} />
          <LookRow icon={MapPin} label="Place" value={plan.placeText ?? "Not chosen yet"} change={change("place")} />
          <LookRow
            icon={CalendarDays}
            label="Dates"
            value={plan.datesText ?? NO_DATES}
            sub={plan.startDate && last ? (nights === 0 ? formatDate(plan.startDate, { weekday: true, year: true }) : `${nights} ${nights === 1 ? "night" : "nights"}, ${formatDate(plan.startDate, { weekday: true })} to ${formatDate(last, { weekday: true, year: true })}`) : undefined}
            change={change("dates")}
          />
          <LookRow icon={Shapes} label="Kind of plan" value={kindTitle(plan)} change={change("kind")} />
          {hasBudget(view) ? <LookRow icon={Wallet} label="Budget" value={budget !== null ? formatMoneyShort(budget, plan.currency) : "No budget set"} change={change("budget")} /> : null}
        </LookList>
      </Section>

      <Section aria-labelledby="h-more">
        <SectionHead id="h-more" title="More you can do" />
        <div className="flex flex-col gap-2.5">
          <ItemCard icon={Copy} title="Doing it again next year?" sub={`A copy keeps the same ${view.words.people}, to-dos and page. It starts with no dates and nothing booked.`} action={<CopyPlanButton planId={plan.id} />} />
          {away ? (
            <ItemCard icon={Archive} title="This trip is put away" sub="It is off Trips and Home. Nothing in it was lost." action={<BringBackButton planId={plan.id} />} />
          ) : (
            <ItemCard icon={Archive} title="Not planning this right now?" sub="Put it away and it leaves Trips and Home. Nothing is deleted, and you can bring it back any time." action={<PutAwayButton planId={plan.id} />} />
          )}
          <ItemCard
            icon={Trash2}
            title="Don’t need it at all?"
            sub="Deleting removes it for good, with everything in it. We’ll ask first, and say exactly what would go."
            action={<DeletePlanButton planId={plan.id} title={plan.title} losing={losingSentence(contentsOf(view), view.words)} />}
          />
        </div>
      </Section>
    </Bar>
  );
}

/* ---------- one thing at a time ---------- */

export function TripSettingsChange({ view, change }: { view: PlanView; change: SettingsChange }) {
  const { plan, data } = view;
  const here = `${plan.href}/settings`;
  const common = { planId: plan.id, doneHref: here };
  const back = { backHref: here as Route, backLabel: "Back to the settings" };

  if (change === "name") {
    return (
      <Bar view={view} {...back} title="What should we call it?" lead="The name shows on Trips, on Home and at the top of its page.">
        <ChangeNameForm {...common} title={plan.title} />
      </Bar>
    );
  }

  if (change === "place") {
    return (
      <Bar view={view} {...back} title="Where is it?" lead="Pick the place from the list and we’ll know its local time, its weather and its airport.">
        <ChangePlaceForm {...common} place={plan.destination} />
        <Section gap="tight" aria-label="What follows the place">
          <Assure icon={CalendarClock}>Every time in this plan is shown in the place’s own time. Its clock on Home follows.</Assure>
          <Assure icon={Ticket}>Anything already booked stays where it was booked. Check those after a move.</Assure>
        </Section>
      </Bar>
    );
  }

  if (change === "dates") {
    const kept = keepsItsDates(contentsOf(view));
    return (
      <Bar view={view} {...back} title="When is it?" lead="The first day and the last. What moves with them is just below.">
        <ChangeDatesForm {...common} startDate={plan.startDate} endDate={plan.endDate} today={view.today} />
        <Section gap="tight" aria-labelledby="h-moves">
          <SectionHead id="h-moves" title="What moves with the dates" />
          <Assure icon={CalendarClock} className="mt-0">
            The book-by dates, the to-do dates, the reply-by date and the day the page comes down. Any of those you set yourself stays put.
          </Assure>
          <Assure icon={Bell}>Heads up and the countdown follow the new dates.</Assure>
          {kept ? <Assure icon={Ticket}>{kept}</Assure> : null}
        </Section>
      </Bar>
    );
  }

  if (change === "kind") {
    return (
      <Bar view={view} {...back} title="What kind of plan is it?" lead="The kind changes the words we use and what we offer first. Nothing in the plan is lost.">
        <ChangeKindForm {...common} kind={kindValue(plan)} />
      </Bar>
    );
  }

  const budget = data.plan.budgetTotal;
  return (
    <Bar view={view} {...back} title="What’s the budget?" lead="One number for the whole plan. Money shows what is spent against it.">
      {/* as she would type it: no symbol, the field shows that itself */}
      <ChangeBudgetForm {...common} currency={plan.currency} budget={budget !== null ? formatMoney({ amount: budget, currency: plan.currency }).replace(/[^\d.,]/g, "") : ""} />
    </Bar>
  );
}
