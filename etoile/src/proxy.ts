import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAMES } from "@/lib/auth/cookie-names";

// Next.js 16: this file used to be middleware.ts. It always runs on the Node.js runtime.
// Keep it cheap: no database access here. It only checks that a session cookie is present,
// which saves rendering a page that would redirect anyway. The real check (cookie -> session
// row -> user) happens in getUser()/requireUser() next to the data. Never rely on this file
// for access control.

/** True for the design system's galleries: /dev/kit, /dev/sky and everything under them. */
export function isDevGallery(pathname: string): boolean {
  return pathname === "/dev" || pathname.startsWith("/dev/");
}

export function proxy(request: NextRequest) {
  // The galleries under /dev are for building the app, not part of it. Their pages answer
  // not-found in production themselves, but a page that is rendered beside its layout still
  // ships its content in the response (finding S13). Answering here, before anything is
  // rendered or read from the build, means nothing of a gallery leaves a production server.
  if (isDevGallery(request.nextUrl.pathname)) {
    if (process.env.NODE_ENV !== "production") return NextResponse.next();
    return new NextResponse("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  if (SESSION_COOKIE_NAMES.some((name) => request.cookies.has(name))) return NextResponse.next();
  const signIn = new URL("/sign-in", request.url);
  // The path only, never a full URL: sign-in validates it again with safeNextPath().
  signIn.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return NextResponse.redirect(signIn);
}

export const config = {
  // Only the routes that need an account. "/" (landing or Home), the auth pages, the public
  // share pages at /[slug] and static assets never reach the proxy.
  // Add a new signed-in top-level route here AND to RESERVED_SLUGS in src/lib/slugs.ts.
  // "/dev" is here for the other reason: it is closed in production (see above).
  matcher: ["/plans/:path*", "/heads-up/:path*", "/you/:path*", "/clocks/:path*", "/dev/:path*"],
};
