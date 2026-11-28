import { ArrowLeft, MapPinOff } from "lucide-react";
import { Page } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { EmptyState } from "@/components/ui/states";

// A trip that is not there: deleted, put together from a mistyped address, or somebody else's.
// The three look the same on purpose, so an address never says whether a plan exists.

export default function TripNotFound() {
  return (
    <Page>
      <Section>
        <EmptyState
          headingLevel="h1"
          icon={MapPinOff}
          title="We can’t find that trip."
          action={
            <Button kind="primary" size="main" href="/plans" icon={ArrowLeft}>
              Back to Trips
            </Button>
          }
          second={
            <Button size="main" href="/plans/new">
              Plan something new
            </Button>
          }
        >
          It may have been deleted, or the link may belong to someone else’s account. Your own trips are all in Trips.
        </EmptyState>
      </Section>
    </Page>
  );
}
