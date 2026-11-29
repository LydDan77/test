// A tool as the booking flow sees it: what is still to book and what is booked, read off the
// plan view. Pure: nothing here is worked out again, it only lines up what the view holds
// (each unsettled booking with its own search and sellers, the plan's proposals nobody has
// touched yet, and the hand-offs on record).

import type { Booking, Handoff } from "@/db/schema";
import { providerName, type SearchKind } from "@/lib/booking";
import { TOOL_FOR_KIND } from "@/lib/templates";
import { NEW_TARGET, bookingTarget, proposalTarget, type BookedItem, type BookingView, type FlowModel, type FlowTarget, type SellerVisit, type TargetKey } from "./types";

function visit(handoff: Handoff | undefined): SellerVisit | null {
  if (!handoff) return null;
  return { handoffId: handoff.id, provider: handoff.provider, name: providerName(handoff.provider), unfilled: handoff.unfilled ?? [] };
}

/** The hand-offs of one booking, newest first. */
export function handoffsOf(view: Pick<BookingView, "data">, bookingId: string): Handoff[] {
  return view.data.handoffs.filter((handoff) => handoff.bookingId === bookingId).sort((a, b) => b.openedAt.getTime() - a.openedAt.getTime());
}

/**
 * What a tool has to book and what it has booked.
 *
 *   const model = flowModel(view, "car");
 *   model.open[0].search.fields   // the lines of "Here's what we'll look for"
 *   model.open[0].links           // Kayak, Expedia, Turo
 *   model.open[0].asking          // the seller she went to and has not answered about
 *   model.booked                  // what is settled
 */
export function flowModel<K extends SearchKind>(view: BookingView, kind: K): FlowModel<K> {
  const part = view.booking[kind];
  const rows = new Map<string, Booking>(view.data.bookings.map((booking) => [booking.id, booking]));
  const open: FlowTarget[] = [];
  const booked: BookedItem[] = [];
  const spokenFor = new Set<string>();

  for (const item of part.bookings) {
    const booking = rows.get(item.bookingId);
    if (!booking) continue;
    if (item.settled || !item.search) {
      booked.push({ booking, title: item.title, statusLabel: item.statusLabel });
      continue;
    }
    const handoffs = handoffsOf(view, booking.id);
    spokenFor.add(item.search.key);
    open.push({
      key: bookingTarget(booking.id),
      booking,
      search: item.search,
      links: item.links,
      status: booking.status === "looking" ? "looking" : booking.status === "planned" ? "planned" : "needed",
      statusLabel: item.statusLabel,
      // A household's flights are named by who flies ("Flights for the Seattle Hartleys"); a
      // car or a stay keeps the name its row was given.
      title: kind === "flight" ? item.search.title : item.title,
      actBy: item.actBy,
      asking: visit(handoffs.find((handoff) => handoff.outcome === null)),
      lookedAt: visit(handoffs.find((handoff) => handoff.outcome === "still_looking")),
      theirOwn: booking.guestProvided,
      handoffs,
    });
  }

  // Searches the plan proposes that no row stands for yet.
  for (const proposal of part.proposals) {
    if (proposal.status !== "open" || spokenFor.has(proposal.key)) continue;
    open.push({
      key: proposalTarget(proposal.key),
      booking: null,
      search: proposal,
      links: proposal.links,
      status: "needed",
      statusLabel: "Needs you",
      title: proposal.title,
      actBy: part.actBy,
      asking: null,
      lookedAt: null,
      theirOwn: false,
      handoffs: [],
    });
  }

  const tool = TOOL_FOR_KIND[kind];
  const leftHere = view.thingsLeft.items.filter((item) => item.kind === tool).length;
  return { kind, tool, open, booked, left: leftHere, lastOne: open.length <= 1 && leftHere === 1 };
}

/** The open thing a key names, or null. "new" names nothing: it is a booking recorded from scratch. */
export function findTarget(model: FlowModel, key: TargetKey | null | undefined): FlowTarget | null {
  if (!key || key === NEW_TARGET) return null;
  const exact = model.open.find((target) => target.key === key);
  if (exact || !key.startsWith("p-")) return exact ?? null;
  // A search that has become a booking since the address was made (she changed a line of it):
  // the booking that grew from that proposal.
  return model.open.find((target) => target.booking !== null && target.search.key === key.slice(2)) ?? null;
}

/** A settled booking of this tool by id, or null. */
export function findBooked(model: FlowModel, bookingId: string | null | undefined): BookedItem | null {
  if (!bookingId) return null;
  return model.booked.find((item) => item.booking.id === bookingId) ?? null;
}

/** The address of a tool, with the step and the thing it is about. */
export function toolHref(
  planId: string,
  tool: string,
  query: { for?: TargetKey | null; step?: "who" | "save" | null; /** A booking on record to change (with step "save"). */ booking?: string | null; handoff?: string | null; booked?: string | null; /** A booking already on record whose details were just changed: said quietly, no star is played again. */ changed?: string | null; type?: "1" | null } = {},
): string {
  const params = new URLSearchParams();
  if (query.step) params.set("step", query.step);
  if (query.for) params.set("for", query.for);
  if (query.booking) params.set("booking", query.booking);
  if (query.handoff) params.set("handoff", query.handoff);
  if (query.booked) params.set("booked", query.booked);
  if (query.changed) params.set("changed", query.changed);
  if (query.type) params.set("type", query.type);
  const text = params.toString();
  return `/plans/${planId}/${tool}${text ? `?${text}` : ""}`;
}
