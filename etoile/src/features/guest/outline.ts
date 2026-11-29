// The page a plan shares, as words: every part of it in the order it is shown, each with what
// it says. Pure: it is read from the page's model (./model) and nothing else, so it holds
// exactly what the page holds for that visitor and nothing private.
//
// The Share page tool's "Look it over" shows the page as a picture that cannot be pressed, and
// a picture is nothing to a screen reader (finding A18). This is the same page for someone who
// reads it instead: an organizer who cannot see the preview can still check what the page will
// say before putting it up. It is offered to everyone, under "Read the page as words".

import { firstNameOf } from "@/lib/people/text";
import { formatClock, formatDate, localDateOf } from "@/lib/time";
import type { SharePageModel } from "./model";
import { replyNote } from "./reply-words";

export type OutlinePart = {
  /** What the part is called on the page: "The plan", "Who’s coming". */
  title: string;
  /** What it says, a line at a time. */
  lines: string[];
};

const clock = (at: { at: string; tz: string }) => formatClock(at.at, at.tz).primary;
const dayOf = (at: { at: string; tz: string }) => formatDate(localDateOf(at.at, at.tz), { weekday: true });
const said = (...parts: (string | null | undefined | false)[]) => parts.filter((part): part is string => Boolean(part && part.trim()));

/** Every part of the page, in the order it is shown, as words. */
export function pageOutline(page: SharePageModel): OutlinePart[] {
  const parts: OutlinePart[] = [];
  const household = page.household;
  const [first, second] = replyNote({ members: household?.members ?? [], coming: page.plate.coming, total: page.plate.total, open: page.reply.open, identified: household !== null, byDay: page.reply.byDay, byName: page.reply.byName });
  const answers = !page.reply.open ? null : household ? (household.members.length > 1 ? "Two buttons: “We’re coming” and “Can’t make it”." : "Two buttons: “I’m coming” and “Can’t make it”.") : page.reply.byName ? "One button: “Reply”." : null;
  parts.push({ title: "The invitation", lines: said(page.plate.greeting, page.plate.title, page.plate.when, answers, first, second, page.plate.total > 0 ? "A picture: everyone invited as a constellation, with a star lit for each person who is coming." : null, page.plate.moonLine) });

  if (page.clock) parts.push({ title: page.clock.label, lines: [page.clock.weather ? "A clock with the time there, and the weather there right now." : "A clock with the time there."] });
  if (!household && page.reply.byName) parts.push({ title: "Which one are you?", lines: ["A box to type a name into, for someone who has the page’s address and no link of their own."] });

  if (household && page.yours) {
    const yours = page.yours;
    const travel = (label: string, way: typeof yours.there) => `${label}: ${way ? [way.line, way.at ? `${dayOf(way.at)}, ${clock(way.at)}` : null, way.rideLine].filter(Boolean).join(". ") : "not told yet"}.`;
    parts.push({
      title: household.members.length > 1 ? "Your part" : `Your part, ${household.members[0].first}`,
      lines: said("Shown once they have replied: what is still missing from them, each with a button.", travel("Getting there", yours.there), yours.there && yours.there.mode !== "local" ? travel("Getting home", yours.home) : null, yours.dietAsked ? "Food: what they can’t eat." : null, page.startDate ? "Your calendar: the dates and the plan, in one file." : null),
    });
  }

  for (const section of page.sections) {
    switch (section.type) {
      case "announcement":
        parts.push({ title: `A note pinned to the top, ${page.host ? `from ${page.host}` : "from the host"}`, lines: [section.text] });
        break;
      case "details":
        parts.push({ title: section.title, lines: said(section.text, section.dressCode ? `What to wear: ${section.dressCode}` : null, section.hostLine) });
        break;
      case "schedule":
        parts.push({
          title: section.title,
          lines: section.rows.map((row) => {
            const when = row.at ? `${clock(row.at)}${row.until ? ` to ${clock(row.until)}` : ""}` : null;
            return `${row.weekday} ${row.day}: ${[row.title, when, row.where, row.sub].filter(Boolean).join(". ")}`;
          }),
        });
        break;
      case "stay":
        parts.push({ title: section.title, lines: said(section.name, section.sentence, section.room, section.block?.code ? `A block of rooms: ask for “${section.block.code}”.` : null, section.directionsUrl ? "A button: “Get directions”." : section.block?.url ? "A button: “Book a room”." : null) });
        break;
      case "getting_there":
        parts.push({ title: section.title, lines: said(section.text, section.parking ? `Parking: ${section.parking}` : null, section.directionsUrl ? "A button: “Get directions”." : null) });
        break;
      case "who":
        parts.push({ title: section.title, lines: [`${section.coming} of ${section.total}.`, section.sentence] });
        break;
      case "arrivals":
        parts.push({ title: section.title, lines: section.rows.map((row) => `${[row.at ? `${dayOf(row.at)}, ${clock(row.at)}` : "No time yet", row.yours ? `${row.who} (you)` : row.who, row.how, row.ride].filter(Boolean).join(". ")}.`) });
        break;
      case "bring":
        parts.push({ title: section.title, lines: said(section.note, ...section.items.map((item) => `${item.title}: ${item.line}.`), section.packing.length > 0 ? `Don’t forget: ${section.packing.join("; ")}.` : null) });
        break;
      case "weather":
        parts.push({ title: section.title, lines: ["One sentence about the weather there on these dates (the forecast once it reaches them, what the dates usually do until then), and what to pack for it."] });
        break;
      case "faq":
        parts.push({ title: section.title, lines: section.items.map((item) => `${item.question} ${item.answer}`) });
        break;
      case "contact":
        parts.push({ title: "Questions?", lines: section.people.map((person, index) => `${index > 0 && person.role ? `${person.role}: ` : ""}${person.phone ? `A button: “Text ${firstNameOf(person.name)}”.` : `Ask ${firstNameOf(person.name)}.`}`) });
        break;
      case "text":
        parts.push({ title: section.title, lines: said(section.text, ...section.links.map((link) => `A link: ${link.label}.`)) });
        break;
    }
  }
  return parts.filter((part) => part.lines.length > 0);
}
