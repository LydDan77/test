import { Gift, Pizza, Utensils, Waves } from "lucide-react";
import type { Metadata, Route } from "next";
import { Button } from "@/components/ui/button";
import { FlowScaffold } from "@/components/ui/flow";
import { DayRow, RowList } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { toolMeta } from "@/components/ui/tools";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "The kit: a list tool inside the shell" };

// A list tool inside the real shell (<FlowScaffold layout="list">): a screen she reads and
// comes back to (Schedule, Who's coming, Money, a booking's own screen). On a phone it stands
// alone like any tool; from 960 wide it keeps the rail and lays out in the 720 column.

const BACK = "/dev/kit/shell" as Route;

export default function KitShellListPage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <FlowScaffold
      layout="list"
      tool="Schedule"
      trip="Hartley Family Christmas"
      mark={toolMeta("schedule").icon}
      backHref={BACK}
      closeHref={BACK}
      title="Nine days, hour by hour."
      lead="Everything with a time and a place. Tap a day to add to it."
      action={
        <Button kind="primary" size="main" href={BACK}>
          Add to the schedule
        </Button>
      }
    >
      <Section gap="tight" aria-labelledby="h-days">
        <SectionHead id="h-days" title="The first days" note="4 of 9" />
        <RowList>
          <DayRow weekday="Sat" date="Dec 19" title="Everyone arrives" sub="Pizza night" icon={Pizza} />
          <DayRow weekday="Thu" date="Dec 24" title="Christmas Eve dinner" sub="6:00 PM" icon={Utensils} />
          <DayRow weekday="Fri" date="Dec 25" title="Christmas morning" sub="Brunch at 10:00 AM" icon={Gift} />
          <DayRow weekday="Sat" date="Dec 26" title="Beach day" icon={Waves} />
        </RowList>
      </Section>
    </FlowScaffold>
  );
}
