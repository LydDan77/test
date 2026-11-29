// The addresses of a plan's shared page. Pure.
//
//   /hartley-christmas                     the page, for anyone with the address
//   /hartley-christmas/g/<token>           the same page for one household (or one person)
//   /hartley-christmas/g/<token>/reply     each person's own answer, and the host's questions
//   /hartley-christmas/g/<token>/arriving  how they get there (?way=home: how they get home)
//   /hartley-christmas/g/<token>/food      what they cannot eat
//   /hartley-christmas/g/<token>/calendar  the dates and the plan as a calendar file
//   /hartley-christmas/calendar            the same file with only what anyone may see

import type { Route } from "next";

export function guestRoutes(slug: string, token: string | null) {
  const page = `/${slug}`;
  const mine = token ? `${page}/g/${token}` : page;
  return {
    /** The page with nobody's name on it. */
    page: page as Route,
    /** This visitor's own page: with a link, the household's. */
    mine: mine as Route,
    reply: `${mine}/reply` as Route,
    arriving: `${mine}/arriving` as Route,
    home: `${mine}/arriving?way=home` as Route,
    food: `${mine}/food` as Route,
    /** A route handler, not a page: link to it as another site is linked (a plain <a>). */
    calendar: `${mine}/calendar`,
  };
}

export type GuestRoutes = ReturnType<typeof guestRoutes>;
