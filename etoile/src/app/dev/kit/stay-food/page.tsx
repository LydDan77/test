import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { NightRow } from "@/components/ui/night-row";
import { RowList } from "@/components/ui/rows";
import { Status } from "@/components/ui/status";
import { Tag } from "@/components/ui/tag";
import { Group, Specimen } from "../parts";

export const metadata: Metadata = { title: "The kit: Stay and Food" };

// /dev/kit/stay-food: the one part Stay and Food added to the system (src/components/ui/night-row.tsx),
// in every state it has to read well in. Everything else on their screens is the kit as it
// stands, on the shared booking flow. Not served in production.

const HERE = "/dev/kit/stay-food" as Route;
const DAYS = ["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"];
const NAMES = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

export default function KitStayFoodPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-8 pb-24 rail:px-10">
      <p className="flex items-center gap-3 text-15 font-semibold text-ink-2">
        <Link href="/dev/kit" className="underline decoration-star-ink decoration-2 underline-offset-4">
          The kit
        </Link>
        <Tag>Not in production</Tag>
      </p>
      <h1 className="moment mt-3 text-40">Stay and Food</h1>
      <p className="mt-2 max-w-[44rem] text-18 text-ink-2">One part these two tools needed: a night of the plan that can be opened. Everything else on their screens is the kit as it stands.</p>

      <Group
        id="night-row"
        title="NightRow"
        note="A day of the plan as one link (Food’s “Which night”): the same date block as a day row, what the night is called, where it stands as a word plus a shape, and a chevron. It sits in a RowList, a hairline between nights."
      >
        <Specimen label="The three states" note="Nothing planned (a dashed circle), an order planned and waiting (a half circle), dinner sorted (a tick). Never colour alone.">
          <RowList as="ul" aria-label="The nights of a trip">
            <NightRow weekday="Sat" date="Dec 19" title="Arrival night" href={HERE} status={<Status kind="wait">Nothing planned yet</Status>} />
            <NightRow weekday="Sun" date="Dec 20" title="Sunday night" href={HERE} status={<Status kind="going">Groceries (planned)</Status>} />
            <NightRow weekday="Mon" date="Dec 21" title="Monday night" href={HERE} status={<Status kind="done">Table at Luigi’s Trattoria</Status>} />
          </RowList>
        </Specimen>

        <Specimen label="Long words" note="A night with several things, and a restaurant with a very long name: the words wrap, the date block and the chevron keep their place.">
          <RowList as="ul" aria-label="A night with a lot on it">
            <NightRow
              weekday="Wed"
              date="Sep 30"
              title="Arrival night"
              href={HERE}
              status={<Status kind="going">Dinner from The Old Lighthouse Keeper’s Seafood Kitchen and Oyster Bar · Groceries (planned) · Aunt Carol is bringing her famous lemon meringue pie</Status>}
            />
            <NightRow weekday="Thu" date="Oct 1" title="Thursday night" href={HERE} status={<Status kind="done">We’re cooking</Status>} />
          </RowList>
        </Specimen>

        <Specimen label="One night" note="A day trip that turned into a night: the list is a single row.">
          <RowList as="ul" aria-label="One night">
            <NightRow weekday="Fri" date="Jan 15" title="Arrival night" href={HERE} status={<Status kind="wait">Nothing planned yet</Status>} />
          </RowList>
        </Specimen>

        <Specimen label="As a button" note="Without an href it is a button, for a list that chooses rather than opens.">
          <RowList as="ul" aria-label="Nights to choose from">
            <NightRow weekday="Sat" date="Dec 19" title="Arrival night" status={<Status kind="wait">Nothing planned yet</Status>} />
          </RowList>
        </Specimen>

        <Specimen label="Thirty nights" wide note="A month away: every night has its row, and nothing is cut.">
          <RowList as="ul" aria-label="Thirty nights">
            {Array.from({ length: 30 }, (_, index) => (
              <NightRow
                key={index}
                weekday={DAYS[index % 7]}
                date={`Jun ${index + 1}`}
                title={index === 0 ? "Arrival night" : `${NAMES[index % 7]} night`}
                href={HERE}
                status={index % 5 === 0 ? <Status kind="done">We’re cooking</Status> : index % 7 === 3 ? <Status kind="going">Dinner delivery (planned)</Status> : <Status kind="wait">Nothing planned yet</Status>}
              />
            ))}
          </RowList>
        </Specimen>
      </Group>
    </main>
  );
}
