import type { Metadata } from "next";
import { Suspense } from "react";
import { ChooseKind, ChooseWorkMode, NewPlanLoading, NewPlanSteps } from "@/features/plans/new-plan-screens";
import { requireUser } from "@/lib/auth";
import { PLAN_TEMPLATES, WORK_MODES, type PlanTemplate, type WorkMode } from "@/lib/domain";
import { requestNow } from "@/lib/request";
import { templateConfig } from "@/lib/templates";
import { localDateOf } from "@/lib/time";

export const metadata: Metadata = { title: "Plan something new" };

// New: "What would you like to plan?" with the three choices, then four plain questions and
// the new trip (product spec 5.3 and 6.1). The address says where she is:
//
//   /plans/new                                   the three choices
//   /plans/new?template=work                     work: traveling, or hosting?
//   /plans/new?template=trip[&step=2]            the questions (the flow keeps what was typed)

export default function NewPlanPage({ searchParams }: PageProps<"/plans/new">) {
  return (
    <Suspense fallback={<NewPlanLoading />}>
      <Loaded searchParams={searchParams} />
    </Suspense>
  );
}

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

async function Loaded({ searchParams }: Pick<PageProps<"/plans/new">, "searchParams">) {
  const params = await searchParams;
  const asked = one(params.template);
  const template = (PLAN_TEMPLATES as readonly string[]).includes(asked ?? "") ? (asked as PlanTemplate) : null;
  if (!template) return <ChooseKind />;

  const mode = one(params.mode);
  const workMode = template === "work" && (WORK_MODES as readonly string[]).includes(mode ?? "") ? (mode as WorkMode) : null;
  if (template === "work" && !workMode) return <ChooseWorkMode />;

  const user = await requireUser("/plans/new");
  const now = await requestNow();
  return (
    <NewPlanSteps
      // A different kind of plan is a different flow: nothing typed for one carries into another.
      key={`${template}-${workMode ?? ""}`}
      template={template}
      workMode={workMode}
      // A home is known once she has chosen it from the list (it then has coordinates). Until
      // then it is a guess from her phone's clock, and the flow asks where she is starting from.
      home={{ name: user.home.name, tz: user.home.tz, known: user.home.lat !== undefined && user.home.lon !== undefined }}
      today={localDateOf(now, user.home.tz)}
      defaultPeople={templateConfig({ template, workMode }).defaultPeopleCount}
    />
  );
}
