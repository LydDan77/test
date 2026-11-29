import { Accessibility, BedDouble, BriefcaseBusiness, Cake, Car, MessageCircle, MessageSquareQuote, NotebookPen, Phone, PlaneLanding, PlaneTakeoff, Reply, UserRound, Utensils } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FactRow } from "@/components/ui/people-parts";
import { ChoiceRow, LookList, LookRow } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import type { Person } from "@/db/schema";
import { formatDate, localDateOf } from "@/lib/time";
import { updatePerson } from "./actions";
import { FactChange } from "./fact-change";
import type { PeopleScreen } from "./load";
import { GoneScreen, HouseholdMessageBlock, PageNotLive, PeopleFlow, inSentence } from "./parts";
import { ReplyControl } from "./reply-control";
import { NewLinkControl, RemoveControl } from "./small-controls";
import { dietFieldText, dietText, whatGoesWith } from "./words";

// A person: what is known about them, each with Change; their reply; their travel; the
// organizer's private note. Everything here is for her eyes only.

function replyDetail(person: Person, tz: string): string {
  if (person.rsvpStatus === "not_invited") return "Hasn’t been sent the page yet.";
  if (person.rsvpStatus === "invited") return "Has the link. No answer yet.";
  const when = person.rsvpAt ? ` on ${formatDate(localDateOf(person.rsvpAt, tz))}` : "";
  if (person.rsvpVia === "organizer") return `You recorded this${when}.`;
  if (person.rsvpVia === "personal_link") return `Replied from their own link${when}.`;
  if (person.rsvpVia === "site_form") {
    // Anyone with the page's address could have typed this name: it is hers to check.
    return person.needsHostConfirmation ? `Typed on the page under this name${when}, without their own link. If it’s really them, record the same reply yourself and it’s confirmed.` : `Replied on the page${when}.`;
  }
  return when ? `Replied${when}.` : "";
}

function ageWords(person: Person): string {
  if (person.ageGroup === "adult") return "Grown-up";
  const noun = person.ageGroup === "infant" ? "Baby" : "Child";
  return person.childAge !== null ? `${noun}, ${person.childAge}` : noun;
}

