"use client";

import { ArrowRight, CalendarDays, UserRound } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { MoreFold, Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Checkbox, RadioCards, Segmented, Switch } from "@/components/ui/choice-inputs";
import { DateInput, FieldFrame, FieldStack, MoneyInput, Select, TextInput } from "@/components/ui/field";
import { LookList, LookRow, RowList } from "@/components/ui/rows";
import { Section, SectionHead } from "@/components/ui/section";
import { formatMoney, parseMoneyInput } from "@/lib/domain/money";
import { formatDate, isLocalDate } from "@/lib/time";
import { addCost, updateCost, type CostResult } from "./actions";
import type { CostFormContext, SplitMode } from "./model";

// "What did it cost, and who's sharing it?": the one form of Money, for adding a cost and for
// changing one. The amount and what it was for are typed; everything else is already answered
// (she paid, today, shared the way this kind of plan shares) and can be changed.
//
// Adding is two steps, "Add a cost" then "Split it", in ONE form: the first step's fields stay
// in the page (hidden) while the second shows, so going back finds everything as it was typed.
// The step is in the address (`?step=2`), so the phone's own back button goes back one
// question. The head of each step (its bar, its step line, its question) is drawn on the
// server and handed in as `heads`. Changing a cost shows both halves at once.
//
// A mistake puts nothing back to how it was: the sentence appears under its field and what was
// typed stays typed.

const STATUS = [
  { value: "paid", label: "To claim" },
  { value: "submitted", label: "Submitted" },
  { value: "reimbursed", label: "Paid back" },
] as const;

/** The fields of the first half; a mistake in any other is shown on the second. */
const FIRST_FIELDS = ["amount", "what", "paidBy", "date", "currency", "category", "note"];

const dayWords = (date: string) => formatDate(date, { weekday: true }).replace(",", "");

