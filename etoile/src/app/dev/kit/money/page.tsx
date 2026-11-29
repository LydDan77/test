import { BedDouble, Package, Receipt, Utensils } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Avatar, tintAt } from "@/components/ui/avatar";
import { CostRow } from "@/components/ui/money-parts";
import { RowList } from "@/components/ui/rows";
import { Status } from "@/components/ui/status";
import { Tag } from "@/components/ui/tag";
import { Group, Specimen } from "../parts";

export const metadata: Metadata = { title: "The kit: money" };

// /dev/kit/money: the one part Money added to the system (src/components/ui/money-parts.tsx),
// in every state. It is a row of a card with the amount at the end of its first line. Not
// served in production.

const HERE = "/dev/kit/money" as Route;

export default function KitMoneyPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-8 pb-24 rail:px-10">
      <p className="flex items-center gap-3 text-15 font-semibold text-ink-2">
        <Link href="/dev/kit" className="underline decoration-star-ink decoration-2 underline-offset-4">
          The kit
        </Link>
        <Tag>Not in production</Tag>
      </p>
      <h1 className="moment mt-3 text-40">Money</h1>
      <p className="mt-2 max-w-[44rem] text-18 text-ink-2">One part: a cost in a list. What it was, who paid and how it is shared, and the amount down the right edge. Money is a running total, not a yes: nothing here is ever a star.</p>

      <Group id="cost-row" title="A cost" note="CostRow: an icon circle for the kind of cost, a bold line with the amount at its end in tabular numerals, then one or two quiet lines. With an address the whole row is one link to where the cost is changed, and ends with a chevron.">
        <Specimen label="Costs in a list, newest first">
          <RowList as="ul">
            <CostRow href={HERE} icon={Utensils} title="Dockside Pizza Co." amount="$141.40" sub="You paid · split by household" note="Thu Nov 26 · Pizza night" />
            <CostRow href={HERE} icon={Package} title="UPS" amount="$48.60" sub="You paid · not shared" note="Wed Nov 25" />
            <CostRow href={HERE} icon={BedDouble} title="Vrbo" amount="$3,840" sub="You paid · split by household" note="Thu Oct 1 · Lakeside house, 8 nights" />
          </RowList>
        </Specimen>

        <Specimen label="Not paid yet, and a claim at work" note="A planned amount is set lighter and says so in words with the dashed circle. A claim says where it stands: not started, under way, done.">
          <RowList as="ul">
            <CostRow
              href={HERE}
              icon={Utensils}
              title="Heron & Oak Catering"
              amount="$362"
              quiet
              sub="You’ll pay · split by household"
              note="Thu Dec 24"
              foot={
                <Status kind="wait" size="s">
                  Not paid yet
                </Status>
              }
            />
            <CostRow
              href={HERE}
              icon={Utensils}
              title="Team dinner"
              amount="$840"
              sub="You paid"
              note="Tue Jan 12"
              foot={
                <Status kind="wait" size="s">
                  To claim back
                </Status>
              }
            />
            <CostRow
              href={HERE}
              icon={Receipt}
              title="Cab from the airport"
              amount="$42"
              sub="Priya paid"
              note="Mon Jan 11"
              foot={
                <Status kind="going" size="s">
                  Submitted
                </Status>
              }
            />
            <CostRow
              href={HERE}
              icon={Receipt}
              title="Parking"
              amount="$18"
              sub="Priya paid"
              note="Mon Jan 11"
              foot={
                <Status kind="done" size="s">
                  Paid back
                </Status>
              }
            />
          </RowList>
        </Specimen>

        <Specimen label="A very long name, and a very large amount" note="Names are shown as typed and never cut: the name wraps in its own column and the amount keeps the right edge.">
          <RowList as="ul">
            <CostRow href={HERE} icon={Utensils} title="The Fairweather-Montgomery-Vandersloot family reunion dinner at Grandmother’s" amount="$12,480.75" sub="Bartholomew paid · split between the Fairweather-Montgomery household and the Vandersloot household" note="Wed Sep 30" />
            <CostRow href={HERE} icon={Receipt} title="Ryokan" amount="¥1,284,000" sub="You paid · split evenly" note="Fri Apr 3" />
          </RowList>
        </Specimen>

        <Specimen label="About a person, with no address" note="At work: what each person paid, led by their initial, with where their claim stands. Not a link, so no chevron.">
          <RowList as="ul">
            <CostRow
              lead={<Avatar name="Lydia Hartley" tint={tintAt(0)} />}
              title="You"
              amount="$840"
              sub="1 cost"
              foot={
                <Status kind="wait" size="s">
                  $840 to claim back
                </Status>
              }
            />
            <CostRow
              lead={<Avatar name="Priya Shah" tint={tintAt(1)} />}
              title="Priya"
              amount="$95"
              sub="3 costs"
              foot={
                <Status kind="going" size="s">
                  $42 submitted
                </Status>
              }
            />
          </RowList>
        </Specimen>
      </Group>
    </main>
  );
}
