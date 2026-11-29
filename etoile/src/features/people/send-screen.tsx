import { ArrowRight, UserRoundPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CopyChip } from "@/components/ui/copy-chip";
import { PasteCard } from "@/components/ui/flow";
import { GroupCard } from "@/components/ui/people-parts";
import { Section, SectionHead } from "@/components/ui/section";
import { EmptyState } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { pageAddress } from "@/lib/guest";
import { PEOPLE_STEPS } from "./add-screen";
import type { PeopleScreen } from "./load";
import type { HouseholdModel } from "./model";
import { HouseholdMessageBlock, PageNotLive, PeopleFlow } from "./parts";

// Send the page (step 2): every household's own link with the words to send already written.
// The app sends no email and no texts: she shares each one from her phone, or copies it. The
// same screen is the nudge: a household that has its link and has not replied gets a shorter
// message.

function SendCard({ screen, household, filled, live }: { screen: PeopleScreen; household: HouseholdModel; /** The next one to send to: its Share is the screen's one filled button. */ filled: boolean; /** The page is up: the words and their buttons are offered. */ live: boolean }) {
  const sent = household.send === "nudge";
  return (
    <GroupCard
      name={household.name}
      sub={<Status kind={sent ? "going" : "wait"}>{household.sendLine}</Status>}
      href={household.href}
      // Until the page is up there is nothing to send: the card is the household and where it stands, no buttons (finding D28).
      foot={live ? <HouseholdMessageBlock screen={screen} household={household} filled={filled} /> : undefined}
    />
  );
}

export function SendPageScreen({ screen }: { screen: PeopleScreen }) {
  const { view, model, origin } = screen;
  const { routes } = model;
  // Her own household is told at home: it is never sent a link (finding F30).
  const withGuests = model.households.filter((household) => !household.yours && household.people.some((person) => !person.you));
  const live = model.pageIsLive;
  const toInvite = withGuests.filter((household) => household.send === "invite");
  const toNudge = withGuests.filter((household) => household.send === "nudge");
  const waiting = withGuests.filter((household) => household.send !== "done");
  const done = withGuests.filter((household) => household.send === "done");
  // People who are each on their own (a pasted list of attendees) are people, not "teams" of one.
  const alone = withGuests.length > 0 && withGuests.every((household) => household.solo);
  const party = alone ? "person" : view.words.party;
  const its = alone ? "their" : "its";

  if (withGuests.length === 0) {
    return (
      <PeopleFlow screen={screen} steps={PEOPLE_STEPS} step={2} title="Nobody to send it to yet." lead={`Add the ${view.words.people} first. Each ${view.words.party} gets its own link.`}>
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
  // One filled button: the next household to send to (or, with everyone sent, the first to nudge).
  const next = (toInvite[0] ?? toNudge[0])?.partyId ?? null;
  return (
    <PeopleFlow
      screen={screen}
      steps={PEOPLE_STEPS}
      step={2}
      title={!live && !allDone ? "Publish the page, then send the links." : allDone ? "Everyone has replied." : onlyNudges ? "A nudge for whoever hasn’t replied." : `Send each ${party} ${its} link.`}
      lead={
        !live && !allDone
          ? `Each ${party} has a link of ${its} own, ready and waiting. They open nothing until your page is up.`
          : allDone
            ? `Nothing to send. Each ${party}’s link is still here if someone loses theirs.`
            : `Each link is private to one ${party}: it opens your page with their ${alone ? "name" : "names"} already on it. Share it from your phone, or copy it into a message. Nothing is sent for you.`
      }
      action={
        !live && !allDone ? (
          <Button kind="primary" size="main" href={routes.publish} iconEnd={ArrowRight}>
            Publish the page first
          </Button>
        ) : undefined
      }
    >
      {live || allDone ? null : (
        <Section gap="tight">
          <PageNotLive screen={screen} quiet />
        </Section>
      )}

      {waiting.length > 0 ? (
        // One list in the households' own order: a card stays where it is when its link is sent.
        <Section aria-labelledby="h-links">
          <SectionHead id="h-links" title={onlyNudges ? "Sent, no reply yet" : "Their links"} note={onlyNudges ? undefined : toInvite.length === 0 ? "All sent" : `${toInvite.length} still to send`} />
          <div className="flex flex-col gap-3">
            {waiting.map((household) => (
              <SendCard key={household.partyId} screen={screen} household={household} filled={household.partyId === next} live={live} />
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

      {view.sharePage && live ? (
        <Section aria-labelledby="h-group">
          <PasteCard id="h-group" title="Rather post once in the group chat?" action={<CopyChip label="The page" value={pageAddress(origin, view.sharePage.slug).url} mono />}>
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
