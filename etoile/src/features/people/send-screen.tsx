import { UserRoundPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyChip } from "@/components/ui/copy-chip";
import { PasteCard } from "@/components/ui/flow";
import { GroupCard } from "@/components/ui/people-parts";
import { Section, SectionHead } from "@/components/ui/section";
import { EmptyState } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { PEOPLE_STEPS } from "./add-screen";
import type { PeopleScreen } from "./load";
import type { HouseholdModel } from "./model";
import { HouseholdMessageBlock, PageNotLive, PeopleFlow } from "./parts";

// Send the page (step 2): every household's own link with the words to send already written.
// The app sends no email and no texts: she shares each one from her phone, or copies it. The
// same screen is the nudge: a household that has its link and has not replied gets a shorter
// message.

function SendCard({ screen, household }: { screen: PeopleScreen; household: HouseholdModel }) {
  const waiting = household.send === "nudge";
  return (
    <GroupCard
      name={household.name}
      sub={<Status kind={waiting ? "going" : "wait"}>{household.sendLine}</Status>}
      href={household.href}
      foot={<HouseholdMessageBlock screen={screen} household={household} />}
    />
  );
}

export function SendPageScreen({ screen }: { screen: PeopleScreen }) {
  const { view, model, origin } = screen;
  const { routes } = model;
  const withGuests = model.households.filter((household) => household.people.some((person) => !person.you));
  const toInvite = withGuests.filter((household) => household.send === "invite");
  const toNudge = withGuests.filter((household) => household.send === "nudge");
  const done = withGuests.filter((household) => household.send === "done");
  const party = view.words.party;

  if (withGuests.length === 0) {
    return (
      <PeopleFlow screen={screen} steps={PEOPLE_STEPS} step={2} title="Nobody to send it to yet." lead={`Add the ${view.words.people} first. Each ${party} gets its own link.`}>
        <Section>
          <EmptyState
            icon={UserRoundPlus}
            title="Start with a name."
            action={
              <Button kind="primary" size="main" href={routes.add()}>
                Add people
              </Button>
            }
          >
            Names are enough. The links and the words to send appear here.
          </EmptyState>
        </Section>
      </PeopleFlow>
    );
  }

  const onlyNudges = toInvite.length === 0 && toNudge.length > 0;
  const allDone = toInvite.length === 0 && toNudge.length === 0;
  return (
    <PeopleFlow
      screen={screen}
      steps={PEOPLE_STEPS}
      step={2}
      title={allDone ? "Everyone has replied." : onlyNudges ? "A nudge for whoever hasn’t replied." : `Send each ${party} its link.`}
      lead={
        allDone
          ? `Nothing to send. Each ${party}’s link is still here if someone loses theirs.`
          : `Each link is private to one ${party}: it opens your page with their names already on it. Share it from your phone, or copy it into a message. Nothing is sent for you.`
      }
    >
      {model.pageIsLive ? null : (
        <Section gap="tight" aria-label="The page">
          <PageNotLive screen={screen} />
        </Section>
      )}

      {toInvite.length > 0 ? (
        <Section aria-labelledby="h-invite">
          <SectionHead id="h-invite" title="Still to send" note={`${toInvite.length} of ${withGuests.length}`} />
          <div className="flex flex-col gap-3">
            {toInvite.map((household) => (
              <SendCard key={household.partyId} screen={screen} household={household} />
            ))}
          </div>
        </Section>
      ) : null}

      {toNudge.length > 0 ? (
        <Section aria-labelledby="h-nudge">
          <SectionHead id="h-nudge" title="Sent, no reply yet" note={`${toNudge.length} of ${withGuests.length}`} />
          <div className="flex flex-col gap-3">
            {toNudge.map((household) => (
              <SendCard key={household.partyId} screen={screen} household={household} />
            ))}
          </div>
        </Section>
      ) : null}

      {done.length > 0 ? (
        <Section aria-labelledby="h-replied">
          <SectionHead id="h-replied" title="Already replied" />
          <div className="flex flex-col gap-3">
            {done.map((household) => (
              <GroupCard key={household.partyId} name={household.name} sub={<Status kind="done">{household.sendLine}</Status>} href={household.href} />
            ))}
          </div>
        </Section>
      ) : null}

      {view.sharePage ? (
        <Section aria-labelledby="h-group">
          <PasteCard id="h-group" title="Rather post once in the group chat?" action={<CopyChip label="The page" value={`${origin}${view.sharePage.path}`} mono />}>
            This is the page’s own address, the same for everyone. Replies work best from each {party}’s own link.
          </PasteCard>
        </Section>
      ) : null}

      <Section gap="tight">
        <Button size="main" href={routes.list}>
          Back to who’s coming
        </Button>
      </Section>
    </PeopleFlow>
  );
}
