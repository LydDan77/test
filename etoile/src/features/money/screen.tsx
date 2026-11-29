import { Download, Hash, Plus, Wallet } from "lucide-react";
import { FinePrint, MoreFold } from "@/components/ui/asides";
import { Avatar, tintAt } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { CostRow } from "@/components/ui/money-parts";
import { BringRow, LookList, LookRow, RowList } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { Status } from "@/components/ui/status";
import { AddBookingCost, MarkClaims, SettleCards, UndoPaid } from "./controls";
import { bookingIcon, categoryIcon } from "./icons";
import type { MoneyScreen as Screen } from "./load";
import type { CostModel, SettleModel } from "./model";
import { MoneyFlow } from "./parts";

// Money: what it cost, who paid, who owes whom. One sentence that says where things stand and
// one button ("Add a cost"); then the costs as rows, newest first, each with what it was, who
// paid and how it is shared; then "Settling up": the fewest payments, each a sentence with
// "Mark as paid" and a message to send. At work, what can be claimed back and by whom instead.
// Never a chart.

/** How many costs show before the rest are folded away. */
const FIRST = 6;

function Cost({ cost }: { cost: CostModel }) {
  const foot =
    cost.planned || cost.claim || cost.flag ? (
      <>
        {cost.planned ? (
          <Status kind="wait" size="s">
            Not paid yet
          </Status>
        ) : null}
        {cost.claim ? (
          <Status kind={cost.claim.done ? "done" : cost.claim.label === "Submitted" ? "going" : "wait"} size="s">
            {cost.claim.label}
          </Status>
        ) : null}
        {cost.flag ? (
          <Status kind="wait" size="s">
            {cost.flag}
          </Status>
        ) : null}
      </>
    ) : undefined;
  return (
    <CostRow
      href={cost.href}
      icon={categoryIcon(cost.category)}
      title={cost.what}
      amount={cost.amount}
      sub={cost.shared ? `${cost.paid} · ${cost.shared}` : cost.paid}
      note={cost.note ? `${cost.day} · ${cost.note}` : cost.day}
      foot={foot}
      quiet={cost.planned}
      // Everything the row shows, in the order it is read, and what pressing it does.
      aria-label={[`${cost.what}, ${cost.amount}.`, `${cost.shared ? `${cost.paid}, ${cost.shared}` : cost.paid}.`, `${cost.day}.`, cost.planned ? "Not paid yet." : null, cost.claim ? `${cost.claim.label}.` : null, cost.flag ? `${cost.flag}.` : null, "Change it"].filter(Boolean).join(" ")}
    />
  );
}

function Settle({ settle, planId, title, unit }: { settle: SettleModel; planId: string; title: string; /** "household", or null on a plan that shares by person. */ unit: string | null }) {
  return (
    <Section aria-labelledby="h-settle">
      <SectionHead id="h-settle" title="Settling up" note={settle.left > 0 ? `${settle.left} to go` : undefined} />
      {/* Said aloud when a payment is marked: what is left. */}
      <p role="status" className="sr-only">
        {settle.settled ? "All settled." : settle.left === 1 ? "1 payment left to settle up." : `${settle.left} payments left to settle up.`}
      </p>
      {settle.settled ? null : (
        <SectionSub>
          {settle.left === 1 ? "1 payment makes everyone even." : `${settle.left} payments make everyone even.`}
          {/* Money never decides quietly who owes what: it says how it worked it out, and where to change it. */}
          {unit ? ` Costs are shared by ${unit} unless you say otherwise: open one to change it.` : " Open a cost to change who shares it."}
        </SectionSub>
      )}
      {/* A payment she marks stays in place for this visit, ticked, with Undo; with none left it ends "All settled." */}
      <SettleCards planId={planId} title={title} groups={settle.groups} />
      {settle.paid.length > 0 ? (
        <MoreFold className="mt-2.5" more={settle.paid.length === 1 ? "See the payment marked as paid" : `See the ${settle.paid.length} payments marked as paid`} fewer="Hide what’s been paid">
          <RowList as="ul" className="mt-2.5" aria-label="Marked as paid">
            {settle.paid.map((paid) => (
              <BringRow
                key={paid.id}
                title={paid.sentence}
                status={
                  <Status kind="done" size="s">
                    Marked as paid {paid.day}
                  </Status>
                }
                action={<UndoPaid planId={planId} settlementId={paid.id} what={paid.sentence} />}
              />
            ))}
          </RowList>
        </MoreFold>
      ) : null}
    </Section>
  );
}

