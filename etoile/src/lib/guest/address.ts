// A page's address, written from the address the app is really being served from. Pure: a
// client component may import it (the address field says what the address will read as she
// types). The server half, which reads the request, is ./origin.
//
//   pageAddress("https://etoile.app", "hartley-christmas")
//     .url     "https://etoile.app/hartley-christmas"   what a link, a QR code or Copy carries
//     .shown   "etoile.app/hartley-christmas"            what is printed for people to read and type
//
// Never write "etoile.app/…" from a constant: on any other host that is an address a guest
// cannot open (finding P22, decision 14).

export type PageAddress = {
  /** The whole link: scheme, host and path. Copy this, share this, put this in a QR code. */
  url: string;
  /** The same address as people say and type it: the host and the path, no scheme. */
  shown: string;
};

/** "https://etoile.app/" to "etoile.app"; "http://localhost:3000" to "localhost:3000". */
export function hostOf(origin: string): string {
  return origin
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .replace(/\/.*$/, "");
}

/**
 * The address of the page at `slug` (or of any path of it: pass "hartley-christmas/g/<token>"
 * for a household's own link) on the site at `origin`.
 */
export function pageAddress(origin: string, slug: string): PageAddress {
  const base = origin.trim().replace(/\/+$/, "");
  const path = slug.replace(/^\/+/, "");
  return { url: `${base}/${path}`, shown: `${hostOf(base)}/${path}` };
}
