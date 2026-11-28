import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/brand/mark";
import { Lead } from "@/components/ui/section";
import { Skeleton } from "@/components/ui/states";
import { BRAND } from "@/lib/brand";

// The frame of the two account pages: the wordmark, the page's title in the moment face, one
// sentence, the form, and one quiet line that leads to the other page. A screen that stands
// alone: 430 wide and centred at every width, paper, no tabs.

export function AuthScreen({
  title,
  lead,
  other,
  children,
}: {
  title: string;
  lead: ReactNode;
  /** The way to the other page: a question and the link that answers it. */
  other: { question: string; label: string; href: Route };
  children: ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-[430px] pt-[env(safe-area-inset-top)] pr-[max(16px,env(safe-area-inset-right))] pb-[calc(40px+env(safe-area-inset-bottom))] pl-[max(16px,env(safe-area-inset-left))] rail:pt-10">
      <header className="flex h-[52px] items-center">
        <Link href="/" aria-label={`${BRAND.name}, home`} className="inline-flex">
          <Wordmark />
        </Link>
      </header>
      <div className="mt-5">
        <h1 className="moment text-32 leading-[1.15]">{title}</h1>
        <Lead className="mt-1.5">{lead}</Lead>
      </div>
      <div className="mt-6">{children}</div>
      <p className="mt-6 text-center text-17 text-ink-2">
        {other.question}{" "}
        <Link
          href={other.href}
          className="inline-flex min-h-11 items-center font-bold text-ink underline decoration-star-ink decoration-2 underline-offset-4"
        >
          {other.label}
        </Link>
      </p>
    </main>
  );
}

/** The form's place while the session is being read: each field at its real size, no spinner. */
export function AuthFormSkeleton({ fields }: { fields: 2 | 3 }) {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-[22px]">
      <span className="sr-only">Loading…</span>
      {Array.from({ length: fields }, (_, index) => (
        <div key={index} aria-hidden="true">
          <Skeleton className="mb-2 h-4 w-20" />
          <Skeleton className="h-14 w-full rounded-chip" />
        </div>
      ))}
      <Skeleton className="mt-0.5 h-14 w-full rounded-pill" />
    </div>
  );
}
