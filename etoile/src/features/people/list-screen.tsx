import { ArrowRight, BellRing, Link2, PlaneLanding, Send, UserRoundPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { capitalize } from "@/lib/templates";
import { ArrivalsSection, WayHomeSection } from "./arrivals-section";
import type { PeopleScreen } from "./load";
import { FromGuestsSection } from "./from-guests";
import { HouseholdCards, PeopleFlow } from "./parts";
import { JustMeButton } from "./small-controls";

// Who's coming: one sentence ("7 of 9 are coming. Dana and Chris haven't replied."), the one
// thing to do about it, then everyone by household, then how everyone arrives.

const ICONS = { add: UserRoundPlus, send: Send, nudge: BellRing, arrive: PlaneLanding } as const;

export function PeopleListScreen({ screen }: { screen: PeopleScreen }) {
  const { view, model } = screen;
  const { routes, action } = model;
  const { travel } = view.people;
  const missing = travel.counts.missingSomething;

  return (
    <PeopleFlow
      screen={screen}
      // A list she reads and comes back to: on a computer it keeps the rail and the 720 column (finding D13).
      layout="list"
      back="trip"
      title={model.sentence.title}
      lead={model.sentence.lead}
      action={
        action ? (
          <Button kind="primary" size="main" href={action.href} icon={ICONS[action.icon]} iconEnd={action.icon === "add" ? undefined : ArrowRight}>
            {action.label}
          </Button>
        ) : undefined
      }
    >
      {model.justYou && view.plan.people > 1 ? (
        <Section gap="tight">
          <JustMeButton planId={view.plan.id} />
        </Section>
      ) : null}

      <Section aria-labelledby="h-who">
        {/* No link beside this heading: at twice the text size the word needs the whole line. */}
        <SectionHead id="h-who" title={model.work ? "Where everyone stands" : model.justYou ? "On the list" : capitalize(model.households.every((household) => household.solo) ? view.words.people : view.words.parties)} />
        {model.work && model.people.length > 1 ? (
          <SectionSub>{missing === 0 ? "Everyone has what they need." : `${missing} of ${travel.counts.total} still ${missing === 1 ? "needs" : "need"} something sorted.`}</SectionSub>
        ) : null}
        <HouseholdCards households={model.households} words={view.words} />
        <div className="mt-3 flex flex-col gap-2.5">
          {action?.icon === "add" ? null : (
            <Button href={routes.add()} icon={UserRoundPlus} block>
              Add people
            </Button>
          )}
          {!model.justYou && action?.icon !== "send" && action?.icon !== "nudge" ? (
            <Button href={routes.send} icon={Link2} block>
              Links and words to send
            </Button>
          ) : null}
        </div>
      </Section>

      <FromGuestsSection screen={screen} />
      <ArrivalsSection screen={screen} />
      <WayHomeSection screen={screen} />
    </PeopleFlow>
  );
}
