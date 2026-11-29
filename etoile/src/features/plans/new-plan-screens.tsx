import { ArrowLeft, BriefcaseBusiness, Clock, House, Luggage, Plane, Telescope, UsersRound, type LucideIcon } from "lucide-react";
import type { Route } from "next";
import { Fragment, type ReactNode } from "react";
import { Page, StandaloneScreen } from "@/components/shell/page";
import { FirstRunPlate } from "@/components/sky";
import { Button } from "@/components/ui/button";
import { Assure, FlowBar, FlowIntro, Steps } from "@/components/ui/flow";
import { ChoiceRow } from "@/components/ui/rows";
import { ScreenTitle, Section } from "@/components/ui/section";
import { Loading, SkeletonRows, SkeletonTitle } from "@/components/ui/states";
import type { PlanTemplate, WorkMode } from "@/lib/domain";
import { NEW_PLAN_STEPS } from "./new-plan";
import { NewPlanFlow, type NewPlanWords } from "./new-plan-flow";

// New (DESIGN.md section 10: "New opens 'What would you like to plan?' with the three
// choices"; the choices are the drawn ones of 9-first-run.png). Each leads to the same address
// with the kind of plan in `?template=`; work asks one more thing first (product spec 5.3:
// "I'm traveling" or "I'm hosting"). The questions that follow are ./new-plan-flow.tsx.

const NEW = "/plans/new";

const KINDS = [
  { href: `${NEW}?template=trip`, icon: Luggage, title: "A trip", sub: "Flights, a place to stay, a car" },
  { href: `${NEW}?template=family_event`, icon: House, title: "A family get-together", sub: "A page to share, who’s coming, what to bring" },
  { href: `${NEW}?template=work`, icon: BriefcaseBusiness, title: "Work travel", sub: "Your own trip, or a whole team’s" },
] as const;

const WORK = [
  { href: `${NEW}?template=work&mode=travel`, icon: Plane, title: "I’m traveling", sub: "A work trip of your own: flights, a place to stay, getting around" },
  { href: `${NEW}?template=work&mode=event`, icon: UsersRound, title: "I’m hosting", sub: "An offsite, a kickoff or a conference for a team" },
] as const;

export function NewPlanLoading() {
  return (
    <Page>
      <Loading label="Loading">
        <SkeletonTitle />
        <SkeletonRows rows={3} className="mt-7" />
      </Loading>
    </Page>
  );
}

/** "What would you like to plan?": the three choices, under the first constellation. */
export function ChooseKind() {
  return (
    <Page>
      <ScreenTitle title="What would you like to plan?">Pick one. Everything can be changed later.</ScreenTitle>
      <FirstRunPlate className="mt-3.5" label="How a plan begins" />
      <Section gap="tight" aria-label="Kinds of plan">
        <div className="flex flex-col gap-2.5">
          {KINDS.map((choice) => (
            <ChoiceRow key={choice.href} href={choice.href as Route} icon={choice.icon} title={choice.title} sub={choice.sub} />
          ))}
        </div>
      </Section>
    </Page>
  );
}

/** Work asks one more thing: her own trip, or an event she runs. */
export function ChooseWorkMode() {
  return (
    <Page>
      <ScreenTitle title="Are you traveling, or hosting?">For work there are two kinds. Pick the one that fits.</ScreenTitle>
      <Section gap="tight" aria-label="Kinds of work plan">
        <div className="flex flex-col gap-2.5">
          {WORK.map((choice) => (
            <ChoiceRow key={choice.href} href={choice.href as Route} icon={choice.icon} title={choice.title} sub={choice.sub} />
          ))}
        </div>
      </Section>
      <Section gap="tight" aria-label="Something else">
        <Button kind="soft" block icon={ArrowLeft} href="/plans/new">
          Plan something else
        </Button>
      </Section>
    </Page>
  );
}

/* ---------- the four questions ---------- */

type Question = { title: string; lead: string };
type Copy = {
  /** The flow bar: what is being planned. */
  tool: string;
  icon: LucideIcon;
  where: Question;
  when: Question;
  who: Question;
  words: NewPlanWords;
};

const NAME: Question = { title: "What should we call it?", lead: "We suggested a name from what you told us. Change it to anything you like." };
const FIELDS = { count: "How many, counting you", names: "Their names" };

