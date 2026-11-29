// The addresses of Who's coming and of the screens it links to. Pure.

import type { Route } from "next";

export function peopleRoutes(planId: string) {
  const base = `/plans/${planId}`;
  return {
    /** The trip itself. */
    hub: base as Route,
    /** Who's coming: the list. */
    list: `${base}/people` as Route,
    /** "How everyone arrives", on the list. */
    arrivals: `${base}/people#arrivals` as Route,
    /** Add people: a new household, or more people for one that is there. */
    add: (partyId?: string) => (partyId ? `${base}/people/add?party=${partyId}` : `${base}/people/add`) as Route,
    /** Send the page: every household's link and the words to send. */
    send: `${base}/people/send` as Route,
    household: (partyId: string) => `${base}/people/household/${partyId}` as Route,
    person: (personId: string) => `${base}/people/${personId}` as Route,
    /** How a household arrives, or (way "home") how it goes home. */
    arrive: (partyId: string, way?: "home") => `${base}/people/arrive/${partyId}${way === "home" ? "?way=home" : ""}` as Route,
    // Other tools of the same plan.
    flights: `${base}/flights` as Route,
    rides: `${base}/rides` as Route,
    stay: `${base}/stay` as Route,
    money: `${base}/money` as Route,
    sharePage: `${base}/page` as Route,
    /** The Share page tool's "Look it over": where the page is put up. */
    publish: `${base}/page/look` as Route,
  };
}

export type PeopleRoutes = ReturnType<typeof peopleRoutes>;
