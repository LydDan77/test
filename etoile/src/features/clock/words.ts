// The words of the world-clock screen that are worked out from a clock: the row under each
// clock that says who is there, and the three answers of its sheet. Pure: no database, no
// React, nothing server-only, so the screen's client half may import it and tests can drive it.

import type { ClockReason } from "./rules";

/**
 * The line on her own clock, where the other clocks say who is there (finding D9: her own
 * clock was the emptiest one). "You're here" once her home is known; while it is only the
 * guess made from her phone's clock (a city's name and a zone, no coordinates), the clock
 * asks instead of assuming (decision 12).
 */
export function homeLine(home: { lat?: number; lon?: number }): string {
  return home.lat !== undefined && home.lon !== undefined ? "You’re here" : "Is this home?";
}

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

export type PlaceRowWords = { icon: PlaceIcon; label: string; value: string; /** One quiet line, where there is something to add. */ sub: string | null };

/**
 * The row under a clock: who is there, and, where it is not plain from that, one quiet line
 * about why the place is on her clocks. (The sheet behind Change says the rest.)
 */
export function placeRowWords(place: PlaceFacts): PlaceRowWords {
  switch (place.reason) {
    case "home":
      return { icon: "home", label: "Home", value: place.who ?? "You’re here", sub: "Always first. It follows your home city." };
    case "people":
      return { icon: "people", label: "Who’s there", value: place.note ?? place.who ?? "Someone you know", sub: null };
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
      if (place.who) return { icon: "people", label: "Who’s there", value: place.who, sub: "From your plans" };
      return { icon: "keep", label: "Who’s there", value: "Nobody named yet", sub: null };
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
  if (!place.trip) return { sub: "None goes there yet. Plan one", canTie: false };
  if (place.trip.over) return { sub: `${place.trip.title} is over, so it would leave your clocks now`, canTie: true };
  return { sub: `${place.trip.title}. It leaves a week after the trip`, canTie: true };
}

/** What to say, beside the row, once an answer is saved. */
export function reasonSaved(name: string, reason: "people" | "trip" | "keep", detail?: string | null): string {
  if (reason === "people") return `Saved. The ${name} clock now says ${detail ?? "who is there"}.`;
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
