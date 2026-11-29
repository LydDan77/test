// Everything a share page needs to decide who is looking and what they may hold.
// Import from "@/lib/guest". Read AGENTS.md, "Share pages", before building one.
//
//   visitorFor(slug, guestToken?)        not found / locked / open as "everyone" or "guest"; what it
//                                        returns is the short public lists, safe to hold in a page
//   findGuestByToken(slug, token)        whose personal link this is (for guest actions)
//   checkSitePasscode(slug, passcode)    a visitor enters the passcode; rate-limited; remembers the browser
//   setSitePasscode(planId, passcode)    the organizer sets, changes or removes it
//   toPublicPlanData(planData, viewer)   the only form of a plan a share page ever holds
//   sitePageAddress(slug)                the page's real address, from the address the app is served
//                                        from: { url, shown }. Never write "etoile.app/…" by hand
//   requestOrigin()                      "https://etoile.app", "http://localhost:3000"
//   holdAddress / addressIsHeld          an address a page gave up stays out of other accounts' reach for 90 days
//
// The pure half of the address (pageAddress(origin, slug), for a client component that was
// handed the origin) is "@/lib/guest/address".

export { hostOf, pageAddress, type PageAddress } from "./address";
export { requestOrigin, sitePageAddress } from "./origin";
export { addressIsHeld, holdAddress } from "./held-addresses";
export { findGuestByToken, visitorFor, type Guest, type GuestPerson, type SiteVisitor, type SiteWithoutSecret, type VisitorOptions, type VisitorPlan } from "./visitor";
export {
  PASSCODE_DIGITS_MIN_LENGTH,
  PASSCODE_MAX_LENGTH,
  PASSCODE_MIN_LENGTH,
  checkSitePasscode,
  isSiteUnlocked,
  rememberSiteUnlocked,
  setSitePasscode,
  type CheckPasscodeResult,
  type SetPasscodeResult,
} from "./passcode";
export {
  safePlaceName,
  toAnyonesPlace,
  toPublicBookingDetails,
  toPublicPlace,
  toPublicPlanData,
  type PublicArrival,
  type PublicBooking,
  type PublicItem,
  type PublicParty,
  type PublicPerson,
  type PublicPlan,
  type PublicPlanData,
  type PublicSite,
  type PublicTask,
  type Viewer,
} from "./public-data";
