import { ArrowRight, Car } from "lucide-react";
import type { Metadata, Route } from "next";
import { Page } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { ScreenTitle, Section } from "@/components/ui/section";

export const metadata: Metadata = { title: "The kit: the shell" };

// A screen with tabs, inside the real shell. Its one button opens a guided flow, where the tabs
// step aside; coming back, they return.

export default function KitShellPage() {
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
    </Page>
  );
}
