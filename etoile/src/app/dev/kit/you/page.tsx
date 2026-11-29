import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Switch } from "@/components/ui/choice-inputs";
import { RowList } from "@/components/ui/rows";
import { Tag } from "@/components/ui/tag";
import { OrderList, OrderRow, SavedNote } from "@/components/ui/you-parts";
import { Group, Specimen } from "../parts";

export const metadata: Metadata = { title: "The kit: You and the world clock" };

// /dev/kit/you: the two parts You and the world-clock screen added to the system
// (src/components/ui/you-parts.tsx), in every state. Not served in production.

export default function KitYouPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-8 pb-24 rail:px-10">
      <p className="flex items-center gap-3 text-15 font-semibold text-ink-2">
        <Link href="/dev/kit" className="underline decoration-star-ink decoration-2 underline-offset-4">
          The kit
        </Link>
        <Tag>Not in production</Tag>
      </p>
      <h1 className="moment mt-3 text-40">You and the world clock</h1>
      <p className="mt-2 max-w-[44rem] text-18 text-ink-2">Two parts. A change that says it was saved, in words beside the thing that changed. And a list put in order with buttons: up, down and Remove, never a drag.</p>

      <Group id="saved" title="Saved, in words" note="SavedNote: a tick and one plain sentence under the control that was changed. It is a live region that stays on the screen; with nothing to say it takes no room. Never a toast: a toast is for a star coming on.">
        <Specimen label="After a change">
          <RowList>
            <Switch label="Weather on your clocks" sub="The sky and a few words, like “Light snow, 27°”" defaultChecked />
          </RowList>
          <SavedNote>Saved. Your clocks show the weather.</SavedNote>
        </Specimen>
        <Specimen label="Nothing to say yet" note="The same part before anything changed: no words, no room taken.">
          <RowList>
            <Switch label="Weather on your clocks" sub="The sky and a few words, like “Light snow, 27°”" defaultChecked />
          </RowList>
          <SavedNote />
        </Specimen>
        <Specimen label="A long sentence" note="It wraps under itself, clear of the tick.">
          <SavedNote>Saved. Home is Llanfairpwllgwyngyll now, your home clock moved with it, and flight searches will start from Anglesey airport (VLY).</SavedNote>
        </Specimen>
      </Group>

      <Group id="order" title="A list put in order" note="OrderList and OrderRow: each row is a name and one quiet line, then three real buttons, 44px each. A row that cannot go further that way keeps its button, which says so and ignores the press, so the keyboard’s focus never jumps. Home has no buttons: it always comes first.">
        <Specimen label="The clocks, being put in order">
          <OrderList aria-label="Your places, in order">
            <OrderRow name="Minneapolis" sub="Home. Always first." fixed />
            <OrderRow name="Orlando" sub="All 9 of you, Dec 19" canUp={false} remove={{}} />
            <OrderRow name="London" sub="Megan" remove={{}} />
            <OrderRow name="Tokyo" sub="Ben" canDown={false} remove={{}} />
          </OrderList>
          <SavedNote>Tokyo moved down. Saved.</SavedNote>
        </Specimen>
        <Specimen label="One place besides home" note="Nothing to put in order: both arrows say so. Remove still works.">
          <OrderList aria-label="Your places, in order">
            <OrderRow name="Minneapolis" sub="Home. Always first." fixed />
            <OrderRow name="London" sub="+6 hrs from home" canUp={false} canDown={false} remove={{}} />
          </OrderList>
        </Specimen>
        <Specimen label="Very long names" note="A name is never cut. When it is long the buttons take the next line.">
          <OrderList aria-label="Your places, in order">
            <OrderRow name="Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch" sub="Aunt Carol and Uncle Bartholomew, until the end of June" remove={{}} />
            <OrderRow name="Santiago de Compostela" sub="Megan, until June" remove={{}} />
            <OrderRow name="Ho Chi Minh City" canDown={false} remove={{}} />
          </OrderList>
        </Specimen>
        <Specimen label="A row that cannot be removed" note="Without `remove` there is no Remove button.">
          <OrderList aria-label="Steps">
            <OrderRow name="First" canUp={false} />
            <OrderRow name="Second" canDown={false} />
          </OrderList>
        </Specimen>
      </Group>
    </main>
  );
}
