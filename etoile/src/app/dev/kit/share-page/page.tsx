import { Navigation } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/choice-inputs";
import { AskCard } from "@/components/ui/card";
import { PageColumn, PageSpread, PageWords, PreviewFrame, Qa, QaList, QrBlock, ReachBar, SwitchList, WordsCard } from "@/components/ui/page-parts";
import { Section, SectionHead } from "@/components/ui/section";
import { Tag } from "@/components/ui/tag";
import { qrSvg } from "@/features/site/qr";
import { Group, Specimen } from "../parts";

export const metadata: Metadata = { title: "The kit: the shared page" };

// /dev/kit/share-page: the parts the shared page and its tool added to the system
// (src/components/ui/page-parts.tsx), in every state. Each is built from parts that are drawn:
// a card and its hairlines, a row at least 56 tall, the 430px column of a screen that stands
// alone, the mono face for an address. Not served in production.

export default function KitSharePage() {
  if (process.env.NODE_ENV === "production") notFound();
  const qr = qrSvg("https://etoile.app/hartley-christmas");
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-8 pb-24 rail:px-10">
      <p className="flex items-center gap-3 text-15 font-semibold text-ink-2">
        <Link href="/dev/kit" className="underline decoration-star-ink decoration-2 underline-offset-4">
          The kit
        </Link>
        <Tag>Not in production</Tag>
      </p>
      <h1 className="moment mt-3 text-40">The shared page</h1>
      <p className="mt-2 max-w-[44rem] text-18 text-ink-2">Six parts the family’s page and the Share page tool needed: the page’s own column, a card of switches, the host’s words on paper, questions that open, a page shown inside a screen, and a code to scan.</p>

      <Group id="switches" title="A card of switches" note="SwitchList holds the system’s Switch rows with a hairline between them: “What should the family see?”. Each row is its own target, and on or off is a knob that moves and a tick, never a colour alone.">
        <Specimen label="On, off, and a part she cannot switch">
          <SwitchList aria-label="On the page">
            <Switch name="schedule" label="The plan" sub="The days and what’s on" defaultChecked />
            <Switch name="who" label="Who’s coming" sub="Names and who has replied" defaultChecked />
            <Switch name="arrivals" label="Who lands when" sub="Flights and who meets whom" />
            <Switch name="map" label="A map" sub="Not ready yet" disabled />
          </SwitchList>
        </Specimen>
        <Specimen label="One switch alone, and long words" note="Long words wrap beside the knob; the row grows.">
          <SwitchList aria-label="When the page comes down">
            <Switch name="auto" label="Take it down after the trip and after everyone has had a good while to look back at the photographs" sub="On Tue, Jan 26, 30 days after the last day" defaultChecked />
          </SwitchList>
        </Specimen>
      </Group>

      <Group id="words" title="The host’s words" note="WordsCard shows what she wrote as she wrote it, line breaks kept, with short labelled lines under it and at most one button.">
        <Specimen label="A welcome, a fact and who is saying it">
          <WordsCard facts={[{ label: "What to wear", text: "Pajamas on Christmas morning. Otherwise, whatever you would wear to a lake." }]} from="Hosted by Lydia and Rob">
            A week at the lake house, all of us under one roof. Come for the whole week or whatever part you can.
          </WordsCard>
        </Specimen>
        <Specimen label="Directions, with a button">
          <WordsCard
            facts={[{ label: "Parking", text: "Room for three cars in the drive." }]}
            foot={
              <Button kind="soft" block icon={Navigation} href="/dev/kit/share-page">
                Get directions
              </Button>
            }
          >
            Fly into Orlando (MCO). The house is about 35 minutes west of the airport.
          </WordsCard>
        </Specimen>
        <Specimen label="Only a fact; only a sentence">
          <div className="flex flex-col gap-3">
            <WordsCard facts={[{ label: "Don’t forget", text: "Swimsuits and sunscreen\nPhone chargers and the long HDMI cable" }]} />
            <WordsCard>The forecast reaches about two weeks ahead. It will be here from Sat, Dec 5.</WordsCard>
          </div>
        </Specimen>
        <Specimen label="Line breaks and a very long word">
          <WordsCard>{"First we eat.\n\nThen we walk down to the Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch jetty and back."}</WordsCard>
        </Specimen>
      </Group>

      <Group id="questions" title="Questions that open" note="QaList and Qa: a native details row, so it opens before the page’s scripts arrive, by keyboard, and says whether it is open.">
        <Specimen label="Closed, and one open">
          <QaList aria-label="Good to know">
            <Qa question="Do we need to bring bedding?">No. Beds are made and there are towels for the house.</Qa>
            <Qa question="Is there a pool?" open>
              No pool, but there is a dock and the lake is swimmable. The kids wear life jackets on the dock.
            </Qa>
            <Qa question="What about presents, and who is bringing the big one that does not fit in a suitcase?">One present each on Christmas Eve, the rest in the morning.</Qa>
          </QaList>
        </Specimen>
      </Group>

      <Group id="preview" title="A page inside a screen" note="PreviewFrame shows a page exactly as someone else will see it. Nothing inside can be pressed or focused, and a screen reader is told what it is and skips its inside. PageColumn is the 430px column that page stands in by itself.">
        <Specimen label="The frame, with a little of a page in it">
          <PreviewFrame caption="As Ruth and Walt will see it, through their own link." label="The page as a guest sees it">
            <div className="bg-plate px-4 py-8 text-center text-on-plate">
              <p className="text-17 font-bold">Ruth and Walt, you’re invited</p>
              <p className="sk-invite-title mt-2 font-moment text-32">Hartley Family Christmas</p>
            </div>
            <div className="px-4 pb-6">
              <Section aria-labelledby="k-plan">
                <SectionHead id="k-plan" title="The details" />
                <WordsCard>A week at the lake house, all of us under one roof.</WordsCard>
              </Section>
              <Section aria-label="Who to ask">
                <AskCard title="Questions?" action={<Button kind="soft">Text Lydia</Button>}>
                  Text Lydia.
                </AskCard>
              </Section>
            </div>
          </PreviewFrame>
        </Specimen>
        <Specimen label="The same page as words" note="PageWords stands under a preview, folded away: a picture that cannot be pressed is nothing to a screen reader, so the page is also given as words.">
          <PageWords
            aria-label="The page as a guest reads it"
            parts={[
              { title: "The invitation", lines: ["Ruth and Walt, you’re invited", "Hartley Family Christmas", "Dec 19–27 · Orlando, Florida", "7 of 9 are coming so far."] },
              { title: "The details", lines: ["A week at the lake house, all of us under one roof."] },
              { title: "Questions?", lines: ["A button: “Text Lydia”."] },
            ]}
          />
        </Specimen>
        <Specimen label="The page on a computer" note="From 960 wide the page itself is a little website: PageColumn wide takes the whole window, invitationBand lays the invitation out as a band of sky with its words on the left and the figure beside them, and PageSpread puts the paper in two columns (what is read on the left, what is glanced at on the right). Under 960 all three do nothing. See it on any plan’s page in a wide window.">
          <PageSpread
            className="rounded-card bg-bg edge rail:!max-w-none rail:!px-4 rail:!pt-4 rail:pb-4"
            lead={<WordsCard>The clock heads the right-hand column.</WordsCard>}
            main={<WordsCard>What is read: her part, her words, the plan, the stay.</WordsCard>}
            aside={<WordsCard className="mt-3">What is glanced at: who is coming, what to bring, who to ask.</WordsCard>}
          />
        </Specimen>
        <Specimen label="The reply, within reach" note="ReachBar: once the invitation has scrolled away on a computer, one line and the one white button at the foot of the window. It is fixed to the window and shows only from 960 wide: here it is at the foot of this one.">
          <ReachBar label="Your reply" action={<Button kind="light">Reply</Button>}>
            Are you coming, Tom?
          </ReachBar>
        </Specimen>
        <Specimen label="The page’s column, padded" note="A gate, a not-found page: one question in the middle of nothing else.">
          <div className="rounded-card bg-bg edge">
            <PageColumn pad className="pt-6 pb-6">
              <p className="moment text-28">This page isn’t available.</p>
              <p className="mt-1.5 text-18 text-ink-2">It may have been taken down, or the link may have changed.</p>
            </PageColumn>
          </div>
        </Specimen>
      </Group>

      <Group id="qr" title="A code to scan" note="QrBlock is always night on white, in light and in dark: a camera needs the contrast, and paper is white. The address is written under it in the mono face.">
        <Specimen label="A short address">
          <QrBlock svg={qr} label="QR code for etoile.app/hartley-christmas" address="etoile.app/hartley-christmas" />
        </Specimen>
        <Specimen label="A long address wraps under the code">
          <QrBlock svg={qr} label="QR code for a long address" address="etoile.app/the-hartley-family-christmas-at-the-lake-house-2026" />
        </Specimen>
      </Group>
    </main>
  );
}
