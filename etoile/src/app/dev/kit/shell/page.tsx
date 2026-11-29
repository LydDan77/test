import { ArrowRight, Car } from "lucide-react";
import type { Metadata, Route } from "next";
import { Page } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { ScreenTitle, Section } from "@/components/ui/section";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "The kit: the shell" };

// A screen with tabs, inside the real shell. Its one filled button opens a guided step, where
// the tabs step aside (on a computer it stands on a card, with no rail); the soft one opens a
// list tool, which stands alone on a phone and keeps the rail on a computer. Coming back, the
// tabs return.

export default function KitShellPage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <Page>
      <ScreenTitle title="A screen with tabs">The shell around a page. <strong>Open the flow and the tabs step aside.</strong></ScreenTitle>
      <Section>
        <ItemCard
          next
          icon={Car}
          kicker="Car"
          title="Find the minivan."
          sub="Book by Dec 5. Holiday rentals sell out."
          action={
            <Button kind="primary" href={"/dev/kit/shell/flow" as Route} iconEnd={ArrowRight}>
              Find a minivan
            </Button>
          }
        />
      </Section>
      <Section>
        {/* a list tool: it stands alone on a phone, and keeps the rail from 960 wide */}
        <Button href={"/dev/kit/shell/list" as Route} iconEnd={ArrowRight}>
          Open the schedule
        </Button>
      </Section>
    </Page>
  );
}
