import "server-only";

import type { ReactNode } from "react";
import { WhoIsList, WhoIsRow } from "@/components/ui/rows";
import { tintAt } from "@/components/ui/avatar";
import { Section, SectionHead } from "@/components/ui/section";
import { Status, type StatusKind } from "@/components/ui/status";
import type { ToolFrame } from "@/features/booking/tool-screen";
import type { PersonStay } from "@/lib/people";
import { AddStayButton } from "./add-stay";

// What Stay adds to the shared flow's "what is booked" screen: who sleeps where, and a way to
// look for another place. Both read the one plan view the screen was drawn from
// (`view.people.sleeping`): nothing about beds or nights is worked out here.

function namesOf(people: readonly PersonStay[]): string {
  const firsts = people.map((person) => person.name.trim().split(/\s+/)[0]);
  const names = new Set(firsts).size === firsts.length ? firsts : people.map((person) => person.name.trim());
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Where a person's bed stands, as one of the status shapes. */
function markOf(person: PersonStay): StatusKind {
  if (person.need !== "nights") return "none";
  if (person.uncovered.length > 0) return person.uncovered.length === person.nights.length ? "wait" : "going";
  return person.nights.every((night) => night.state === "booked") ? "done" : "going";
}

/** Under what is booked: one row per group of people who share a room (or a place) for the same nights. */
export function staySettledExtra(frame: ToolFrame): ReactNode {
  const sleeping = frame.view.people?.sleeping;
  const people = sleeping?.people ?? [];
  // People who share a room and the same nights are one row; with no rooms named, those who share a place.
  const groups = new Map<string, { room: string | null; line: string; mark: StatusKind; people: PersonStay[] }>();
  for (const person of people) {
    if (person.need === "no_dates") continue;
    const room = person.nights.find((night) => night.room)?.room ?? null;
    const key = `${room ?? ""}|${person.line}`;
    const group = groups.get(key) ?? { room, line: person.line, mark: markOf(person), people: [] };
    group.people.push(person);
    groups.set(key, group);
  }
  const order = new Map(people.map((person, index) => [person.personId, index]));

  return (
    <>
      {groups.size > 0 ? (
        <Section gap="tight" aria-labelledby="h-sleeps">
          <SectionHead id="h-sleeps" title="Who sleeps where" note={sleeping && sleeping.nights.length > 0 ? `${sleeping.nights.length} ${sleeping.nights.length === 1 ? "night" : "nights"}` : undefined} />
          <WhoIsList aria-labelledby="h-sleeps">
            {[...groups.values()].map((group) => (
              <WhoIsRow
                key={`${group.room ?? ""}|${group.line}`}
                people={group.people.map((person) => ({ name: person.name, tint: tintAt(order.get(person.personId) ?? 0) }))}
                names={namesOf(group.people)}
                status={<Status kind={group.mark}>{group.room ? `${group.room}. ${group.line}` : group.line}</Status>}
              />
            ))}
          </WhoIsList>
        </Section>
      ) : null}

      {/* A hotel the night before, a second house: its search opens already filled in. */}
      <Section gap="tight" aria-label="Another place to stay">
        <AddStayButton planId={frame.planId} />
      </Section>
    </>
  );
}
