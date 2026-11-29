import Link from "next/link";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/brand/mark";
import { BRAND } from "@/lib/brand";
import { cx } from "./cx";

// A screen that stands outside the app's shell: a wrong address, something went wrong.
// The wordmark (a link home) and, under it, whatever the screen has to say, in the same 430px
// column as a guided step; from 960 wide it stands on the same card in the middle of the window.
//
// It reads nothing from the session and imports nothing from the shell, so an error boundary
// (which must be a client component) can render it. A screen inside the app uses <Page> or
// <StandaloneScreen> instead.
//
//   <PlainScreen>
//     <EmptyState headingLevel="h1" icon={Compass} title="We can’t find that page." action={…}>…</EmptyState>
//   </PlainScreen>

export function PlainScreen({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <main
      className={cx(
        "mx-auto w-full max-w-[430px] pt-[env(safe-area-inset-top)] pr-[max(16px,env(safe-area-inset-right))] pb-[calc(40px+env(safe-area-inset-bottom))] pl-[max(16px,env(safe-area-inset-left))]",
        "rail:my-10 rail:max-w-[494px] rail:rounded-sheet rail:px-8 rail:pt-4 rail:pb-8 rail:shadow-float",
        className,
      )}
    >
      <header className="flex h-[52px] items-center">
        <Link href="/" aria-label={`${BRAND.name}, home`} className="inline-flex">
          <Wordmark />
        </Link>
      </header>
      <div className="mt-8">{children}</div>
    </main>
  );
}
