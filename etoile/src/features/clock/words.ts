// The words of the world-clock screen that are worked out from a clock: the row under each
// clock that says who is there, and the three answers of its sheet. Pure: no database, no
// React, nothing server-only, so the screen's client half may import it and tests can drive it.

import type { ClockReason } from "./rules";

/** Which picture leads the row: a house, people, a suitcase or a pin. */
export type PlaceIcon = "home" | "people" | "trip" | "keep";

/** What the screen needs to know about one clock to write its row and its sheet. */
export type PlaceFacts = {
  /** What the clock is called: "London". */
  name: string;
  reason: ClockReason;
  /** Her own words for who is there, or null. */
  note: string | null;
  /** Who her plans put there ("All 9 of you, Dec 19", "Megan"), or null. */
  who: string | null;
  /** The trip the place is, or could be, there for. Null when no trip of hers goes there. */
  trip: { title: string; /** True when it ended more than a week ago: tied to it, the clock would leave at once. */ over: boolean } | null;
};

export type PlaceRowWords = { icon: PlaceIcon; label: string; value: string; sub: string };

/**
 * The row under a clock: who is there, and in one quiet line why the place is on her clocks
 * and how long it stays.
 */
export function placeRowWords(place: PlaceFacts): PlaceRowWords {
  switch (place.reason) {
    case "home":
      return { icon: "home", label: "Home", value: place.who ?? "You’re here", sub: "Always first. It follows your home city." };
    case "people":
      return { icon: "people", label: "Who’s there", value: place.note ?? place.who ?? "Someone you know", sub: "As you told us. It stays until you remove it." };
    case "trip": {
      const trip = place.trip?.title ?? "a trip of yours";
      return {
        icon: "trip",
        label: "Who’s there",
        value: place.who ?? `Nobody yet`,
        sub: `Here for ${trip}, and for a week after.`,
      };
    }
    case "keep":
      if (place.who) return { icon: "people", label: "Who’s there", value: place.who, sub: "From your plans. The place stays until you remove it." };
      return { icon: "keep", label: "Who’s there", value: "Nobody named yet", sub: "A place you keep. It stays until you remove it." };
  }
}

/** One sentence for the sheet: how things stand now. */
export function reasonNow(place: PlaceFacts): string {
  switch (place.reason) {
    case "home":
      return "It is home.";
    case "people":
      return place.note ? `Right now it says “${place.note}”.` : "Right now it is there for someone.";
    case "trip":
      return `Right now it is here for ${place.trip?.title ?? "a trip of yours"}, and leaves a week after it.`;
    case "keep":
      return "Right now it is a place you keep.";
  }
}

/** The helper line under "A trip of mine": what choosing it does, or why it cannot be chosen yet. */
export function tripAnswerWords(place: PlaceFacts): { sub: string; /** False when no trip of hers goes there: the answer leads to planning one instead. */ canTie: boolean } {
  if (!place.trip) return { sub: `No trip of yours goes there yet. Plan one`, canTie: false };
  if (place.trip.over) return { sub: `${place.trip.title} is over, so it would leave your clocks now`, canTie: true };
  return { sub: `${place.trip.title}. It leaves a week after the trip`, canTie: true };
}

/** What to say, beside the row, once an answer is saved. */
export function reasonSaved(name: string, reason: "people" | "trip" | "keep", detail?: string | null): string {
  if (reason === "people") return `Saved. ${name} says ${detail ?? "who is there"} now.`;
  if (reason === "trip") return `Saved. ${name} is here for ${detail ?? "your trip"}, and leaves a week after it.`;
  return `Saved. ${name} stays until you remove it.`;
}

/** "first", "2nd", "3rd", "11th": where a place now stands among her clocks, counting home. */
export function ordinal(position: number): string {
  if (position === 1) return "first";
  const tens = position % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : position % 10 === 1 ? "st" : position % 10 === 2 ? "nd" : position % 10 === 3 ? "rd" : "th";
  return `${position}${suffix}`;
}
