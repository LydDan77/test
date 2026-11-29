import { findPlanData } from "@/features/plans/queries";
import { getUser } from "@/lib/auth";
import { expensesCsv } from "@/lib/money";

// GET /api/plan-expenses/<planId>: every cost of a plan as one CSV file, a row each, with
// stable columns (product spec 13.1), for a spreadsheet or an expense system. Only the plan's
// owner can ask: someone else's plan and one that does not exist are the same answer.
//
// It is the organizer's own file and holds private details on purpose (amounts, who paid,
// confirmation codes). Text a spreadsheet would run as a formula is guarded in expensesCsv().

/** "Q1 Sales Kickoff" gives "q1-sales-kickoff-expenses.csv": plain letters only, so the header needs no quoting rules. */
function fileName(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "plan"}-expenses.csv`;
}

export async function GET(_request: Request, { params }: RouteContext<"/api/plan-expenses/[planId]">) {
  const { planId } = await params;
  const user = await getUser();
  if (!user) return new Response("Sign in to download this.", { status: 401 });
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(planId)) return new Response("There is no such plan.", { status: 404 });

  const data = await findPlanData(user, planId);
  if (!data) return new Response("There is no such plan.", { status: 404 });

  // A byte-order mark first: Excel reads the file as UTF-8 only when it is there.
  const file = `﻿${expensesCsv(data)}`;
  return new Response(file, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${fileName(data.plan.title)}"`,
      "cache-control": "private, no-store",
    },
  });
}
