import { MessageCircleQuestion, MessageSquareQuote, UserRoundCheck } from "lucide-react";
import type { Route } from "next";
import { Button } from "@/components/ui/button";
import { FactRow } from "@/components/ui/people-parts";
import { LookList } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import type { PeopleScreen } from "./load";
import { firstName, listNames } from "./words";

// "From your guests": what people told the page, in one place on Who's coming. A guest's note
// and their answers to her own question used to sit only on that one person's screen, where
// she would have to go looking for them (finding F44); and a reply that somebody typed under a
// name, without that person's own link, is hers to check (finding S1). Nothing is shown when
// nobody has said anything.
//
// Everything here is for the organizer's eyes: it never goes to a share page.

type Said = { personId: string; first: string; text: string };

export function FromGuestsSection({ screen }: { screen: PeopleScreen }) {
  const { view, model } = screen;
  const firstOf = new Map(model.people.map((person) => [person.personId, person.first]));
  const guests = view.data.people.filter((person) => person.role !== "organizer");

  // Replies typed on the page under a name, still to be checked.
  const unconfirmed = model.people.filter((person) => person.unconfirmed);

  // Notes to her, each said once: a household's note is stored on one of its people.
  const notes: Said[] = guests.filter((person) => person.messageToHost?.trim()).map((person) => ({ personId: person.id, first: firstOf.get(person.id) ?? firstName(person.name), text: person.messageToHost!.trim() }));

  // Her own questions, each with every answer under it. A household's answer is stored on each of
  // its people: said once, by all of them.
  const questions = (view.data.site?.rsvpQuestions ?? [])
    .filter((question) => !question.builtIn)
    .map((question) => {
      const byText = new Map<string, string[]>();
      for (const person of guests) {
        const answer = person.rsvpAnswers[question.id];
        if (answer === undefined || answer === null || answer === "") continue;
        const text = typeof answer === "boolean" ? (answer ? "Yes" : "No") : Array.isArray(answer) ? answer.join(", ") : String(answer);
        if (!text.trim()) continue;
        const key = `${person.partyId}\u0000${text}`;
        byText.set(key, [...(byText.get(key) ?? []), firstOf.get(person.id) ?? firstName(person.name)]);
      }
      const answers = [...byText.entries()].map(([key, names]) => `${listNames(names)}: ${key.split("\u0000")[1]}`);
      return { id: question.id, label: question.label, answers };
    })
    .filter((question) => question.answers.length > 0);

  if (unconfirmed.length === 0 && notes.length === 0 && questions.length === 0) return null;

  return (
    <Section aria-labelledby="h-from-guests">
      <SectionHead id="h-from-guests" title="From your guests" />
      {unconfirmed.length > 0 ? (
        <SectionSub>
          {unconfirmed.length === 1 ? `${unconfirmed[0].first}’s reply was typed on the page under their name, without their own link.` : `${unconfirmed.length} replies were typed on the page under a name, without that person’s own link.`} Check with them before you count on it.
        </SectionSub>
      ) : null}
      <LookList aria-labelledby="h-from-guests">
        {unconfirmed.map((person) => (
          <FactRow
            key={`check-${person.personId}`}
            icon={UserRoundCheck}
            label={`${person.first}’s reply, to check`}
            value={person.status.label}
            end={
              <Button href={person.href as Route} aria-label={`Check ${person.first}’s reply`}>
                Check
              </Button>
            }
          />
        ))}
        {notes.map((note) => (
          <FactRow key={`note-${note.personId}`} icon={MessageSquareQuote} label={`A note from ${note.first}`} value={note.text} long />
        ))}
        {questions.map((question) => (
          <FactRow key={question.id} icon={MessageCircleQuestion} label={question.label} value={question.answers.join("\n")} long />
        ))}
      </LookList>
    </Section>
  );
}
