// The words on a clock that are not the time (DESIGN.md section 9). Pure.

import { MINUS, dayRelation, offsetFromHome, type InstantInput } from "@/lib/time";

/**
 * How far a place's clocks are from home's, as the glass tag on a clock says it:
 * "+1 hr", "+6 hrs", "−2 hrs", "Same time"; and for the places that keep a half or a quarter
 * hour, the hours and the minutes: "+9 hrs 30 min", "+11 hrs 45 min", "+30 min". Never a
 * decimal: "+11.75 hrs" is not how anybody says it (finding T37).
 *
 * Worked out from the two zones at that instant, so it is right across daylight-saving
 * changes. (The home clock itself carries a small house, not a word.)
 */
export function differenceFromHome(tz: string, homeTz: string, at: InstantInput): string {
  const { minutes } = offsetFromHome(tz, homeTz, at);
  if (minutes === 0) return "Same time";
  const hours = Math.floor(Math.abs(minutes) / 60);
  const rest = Math.abs(minutes) % 60;
  const parts = [hours > 0 ? `${hours} ${hours === 1 ? "hr" : "hrs"}` : null, rest > 0 ? `${rest} min` : null].filter(Boolean);
  return `${minutes > 0 ? "+" : MINUS}${parts.join(" ")}`;
}

/**
 * One sentence for a screen reader: the place, the time both ways, the day, who is there, the
 * weather. "Tokyo: 5:41 AM tomorrow, 0541 in 24-hour time. Ben. A few clouds, 48°."
 * The home clock says "Minneapolis, home: …".
 */
export function clockSentence(parts: { city: string; home?: boolean; time: string | null; military?: string | null; day?: string | null; who?: string | null; weather?: string | null }): string {
  const time = parts.time ? `${parts.time}${parts.day ? ` ${parts.day.toLowerCase()}` : ""}${parts.military ? `, ${parts.military} in 24-hour time` : ""}` : "the time is on its way";
  return `${parts.city}${parts.home ? ", home" : ""}: ${time}.${parts.who ? ` ${parts.who}${/[.?!]$/.test(parts.who) ? "" : "."}` : ""}${parts.weather ? ` ${parts.weather}.` : ""}`;
}

export { dayRelation };
