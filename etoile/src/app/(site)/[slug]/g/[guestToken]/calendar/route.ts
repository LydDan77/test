import { requestOrigin } from "@/lib/guest";
import { loadSharePage } from "@/features/guest/load";
import { calendarFile } from "@/features/guest/screens";

// GET /[slug]/g/[guestToken]/calendar: the plan's dates and its days as a calendar file, with
// what a guest's page shows. The entries link to the page's own address, never to the guest's
// link: a calendar gets shared.
export async function GET(_request: Request, { params }: RouteContext<"/[slug]/g/[guestToken]/calendar">) {
  const { slug, guestToken } = await params;
  const now = new Date();
  const loaded = await loadSharePage(slug, guestToken, { now });
  if (loaded.state !== "open") return new Response("This page isn’t available.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
  return new Response(calendarFile(loaded.page, await requestOrigin(), now), {
    headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": `attachment; filename="${slug}.ics"`, "cache-control": "private, no-store", "x-robots-tag": "noindex" },
  });
}
