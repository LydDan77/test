import { ArrowRight, CalendarClock, CloudSun, Package, UsersRound } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { LevelMark, LevelShape, NoteFoot, PutAwayStrip, QuietAction } from "@/components/ui/heads-up-parts";
import { Tag } from "@/components/ui/tag";
import { Group, Row, Specimen, Stack } from "../parts";
import { HEADS_UP_STATES, YOUR_SKY_STATES } from "./samples";

export const metadata: Metadata = { title: "The kit: Heads up" };

// /dev/kit/heads-up: the parts Heads up added to the system (src/components/ui/heads-up-parts.tsx),
// in every state. None of them is drawn in DESIGN.md: 4-heads-up.png shows the notes and
// nothing a person does with one. Not served in production.

const HERE = "/dev/kit/heads-up" as Route;

/** A card's own button and its foot, stacked, as the screen stacks them in the card's action slot. */
function Foot({ glow = false, done = true, children }: { glow?: boolean; done?: boolean; children?: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-start">
      {children}
      <NoteFoot glow={glow} className={children ? "mt-3.5" : undefined}>
        <QuietAction on={glow ? "glow" : "card"}>Why am I seeing this?</QuietAction>
        {done ? <QuietAction kind="pill">Done</QuietAction> : null}
      </NoteFoot>
    </div>
  );
}