export function PersonScreen({ screen, personId }: { screen: PeopleScreen; personId: string }) {
  const { view, model } = screen;
  const { routes } = model;
  const row = view.data.people.find((entry) => entry.id === personId);
  const person = model.people.find((entry) => entry.personId === personId);
  const household = model.households.find((entry) => entry.partyId === row?.partyId);
  if (!row || !person || !household) return <GoneScreen screen={screen} />;

  const planId = view.plan.id;
  const first = person.first;
  const travel = view.people.travel.rows.find((entry) => entry.personId === personId);
  const diet = dietText(row);
  const goes = whatGoesWith(view.data, [personId]);
  const hidden = { planId, personId };
  const questions = (view.data.site?.rsvpQuestions ?? []).flatMap((question) => {
    const answer = row.rsvpAnswers[question.id];
    if (answer === undefined || answer === null || answer === "") return [];
    const text = typeof answer === "boolean" ? (answer ? "Yes" : "No") : Array.isArray(answer) ? answer.join(", ") : String(answer);
    return [{ id: question.id, label: question.label, text }];
  });
  const about = person.you ? "you" : first;

  return (
    <PeopleFlow screen={screen} title={row.name} lead={`${household.solo ? "" : `In ${inSentence(household.name)}. `}${person.status.label}.`}>
      <Section aria-labelledby="h-reply">
        <SectionHead id="h-reply" title={person.you ? "Your reply" : "Their reply"} />
        <LookList>
          <FactRow
            icon={Reply}
            label="Reply"
            value={view.plan.template === "work" ? { yes: "Coming", no: "Can’t make it", maybe: "Maybe", invited: "No reply yet", not_invited: "No reply yet" }[row.rsvpStatus] : person.status.label}
            sub={replyDetail(row, view.plan.tz)}
            end={<ReplyControl planId={planId} personId={personId} who={first} replied={!person.waiting} />}
          />
          {row.messageToHost ? <FactRow icon={MessageSquareQuote} label="Their note to you" value={row.messageToHost} long /> : null}
          {questions.map((question) => (
            <FactRow key={question.id} icon={MessageCircle} label={question.label} value={question.text} sub="They told the page." />
          ))}
        </LookList>
      </Section>

      <Section aria-labelledby="h-known">
        <SectionHead id="h-known" title={person.you ? "About you" : `What you know about ${first}`} />
        <LookList>
          <FactRow
            icon={UserRound}
            label="Name"
            value={row.name}
            end={<FactChange what="the name" title="What’s their name?" action={updatePerson} hidden={{ ...hidden, field: "name" }} fields={[{ kind: "text", name: "name", label: "Name", value: row.name, autoComplete: "off" }]} />}
          />
          <FactRow
            icon={Phone}
            label="Phone and email"
            value={row.phone ?? row.email ?? "Not known yet"}
            sub={row.phone && row.email ? row.email : "Only you see these."}
            end={
              <FactChange
                what="the phone and email"
                title={`How do you reach ${about}?`}
                sub="Only you see these. They never show on the page."
                action={updatePerson}
                hidden={{ ...hidden, field: "contact" }}
                fields={[
                  { kind: "tel", name: "phone", label: "Phone", optional: true, value: row.phone ?? "", placeholder: "206-555-0113" },
                  { kind: "email", name: "email", label: "Email", optional: true, value: row.email ?? "", placeholder: "ruth@example.com" },
                ]}
              />
            }
            below={
              row.phone && !person.you ? (
                <>
                  <Button href={`tel:${row.phone.replace(/[^\d+]/g, "")}`} external icon={Phone}>
                    Call
                  </Button>
                  <Button href={`sms:${row.phone.replace(/[^\d+]/g, "")}`} external icon={MessageCircle}>
                    Text
                  </Button>
                </>
              ) : undefined
            }
          />
          <FactRow
            icon={Cake}
            label="A grown-up or a child"
            value={ageWords(row)}
            end={
              <FactChange
                what="grown-up or child"
                title={`Is ${about === "you" ? "this" : first} a grown-up or a child?`}
                sub="Children are counted separately for seats and beds."
                action={updatePerson}
                hidden={{ ...hidden, field: "age" }}
                fields={[
                  {
                    kind: "choice",
                    name: "ageGroup",
                    label: "Which one?",
                    value: row.ageGroup,
                    options: [
                      { value: "adult", label: "Grown-up" },
                      { value: "child", label: "Child" },
                      { value: "infant", label: "Baby" },
                    ],
                  },
                  { kind: "number", name: "childAge", label: "Age", optional: true, value: row.childAge !== null ? String(row.childAge) : "", hint: "For a child. Some airlines and hotels ask.", placeholder: "8" },
                ]}
              />
            }
          />
          <FactRow
            icon={Utensils}
            label="Can’t eat"
            value={diet?.value ?? "Nothing we know of"}
            sub={diet?.note ?? undefined}
            end={
              <FactChange
                what="what they can’t eat"
                title={`Anything ${about === "you" ? "you" : first} can’t eat?`}
                sub="Allergies, vegetarian, kosher: say it however you like. It’s counted when you plan food."
                action={updatePerson}
                hidden={{ ...hidden, field: "diet" }}
                fields={[{ kind: "text", name: "diet", label: "Can’t eat", optional: true, value: dietFieldText(row), placeholder: "Nuts, vegetarian" }]}
              />
            }
          />
          <FactRow
            icon={Accessibility}
            label="Good to plan around"
            value={row.accessNote ?? "Nothing we know of"}
            long={Boolean(row.accessNote)}
            end={
              <FactChange
                what="what to plan around"
                title="Anything to plan around?"
                sub="Stairs, a cane, a nap at two. Guests see only what they need to."
                action={updatePerson}
                hidden={{ ...hidden, field: "access" }}
                fields={[{ kind: "textarea", name: "access", label: "Good to plan around", optional: true, value: row.accessNote ?? "", rows: 3, placeholder: "A ground-floor bedroom helps." }]}
              />
            }
          />
          {row.ageGroup === "adult" ? (
            <FactRow
              icon={Car}
              label="Can drive others"
              value={row.canDrive ? (row.vehicleSeats ? `Yes, with room for ${row.vehicleSeats}` : "Yes") : "No"}
              sub="For airport pickups."
              end={
                <FactChange
                  what="whether they can drive"
                  title={`Can ${about} drive others?`}
                  sub="Rides uses this to suggest who can meet a flight."
                  action={updatePerson}
                  hidden={{ ...hidden, field: "driving" }}
                  fields={[
                    {
                      kind: "choice",
                      name: "canDrive",
                      label: "Can drive",
                      value: row.canDrive ? "yes" : "no",
                      options: [
                        { value: "yes", label: "Yes" },
                        { value: "no", label: "No" },
                      ],
                    },
                    { kind: "number", name: "vehicleSeats", label: "Room for how many passengers?", optional: true, value: row.vehicleSeats !== null ? String(row.vehicleSeats) : "", placeholder: "4" },
                  ]}
                />
              }
            />
          ) : null}
          {view.plan.template === "work" ? (
            <FactRow
              icon={BriefcaseBusiness}
              label="Team and title"
              value={row.team ?? row.jobTitle ?? "Not known yet"}
              sub={row.team && row.jobTitle ? row.jobTitle : undefined}
              end={
                <FactChange
                  what="team and title"
                  title="Which team, and what do they do?"
                  action={updatePerson}
                  hidden={{ ...hidden, field: "work" }}
                  fields={[
                    { kind: "text", name: "team", label: "Team", optional: true, value: row.team ?? "", placeholder: "Sales" },
                    { kind: "text", name: "jobTitle", label: "Title", optional: true, value: row.jobTitle ?? "", placeholder: "Account director" },
                  ]}
                />
              }
            />
          ) : null}
        </LookList>
      </Section>

      {travel && travel.overall.value !== "not_coming" ? (
        <Section aria-labelledby="h-travel">
          <SectionHead id="h-travel" title={person.you ? "Your travel" : "Their travel"} />
          <LookList>
            <LookRow
              icon={PlaneLanding}
              label="Getting there"
              value={travel.arrival.missing ? "Not known yet" : travel.arrival.label === "Local" ? "Lives nearby" : travel.arrival.label}
              sub={travel.ride.label ? `Ride from the airport: ${travel.ride.label.toLowerCase()}` : undefined}
              change={{ href: routes.arrive(household.partyId) }}
            />
            <LookRow icon={BedDouble} label="Staying" value={travel.lodging.missing ? (travel.lodging.label === "Missing" ? "Nowhere yet" : travel.lodging.label) : travel.lodging.label || "Not known yet"} change={{ href: routes.stay }} />
            <LookRow
              icon={PlaneTakeoff}
              label="Getting home"
              value={travel.departure.missing ? "Not known yet" : travel.departure.label === "Local" ? "Lives nearby" : travel.departure.label}
              change={{ href: routes.arrive(household.partyId, "home") }}
            />
          </LookList>
        </Section>
      ) : null}

      {person.you ? null : household.solo ? (
        household.linkPath ? (
          <Section aria-labelledby="h-link">
            <SectionHead id="h-link" title="Their link" />
            {model.pageIsLive ? null : (
              <div className="mb-3">
                <PageNotLive screen={screen} />
              </div>
            )}
            <Card>
              <HouseholdMessageBlock screen={screen} household={household} stacked={household.send !== "done"} />
              <div className="mt-2.5">
                <NewLinkControl planId={planId} partyId={household.partyId} who={first} />
              </div>
            </Card>
          </Section>
        ) : null
      ) : (
        <Section aria-labelledby="h-link">
          <SectionHead id="h-link" title="Their link" />
          <ChoiceRow href={household.href} title={household.name} sub={`One link for the whole ${view.words.party}, with the words to send`} />
        </Section>
      )}

      <Section aria-labelledby="h-note">
        <SectionHead id="h-note" title="Your private note" />
        <LookList>
          <FactRow
            icon={NotebookPen}
            label="Only you see this"
            value={row.privateNotes ?? "Nothing yet"}
            long={Boolean(row.privateNotes)}
            end={
              <FactChange
                what="your private note"
                title={person.you ? "A note to yourself" : `A note about ${first}`}
                sub="Only you see this. It never shows on the page."
                action={updatePerson}
                hidden={{ ...hidden, field: "note" }}
                fields={[{ kind: "textarea", name: "privateNotes", label: "Note", optional: true, value: row.privateNotes ?? "", placeholder: "Needs a booster seat in the car." }]}
              />
            }
          />
        </LookList>
      </Section>

      {person.you ? null : (
        <Section>
          <RemoveControl
            planId={planId}
            personId={personId}
            label={`Remove ${first} from this plan`}
            title={`Remove ${first}?`}
            lines={goes.lines}
            blocked={goes.blocked}
            yes={`Yes, remove ${first}`}
            keep={`Keep ${first}`}
            moneyHref={routes.money}
          />
        </Section>
      )}
    </PeopleFlow>
  );
}