export function MoneyScreen({ screen }: { screen: Screen }) {
  const { view, model } = screen;
  const { routes, work } = model;
  const planId = view.plan.id;
  const first = model.costs.slice(0, model.costs.length <= FIRST + 1 ? model.costs.length : FIRST);
  const rest = model.costs.slice(first.length);
  const currencies = new Set(model.costs.map((cost) => cost.currency));
  // The code finance files it under: typed once, it goes on every expense and into the file.
  const projectCode = work ? (
    <LookRow icon={Hash} label="Project code" value={work.projectCode ?? "Not added yet"} sub={work.projectCode ? "On every expense, and in the file" : "It goes on every expense, and in the file"} change={{ href: routes.projectCode }} />
  ) : null;
  const settle = model.settle ? <Settle settle={model.settle} planId={planId} title={view.plan.title} unit={view.template.money.split === "by_party" ? view.words.party : null} /> : null;

  return (
    <MoneyFlow
      screen={screen}
      // A list she reads and comes back to: on a computer it keeps the rail and the 720 column (finding D13).
      layout="list"
      back="trip"
      title={model.sentence.title}
      lead={model.sentence.lead ?? undefined}
      action={
        <Button kind="primary" size="main" href={routes.add()} icon={Plus}>
          Add a cost
        </Button>
      }
    >
      {model.offers.length > 0 ? (
        <Section aria-labelledby="h-offers">
          <SectionHead id="h-offers" title="Booked, not in Money yet" />
          <ul className="flex flex-col gap-2.5">
            {model.offers.map((offer) => (
              <ItemCard
                key={offer.bookingId}
                as="li"
                icon={bookingIcon(offer.kind)}
                title={`${offer.title} · ${offer.amount}`}
                // How it will be shared is said before anything is saved, with the way to share it differently.
                sub={`${offer.sub}. ${offer.sharing}`}
                action={
                  <div className="flex max-w-full flex-wrap gap-2">
                    <AddBookingCost planId={planId} bookingId={offer.bookingId} what={`${offer.title}, ${offer.amount}`} />
                    <Button href={offer.changeHref} aria-label={`Share it another way: ${offer.title}, ${offer.amount}`}>
                      Share it another way
                    </Button>
                  </div>
                }
              />
            ))}
          </ul>
        </Section>
      ) : null}

      {/* Once the trip is over, settling up is what is left to do: it comes first. */}
      {model.wrapUp ? settle : null}

      {model.costs.length > 0 ? (
        <Section aria-labelledby="h-costs">
          <SectionHead id="h-costs" title="Costs" note={`${model.costs.length} ${model.costs.length === 1 ? "cost" : "costs"}`} />
          <RowList as="ul" aria-labelledby="h-costs">
            {first.map((cost) => (
              <Cost key={cost.id} cost={cost} />
            ))}
          </RowList>
          {rest.length > 0 ? (
            <MoreFold className="mt-2.5" more={`See all ${model.costs.length} costs`} fewer="Show fewer">
              <RowList as="ul" className="mt-2.5" aria-label="Earlier costs">
                {rest.map((cost) => (
                  <Cost key={cost.id} cost={cost} />
                ))}
              </RowList>
            </MoreFold>
          ) : null}
          {currencies.size > 1 ? <FinePrint>Each amount is in its own currency. Different currencies are never added together.</FinePrint> : null}
        </Section>
      ) : null}

      {model.wrapUp ? null : settle}

      {/* Before anything is spent the code still has its place here: it is one of the first things a work plan asks for. */}
      {work && model.costs.length === 0 ? (
        <Section aria-label="Project code">
          <LookList>{projectCode}</LookList>
        </Section>
      ) : null}

      {work && model.costs.length > 0 ? (
        <Section aria-labelledby="h-claims">
          <SectionHead id="h-claims" title="Claiming it back" />
          <SectionSub>
            {work.claimLine}
            {work.company ? ` ${work.company}` : null}
          </SectionSub>
          {work.rows.length > 0 ? (
            <RowList as="ul" aria-label="What each person paid">
              {work.rows.map((row, index) => (
                <CostRow
                  key={row.personId}
                  lead={<Avatar name={row.fullName} tint={tintAt(index)} />}
                  title={row.name}
                  amount={row.amount}
                  sub={row.sub}
                  foot={
                    <Status kind={row.line === "All paid back" ? "done" : row.line.endsWith("submitted") ? "going" : row.line === "Nothing to claim" ? "none" : "wait"} size="s">
                      {row.line}
                    </Status>
                  }
                />
              ))}
            </RowList>
          ) : null}
          <LookList className={work.rows.length > 0 ? "mt-2.5" : undefined}>
            {projectCode}
          </LookList>
          {work.toClaim.length > 0 ? (
            <MarkClaims planId={planId} to="submitted">
              I’ve submitted these
            </MarkClaims>
          ) : null}
          {work.submitted.length > 0 ? (
            <MarkClaims planId={planId} to="reimbursed">
              What I submitted was paid back
            </MarkClaims>
          ) : null}
        </Section>
      ) : null}

      {model.budget || (model.budgetOffered && model.costs.length > 0) ? (
        <Section aria-labelledby="h-budget">
          <SectionHead id="h-budget" title="Budget" />
          <LookList>
            <LookRow icon={Wallet} label="Budget" value={model.budget ? model.budget.line : "No budget set"} sub={model.budget?.note ?? undefined} change={{ href: routes.budget }} />
          </LookList>
        </Section>
      ) : null}

      {model.costs.length > 0 ? (
        <Section aria-labelledby="h-file">
          <SectionHead id="h-file" title={work ? "A file for whoever needs it" : "As a file"} />
          {/* `download`: the file is saved and no empty tab is left behind. */}
          <Button href={routes.file} external download block icon={Download}>
            {work ? "Download the expenses" : "Download the costs"}
          </Button>
          <FinePrint>
            {work
              ? `One row per expense: the date, what it was, its category, the amount, how it was paid, whether it can be claimed back, the project code${work.projectCode ? "" : " (once you add one)"} and who paid. It opens in Excel, Numbers or Google Sheets.`
              : "One row per cost: the day, what it was, the amount, who paid and who shares it. It opens in Excel, Numbers or Google Sheets."}
          </FinePrint>
        </Section>
      ) : null}
    </MoneyFlow>
  );
}
