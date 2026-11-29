"use client";

import { Check, Info, Search, Undo2 } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { Button, MoreButton } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CopyChip } from "@/components/ui/copy-chip";
import { LookList, LookRow, WhereRow } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { Sheet } from "@/components/ui/sheet";
import { Answer } from "@/components/ui/sheet-paper";
import { Status } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { answerHandoff, changeSearch, openSeller, type ChangeResult } from "./actions";
import { Fields } from "./fields";
import { iconFor } from "./icons";
import type { RowSpec, SellerVisit } from "./types";

// The step that matters (3-car.png, 3b-car-return.png): what the app will look for, each line
// with its reason and a Change pill; the sellers as big rows, the best first; what a link
// cannot carry, to copy; and the one question when she comes back from a seller.
//
// A seller's row is a real link: one tap opens it in a new tab, and the same tap puts the
// visit on record (openSeller), so the question is still waiting if she closes this tab and
// comes back tomorrow. It is asked once: every answer is saved before the sheet closes.

export type Seller = {
  provider: string;
  name: string;
  /** What it is good for. */
  blurb: string;
  url: string;
  /** What its link could not carry, each with the value to copy. */
  unfilled: { label: string; value: string }[];
  /** Something to know before going: an ordering window, a time set in the app. */
  note?: string;
};

export type SearchStepProps = {
  planId: string;
  kind: string;
  /** The thing being booked: "b-<bookingId>" or "p-<proposalKey>". */
  target: string;
  rows: RowSpec[];
  /**
   * Under the rows, drawn by the server (the flow's own parts cannot be drawn from here): what
   * the app could not work out, the sentence of reassurance, the book-by line.
   */
  underRows?: ReactNode;
  sellers: Seller[];
  /** False while the search lacks what a seller needs: the sellers wait. */
  ready: boolean;
  /** Under the sellers, drawn by the server: "The search opens already filled in. …" */
  underSellers?: ReactNode;
  /** The way out that loses no work, drawn by the server: "Already booked it? Paste your confirmation". */
  paste?: ReactNode;
  /** A visit she has not answered about yet (from the database: it survives the tab). */
  asking: SellerVisit | null;
  /** Where she last said she was still looking. */
  lookedAt: SellerVisit | null;
  /** The save step for this thing; the visit's id is added to it. */
  saveHref: string;
  /** The question on coming back, when "Did you book it?" does not fit the kind ("Did you order it?"). */
  asked?: { title: string; yes: string; yesSub: string };
};

const HOW_MANY_SELLERS = 3;

const never = () => () => {};
/** False on the server and until this page's scripts have taken the HTML over; true from then on. */
function useAlive(): boolean {
  return useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
}

