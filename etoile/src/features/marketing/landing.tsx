import { ArrowRight, Clock, Send, Ticket } from "lucide-react";
import { Mark, Wordmark } from "@/components/brand/mark";
import { FigurePlate } from "@/components/sky";
import { Button } from "@/components/ui/button";
import { NoteRow, RowList } from "@/components/ui/rows";
import { ClosingLine } from "@/components/ui/section";
import { BRAND } from "@/lib/brand";
import type { ConstellationStar } from "@/lib/constellation";

// The page a signed-out visitor sees at "/": the wordmark, the idea in one line, what the app
// does in one sentence, a plate that shows the idea (a get-together as a figure, with the
// names of who is coming), the two ways in, and three plain lines about what she gets.
// One sentence, one filled button; the rest is quieter (DESIGN.md section 14, rule 1).
//
// A visitor (her mother, a guest who followed "Made with …" from a family's page) should be
// able to say in five seconds what this is for. So the metaphor is said once, on the plate,
// and shown rather than explained: nine names, seven of them lit and joined. Never a lone
// sparkle (DESIGN.md section 15: it reads as "AI").
//
// Keep the heading (the brand name), the tagline and the two links findable by role and name:
// e2e/auth.spec.ts looks for "Create an account" and "Sign in".

// A made-up family get-together: nine people, seven have said yes. The plan's own number
// decides the shape, as it does for every real plan.
const SAMPLE_SEED = 26;
const SAMPLE_GUESTS: readonly ConstellationStar[] = (
  [
    ["Lydia", "lit", 1],
    ["Nora", "lit", 2],
    ["Elsie", "lit", 2],
    ["June", "lit", 2],
    ["Ruth", "lit", 2],
    ["Dale", "lit", 3],
    ["Megan", "lit", 2],
    ["Tom", "hollow", 2],
    ["Ben", "hollow", 3],
  ] as const
).map(([name, state, mag]) => ({ id: name.toLowerCase(), name, state, mag }));

export function Landing() {
  return (
    <main className="mx-auto flex w-full max-w-[430px] flex-col pt-[env(safe-area-inset-top)] pr-[max(16px,env(safe-area-inset-right))] pb-[calc(40px+env(safe-area-inset-bottom))] pl-[max(16px,env(safe-area-inset-left))] rail:min-h-dvh rail:max-w-[1224px] rail:px-12 rail:pt-6 rail:pb-10">
      <header className="flex h-[52px] items-center">
        <h1>
          <span className="rail:hidden">
            <Wordmark />
          </span>
          <span className="hidden rail:inline-flex">
            <Wordmark size="l" />
          </span>
        </h1>
      </header>

      {/* A phone: the words, the plate, the two ways in, what you get. From 960: the words, the
          ways in and what you get on the left, the plate beside them. */}
      <div className="rail:my-auto rail:grid rail:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] rail:items-center rail:gap-x-12 rail:py-10 wide:gap-x-16">
        <section className="pt-0.5 rail:col-start-1 rail:row-start-1 rail:self-end rail:pt-0">
          <p className="moment text-32 leading-[1.15] text-balance rail:text-56 rail:leading-[1.08]">Every trip is a constellation.</p>
          <p className="mt-1.5 text-18 text-pretty text-ink-2 rail:mt-4 rail:max-w-[32rem] rail:text-24 rail:leading-[1.35]">
            Plan a family get-together, a trip or work travel: <strong className="text-ink">flights, a place to stay, who’s coming, and one page to share with everyone.</strong>
          </p>
        </section>

        {/* The idea, shown: a get-together as a figure. Seven have said yes; two have not yet. */}
        <FigurePlate
          roomy
          seed={SAMPLE_SEED}
          stars={SAMPLE_GUESTS}
          subject="A family get-together as a constellation"
          title="Every yes lights a star."
          className="mt-3.5 rail:col-start-2 rail:row-span-3 rail:row-start-1 rail:mt-0 rail:self-stretch"
        />

        <nav aria-label="Account" className="mt-5 flex flex-col gap-2.5 rail:col-start-1 rail:row-start-2 rail:mt-9 rail:flex-row rail:items-center rail:gap-3 rail:self-start">
          <Button href="/sign-up" kind="primary" size="main" roomy iconEnd={ArrowRight}>
            Create an account
          </Button>
          <Button href="/sign-in" kind="soft" size="main" roomy>
            Sign in
          </Button>
        </nav>

        {/* What she gets, in three plain lines. Nothing here is pressed. */}
        <RowList as="ul" aria-label={`What ${BRAND.name} does`} className="mt-7 rail:col-start-1 rail:row-start-3 rail:mt-10 rail:max-w-[32rem] rail:self-start">
          <li>
            <NoteRow still icon={Ticket}>
              <strong>Book through the sites you know.</strong> We fill in the search and keep what you booked.
            </NoteRow>
          </li>
          <li>
            <NoteRow still icon={Send}>
              <strong>One page for the family.</strong> Where, when and what to bring. They reply with one tap.
            </NoteRow>
          </li>
          <li>
            <NoteRow still icon={Clock}>
              <strong>The time and weather where everyone is.</strong> And a heads up before anything changes.
            </NoteRow>
          </li>
        </RowList>
      </div>

      <ClosingLine mark={<Mark size="s" />} className="rail:mt-6">
        {BRAND.tagline}
      </ClosingLine>
    </main>
  );
}
