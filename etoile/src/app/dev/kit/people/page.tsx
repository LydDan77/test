import { Cake, Copy, MapPin, NotebookPen, Phone, Share, Utensils } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button, ChangeButton } from "@/components/ui/button";
import { FactRow, GroupCard, GroupLabel, MessageBlock, PersonRow, TimeGap } from "@/components/ui/people-parts";
import { LookList, RowList, StopRow } from "@/components/ui/rows";
import { Status } from "@/components/ui/status";
import { Tag } from "@/components/ui/tag";
import { Time } from "@/components/ui/time";
import { Group, Specimen } from "../parts";

export const metadata: Metadata = { title: "The kit: who’s coming" };

// /dev/kit/people: the parts Who's coming added to the system (src/components/ui/people-parts.tsx),
// in every state. Each is built from parts that are drawn: the guest list's initials, a row of
// a card, the card that holds rows, the quiet fill of a reason. Not served in production.

const HERE = "/dev/kit/people" as Route;
const LANDS = "2026-12-19T23:50:00Z";
const ET = "America/New_York";

export default function KitPeoplePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-8 pb-24 rail:px-10">
      <p className="flex items-center gap-3 text-15 font-semibold text-ink-2">
        <Link href="/dev/kit" className="underline decoration-star-ink decoration-2 underline-offset-4">
          The kit
        </Link>
        <Tag>Not in production</Tag>
      </p>
      <h1 className="moment mt-3 text-40">Who’s coming</h1>
      <p className="mt-2 max-w-[44rem] text-18 text-ink-2">Five parts the people screens needed: a household as a card, a person as a row, a fact with its own way to change it, a quiet label over a list, and the words to send.</p>

      <Group id="group-card" title="A household, and a person" note="GroupCard and PersonRow. The head opens the household; each row opens its person. Where someone stands is always a word plus a shape, and no reply yet is also a dashed outline around the initial.">
        <Specimen label="A household with replies">
          <GroupCard name="The Seattle Hartleys" sub="From Seattle · 2 of 2 coming" href={HERE}>
            <PersonRow name="Ruth Hartley" tint="dawn" status={<Status kind="done">Coming</Status>} href={HERE} />
            <PersonRow name="Walt Hartley" tint="day" status={<Status kind="done">Coming</Status>} href={HERE} />
          </GroupCard>
        </Specimen>
        <Specimen label="Every reply, a child, and you">
          <GroupCard name="The Minneapolis Hartleys" sub="From Minneapolis · 2 coming, 1 maybe, 1 not coming, 1 no reply" href={HERE}>
            <PersonRow name="Lydia Hartley" you tint="gold" status={<Status kind="done">Coming</Status>} href={HERE} />
            <PersonRow name="June Hartley" tint="dawn" status={<Status kind="done">Coming</Status>} sub="Child" href={HERE} />
            <PersonRow name="Rob Hartley" tint="day" status={<Status kind="going">Maybe</Status>} href={HERE} />
            <PersonRow name="Theo Hartley" tint="dusk" status={<Status kind="none">Can’t make it</Status>} href={HERE} />
            <PersonRow name="Wes Hartley" waiting status={<Status kind="wait">No reply yet</Status>} href={HERE} />
          </GroupCard>
        </Specimen>
        <Specimen label="Very long names" note="Names are shown as typed and never cut: they wrap, and the row grows.">
          <GroupCard name="Fairweather-Montgomery-Vandersloot household" sub="No reply yet" href={HERE}>
            <PersonRow name="Wilhelmina Persephone Fairweather-Montgomery-Vandersloot" waiting status={<Status kind="wait">No reply yet</Status>} href={HERE} />
            <PersonRow name="Maximilianalexanderthegreatofnowhereinparticular" waiting status={<Status kind="wait">No reply yet</Status>} href={HERE} />
          </GroupCard>
        </Specimen>
        <Specimen label="People each on their own" note="Without a name the card is only its rows.">
          <GroupCard aria-label="On their own">
            <PersonRow name="Megan Cole" tint="gold" status={<Status kind="done">Coming</Status>} href={HERE} />
            <PersonRow name="Ben" waiting status={<Status kind="wait">No reply yet</Status>} href={HERE} />
          </GroupCard>
        </Specimen>
        <Specimen label="At work: travel in plain words" note="The same row with one quiet line under the status.">
          <GroupCard name="Sales" sub="1 of 2 coming" href={HERE}>
            <PersonRow name="Priya Shah" tint="gold" status={<Status kind="done">Ready</Status>} sub="Arrives UA 1722, Mon 4:10 PM. Staying: Hotel Ella, 3 nights. Leaves UA 573, Thu 3:30 PM." href={HERE} />
            <PersonRow name="Marcus Bell" tint="dawn" status={<Status kind="wait">Missing arrival</Status>} sub="No arrival yet. Staying: Hotel Ella, 3 nights. No trip home yet." href={HERE} />
          </GroupCard>
        </Specimen>
        <Specimen label="A foot with buttons, rows that go nowhere, and an empty household">
          <div className="flex flex-col gap-3">
            <GroupCard aria-label="People in Dana and Chris" foot={<Button block>Record a reply for them</Button>}>
              <PersonRow name="Dana Hartley" waiting status={<Status kind="wait">No reply yet</Status>} />
              <PersonRow name="Chris Okafor" waiting status={<Status kind="wait">No reply yet</Status>} />
            </GroupCard>
            <GroupCard name="The Portland cousins" sub="Nobody in it yet" href={HERE} />
          </div>
        </Specimen>
      </Group>

      <Group id="fact-row" title="A fact, and what changes it" note="FactRow is LookRow for the case where Change opens a sheet: the control goes in `end`. It sits in a LookList beside LookRows.">
        <Specimen label="Known, not known, and a long note">
          <LookList>
            <FactRow icon={Phone} label="Phone and email" value="206-555-0113" sub="ruth.hartley@example.com" end={<ChangeButton what="phone and email" />} below={<><Button icon={Phone}>Call</Button><Button>Text</Button></>} />
            <FactRow icon={Cake} label="A grown-up or a child" value="Child, 8" end={<ChangeButton what="grown-up or child" />} />
            <FactRow icon={Utensils} label="Can’t eat" value="Nut allergy" sub="Tree nuts and peanuts. Carries an EpiPen." end={<ChangeButton what="what they can’t eat" />} />
            <FactRow icon={MapPin} label="Coming from" value="Not known yet" sub="So their flights are searched from the right airport." end={<ChangeButton what="where they are coming from" />} />
            <FactRow
              icon={NotebookPen}
              label="Your private note"
              long
              value="Dana said yes in the family chat but has not replied on the page yet. Chris is checking whether he can get the Monday off, and they would rather drive down if the weather holds."
              sub="Only you see this."
              end={<ChangeButton what="your note" />}
            />
          </LookList>
        </Specimen>
      </Group>

      <Group id="labels" title="A label over a list, and a stop with no time" note="GroupLabel names the day and the airport over a card of arrivals, one step under the section’s heading. TimeGap stands where a stop’s time goes when there is none yet.">
        <Specimen label="A day at one airport, then nobody’s time">
          <div className="flex flex-col gap-5">
            <div>
              <GroupLabel note="Today">Sat, Dec 19 · MCO</GroupLabel>
              <RowList>
                <StopRow href={HERE} time={<Time at={LANDS} tz={ET} variant="lockup" size="s" />} title="The Seattle Hartleys (2)" sub="AS 1054 from SEA" tag={<Status kind="going">Pickup planned</Status>} />
              </RowList>
            </div>
            <div>
              <GroupLabel>No time yet</GroupLabel>
              <RowList>
                <StopRow href={HERE} time={<TimeGap>No time yet</TimeGap>} title="Dana and Chris (2)" sub="Driving from Portland. You added this" />
                <StopRow href={HERE} time={<TimeGap>Already there</TimeGap>} title="Megan" sub="Lives nearby" />
              </RowList>
            </div>
          </div>
        </Specimen>
      </Group>

      <Group id="message" title="The words to send" note="MessageBlock: a message exactly as it will be pasted, its line breaks kept and its link never cut, with the buttons that send it. The app sends nothing itself: the buttons say Share and Copy.">
        <Specimen label="With Share and Copy">
          <MessageBlock
            label="The words to send Dana and Chris"
            actions={
              <>
                <Button icon={Share}>Share</Button>
                <Button kind="outline" icon={Copy}>
                  Copy
                </Button>
              </>
            }
          >
            {"Hi Dana and Chris, here’s our page for Hartley Family Christmas. It has the plan, and it’s where you tell us if you’re coming. This link is just for you:\nhttps://etoile.app/hartley-christmas/g/FPuu5I9B3kz9BcfT1jWwW7MsPFN2eQ9rDCUOwIfcnEs"}
          </MessageBlock>
        </Specimen>
        <Specimen label="A short one, with nothing under it">
          <MessageBlock label="A nudge">{"Hi Tom, a quick nudge about Christmas. Can you let me know if you’re coming?"}</MessageBlock>
        </Specimen>
      </Group>
    </main>
  );
}
