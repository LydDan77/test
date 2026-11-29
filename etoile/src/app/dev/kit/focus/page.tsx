import { Car, MapPin } from "lucide-react";
import type { Metadata, Route } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { FieldStack, TextInput } from "@/components/ui/field";
import { FlowScaffold } from "@/components/ui/flow";
import { LookList, LookRow } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { GoneButtonDemo, MistakeDemo, WorkingButtonDemo } from "../demos";

export const metadata: Metadata = { title: "The kit: where the keyboard goes" };

// /dev/kit/focus: where the keyboard is put, and what is read out, when the screen changes
// under a person (src/components/shell/page-focus.tsx, src/components/ui/flow-heading.tsx).
// e2e/kit.spec.ts presses its way through this page.
//
//   /dev/kit/focus            step 1: the pinned button leads to step 2 at the same address
//   /dev/kit/focus?step=2     step 2: the question has changed in place, and takes the keyboard
//
// Not served in production.

const HERE = "/dev/kit/focus" as Route;
const KIT = "/dev/kit" as Route;
const BAR = { tool: "Rental car", trip: "Hartley Family Christmas", mark: "next", backHref: KIT, closeHref: KIT, steps: ["Your trip", "Search", "Save it"] } as const;

export default function KitFocusPage({ searchParams }: PageProps<"/dev/kit/focus">) {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <Suspense fallback={null}>
      <Screen searchParams={searchParams} />
    </Suspense>
  );
}

async function Screen({ searchParams }: Pick<PageProps<"/dev/kit/focus">, "searchParams">) {
  const { step } = await searchParams;
  const second = step === "2";
  return (
    <FlowScaffold
      {...BAR}
      step={second ? 3 : 2}
      title={second ? "Check what we found." : "Paste your confirmation."}
      lead={second ? "We filled in what the confirmation says. Fix anything that looks off, then save." : "The email from the rental company. We’ll pull out the dates and the pickup spot."}
      action={
        // the same button in the same place on both steps, as a flow's pinned button is
        <Button kind="primary" size="main" href={(second ? HERE : `${HERE}?step=2`) as Route}>
          {second ? "Save the booking" : "Fill in the rest"}
        </Button>
      }
    >
      {second ? (
        <FieldStack className="mt-[22px]">
          <TextInput label="Confirmation number" name="focus-code" defaultValue="K7QX2M" />
          <TextInput label="Pick up" name="focus-pickup" defaultValue="Orlando airport (MCO)" />
        </FieldStack>
      ) : (
        <Section gap="tight" aria-labelledby="h-know">
          <SectionHead id="h-know" title="What we already know" />
          <LookList>
            <LookRow icon={MapPin} label="Pick up" value="Orlando airport (MCO)" sub="Sat Dec 19, 4:30 PM" change={{ href: HERE }} />
            <LookRow icon={Car} label="Car" value="A minivan, 7 seats" change={{ href: HERE }} />
          </LookList>
        </Section>
      )}

      <Section gap="tight" aria-labelledby="h-gone">
        <SectionHead id="h-gone" title="The pressed button is gone" />
        <GoneButtonDemo />
      </Section>
      <Section gap="tight" aria-labelledby="h-working">
        <SectionHead id="h-working" title="The pressed button was switched off while it worked" />
        <WorkingButtonDemo />
      </Section>
      <Section gap="tight" aria-labelledby="h-mistake">
        <SectionHead id="h-mistake" title="A mistake, after a button was pressed" />
        <MistakeDemo />
      </Section>
    </FlowScaffold>
  );
}
