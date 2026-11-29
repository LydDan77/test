// The kinds the booking flow knows. A kind is one file here: what its search looks like as
// rows, how one of them is changed, what its save form asks, and how a saved one reads.
//
// To add one (Stay, Rides, Food): write ./<kind>.ts exporting a KindSpec (./car.ts is the
// shortest whole example), add it to SPECS below, and make the tool's page (see ../index.ts).

import type { SessionUser } from "@/lib/auth";
import type { SearchKind } from "@/lib/booking";
import { clockOptionsFor, formatClock } from "@/lib/time";
import type { BookingView, FlowContext, KindSpec } from "../types";
import { foodSpec } from "@/features/food/spec";
import { staySpec } from "@/features/stay/spec";
import { carSpec } from "./car";
import { flightSpec } from "./flight";
import { rideSpec } from "./ride";

// Stay and Food keep their specs in their own feature folders (src/features/stay, src/features/food).
const SPECS: Partial<Record<SearchKind, KindSpec>> = {
  car: carSpec as unknown as KindSpec,
  flight: flightSpec as unknown as KindSpec,
  lodging: staySpec as unknown as KindSpec,
  ride: rideSpec as unknown as KindSpec,
  meal: foodSpec as unknown as KindSpec,
};

/** The spec for a kind, or null for a kind that has not been built on the flow yet. */
export function kindSpec(kind: string): KindSpec | null {
  return (SPECS as Record<string, KindSpec | undefined>)[kind] ?? null;
}

/** The kinds that have a spec: what the actions accept. */
export function isFlowKind(kind: string): kind is SearchKind {
  return kindSpec(kind) !== null;
}

type ClockUser = Pick<SessionUser, "timeStyle" | "militaryStyle" | "show24hEverywhere"> & Partial<Pick<SessionUser, "homeAirportIata">>;

/** What a spec is handed: the view, and a time written the way this person reads one. */
export function flowContext(view: BookingView, user: ClockUser | null): FlowContext {
  const options = clockOptionsFor(user, "elsewhere");
  return {
    view,
    clock: (at, tz) => {
      const reading = formatClock(at, tz, options);
      return options.style === "24h" ? reading.h24.colon : reading.h12.text;
    },
    homeAirportIata: user?.homeAirportIata ?? null,
  };
}