function listOr(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

/**
 * What a Change sheet's button says: what pressing it does ("Use this pick-up"), never a bare
 * "Save". By kind and row, then by row; "Save this change" for a row this list does not know.
 */
const USE_WORDS: Record<string, string> = {
  "flight:from": "Use this airport",
  "flight:to": "Use this airport",
  "ride:from": "Use this pick-up",
  "ride:to": "Use this drop-off",
  "ride:pickup": "Use this time",
  "meal:for": "Use this number",
  pickup: "Use this pick-up",
  return: "Use this drop-off",
  car: "Use this size",
  dates: "Use these dates",
  travelers: "Use these people",
  riders: "Use these people",
  beds: "Use these people",
  cabin: "Use this cabin",
  where: "Use this place",
  nights: "Use these nights",
  kind: "Use this kind",
  deliverTo: "Use this address",
  when: "Use this time",
  note: "Use this note",
};
export const changeButtonWords = (kind: string, rowKey: string): string => USE_WORDS[`${kind}:${rowKey}`] ?? USE_WORDS[rowKey] ?? "Save this change";

/** One row's Change sheet: its fields, and its button. It closes itself once the change is saved, and a quiet word says so. */
function ChangeForm({ planId, kind, target, row, onDone }: { planId: string; kind: string; target: string; row: RowSpec; onDone: () => void }) {
  const [state, formAction, pending] = useActionState<ChangeResult | null, FormData>(changeSearch, null);
  const toast = useToast();
  const failed = state && !state.ok ? state : null;
  const done = state?.ok === true;
  const said = useRef(false);
  useEffect(() => {
    if (!done || said.current) return;
    said.current = true;
    // The sheet closes and the rows change quietly behind it: say that it was saved.
    toast("Saved. The search is up to date.", { mark: "tick" });
    onDone();
  }, [done, onDone, toast]);
  if (!row.change) return null;
  // What she typed comes back after a mistake; the form is drawn again with it.
  const values = failed?.values ? { ...row.change.values, ...failed.values } : row.change.values;
  return (
    <form action={formAction} className="flex flex-col gap-[22px]" key={failed ? JSON.stringify(failed.values ?? {}) : "first"}>
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="target" value={target} />
      <input type="hidden" name="row" value={row.key} />
      <Fields fields={row.change.fields} values={values} errors={failed?.fieldErrors} />
      {failed && !failed.fieldErrors ? (
        <p role="alert" className="text-15 text-ink">
          {failed.error}
        </p>
      ) : null}
      <Button kind="primary" size="main" type="submit" busy={pending} busyLabel="Saving…">
        {changeButtonWords(kind, row.key)}
      </Button>
    </form>
  );
}

export function SearchStep({ planId, kind, target, rows, underRows, sellers, ready, underSellers, paste, asking, lookedAt, saveHref, asked }: SearchStepProps) {
  const router = useRouter();
  // A seller's row is a plain link until this is alive, and a tap on a plain link would open the
  // seller with nothing to put the visit on record. For that instant the rows do not take taps.
  const alive = useAlive();
  const [changing, setChanging] = useState<RowSpec | null>(null);
  const [allSellers, setAllSellers] = useState(false);

  // The visit in question: the one just made in this tab, else the one on record.
  const [made, setMade] = useState<SellerVisit | null>(null);
  const [answered, setAnswered] = useState<string[]>([]);
  const [kept, setKept] = useState<SellerVisit | null>(null);
  const visit = [made, asking].find((candidate): candidate is SellerVisit => candidate !== null && !answered.includes(candidate.handoffId)) ?? null;
  // A visit waiting from before (she closed the tab, and is back): ask straight away.
  const [question, setQuestion] = useState(asking !== null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [answering, startAnswer] = useTransition();
  const [, startOpen] = useTransition();
  const away = useRef<"no" | "going" | "gone">("no");

  useEffect(() => {
    // She is "gone" once this tab loses the screen or the focus after a seller was opened, and
    // back when it has them again. Then the one question.
    const leave = () => {
      if (away.current === "going") away.current = "gone";
    };
    const back = () => {
      if (away.current !== "gone" || document.visibilityState !== "visible") return;
      away.current = "no";
      setQuestion(true);
    };
    const seen = () => (document.visibilityState === "hidden" ? leave() : back());
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("blur", leave);
    window.addEventListener("focus", back);
    window.addEventListener("pageshow", back);
    return () => {
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", back);
      window.removeEventListener("pageshow", back);
    };
  }, []);

  function goTo(seller: Seller) {
    // The link opens by itself (a real link, a new tab). This only puts the visit on record.
    away.current = "going";
    setTrouble(null);
    setMade({ handoffId: "", provider: seller.provider, name: seller.name, unfilled: seller.unfilled });
    startOpen(async () => {
      const result = await openSeller({ planId, kind, target, provider: seller.provider });
      if (result.ok) setMade(result.visit);
    });
  }

  function answer(outcome: "booked" | "still_looking" | "not_this_one") {
    if (!visit || answering) return;
    setTrouble(null);
    startAnswer(async () => {
      // A visit made a moment ago may not have its id back yet: wait for the record first.
      let handoffId = visit.handoffId;
      if (!handoffId) {
        const opened = await openSeller({ planId, kind, target, provider: visit.provider });
        if (!opened.ok) {
          setTrouble("We couldn’t save your answer just now. Try again.");
          return;
        }
        handoffId = opened.visit.handoffId;
      }
      const result = await answerHandoff({ planId, handoffId, outcome });
      if (!result.ok) {
        setTrouble("We couldn’t save your answer just now. Try again.");
        return;
      }
      setAnswered((ids) => [...ids, handoffId]);
      setMade(null);
      setQuestion(false);
      if (outcome === "booked") router.push(`${saveHref}&handoff=${encodeURIComponent(handoffId)}` as Route);
      else if (outcome === "still_looking") setKept({ ...visit, handoffId });
      else setKept(null);
    });
  }

  // What a link cannot carry, to copy: for the seller she went to (or is still looking on),
  // and before any visit for the first seller, which is the one most people tap.
  const first = sellers[0];
  const stillOn = kept ?? (visit ? null : lookedAt);
  const copyFor = visit ?? stillOn ?? (first && first.unfilled.length > 0 ? { handoffId: "", provider: first.provider, name: first.name, unfilled: first.unfilled } : null);
  const others = sellers.filter((seller) => seller.provider !== visit?.provider).map((seller) => seller.name);
  const shown = allSellers ? sellers : sellers.slice(0, HOW_MANY_SELLERS);

  return (
    <>
      <Section gap="tight" aria-labelledby="h-look">
        <SectionHead id="h-look" title="Here’s what we’ll look for" />
        <LookList>
          {rows.map((row) => (
            <LookRow
              key={row.key}
              icon={iconFor(row.icon) ?? Info}
              label={row.label}
              value={row.value}
              sub={row.sub}
              because={row.because}
              becauseIcon={iconFor(row.becauseIcon)}
              change={row.change ? { onClick: () => setChanging(row) } : row.href ? { href: row.href as Route } : undefined}
            />
          ))}
        </LookList>
        {underRows}
      </Section>

      {ready && sellers.length > 0 ? (
        <Section gap="tight" aria-labelledby="h-where">
          <SectionHead id="h-where" title="Where to look" />
          {stillOn ? (
            <Status kind="going" className="mb-2.5">
              Still looking. You last looked on {stillOn.name}.
            </Status>
          ) : null}
          <div className={alive ? "flex flex-col gap-2.5" : "pointer-events-none flex flex-col gap-2.5"}>
            {shown.map((seller) => (
              <div key={seller.provider}>
                <WhereRow href={seller.url} external name={seller.name} sub={seller.blurb} aria-label={`${seller.name}: ${seller.blurb} Opens in a new tab.`} onClick={() => goTo(seller)} />
                {seller.note ? <p className="mt-1.5 px-1 text-15 text-ink-2">{seller.note}</p> : null}
              </div>
            ))}
            {!allSellers && sellers.length > HOW_MANY_SELLERS ? <MoreButton onClick={() => setAllSellers(true)}>More places to look</MoreButton> : null}
          </div>
          {underSellers}
        </Section>
      ) : null}

      {ready && copyFor && copyFor.unfilled.length > 0 ? (
        <Section gap="tight" aria-labelledby="h-copy">
          <SectionHead id="h-copy" title="To type in yourself" live />
          <SectionSub>
            {copyFor.name} can’t take {copyFor.unfilled.length === 1 ? "this" : "these"} in a link. Copy {copyFor.unfilled.length === 1 ? "it" : "them"} here.
          </SectionSub>
          <Card>
            <ul className="flex flex-col items-start gap-2">
              {copyFor.unfilled.map((item) => (
                <li key={`${item.label}:${item.value}`} className="max-w-full">
                  <CopyChip label={item.label} value={item.value} />
                </li>
              ))}
            </ul>
          </Card>
        </Section>
      ) : null}

      {paste}

      <Sheet open={changing !== null} onClose={() => setChanging(null)} title={changing?.change?.title ?? "Change it"} sub={changing?.change?.sub}>
        {changing ? <ChangeForm key={changing.key} planId={planId} kind={kind} target={target} row={changing} onDone={() => setChanging(null)} /> : null}
      </Sheet>

      <Sheet open={question && visit !== null} onClose={() => setQuestion(false)} focus="first" kicker={visit ? `Welcome back from ${visit.name}` : undefined} title={asked?.title ?? "Did you book it?"} sub="Tell us how it went and we’ll take it from here.">
        <Answer likely icon={Check} title={asked?.yes ?? "Yes, I booked it"} sub={asked?.yesSub ?? "Next: paste the confirmation"} aria-disabled={answering || undefined} onClick={() => answer("booked")} />
        <Answer icon={Search} title="Still looking" sub="We’ll keep your search ready" aria-disabled={answering || undefined} onClick={() => answer("still_looking")} />
        <Answer icon={Undo2} title="Not this one" sub={others.length > 0 ? `Try ${listOr(others.slice(0, 2))} instead` : "Back to your search"} aria-disabled={answering || undefined} onClick={() => answer("not_this_one")} />
        {trouble ? (
          <p role="alert" className="text-15 text-ink">
            {trouble}
          </p>
        ) : null}
      </Sheet>
    </>
  );
}
