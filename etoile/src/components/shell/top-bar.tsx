import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Wordmark } from "@/components/brand/mark";
import { initialOf } from "@/components/ui/avatar";
import { cx } from "@/components/ui/cx";
import { getUser } from "@/lib/auth";
import { BRAND } from "@/lib/brand";

// The top bar (DESIGN.md section 7): 52 tall, the mark and the wordmark on the left, the
// person's 44px initial on the right. From 960 wide the rail carries the wordmark and the top
// bar keeps only the initial.

/** The wordmark as a link to Home. */
export function BrandLink({ size = "m", className }: { size?: "m" | "l"; className?: string }) {
  return (
    <Link href="/" aria-label={`${BRAND.name}, home`} className={cx("inline-flex", className)}>
      <Wordmark size={size} />
    </Link>
  );
}

/** A person's 44px initial, as a link to You. */
export function MeLink({ name }: { name: string }) {
  const first = name.trim().split(/\s+/)[0] || name;
  return (
    <Link href="/you" aria-label={`You, ${first}`} className="inline-grid size-11 flex-none place-items-center rounded-full bg-tint-gold text-17 font-bold text-on-tint">
      {initialOf(name)}
    </Link>
  );
}

/** The signed-in person's initial. Reads the session: keep it inside <Suspense>. */
async function Me() {
  const user = await getUser();
  return user ? <MeLink name={user.name} /> : <span className="size-11" />;
}

/** The bar itself, with whatever stands on its right. <TopBar> fills it in from the session. */
export function TopBarFrame({ me, className }: { me: ReactNode; className?: string }) {
  return (
    <header className={cx("flex h-[52px] items-center justify-between rail:justify-end", className)}>
      <BrandLink className="rail:hidden" />
      {me}
    </header>
  );
}

export function TopBar({ className }: { className?: string }) {
  return (
    <TopBarFrame
      className={className}
      me={
        // The session is request data; the bar itself is part of the static shell.
        <Suspense fallback={<span aria-hidden="true" className="size-11 rounded-full bg-surface-2" />}>
          <Me />
        </Suspense>
      }
    />
  );
}
