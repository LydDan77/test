import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Section, SectionHead } from "@/components/ui/section";
import { AddPeopleForm } from "./add-people-form";
import type { PeopleScreen } from "./load";
import { GoneScreen, HouseholdCards, PeopleFlow, inSentence } from "./parts";

// Add people (step 1 of "Add people · Send the page"): "Who are you inviting?", a household at
// a time. Under the form, who is on the list so far, and the way on to sending the page.

export const PEOPLE_STEPS = ["Add people", "Send the page"] as const;

export function AddPeopleScreen({ screen, partyId }: { screen: PeopleScreen; partyId?: string }) {
  const { view, model } = screen;
  const { routes } = model;
  const party = partyId ? model.households.find((household) => household.partyId === partyId) : undefined;
  if (partyId && !party) return <GoneScreen screen={screen} />;
  const others = model.households.filter((household) => household.people.some((person) => !person.you));
  const count = model.people.length;

  return (
    <PeopleFlow
      screen={screen}
      steps={party ? undefined : PEOPLE_STEPS}
      step={1}
      title={party ? `Who else is in ${inSentence(party.name)}?` : "Who are you inviting?"}
      lead={party ? "Add their names. Everything else can wait." : view.plan.template === "family_event" ? `One ${view.words.party} at a time. Names are enough; everything else can wait.` : "Names are enough; everything else can wait. Paste the whole list if you have one."}
    >
      <Section gap="tight" aria-label={party ? `Add to ${party.name}` : "Add people"}>
        <AddPeopleForm planId={view.plan.id} party={party ? { id: party.partyId, name: party.name } : undefined} words={{ party: view.words.party }} family={view.plan.template === "family_event"} />
      </Section>

      {party ? (
        <Section gap="tight">
          <Button size="main" href={party.href}>
            Back to {inSentence(party.name)}
          </Button>
        </Section>
      ) : others.length > 0 ? (
        <Section aria-labelledby="h-so-far">
          <SectionHead id="h-so-far" title="On the list so far" note={`${count} ${count === 1 ? "person" : "people"}`} />
          <HouseholdCards households={model.households} words={view.words} />
          <Button size="main" href={routes.send} iconEnd={ArrowRight} className="mt-4">
            Next: send the page
          </Button>
        </Section>
      ) : null}
    </PeopleFlow>
  );
}
