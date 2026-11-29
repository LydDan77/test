import { Car, MapPin } from "lucide-react";
import type { Metadata, Route } from "next";
import { Button } from "@/components/ui/button";
import { FlowScaffold } from "@/components/ui/flow";
import { LookList, LookRow } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "The kit: a flow inside the shell" };

// A guided flow inside the real shell: it stands alone, so the tabs are gone while it shows.

const BACK = "/dev/kit/shell" as Route;

export default function KitShellFlowPage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <FlowScaffold
      tool="Rental car"
      trip="Hartley Family Christmas"
      mark="next"
      backHref={BACK}
      closeHref={BACK}
      steps={["Your trip", "Search", "Save it"]}
      step={1}
      title="When do you need the car?"
      lead="We filled this in from your flights."
      action={
        <Button kind="primary" size="main" href={BACK}>
          That’s right
        </Button>
      }
    >
      <Section gap="tight" aria-labelledby="h-look">
        <SectionHead id="h-look" title="Here’s what we’ll look for" />
        <LookList>
          <LookRow icon={MapPin} label="Pick up" value="Orlando airport (MCO)" sub="Sat Dec 19, 4:30 PM" change={{ href: BACK }} />
          <LookRow icon={Car} label="Car" value="A minivan, 7 seats" change={{ href: BACK }} />
        </LookList>
      </Section>
    </FlowScaffold>
  );
}
