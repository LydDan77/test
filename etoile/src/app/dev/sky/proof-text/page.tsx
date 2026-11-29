import { ArrowLeft, Car, ArrowRight, Send, Share } from "lucide-react";
import { Suspense } from "react";
import { ClockPane, HomePlate, LeavePlate, TripCover, WorldClock } from "@/components/sky";
import { Button, RoundButton } from "@/components/ui/button";
import { starCaption } from "@/lib/constellation";
import { InvitationDemo } from "../demos";
import { GalleryNav, Phone } from "../parts";
import { HOME_TZ, NOW, PLACES, SEEDS, WHEN, christmasThings, reading } from "../samples";
import { notFound } from "next/navigation";

// /dev/sky/proof-text: the design's proof sheet "Larger text" (design-final/proof-text.png):
// the same pictures with the person's text size set to 130% (and one at 200%). Type is in rem,
// covers are flows, and names inside the pictures grow too.
//
//   /dev/sky/proof-text            130%
//   /dev/sky/proof-text?text=200   200%
//   /dev/sky/proof-text?text=100   the usual size
//
// The text size is the size of the root element, as a larger system font makes it, so the
// whole page is at that size; each picture stands in a 390px column.

export default function ProofTextPage({ searchParams }: PageProps<"/dev/sky/proof-text">) {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="min-w-full bg-[#E4E7F0] px-4 pt-6 pb-14 dark:bg-bg rail:px-14 rail:pt-12">
      <Suspense fallback={null}>
        <Sheet searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Sheet({ searchParams }: Pick<PageProps<"/dev/sky/proof-text">, "searchParams">) {
  const query = await searchParams;
  const asked = Number(Array.isArray(query.text) ? query.text[0] : query.text);
  const percent = Number.isFinite(asked) && asked >= 50 && asked <= 300 ? asked : 130;
  const stars = christmasThings();
  return (
    <>
      <style>{`html{font-size:${percent}%}`}</style>
      <GalleryNav current="/dev/sky/proof-text" />
      <h1 className="moment mt-2 text-[34px] leading-[1.1] text-ink">Larger text: {percent}%</h1>
      <p className="mt-2 max-w-[47.5rem] text-17 text-ink-2">The same pictures with the person’s text size set to {percent}%. Type is in rem, covers are flows, and names inside the pictures grow too.</p>
      <div className="mt-8 flex flex-wrap items-start gap-10">
        <Phone label="Home’s plate: the tag still sits cleanly; the caption gives way if it must" className="p-4">
          <HomePlate
            place={PLACES.orlando}
            night={WHEN.christmasFirstNight}
            seed={SEEDS.christmas}
            stars={stars}
            href="/dev/sky/trip"
            name="Hartley Family Christmas"
            where="Orlando, Florida · Dec 19–27"
            meta="9 people · 23 days to go"
            left="3 things left"
            caption={starCaption(stars, { explain: true })}
            subject="Your Christmas trip as a constellation"
            action={
              <Button kind="light" size="main" href="/dev/sky/trip" icon={Car} iconEnd={ArrowRight}>
                Find a minivan
              </Button>
            }
          />
        </Phone>
        <Phone label="A trip: the cover is a flow, so the title pushes the picture down and the picture pushes the countdown">
          <TripCover
            place={PLACES.orlando}
            night={WHEN.christmasFirstNight}
            seed={SEEDS.christmas}
            stars={stars}
            name="Hartley Family Christmas"
            where="Orlando, Florida · Dec 19–27"
            count={{ figure: 23, words: "days to go" }}
            back={<RoundButton kind="glass" icon={ArrowLeft} label="Back to Home" href="/dev/sky" />}
            share={<RoundButton kind="glass" icon={Share} label="Share this trip" href="/dev/sky" />}
          />
        </Phone>
        <Phone label="The family’s page: the buttons stack, and the moon line stays on the ground under the house">
          <InvitationDemo />
        </Phone>
        <Phone label="The world clock: each clock keeps its whole city and its whole time; when two no longer fit side by side they go one to a row" className="p-4">
          <WorldClock>
            <ClockPane place={PLACES.minneapolis} home homeTz={HOME_TZ} who="You and the girls" reading={reading("Light snow", 27)} now={NOW} frozen />
            <ClockPane place={PLACES.orlando} homeTz={HOME_TZ} who="All nine of you, Dec 19" reading={reading("Clear", 74)} now={NOW} frozen />
            <ClockPane place={PLACES.london} homeTz={HOME_TZ} who="Megan" reading={reading("Light rain", 46)} now={NOW} frozen />
            <ClockPane place={PLACES.tokyo} homeTz={HOME_TZ} who="Ben" reading={reading("A few clouds", 48)} now={NOW} frozen />
          </WorldClock>
        </Phone>
        <Phone label="Travel day: the picture drops under the time rather than be cut" className="p-4">
          <LeavePlate
            place={PLACES.orlando}
            night={WHEN.christmasFirstNight}
            seed={SEEDS.christmas}
            stars={stars}
            at="2026-12-19T15:30:00Z"
            tz={HOME_TZ}
            fromNow="1 hr 18 min from now"
            reason="Snow on the roads, so we added 15 minutes."
            headingId="h-proof-leave"
            action={
              <Button kind="light" size="main" href="/dev/sky" icon={Send}>
                Tell everyone: 9:30
              </Button>
            }
          />
        </Phone>
      </div>
    </>
  );
}
