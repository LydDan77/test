import { MapPin, NotebookPen, PlaneLanding, PlaneTakeoff, Tag as TagIcon, UserRoundPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FactRow, GroupCard } from "@/components/ui/people-parts";
import { LookList, LookRow } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { updateHousehold } from "./actions";
import { FactChange } from "./fact-change";
import type { PeopleScreen } from "./load";
import { travelLine } from "./model";
import { GoneScreen, HouseholdMessageBlock, PageNotLive, PeopleFlow, PersonLine, inSentence, whoOf } from "./parts";
import { ReplyControl } from "./reply-control";
import { NewLinkControl, RemoveControl } from "./small-controls";
import { whatGoesWith } from "./words";

// A household (or group, or team): its people, its private link with the words to send, a new
// link, a reply recorded for them, where they come from and how they arrive, and removing them.

export function HouseholdScreen({ screen, partyId }: { screen: PeopleScreen; partyId: string }) {
  const { view, model } = screen;
  const { routes } = model;
  const household = model.households.find((entry) => entry.partyId === partyId);
  const party = view.data.parties.find((entry) => entry.id === partyId);
  if (!household || !party) return <GoneScreen screen={screen} />;

  const planId = view.plan.id;
  const who = whoOf(household);
  const name = inSentence(household.name);
  const guests = household.people.filter((person) => !person.you);
  const yours = household.people.some((person) => person.you);
  const many = guests.length !== 1;
  const replied = guests.length > 0 && guests.every((person) => !person.waiting);
  const arrival = view.people.board.arrivals.rows.find((row) => row.partyId === partyId) ?? null;
  const departure = view.people.board.departures.rows.find((row) => row.partyId === partyId) ?? null;
  const goes = whatGoesWith(view.data, household.people.map((person) => person.personId), { household: true });
  const hidden = { planId, partyId };

  // Her own household is told at home: no link to send, no invitation written for her children (finding F30).
  const link =
    guests.length > 0 && household.linkPath && !yours ? (
      <Section aria-labelledby="h-link">
        <SectionHead id="h-link" title="Their link" />
        <SectionSub>
          Private to {who}. It opens your page with their names on it, so they can reply and say how they’re arriving.
        </SectionSub>
        {model.pageIsLive ? null : (
          <div className="mb-3">
            <PageNotLive screen={screen} />
          </div>
        )}
        <Card>
          <HouseholdMessageBlock screen={screen} household={household} stacked={household.send !== "done"} />
          <div className="mt-2.5">
            <NewLinkControl planId={planId} partyId={partyId} who={name} />
          </div>
        </Card>
      </Section>
    ) : null;

  const people = (
    <Section aria-labelledby="h-people">
      <SectionHead id="h-people" title={household.people.length === 1 ? "Who" : "Who’s in it"} note={household.people.length > 1 ? `${household.people.length} people` : undefined} />
      <GroupCard
        aria-label={`People in ${household.name}`}
        foot={
          <>
            {guests.length > 0 ? (
              <ReplyControl planId={planId} partyId={partyId} who={who} many={many} replied={replied} trigger="button">
                {many ? "Record a reply for them" : `Record a reply for ${who}`}
              </ReplyControl>
            ) : null}
            <Button href={routes.add(partyId)} icon={UserRoundPlus} block>
              Add someone to this {view.words.party}
            </Button>
          </>
        }
      >
        {household.people.map((person) => (
          <PersonLine key={person.personId} person={person} />
        ))}
      </GroupCard>
    </Section>
  );

  return (
    <PeopleFlow screen={screen} title={household.name} lead={household.people.length === 0 ? "Nobody is in it yet." : `${household.sub}.`}>
      {/* What needs doing comes first: the link until they have replied, the people after. */}
      {household.send === "done" ? people : link}
      {household.send === "done" ? link : people}

      <Section aria-labelledby="h-about">
        <SectionHead id="h-about" title={yours ? `About your ${view.words.party}` : "About them"} />
        <LookList>
          <FactRow
            icon={TagIcon}
            label={`What you call this ${view.words.party}`}
            value={household.name}
            end={<FactChange what="the name" title="What should we call them?" action={updateHousehold} hidden={{ ...hidden, field: "name" }} fields={[{ kind: "text", name: "name", label: "Name", value: household.name }]} />}
          />
          <FactRow
            icon={MapPin}
            label="Coming from"
            value={party.origin?.name ?? "Not known yet"}
            sub={party.origin ? undefined : "So their flights are searched from the right airport."}
            end={
              <FactChange
                what="where they are coming from"
                title={`Where ${yours ? "are you" : many ? "are they" : `is ${who}`} coming from?`}
                sub="A city is enough. It decides which airport their flights are searched from."
                action={updateHousehold}
                hidden={{ ...hidden, field: "origin" }}
                fields={[{ kind: "place", name: "origin", label: "City or town", optional: true, placeholder: "Seattle", place: party.origin ?? null }]}
              />
            }
          />
          <LookRow
            icon={PlaneLanding}
            label="Getting there"
            value={arrival ? travelLine(arrival) : "Not known yet"}
            sub={arrival ? [arrival.localDate ? view.people.board.arrivals.days.find((day) => day.date === arrival.localDate)?.label : null, arrival.timeText].filter(Boolean).join(", ") || undefined : undefined}
            change={{ href: routes.arrive(partyId) }}
          />
          <LookRow
            icon={PlaneTakeoff}
            label="Getting home"
            value={departure ? travelLine(departure) : "Not known yet"}
            sub={departure ? [departure.localDate ? view.people.board.departures.days.find((day) => day.date === departure.localDate)?.label : null, departure.timeText].filter(Boolean).join(", ") || undefined : undefined}
            change={{ href: routes.arrive(partyId, "home") }}
          />
          <FactRow
            icon={NotebookPen}
            label="Your private note"
            value={party.notes ?? "Nothing yet"}
            long={Boolean(party.notes)}
            sub="Only you see this."
            end={
              <FactChange
                what="your note"
                title="A note to yourself"
                sub="Only you see this. It never shows on the page."
                action={updateHousehold}
                hidden={{ ...hidden, field: "note" }}
                fields={[{ kind: "textarea", name: "notes", label: "Note", optional: true, value: party.notes ?? "", placeholder: "Said yes on the phone." }]}
              />
            }
          />
        </LookList>
      </Section>

      {yours ? null : (
        <Section>
          <RemoveControl
            planId={planId}
            partyId={partyId}
            label={`Remove ${name} from this plan`}
            title={`Remove ${name}?`}
            lines={goes.lines}
            blocked={goes.blocked}
            yes={`Yes, remove ${many ? "them" : who}`}
            keep={`Keep ${many ? "them" : who}`}
            moneyHref={routes.money}
          />
        </Section>
      )}
    </PeopleFlow>
  );
}
