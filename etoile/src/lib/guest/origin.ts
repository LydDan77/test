import "server-only";

import { headers } from "next/headers";
import { BRAND } from "@/lib/brand";
import { pageAddress, type PageAddress } from "./address";

// Where the app is really being served from, read from the request. Everything that shows or
// copies a page's address starts here (decision 14): the Share page tool, Who's coming, Home,
// the trip, a link preview, a calendar file.
//
//   const origin = await requestOrigin();            "https://etoile.app", "http://localhost:3000"
//   const address = await sitePageAddress(slug);     { url, shown } (see ./address)
//
// Both read request headers: call them inside <Suspense>, in an action or in a route handler.

/**
 * This site's address as the browser asked for it: "https://etoile.app", "http://localhost:3000".
 * A host header that does not look like a host falls back to the public address, so nothing a
 * request sends can put markup or another site's path into a link.
 */
export async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim();
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) return `https://${BRAND.domain}`;
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  const sent = (h.get("x-forwarded-proto") ?? "").split(",")[0].trim();
  const proto = sent === "http" || sent === "https" ? sent : local ? "http" : "https";
  return `${proto}://${host.toLowerCase()}`;
}

/**
 * The real address of the page at `slug`, as this request reached the app: `.url` to copy,
 * share or encode, `.shown` to print ("etoile.app/hartley-christmas" on the hosted app,
 * "localhost:3000/hartley-christmas" on a laptop).
 */
export async function sitePageAddress(slug: string): Promise<PageAddress> {
  return pageAddress(await requestOrigin(), slug);
}
