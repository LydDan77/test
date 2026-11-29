import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChangeButton } from "@/components/ui/button";
import { TimeGap } from "@/components/ui/people-parts";
import { BringRow, RowList, StopNote, StopRow } from "@/components/ui/rows";
import { ChangeWord, DayChoice, PrintDay, PrintPaper, PrintStop, StopFoot, TickButton, TodoRow } from "@/components/ui/schedule-parts";
import { Status } from "@/components/ui/status";
import { Tag } from "@/components/ui/tag";
import { Time } from "@/components/ui/time";
import { Group, Specimen } from "../parts";

export const metadata: Metadata = { title: "The kit: schedule" };

// /dev/kit/schedule: the parts Schedule and the things to do added to the system
// (src/components/ui/schedule-parts.tsx), in every state. Each is built from parts that are
// drawn: the date block of "The plan", a row of a card, the tick of a finished thing, the
// underlined link beside a heading. Not served in production.

const HERE = "/dev/kit/schedule" as Route;
const ET = "America/New_York";
const DINNER = "2026-12-24T23:00:00Z";
const LANDS = "2026-12-19T21:00:00Z";
const BOTH = { timeStyle: "12h_with_24h" as const, militaryStyle: "1441" as const, show24hEverywhere: false };

export default function KitSchedulePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-8 pb-24 rail:px-10">
      <p className="flex items-center gap-3 text-15 font-semibold text-ink-2">
        <Link href="/dev/kit" className="underline decoration-star-ink decoration-2 underline-offset-4">
          The kit
        </Link>
        <Tag>Not in production</Tag>
      </p>
      <h1 className="moment mt-3 text-40">Schedule</h1>
      <p className="mt-2 max-w-[44rem] text-18 text-ink-2">Four parts the schedule and the things to do needed: a day to pick, the foot of a stop, a thing to do with its tick, and a page for a printer.</p>

      <Group id="day-choice" title="A day to pick" note="DayChoice: the date block that leads a day of the plan, what is on it so far, and a chevron. The whole row is one target. “Pick a day” is the first step of adding something.">
        <Specimen label="Days with something, with nothing, and today">
          <RowList as="ul">
            <DayChoice href={HERE} weekday="Sat" date="Dec 19" title="Everyone arrives, pizza night and 8 more" sub="Day 1" />
            <DayChoice href={HERE} weekday="Sun" date="Dec 20" title="Nothing yet" sub="Day 2 · Today" />
            <DayChoice href={HERE} weekday="Thu" date="Dec 24" title="Christmas Eve dinner" sub="Day 6" />
          </RowList>
        </Specimen>
        <Specimen label="A very long name, and no second line" note="Names are shown as typed and never cut: they wrap, and the row grows.">
          <RowList as="ul">
            <DayChoice href={HERE} weekday="Wed" date="Sep 30" title="The Fairweather-Montgomery-Vandersloot family reunion dinner at Grandmother’s and 12 more" />
          </RowList>
        </Specimen>
      </Group>

      <Group id="stop-foot" title="Under a stop" note="StopFoot is the line under a stop’s words: where the thing stands as a small status and, for something the person added themselves, ChangeWord. The row is the link; the word says what pressing it does.">
        <Specimen label="Hers, booked, planned, and one that still needs something">
          <RowList>
            <StopRow
              href={HERE}
              time={<Time at={DINNER} tz={ET} variant="lockup" size="s" />}
              title="Christmas Eve dinner"
              sub="Until 8:00 PM · Lakeside house · Everyone"
              tag={
                <StopFoot>
                  <Status kind="plain" size="s">
                    On the family’s page
                  </Status>
                  <ChangeWord />
                </StopFoot>
              }
            />
            <StopRow
              href={HERE}
              time={<Time at={LANDS} tz={ET} variant="lockup" size="s" />}
              title="Check in at Lakeside house"
              sub="8 nights · Everyone"
              tag={
                <span className="flex flex-col gap-1">
                  <StopNote>Orlando time from here (1 hour ahead of Minneapolis)</StopNote>
                  <StopFoot>
                    <Status kind="done" size="s">
                      Booked
                    </Status>
                  </StopFoot>
                </span>
              }
            />
            <StopRow
              href={HERE}
              time={<TimeGap>No time yet</TimeGap>}
              title="A day at the parks"
              sub="Everyone"
              tag={
                <StopFoot>
                  <Status kind="wait" size="s">
                    Needs a time and a place
                  </Status>
                  <ChangeWord />
                </StopFoot>
              }
            />
            <StopRow
              href={HERE}
              time={<TimeGap>All day</TimeGap>}
              title="Beach day"
              sub="Cocoa Beach · Ruth and Walt"
              tag={
                <StopFoot>
                  <ChangeWord />
                </StopFoot>
              }
            />
          </RowList>
        </Specimen>
      </Group>

      <Group id="todo" title="A thing to do" note="TodoRow and TickButton. One press on the tick marks it done; another brings it back. A tick is a finished thing; it is never a star. With large text the Change pill drops under the words.">
        <Specimen label="Open, with who and by when; one with a note; one that is late">
          <RowList as="ul">
            <TodoRow tick={<TickButton type="button" done={false} label="Tick off Arrange airport pickups" />} title="Arrange airport pickups" sub="Rob · by Sat Dec 12" end={<ChangeButton what="Arrange airport pickups" />} />
            <TodoRow
              tick={<TickButton type="button" done={false} label="Tick off Confirm who cooks what" />}
              title="Confirm who cooks what"
              sub="By Sat Dec 12"
              note="Christmas Eve is catered. Still open: Christmas dinner and the first breakfast."
              end={<ChangeButton what="Confirm who cooks what" />}
            />
            <TodoRow tick={<TickButton type="button" done={false} label="Tick off Hold the mail" />} title="Hold the mail" sub="Was due Wed Dec 16" end={<ChangeButton what="Hold the mail" />} />
          </RowList>
        </Specimen>
        <Specimen label="Done, being saved, and with no way to change it">
          <RowList as="ul">
            <TodoRow done tick={<TickButton type="button" done label="Bring back Ask about dietary needs" />} title="Ask about dietary needs" end={<ChangeButton what="Ask about dietary needs" />} />
            <TodoRow tick={<TickButton type="button" done={false} busy label="Tick off Send everyone the link" />} title="Send everyone the link to the page" sub="You · by today" />
            <TodoRow tick={<TickButton type="button" done={false} label="Tick off Swimsuits and sunscreen" />} title="Swimsuits and sunscreen" />
          </RowList>
        </Specimen>
        <Specimen label="A very long one" note="The words wrap; nothing is cut.">
          <RowList as="ul">
            <TodoRow
              tick={<TickButton type="button" done={false} label="Tick off the long one" />}
              title="Ask Wilhelmina Persephone Fairweather-Montgomery-Vandersloot whether the long HDMI cable is still in the hall cupboard"
              sub="Wilhelmina · by Fri Dec 18"
              end={<ChangeButton what="the long one" />}
            />
          </RowList>
        </Specimen>
        <Specimen label="The bring list, beside it" note="Something to bring is not ticked off: it shows who took it (BringRow, from the system), with Change at the end.">
          <RowList as="ul">
            <BringRow title="Board games" status={<Status kind="done">Ruth’s bringing these</Status>} action={<ChangeButton what="Board games" />} />
            <BringRow title="Beach towels (9)" status={<Status kind="wait">Nobody yet</Status>} action={<ChangeButton what="Beach towels" />} />
          </RowList>
        </Specimen>
      </Group>

      <Group id="print" title="A page for a printer" note="PrintSheet (the whole page; PrintPaper is its sheet alone), PrintDay and PrintStop: ink on white whatever the screen’s theme, with nothing of the app around it. Every time is shown both ways. On paper only the sheet is printed.">
        <Specimen label="The sheet, on a screen" wide bare>
          <PrintPaper headingLevel="h3" title="Hartley Family Christmas" sub="Dec 19–27, 2026 · Orlando, Florida" foot="Schedule from Étoile, as of Nov 26, 2026. Times are local to each place.">
            <PrintDay title="Sat Dec 19" note="Day 1">
              <PrintStop time={<Time at={LANDS} tz={ET} user={BOTH} variant="lockup" size="s" />} title="Check in at Lakeside house" sub="8 nights · Everyone" />
              <PrintStop time={<TimeGap>No time yet</TimeGap>} title="Everyone arrives, pizza night" sub="Everyone" />
            </PrintDay>
            <PrintDay title="Thu Dec 24" note="Day 6">
              <PrintStop time={<Time at={DINNER} tz={ET} user={BOTH} variant="lockup" size="s" />} title="Christmas Eve dinner" sub="Until 8:00 PM · Lakeside house · Everyone" />
              <PrintStop time={<TimeGap>All day</TimeGap>} title="A very long name for something that takes the whole of the day and half of the next line as well" />
            </PrintDay>
          </PrintPaper>
        </Specimen>
      </Group>
    </main>
  );
}
