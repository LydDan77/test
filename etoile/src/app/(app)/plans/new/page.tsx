import { BriefcaseBusiness, House, Luggage } from "lucide-react";
import type { Metadata, Route } from "next";
import { Page } from "@/components/shell/page";
import { ChoiceRow } from "@/components/ui/rows";
import { ScreenTitle, Section } from "@/components/ui/section";

export const metadata: Metadata = { title: "Plan something new" };

// PLACEHOLDER for the New tab (DESIGN.md section 10: "New opens 'What would you like to plan?'
// with the three choices"). The three choices are the drawn ones (9-first-run.png); each leads
// to this same address with the kind of plan in `?template=`. Whoever builds the new-plan flow
// replaces this page and decides what comes after the choice.

const CHOICES = [
  { template: "trip", icon: Luggage, title: "A trip", sub: "Flights, a place to stay, a car" },
  { template: "family_event", icon: House, title: "A family get-together", sub: "A page to share, who’s coming, what to bring" },
  { template: "work", icon: BriefcaseBusiness, title: "Work travel", sub: "Your own trip, or a whole team’s" },
] as const;

export default function NewPlanPage() {
  return (
    <Page>
      <ScreenTitle title="What would you like to plan?">Pick one. Everything can be changed later.</ScreenTitle>
      <Section gap="tight" aria-label="Kinds of plan">
        <div className="flex flex-col gap-2.5">
          {CHOICES.map((choice) => (
            <ChoiceRow key={choice.template} href={`/plans/new?template=${choice.template}` as Route} icon={choice.icon} title={choice.title} sub={choice.sub} />
          ))}
        </div>
      </Section>
    </Page>
  );
}
