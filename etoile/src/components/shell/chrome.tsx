"use client";

import { Bell, House, Luggage, Plus, UserRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useSyncExternalStore, type ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { standsAlone, tabFor, TABS, type TabKey } from "./routes";

// The app's navigation (DESIGN.md sections 7 and 10): five tabs along the bottom of a phone,
// and from 960px wide the same five as a rail on the left, with the wordmark above them and
// "Plan something new" as a filled button below. It is one <nav>, restyled by width.
//
// It is a client component for two reasons: the current tab comes from the address
// (usePathname), and a screen that stands alone (a guided flow, Your sky) asks the tabs to step
// aside by rendering <Standalone />.

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const never = () => () => {};
/** False on the server and while the server's HTML is being taken over; true from then on. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
}

// How many screens on the page are asking for something of the whole document, kept as an
// attribute on <html> so that one CSS rule can answer (globals.css). It is deliberately not
// React state: the tabs sit behind their own <Suspense>, and state raised before they had
// hydrated made them hydrate against HTML that did not match (the bar then stayed, over a
// flow's main button). An attribute on <html> has no such moment.
const asking: Record<string, number> = {};
function ask(name: string): () => void {
  const root = document.documentElement;
  asking[name] = (asking[name] ?? 0) + 1;
  root.setAttribute(name, String(asking[name]));
  return () => {
    asking[name] = Math.max(0, (asking[name] ?? 1) - 1);
    if (asking[name] === 0) root.removeAttribute(name);
    else root.setAttribute(name, String(asking[name]));
  };
}

/**
 * Rendered by a screen that stands alone (a guided flow, Your sky): while it is on screen, the
 * tabs are gone. With `night` the whole page behind it is night as well (Your sky: the design
 * paints the page, not only its column). With `list` the tabs are gone on a phone only: from
 * 960 wide the rail stays (a list tool: Schedule, Who's coming, Money).
 *
 * Two mechanisms, one for each moment. Before the page's scripts have run, the marker in the
 * server's HTML answers through `html:has(…)` rules in globals.css, so nothing flashes. Once
 * this component is live it counts itself on <html> instead (`data-bare`, or `data-aside` for
 * a list; `data-night`) and drops the marker: Next keeps the page you came from mounted but
 * hidden, and a marker left in that hidden page would go on hiding the tabs of the page you
 * are on. (Effects of a hidden page are cleaned up, so it stops counting.)
 */
export function Standalone({ night = false, list = false }: { night?: boolean; list?: boolean }) {
  const hydrated = useHydrated();
  useIsomorphicLayoutEffect(() => {
    const bare = ask(list ? "data-aside" : "data-bare");
    const dark = night ? ask("data-night") : null;
    return () => {
      bare();
      dark?.();
    };
  }, [night, list]);
  return hydrated ? null : <span data-screen={list ? "aside" : "bare"} data-screen-night={night ? "" : undefined} hidden />;
}

const ICONS: Record<Exclude<TabKey, "new">, LucideIcon> = { home: House, trips: Luggage, "heads-up": Bell, you: UserRound };

// What every tab shares. A label grows with the person's text up to 17px and stays on one line:
// "Heads up" still fits a fifth of a phone.
const TAB =
  "relative flex min-h-14 min-w-0 flex-col items-center justify-end gap-1 text-[clamp(13px,0.8125rem,17px)] leading-[1.4] whitespace-nowrap " +
  "rail:flex-row rail:px-4 rail:text-17 rail:whitespace-normal";
/** On the rail: a row 52 tall with its icon before its name. */
const TAB_ROW = "rail:min-h-[52px] rail:justify-start rail:gap-3.5 rail:rounded-chip";

function TabLink({ tabKey, current, badge }: { tabKey: Exclude<TabKey, "new">; current: boolean; badge?: ReactNode }) {
  const tab = TABS.find((t) => t.key === tabKey)!;
  const Icon = ICONS[tabKey];
  return (
    <Link
      href={tab.href}
      aria-current={current ? "page" : undefined}
      className={cx(TAB, TAB_ROW, current ? "font-bold text-ink rail:bg-surface-2" : "font-semibold text-ink-3 rail:text-ink-2")}
    >
      <Icon className="size-6 flex-none" strokeWidth={current ? 2.4 : 2} aria-hidden="true" />
      <span>{tab.label}</span>
      {badge}
    </Link>
  );
}

/**
 * New. It stands in two places, so it is written twice and each width shows one: on a phone
 * the raised ink circle in the middle of the five tabs; on the rail the one filled button,
 * last. (Reordering one link with CSS made the keyboard jump to the foot of the rail and back.)
 */
function NewLink({ where, current }: { where: "tabs" | "rail"; current: boolean }) {
  const tab = TABS.find((t) => t.key === "new")!;
  if (where === "rail") {
    return (
      <Link
        href={tab.href}
        aria-current={current ? "page" : undefined}
        className="mt-5 hidden min-h-14 items-center justify-center gap-2 rounded-pill bg-primary px-4 py-2 text-center text-17 leading-[1.25] font-bold text-on-primary rail:flex"
      >
        <Plus className="size-[22px] flex-none" strokeWidth={2.4} aria-hidden="true" />
        <span>{tab.longLabel}</span>
      </Link>
    );
  }
  return (
    <Link href={tab.href} aria-label={tab.longLabel} aria-current={current ? "page" : undefined} className={cx(TAB, "font-bold text-ink rail:hidden")}>
      <span className="-mt-[22px] grid size-14 place-items-center rounded-full bg-primary text-on-primary shadow-[0_0_0_5px_var(--bg),0_10px_22px_rgba(14,23,48,0.28)]">
        <Plus className="size-[26px]" strokeWidth={2.4} aria-hidden="true" />
      </span>
      <span>{tab.label}</span>
    </Link>
  );
}

/**
 * The first thing the keyboard reaches on a screen with tabs: it steps over them to the page.
 * It shows only while it has the focus. (Next keeps the page you came from in the document,
 * hidden, so the link looks for the page that is showing rather than trusting an id alone.)
 */
export function SkipToPage() {
  return (
    <a
      href="#page"
      data-shell-skip=""
      onClick={(event) => {
        const page = Array.from(document.querySelectorAll<HTMLElement>("main")).find((main) => main.offsetParent !== null || main.getClientRects().length > 0);
        if (!page) return;
        event.preventDefault();
        if (!page.hasAttribute("tabindex")) page.setAttribute("tabindex", "-1");
        page.focus();
        page.scrollIntoView({ block: "start" });
      }}
      className="fixed top-2 left-2 z-70 -translate-y-[200%] rounded-pill bg-primary px-5 py-3 text-17 font-bold text-on-primary shadow-float focus:translate-y-0"
    >
      Skip to the page
    </a>
  );
}

/**
 * The count on Heads up: how many things need you (DESIGN.md section 1: the same set that
 * Home's sentence and the "Needs you" group count). There is no badge at zero.
 */
export function NeedsYouBadge({ count }: { count: number }) {
  if (!Number.isFinite(count) || count <= 0) return null;
  return (
    <span
      aria-label={`${count} ${count === 1 ? "needs" : "need"} you`}
      className="absolute top-1 left-1/2 ml-1 grid h-[1.54em] min-w-[1.54em] place-items-center rounded-pill bg-primary px-[0.38em] text-[clamp(13px,0.8125rem,17px)] leading-none font-extrabold text-on-primary shadow-[0_0_0_2px_var(--surface)] rail:static rail:ml-auto rail:text-13 rail:shadow-none"
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

function Nav({ current, hidden, brand, badge }: { current: TabKey | null; hidden: boolean; brand: ReactNode; badge: ReactNode }) {
  return (
    <nav
      aria-label="Main"
      data-shell-nav=""
      // Only what the address itself says (a tool under a trip): the server and the browser
      // agree on that. It hides the tab bar on a phone at once; on a computer the screen
      // itself says whether the rail stays (a list tool) or goes (a guided step), through
      // <html>: see <Standalone> and globals.css.
      data-under-trip={hidden ? "" : undefined}
      className={cx(
        // A phone: fixed along the bottom, opaque, a hairline on top, above the home indicator.
        "fixed inset-x-0 bottom-0 z-20 grid min-h-[84px] grid-cols-5 items-end border-t border-line bg-bar px-1.5 pb-[calc(14px+env(safe-area-inset-bottom))]",
        // From 960: a rail down the left.
        "rail:top-0 rail:right-auto rail:flex rail:w-[264px] rail:flex-col rail:items-stretch rail:gap-1 rail:overflow-y-auto rail:border-t-0 rail:border-r rail:bg-surface rail:px-5 rail:py-6 rail:pl-[calc(20px+env(safe-area-inset-left))]",
      )}
    >
      <div className="hidden rail:mb-5 rail:ml-3 rail:block">{brand}</div>
      <TabLink tabKey="home" current={current === "home"} />
      <TabLink tabKey="trips" current={current === "trips"} />
      <NewLink where="tabs" current={current === "new"} />
      <TabLink tabKey="heads-up" current={current === "heads-up"} badge={badge} />
      <TabLink tabKey="you" current={current === "you"} />
      <NewLink where="rail" current={current === "new"} />
    </nav>
  );
}

/**
 * The tabs, knowing where they are. Reads the address, so on a page whose address is not known
 * until the request (/plans/[planId]) it waits for it: render it inside <Suspense> with
 * <ShellNavFallback> as the fallback.
 */
export function ShellNav({ brand, badge }: { brand: ReactNode; badge: ReactNode }) {
  const pathname = usePathname();
  return <Nav current={tabFor(pathname)} hidden={standsAlone(pathname)} brand={brand} badge={badge} />;
}

/** The same bar before the address is known: all five tabs, none of them current. */
export function ShellNavFallback({ brand }: { brand: ReactNode }) {
  return <Nav current={null} hidden={false} brand={brand} badge={null} />;
}

/**
 * The bar standing still, with a tab of your choosing current and a count on Heads up. For the
 * gallery at /dev/kit only: the app uses <AppShell>.
 */
export function ShellNavPreview({ current, count, brand }: { current: TabKey | null; count: number; brand: ReactNode }) {
  return <Nav current={current} hidden={false} brand={brand} badge={<NeedsYouBadge count={count} />} />;
}
