import { ArrowRight } from "lucide-react";
import { Mark, Wordmark } from "@/components/brand/mark";
import { FirstRunPlate } from "@/components/sky";
import { Button } from "@/components/ui/button";
import { ClosingLine } from "@/components/ui/section";
import { BRAND } from "@/lib/brand";

// The page a signed-out visitor sees at "/": the wordmark, the idea in one sentence, a plate
// with the first constellation, and the two ways in. One sentence, one filled button; the rest
// is quieter (DESIGN.md section 14, rule 1).
//
// Keep the heading (the brand name), the tagline and the two links findable by role and name:
// e2e/auth.spec.ts looks for "Create an account" and "Sign in".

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

      {/* A phone: the words, the plate, the two ways in. From 960: the words and the ways in on
          the left, the plate beside them. */}
      <div className="rail:my-auto rail:grid rail:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] rail:gap-x-12 rail:py-10 wide:gap-x-16">
        <section className="pt-0.5 rail:col-start-1 rail:row-start-1 rail:self-end rail:pt-0">
          <p className="moment text-32 leading-[1.15] text-balance rail:text-56 rail:leading-[1.08]">Every trip is a constellation.</p>
          <p className="mt-1.5 text-18 text-pretty text-ink-2 rail:mt-4 rail:max-w-[30rem] rail:text-24 rail:leading-[1.35]">
            Every yes lights a star, <strong className="text-ink">and when the trip is over you keep it in your sky.</strong>
          </p>
        </section>

        {/* The first plate: the brand's own constellation on a plate's sky, just after sunset.
            The same picture a person sees on Home on their first day. */}
        <FirstRunPlate roomy className="mt-3.5 rail:col-start-2 rail:row-span-2 rail:row-start-1 rail:mt-0" />

        <nav aria-label="Account" className="mt-5 flex flex-col gap-2.5 rail:col-start-1 rail:row-start-2 rail:mt-9 rail:flex-row rail:items-center rail:gap-3 rail:self-start">
          <Button href="/sign-up" kind="primary" size="main" roomy iconEnd={ArrowRight}>
            Create an account
          </Button>
          <Button href="/sign-in" kind="soft" size="main" roomy>
            Sign in
          </Button>
        </nav>
      </div>

      <ClosingLine mark={<Mark size="s" />} className="rail:mt-6">
        {BRAND.tagline}
      </ClosingLine>
    </main>
  );
}
