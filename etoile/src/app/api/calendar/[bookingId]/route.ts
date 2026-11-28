import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { getUser } from "@/lib/auth";
import { calendarItemsForBooking, icsForItems } from "@/lib/calendar";

// GET /api/calendar/<bookingId>: one booking as a calendar file (.ics), for Apple Calendar and
// anything else that opens one. Only the plan's owner can ask: a booking of someone else's plan
// and one that does not exist are the same answer.
//
// The file says what a calendar may say and nothing more (calendarItemsForBooking reads the
// title, the times and the place): never a confirmation code, a price or a private note.
export async function GET(_request: Request, { params }: RouteContext<"/api/calendar/[bookingId]">) {
  const { bookingId } = await params;
  const user = await getUser();
  if (!user) return new Response("Sign in to add this to your calendar.", { status: 401 });
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(bookingId)) return new Response("There is no such booking.", { status: 404 });

  const db = await getDb();
  const [row] = await db
    .select({ booking: schema.bookings, title: schema.plans.title })
    .from(schema.bookings)
    .innerJoin(schema.plans, eq(schema.plans.id, schema.bookings.planId))
    .where(and(eq(schema.bookings.id, bookingId), eq(schema.plans.ownerId, user.id)))
    .limit(1);
  if (!row) return new Response("There is no such booking.", { status: 404 });

  const items = calendarItemsForBooking(row.booking);
  if (items.length === 0) return new Response("This booking has no dates yet.", { status: 404 });
  const file = icsForItems(items, { now: new Date(), calendarName: row.title });
  const name = row.booking.title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "booking";
  return new Response(file, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `attachment; filename="${name}.ics"`,
      "cache-control": "private, no-store",
    },
  });
}