// What each kind of plan asks, in its own words: a work trip never hears "family".
const COPY: Record<"family_event" | "trip" | "work_travel" | "work_event", Copy> = {
  family_event: {
    tool: "A family get-together",
    icon: House,
    where: { title: "Where is everyone getting together?", lead: "A city is enough. A name of your own works too, like Grandma’s lake house." },
    when: { title: "When is it?", lead: "The first day and the last. You can change them later." },
    who: { title: "Who’s coming?", lead: "A rough number is fine. Names help us sort everyone into households." },
    words: { ...FIELDS, example: "Orlando", nextWho: "Next: who’s coming" },
  },
  trip: {
    tool: "A trip",
    icon: Luggage,
    where: { title: "Where are you going?", lead: "A city is enough. You can add more later." },
    when: { title: "When are you going?", lead: "The day you leave and the day you come home." },
    who: { title: "Who’s going?", lead: "A rough number is fine. Add names now or later." },
    // the button says what the next screen asks: "Who’s going?"
    words: { ...FIELDS, example: "Lisbon", nextWho: "Next: who’s going" },
  },
  work_travel: {
    tool: "Work travel",
    icon: BriefcaseBusiness,
    where: { title: "Where are you headed?", lead: "The city you will be working in." },
    when: { title: "When are you away?", lead: "The day you leave and the day you come home." },
    who: { title: "Who’s traveling?", lead: "Just you is fine. Add colleagues if you are booking for them too." },
    words: { ...FIELDS, example: "Chicago", nextWho: "Next: who’s traveling" },
  },
  work_event: {
    tool: "A work event",
    icon: BriefcaseBusiness,
    where: { title: "Where is it happening?", lead: "The city is enough for now. The venue can come later." },
    when: { title: "When is it?", lead: "The first day and the last." },
    who: { title: "Who’s coming?", lead: "A rough number is fine. Paste the list if you have it." },
    words: { ...FIELDS, example: "Austin", nextWho: "Next: who’s coming" },
  },
};

/**
 * The flow's screen: it stands alone, with no tabs. The bar, the step line and the question of
 * each step are drawn here, on the server, and the form (a client component) shows the one for
 * the step it is on.
 */
export function NewPlanSteps({
  template,
  workMode,
  home,
  today,
  defaultPeople,
}: {
  template: PlanTemplate;
  workMode: WorkMode | null;
  /** `known` is false while her home is only the guess made from her phone's clock (decision 12). */
  home: { name: string; tz: string; known: boolean };
  today: string;
  defaultPeople: number;
}) {
  const copy = COPY[template === "work" ? (workMode === "event" ? "work_event" : "work_travel") : template];
  const base = `${NEW}?template=${template}${workMode ? `&mode=${workMode}` : ""}`;
  const questions = [copy.where, copy.when, copy.who, NAME];
  const heads = questions.map((question, index): ReactNode => {
    const step = index + 1;
    const back = step === 1 ? (template === "work" ? `${NEW}?template=work` : NEW) : step === 2 ? base : `${base}&step=${step - 1}`;
    return (
      <Fragment key={step}>
        <FlowBar tool={copy.tool} trip="A new plan" mark={copy.icon} backHref={back as Route} backLabel={step === 1 ? "Back to the choices" : "Back one step"} closeHref="/plans" closeLabel="Close without saving" />
        {step <= NEW_PLAN_STEPS.length ? (
          <Steps names={NEW_PLAN_STEPS} step={step} />
        ) : (
          // The three questions are answered: the line shows them ticked, and says so in words.
          <>
            <div aria-hidden="true">
              <Steps names={NEW_PLAN_STEPS} step={step} />
            </div>
            <p className="sr-only">All three questions are answered. Last: its name.</p>
          </>
        )}
        <FlowIntro title={question.title}>{question.lead}</FlowIntro>
      </Fragment>
    );
  }) as [ReactNode, ReactNode, ReactNode, ReactNode];

  return (
    <StandaloneScreen>
      <NewPlanFlow
        template={template}
        workMode={workMode}
        home={home}
        today={today}
        defaultPeople={defaultPeople}
        words={copy.words}
        heads={heads}
        whereNote={<Assure icon={Clock}>The local time comes with the place, so you never have to pick a time zone.</Assure>}
        nameNote={<Assure icon={Telescope}>Every plan starts as a few stars. Each thing you book lights one.</Assure>}
      />
    </StandaloneScreen>
  );
}