export default function KitHeadsUpPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-8 pb-24 rail:px-10">
      <p className="flex items-center gap-3 text-15 font-semibold text-ink-2">
        <Link href="/dev/kit" className="underline decoration-star-ink decoration-2 underline-offset-4">
          The kit
        </Link>
        <Tag>Not in production</Tag>
      </p>
      <h1 className="moment mt-3 text-40">Heads up</h1>
      <p className="mt-2 max-w-[44rem] text-18 text-ink-2">
        Four small parts for what a person does with a note: how much it matters, the one quiet line at the foot of its card, and what stands where a note was after she put it away. Heads up is the plainest screen on purpose: nothing here is filled with ink, nothing is gold, nothing is red.
      </p>

      <Group id="states" title="The two screens, in every state" note="Heads up and Your sky themselves (the screens’ own components) with sample content, in the states that are hard to reach by hand. Each opens as a whole page.">
        <Specimen label="Heads up">
          <ul className="flex flex-col">
            {[...Object.entries(HEADS_UP_STATES).map(([key, state]) => [key, state.label] as const), ["loading", "Loading"] as const].map(([key, label]) => (
              <li key={key}>
                <QuietAction href={`/dev/kit/heads-up/states/${key}` as Route}>{label}</QuietAction>
              </li>
            ))}
          </ul>
        </Specimen>
        <Specimen label="Your sky">
          <ul className="flex flex-col">
            {[...Object.entries(YOUR_SKY_STATES).map(([key, state]) => [key, state.label] as const), ["loading", "Loading"] as const].map(([key, label]) => (
              <li key={key}>
                <QuietAction href={`/dev/kit/heads-up/your-sky/${key}` as Route}>{label}</QuietAction>
              </li>
            ))}
          </ul>
        </Specimen>
      </Group>

      <Group id="level" title="How much a note matters" note="LevelMark: a word plus a shape, never a colour. A diamond, so it is never read as a status (a circle) or as a star (a yes). On a card it is shown only when a note is more than good to know; the explanation of every note says its level.">
        <Specimen label="The three levels">
          <Stack>
            <LevelMark level="alert" />
            <LevelMark level="caution" />
            <LevelMark level="info" />
          </Stack>
        </Specimen>
        <Specimen label="With words of your own, and larger" note="In the sheet that explains a note: its level and its kind, at 15px.">
          <Stack>
            <LevelMark level="info" className="text-15">
              Good to know · Weather
            </LevelMark>
            <LevelMark level="caution" className="text-15">
              Worth a look · back again
            </LevelMark>
          </Stack>
        </Specimen>
        <Specimen label="The shapes alone" note="LevelShape, for a legend. Hidden from screen readers: the word is what is read.">
          <Row>
            <LevelShape level="alert" className="size-6" />
            <LevelShape level="caution" className="size-6" />
            <LevelShape level="info" className="size-6" />
          </Row>
        </Specimen>
        <Specimen label="On the gold card">
          <div className="rounded-card bg-next-bg p-4 edge-next">
            <LevelMark level="caution" onGlow />
          </div>
        </Specimen>
      </Group>

      <Group id="foot" title="The foot of a note" note="NoteFoot and QuietAction: one quiet line under a hairline, for what she may do with the note itself. The question is quiet underlined words; the one thing that acts at once is the quiet pill of a Change button. Both are 44 tall. They wrap, one under the other, when the text is large.">
        <Specimen label="A note with a button" note="The card's own button is about the thing; the foot is about the note.">
          <ItemCard
            icon={Package}
            title="Your box is on its way and should arrive Mon, Dec 21."
            why="For Gift box to the lake house"
            from="From your plan"
            action={
              <Foot>
                <Button href={HERE} iconEnd={ArrowRight}>
                  Track it
                </Button>
              </Foot>
            }
          />
        </Specimen>
        <Specimen label="A note with nothing to do">
          <ItemCard icon={CloudSun} title="Orlando in late December is usually 73 and sunny." why="For your trip, Dec 19–27" from="From National Weather Service records" action={<Foot />} />
        </Specimen>
        <Specimen label="The thing that needs you" note="It cannot be put away: it leaves when the thing itself is done. Its foot has the question and nothing else, in the gold card's own ink.">
          <ItemCard
            next
            icon={CalendarClock}
            title="Book the minivan by Dec 5."
            text="Holiday rentals in Orlando sell out."
            why="For your Christmas trip"
            from="From today’s rental prices"
            action={
              <Foot glow done={false}>
                <Button kind="primary" href={HERE} iconEnd={ArrowRight}>
                  Find a minivan
                </Button>
              </Foot>
            }
          />
        </Specimen>
        <Specimen label="A note that matters more, with a very long headline">
          <ItemCard
            icon={UsersRound}
            title={
              <>
                <LevelMark level="caution" className="mb-0.5">
                  Worth a look · back again
                </LevelMark>
                Priya, Marcus, Dana, Wolfeschlegelsteinhausen and four others have not replied, and replies were due yesterday.
              </>
            }
            text="Send one more nudge, or plan for the fourteen who have answered."
            why="For the Q1 Sales Kickoff and regional planning summit, Jan 12–15"
            from="From your plan"
            action={
              <Foot>
                <Button href={HERE} iconEnd={ArrowRight}>
                  Send a nudge
                </Button>
              </Foot>
            }
          />
        </Specimen>
        <Specimen label="Quiet actions, each state">
          <Row>
            <QuietAction>Why am I seeing this?</QuietAction>
            <QuietAction kind="pill">Done</QuietAction>
            <QuietAction kind="pill" busy>
              Done
            </QuietAction>
            <QuietAction href={HERE}>Check it yourself at the FAA</QuietAction>
          </Row>
        </Specimen>
      </Group>

      <Group id="strip" title="Right after a note is put away" note="PutAwayStrip: it stands where the card was, says what happened and offers Undo. It is announced when it appears. Only the last note put away gets one; everything put away is also listed at the foot of the screen.">
        <Specimen label="A note was put away">
          <PutAwayStrip
            action={
              <QuietAction kind="pill" on="fill">
                Undo
              </QuietAction>
            }
          >
            <strong>Put away.</strong> Your box is on its way and should arrive Mon, Dec 21.
          </PutAwayStrip>
        </Specimen>
        <Specimen label="A whole kind was stopped for one plan">
          <PutAwayStrip
            action={
              <QuietAction kind="pill" on="fill">
                Undo
              </QuietAction>
            }
          >
            <strong>Weather notes are off</strong> for Hartley Family Christmas.
          </PutAwayStrip>
        </Specimen>
        <Specimen label="A very long headline, and Undo working">
          <PutAwayStrip
            action={
              <QuietAction kind="pill" on="fill" busy>
                Undo
              </QuietAction>
            }
          >
            <strong>Put away.</strong> Priya, Marcus, Dana, Wolfeschlegelsteinhausen and four others have not replied, and replies were due yesterday.
          </PutAwayStrip>
        </Specimen>
      </Group>
    </main>
  );
}
