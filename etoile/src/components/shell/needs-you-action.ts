"use server";

import { getUser } from "@/lib/auth";
import { needsYouCount } from "./needs-you";

// The count on the Heads up tab, asked again from the browser.
//
// The tabs are part of the layout, and a layout is not drawn again when she moves from page to
// page: so after something that changes the count and then sends her elsewhere (a plan deleted,
// the example removed), the bell went on showing the old number until a full reload. The tabs
// ask this when she arrives on a screen that shows them (<LiveNeedsYou>, ./live-needs-you).
//
// An action is a public endpoint: it answers only for the person who is signed in, and says
// nothing but a number about their own plans. Signed out, it is zero.

export async function askNeedsYou(): Promise<number> {
  const user = await getUser();
  if (!user) return 0;
  return needsYouCount(user);
}