export function CostForm({ context, heads }: { context: CostFormContext; /** Adding: the head of each of the two steps. */ heads?: readonly [ReactNode, ReactNode] }) {
  const router = useRouter();
  const params = useSearchParams();
  const formRef = useRef<HTMLFormElement>(null);
  const payerRef = useRef<HTMLDivElement>(null);
  const dateRef = useRef<HTMLDivElement>(null);
  const start = context.values;
  const adding = context.expenseId === undefined;
  const work = context.mode === "expense_report";

  const [amount, setAmount] = useState(start.amount);
  const [currency, setCurrency] = useState(start.currency);
  const [what, setWhat] = useState(start.what);
  const [note, setNote] = useState(start.note);
  const [category, setCategory] = useState(start.category);
  const [paidBy, setPaidBy] = useState(start.paidBy);
  const [date, setDate] = useState(start.date);
  const [split, setSplit] = useState<SplitMode>(start.split);
  const [sharers, setSharers] = useState<string[]>(start.sharers);
  const [exact, setExact] = useState<Record<string, string>>(start.exact);
  const [notPaid, setNotPaid] = useState(start.notPaid);
  const [claim, setClaim] = useState(start.claim);
  const [status, setStatus] = useState<string>(start.status);
  const [attendees, setAttendees] = useState<string[]>(start.attendees);
  // An answer that was filled in for her turns into its field when she presses Change.
  const [changingPayer, setChangingPayer] = useState(start.paidBy === "");
  const [changingDate, setChangingDate] = useState(false);
  const [mistakes, setMistakes] = useState<Record<string, string | undefined>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [made, setMade] = useState(false);

  /** A mistake stops being said as soon as its field is changed. */
  function forget(...fields: string[]) {
    setGeneral(null);
    setMistakes((now) => (fields.some((field) => now[field]) ? Object.fromEntries(Object.entries(now).filter(([field]) => !fields.includes(field))) : now));
  }

  // Adding: the second step shows only once the first is answered (after a reload nothing is).
  const asked = params.get("step") === "2" ? 2 : 1;
  const step: 0 | 1 | 2 = !adding ? 0 : asked === 2 && amount.trim() !== "" && what.trim() !== "" ? 2 : 1;
  const showFirst = step !== 2;
  const showSecond = step !== 1;

  const [, formAction, pending] = useActionState<CostResult | null, FormData>(async (prev, formData) => {
    const result = await (adding ? addCost : updateCost)(prev, formData);
    if (result.ok) {
      // The button stays busy until Money is showing, with the cost in it.
      setMade(true);
      router.push(context.hrefs.list);
      return result;
    }
    const found: Record<string, string | undefined> = {};
    for (const [field, messages] of Object.entries(result.fieldErrors ?? {})) found[field] = messages?.[0];
    setMistakes(found);
    setGeneral(Object.keys(found).length === 0 ? result.error : null);
    if (found.paidBy) setChangingPayer(true);
    if (found.date) setChangingDate(true);
    // Show a mistake the server found on the step where it was made.
    if (adding && Object.keys(found).some((field) => FIRST_FIELDS.includes(field))) window.history.replaceState(null, "", context.hrefs.step1);
    return result;
  }, null);

  // When a new step shows, the keyboard starts in its first field.
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    const field = formRef.current?.querySelector<HTMLElement>(`[data-step="${step}"] :is(input:not([type="hidden"]), select)`);
    field?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [step]);

  // Change turns an answer into its field: the keyboard goes with it.
  const opened = useRef({ payer: changingPayer, date: changingDate });
  useEffect(() => {
    if (changingPayer && !opened.current.payer) payerRef.current?.querySelector<HTMLElement>("input, select")?.focus();
    if (changingDate && !opened.current.date) dateRef.current?.querySelector<HTMLElement>("input")?.focus();
    opened.current = { payer: changingPayer, date: changingDate };
  }, [changingPayer, changingDate]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    // Sent by hand rather than left to the form: React puts a form back to how it first was
    // after its action runs, and a refusal must leave every tick and choice as she made it.
    event.preventDefault();
    if (pending || made) return;
    if (step !== 1) {
      const sent = new FormData(event.currentTarget);
      startTransition(() => formAction(sent));
      return;
    }
    const found: Record<string, string | undefined> = {};
    const typed = parseMoneyInput(amount, currency);
    if (!amount.trim()) found.amount = "Enter what it cost, like 42.50";
    else if (!typed) found.amount = "Enter the amount as one number, like 42.50";
    else if (typed.amount <= 0) found.amount = "Enter what it cost, as an amount above zero";
    if (!what.trim()) found.what = "Say what it was for";
    if (!isLocalDate(date)) {
      found.date = "Choose the day again";
      setChangingDate(true);
    }
    setMistakes(found);
    setGeneral(null);
    if (Object.keys(found).length === 0) window.history.pushState(null, "", context.hrefs.step2);
  }

  const total = parseMoneyInput(amount, currency)?.amount ?? null;
  const said = (minor: number) => formatMoney({ amount: minor, currency });
  const payer = context.payers.find((one) => one.id === paidBy);
  const byCompany = paidBy === "company";
  const usual = context.units.filter((unit) => unit.expected);
  const everyone = usual.length > 0 ? usual : context.units;
  const ticked = context.units.filter((unit) => sharers.includes(unit.id));

  // What the choice comes to, said under it once there is an amount to share.
  let comesTo: string | null = null;
  if (total !== null && total > 0) {
    const among = split === "all" ? everyone.length : split === "some" ? ticked.length : split === "each" ? context.headCount : 0;
    if (among > 1) comesTo = `That’s ${total % among === 0 ? "" : "about "}${said(Math.floor(total / among))} for each ${split === "each" ? "person" : context.unitWord.one}.`;
    if (split === "exact") {
      const sum = context.units.reduce((so, unit) => so + (parseMoneyInput(exact[unit.id] ?? "", currency)?.amount ?? 0), 0);
      comesTo = sum === total ? "That adds up." : sum < total ? `${said(total - sum)} is still left to share.` : `That’s ${said(sum - total)} more than the cost.`;
    }
  }

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((other) => other !== id) : [...list, id]);
  const moreOpen = Boolean(start.note || mistakes.currency || mistakes.category || mistakes.note || start.notPaid || start.currency !== context.planCurrency);

  const payerRow = <LookRow icon={UserRound} label="Who paid" value={payer?.name ?? "Nobody yet"} change={{ onClick: () => setChangingPayer(true) }} />;
  const dateRow = (
    <LookRow icon={CalendarDays} label="When" value={date === context.values.date && adding ? `Today, ${dayWords(date)}` : isLocalDate(date) ? dayWords(date) : "No day yet"} change={{ onClick: () => setChangingDate(true) }} />
  );

  const first = (
    <FieldStack>
      <MoneyInput
        label="How much?"
        name="amount"
        currency={currency}
        value={amount}
        onChange={(event) => (setAmount(event.target.value), forget("amount", "exact"))}
        placeholder="42.50"
        error={mistakes.amount}
      />
      <TextInput
        label="What was it for?"
        name="what"
        value={what}
        onChange={(event) => (setWhat(event.target.value), forget("what"))}
        placeholder={work ? "Team dinner" : "Groceries for the week"}
        autoComplete="off"
        maxLength={120}
        error={mistakes.what}
      />

      {/* What we filled in, each with Change. Pressing Change turns that answer into its field, in place. */}
      {!changingPayer && !changingDate ? (
        <LookList>
          {payerRow}
          {dateRow}
        </LookList>
      ) : null}
      <input type="hidden" name="paidBy" value={paidBy} readOnly />
      {changingPayer ? (
        <div ref={payerRef}>
          {context.payers.length <= 6 ? (
            <RadioCards
              label="Who paid?"
              name="paidByChoice"
              options={context.payers.map((one) => ({ value: one.id, title: one.name }))}
              value={paidBy}
              onChange={(value) => (setPaidBy(value), forget("paidBy"))}
              error={mistakes.paidBy}
            />
          ) : (
            <Select
              label="Who paid?"
              name="paidByChoice"
              options={context.payers.map((one) => ({ value: one.id, label: one.name }))}
              placeholder={paidBy === "" ? "Choose who paid" : undefined}
              value={paidBy}
              onChange={(event) => (setPaidBy(event.target.value), forget("paidBy"))}
              error={mistakes.paidBy}
            />
          )}
        </div>
      ) : changingDate ? (
        <LookList>{payerRow}</LookList>
      ) : null}
      {changingDate ? (
        <div ref={dateRef}>
          <DateInput label="When?" name="date" value={date} onChange={(event) => (setDate(event.target.value), forget("date"))} error={mistakes.date} />
        </div>
      ) : (
        <>
          <input type="hidden" name="date" value={date} readOnly />
          {changingPayer ? <LookList>{dateRow}</LookList> : null}
        </>
      )}

      <MoreFold more="More about it" fewer="Hide these" open={moreOpen}>
        <FieldStack className="mt-[22px]">
          <TextInput
            label="A line about it"
            optional
            name="note"
            value={note}
            onChange={(event) => (setNote(event.target.value), forget("note"))}
            placeholder="Two nights, three rooms"
            autoComplete="off"
            maxLength={300}
            error={mistakes.note}
          />
          <Select
            label="What kind of cost"
            name="category"
            options={context.categories}
            placeholder={adding ? "We’ll work it out from its name" : undefined}
            value={category}
            onChange={(event) => (setCategory(event.target.value), forget("category"))}
            error={mistakes.category}
          />
          <Select
            label="Currency"
            name="currency"
            options={context.currencies}
            value={currency}
            onChange={(event) => (setCurrency(event.target.value), forget("currency", "amount", "exact"))}
            hint="Each cost keeps its own currency. Nothing is converted."
            error={mistakes.currency}
          />
          <RowList>
            <Switch name="notPaid" label="It isn’t paid yet" sub="Booked or expected. It counts toward the budget, not toward who owes whom." checked={notPaid} onChange={(event) => setNotPaid(event.target.checked)} />
          </RowList>
        </FieldStack>
      </MoreFold>
    </FieldStack>
  );

  const second = (
    <FieldStack>
      <RadioCards
        label={work ? "Who covers it?" : "How is it shared?"}
        name="split"
        options={context.splitChoices}
        value={split}
        onChange={(value) => (setSplit(value as SplitMode), forget("split", "sharers", "exact", "paidBy"))}
        hint={comesTo && split !== "exact" ? comesTo : undefined}
        error={mistakes.split}
      />

      {/* Kept in the form while another answer is chosen, so ticks and amounts are still there on the way back. */}
      <div hidden={split !== "some"}>
        <FieldFrame as="legend" label={`Tick every ${context.unitWord.one} that shares it`} error={mistakes.sharers}>
          {() => (
            <RowList>
              {context.units.map((unit) => (
                <Checkbox key={unit.id} name="sharers" value={unit.id} label={unit.name} sub={unit.who ?? undefined} checked={sharers.includes(unit.id)} onChange={() => (setSharers((list) => toggle(list, unit.id)), forget("sharers"))} />
              ))}
            </RowList>
          )}
        </FieldFrame>
      </div>

      <div hidden={split !== "exact"}>
        <FieldFrame as="legend" label={`What each ${context.unitWord.one} owes`} hint={comesTo && split === "exact" ? `${comesTo} Leave out anyone who owes nothing.` : "Leave out anyone who owes nothing."} error={mistakes.exact}>
          {() => (
            <div className="flex flex-col gap-3.5">
              {context.units.map((unit) => (
                <MoneyInput
                  key={unit.id}
                  label={unit.name}
                  hint={unit.who ?? undefined}
                  name={`exact:${unit.id}`}
                  currency={currency}
                  value={exact[unit.id] ?? ""}
                  onChange={(event) => (setExact((now) => ({ ...now, [unit.id]: event.target.value })), forget("exact"))}
                />
              ))}
            </div>
          )}
        </FieldFrame>
        {/* Said aloud as the amounts are typed: what is left to share. */}
        <span role="status" className="sr-only">
          {split === "exact" && comesTo ? comesTo : ""}
        </span>
      </div>

      {work && !byCompany ? (
        <RowList>
          <Switch name="claim" label="It can be claimed back" sub="It goes on the list to submit." checked={claim} onChange={(event) => setClaim(event.target.checked)} />
        </RowList>
      ) : null}
      {work && !adding && claim && !byCompany && !notPaid ? <Segmented label="Where the claim stands" name="status" options={STATUS} value={status} onChange={setStatus} /> : <input type="hidden" name="status" value={status} readOnly />}
      {work && context.people.length > 1 ? (
        <MoreFold more="Say who was there" fewer="Hide the list" open={attendees.length > 0}>
          <FieldFrame as="legend" label="Who was there" optional hint="For a meal, finance usually asks." className="mt-[22px]">
            {() => (
              <RowList>
                {context.people.map((person) => (
                  <Checkbox key={person.id} name="attendees" value={person.id} label={person.name} checked={attendees.includes(person.id)} onChange={() => setAttendees((list) => toggle(list, person.id))} />
                ))}
              </RowList>
            )}
          </FieldFrame>
        </MoreFold>
      ) : null}
    </FieldStack>
  );

  const wrongAbove = Object.values(mistakes).some(Boolean);
  return (
    <>
      {heads && step !== 0 ? heads[step - 1] : null}
      <form ref={formRef} action={formAction} onSubmit={onSubmit} noValidate className={adding ? "mt-6 flex flex-col" : "flex flex-col"}>
        <input type="hidden" name="planId" value={context.planId} readOnly />
        {adding ? null : <input type="hidden" name="expenseId" value={context.expenseId} readOnly />}
        {/* The price of something booked: the cost is tied to its booking when it is saved. */}
        {context.bookingId ? <input type="hidden" name="bookingId" value={context.bookingId} readOnly /> : null}

        {adding ? (
          <>
            <div data-step="1" hidden={!showFirst}>
              {first}
            </div>
            <div data-step="2" hidden={!showSecond}>
              {second}
            </div>
          </>
        ) : (
          <>
            <Section gap="tight" aria-labelledby="h-change">
              <SectionHead id="h-change" title="Change it" />
              {first}
            </Section>
            {/* The question over the choices ("How is it shared?") is this half's own heading. */}
            <Section aria-label={work ? "Who covers it" : "How it is shared"}>{second}</Section>
          </>
        )}

        {general ? <Problem className="mt-4">{general}</Problem> : null}
        <Button type="submit" kind="primary" size="main" busy={pending || made} busyLabel={step === 1 ? "One moment…" : "Saving…"} iconEnd={step === 1 ? ArrowRight : undefined} className="mt-6">
          {step === 1 ? "Next: split it" : adding ? "Add this cost" : "Save the changes"}
        </Button>
        {wrongAbove && step !== 1 ? <Problem>One thing above needs a look before this can be saved.</Problem> : null}
      </form>
    </>
  );
}
