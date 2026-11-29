import { requestOrigin } from "@/lib/guest";
import { loadSharePage } from "@/features/guest/load";
import { calendarFile } from "@/features/guest/screens";

// GET /[slug]/calendar: the plan's dates and its days as a calendar file, with only what
// anyone with the address may see. A page that is not up, or still behind its passcode,
// answers 404 like any address that is not there.
export async function GET(_request: Request, { params }: RouteContext<"/[slug]/calendar">) {
  const { slug } = await params;
  const now = new Date();
  const loaded = await loadSharePage(slug, undefined, { now });
  if (loaded.state !== "open") return new Response("This page isn’t available.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
  return new Response(calendarFile(loaded.page, await requestOrigin(), now), {
    headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": `attachment; filename="${slug}.ics"`, "cache-control": "private, no-store", "x-robots-tag": "noindex" },
  });
}
