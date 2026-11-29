import { findPlanData } from "@/features/plans/queries";
import { planViewFrom } from "@/features/plans/view";
import { calendarFileName, calendarItemsOf } from "@/features/schedule/calendar";
import { getUser } from "@/lib/auth";
import { icsForItems } from "@/lib/calendar";

// GET /api/plan-calendar/<planId>: the whole trip as one calendar file (.ics), for Apple
// Calendar, Google Calendar, Outlook and anything else that opens one. With `?item=<id>` it is
// one thing of the trip by itself. Only the plan's owner can ask: someone else's plan and one
// that does not exist are the same answer.
//
// What goes in is decided by calendarItemsOf(): every booking that is settled, and everything
// she added by hand. What a calendar may say about a booking is decided in @/lib/calendar (the
// title, the times, the place): never a confirmation code, a price or a private note.
export async function GET(request: Request, { params }: RouteContext<"/api/plan-calendar/[planId]">) {
  const { planId } = await params;
  const user = await getUser();
  if (!user) return new Response("Sign in to add this to your calendar.", { status: 401 });
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(planId)) return new Response("There is no such plan.", { status: 404 });

  const data = await findPlanData(user, planId);
  if (!data) return new Response("There is no such plan.", { status: 404 });

  const now = new Date();
  const view = planViewFrom(data, user, { now, include: ["schedule"] });
  const wanted = new URL(request.url).searchParams.get("item");
  const all = calendarItemsOf(view);
  const items = wanted === null ? all : all.filter((item) => item.id === wanted);
  if (items.length === 0) return new Response(wanted === null ? "Nothing on the schedule has a day yet." : "That is no longer on the schedule.", { status: 404 });

  const file = icsForItems(items, { now, calendarName: data.plan.title });
  return new Response(file, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `attachment; filename="${calendarFileName(wanted === null ? data.plan.title : items[0].title)}"`,
      "cache-control": "private, no-store",
    },
  });
}
