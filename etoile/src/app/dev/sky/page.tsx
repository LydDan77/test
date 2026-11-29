import Link from "next/link";
import { ArrowLeft, Car, Moon, Plane, Send, Share, Sun } from "lucide-react";
import { AfterCard, FirstRunPlate, KeepsakeCard, LeavePlate, MoonDot, PlacePicture, PlanThumbnail, SmallSky, TripCover, YourSkyStrip } from "@/components/sky";
import { Button, RoundButton } from "@/components/ui/button";
import { allLit } from "@/lib/constellation";
import type { SkyPlace } from "@/lib/sky";
import { HomePlateDemo, InvitationDemo } from "./demos";
import { Chapter, Fig, GalleryPage, Phone, Row } from "./parts";
import { HOME_TZ, KEPT, NOW, PLACES, SEEDS, WHEN, christmasPeople, christmasThings, kickoffThings } from "./samples";
import { notFound } from "next/navigation";

// /dev/sky: the sky, the constellations and the world clock, in every use and every state.
// It is how to learn these components and how to check them: open each page at 390 and at
// 1440, in light and in dark (node scripts/shot.mjs /dev/sky --signed-out).
//
//   /dev/sky                  plates, in every use (this page)
//   /dev/sky/clocks           the world clock, skies across the day, weather
//   /dev/sky/horizons         every horizon, every weather
//   /dev/sky/constellations   constellations at every size and state
//   /dev/sky/home, /trip, /page, /your-sky, /your-sky/empty, /keepsake
//                             the same parts laid out as the drawn screens are
//   /dev/sky/proof-constellations, /proof-skies, /proof-text
//                             the design's three proof sheets, drawn again
//
// Every clock is held at the moment the drawn screens are pinned to (Thu Nov 26, 2026, 2:41 PM
// in Minneapolis), except the one marked "live". Not served in production.

const ORLANDO_GATHERING: SkyPlace = { ...PLACES.orlando, extras: { house: 1.25, houseX: 0.5, lights: true } };

export default function SkyGalleryPage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <GalleryPage current="/dev/sky" title="The sky" lead="Every trip is a constellation; every yes lights a star; when the trip is over you keep it in your sky. Plates, in every use; the pages beside this one hold the clocks, the horizons, the constellations and the proof sheets.">
      {/* ------------------------------------------------------------------ plates */}
      <Chapter title="Plates, in every use">A plate is the first night you will have there, just after sunset, always clear. A constellation is drawn on it. Sky for looking, paper for doing: on a plate only the white button, the gold tag, a named hollow star and the picture itself can be pressed.</Chapter>
      <Row>
        <Fig width={358} caption={<><b>Home’s plate.</b> The tag is on the star that needs her; the name block and the figure open the trip; one white button. Press “Yes, I booked it” to watch a star come on.</>}>
          <HomePlateDemo />
        </Fig>
        <Fig width={390} caption={<><b>A trip’s cover.</b> What is left is named and can be pressed; a lit star never can. The horizon sits 8px above the countdown.</>}>
          <Phone>
            <TripCover
              place={PLACES.orlando}
              night={WHEN.christmasFirstNight}
              seed={SEEDS.christmas}
              stars={christmasThings()}
              name="Hartley Family Christmas"
              where="Orlando, Florida · Dec 19–27"
              count={{ figure: 23, words: "days to go" }}
              back={<RoundButton kind="glass" icon={ArrowLeft} label="Back to Home" href="/dev/sky" />}
              share={<RoundButton kind="glass" icon={Share} label="Share this trip" href="/dev/sky" />}
            />
          </Phone>
        </Fig>
        <Fig width={390} caption={<><b>An invitation.</b> The same figure, read by person. The guest’s own star is ringed and says “You”; only the reply buttons reply. Tap “I’m coming”.</>}>
          <Phone>
            <InvitationDemo />
          </Phone>
        </Fig>
      </Row>
      <Row>
        <Fig width={390} caption={<><b>A work trip’s cover.</b> A city’s skyline needs more room: its horizon sits 26px above the countdown.</>}>
          <Phone>
            <TripCover
              place={PLACES.austin}
              night={WHEN.kickoffFirstNight}
              seed={SEEDS.kickoff}
              stars={kickoffThings()}
              name="Q1 Sales Kickoff"
              where="Austin, Texas · Jan 12–15 · 14 attendees"
              count={{ figure: 47, words: "days to go" }}
              subject="The kickoff as a constellation"
              back={<RoundButton kind="glass" icon={ArrowLeft} label="Back to Home" href="/dev/sky" />}
              share={<RoundButton kind="glass" icon={Share} label="Share this trip" href="/dev/sky" />}
            />
          </Phone>
        </Fig>
        <Fig width={390} caption={<><b>All done.</b> Every star is lit: nothing is named and nothing in the picture can be pressed.</>}>
          <Phone>
            <TripCover place={PLACES.orlando} night={WHEN.christmasFirstNight} seed={SEEDS.christmas} stars={allLit(christmasThings())} name="Hartley Family Christmas" where="Orlando, Florida · Dec 19–27" count={{ figure: 4, words: "days to go" }} />
          </Phone>
        </Fig>
        <div className="flex w-[358px] max-w-full flex-none flex-col gap-4">
          <Fig caption={<><b>The after-card</b> in a flow: what this step will change, in one fixed line. One link to the trip. After the act it says “The car’s star is lit.” and the star blooms: see <Link className="underline" href="/dev/sky/lit">a star coming on</Link>.</>}>
            <AfterCard place={PLACES.orlando} night={WHEN.christmasFirstNight} seed={SEEDS.christmas} stars={christmasThings()} href="/dev/sky/trip" tool="Car" />
          </Fig>
          <Fig caption={<><b>“Leave home by”</b>, on the trip’s plate, with the figure all lit: the only time that ever stands on a plate. It does not tick.</>}>
            <LeavePlate
              place={PLACES.orlando}
              night={WHEN.christmasFirstNight}
              seed={SEEDS.christmas}
              stars={christmasThings()}
              at="2026-12-19T15:30:00Z"
              tz={HOME_TZ}
              fromNow="1 hr 18 min from now"
              reason="Snow on the roads, so we added 15 minutes."
              headingId="h-gallery-leave"
              action={
                <Button kind="light" size="main" href="/dev/sky" icon={Send}>
                  Tell everyone: 9:30
                </Button>
              }
            />
          </Fig>
          <Fig caption={<><b>First run.</b> The brand’s own constellation, before a person has one.</>}>
            <FirstRunPlate place={{ ...PLACES.minneapolis }} night={WHEN.firstRunTonight} />
          </Fig>
        </div>
      </Row>
      <Row>
        <Fig caption={<><b>Thumbnails.</b> A plan’s 92px picture; the family’s page (the guests’ view), 112 by 152.</>}>
          <div className="flex items-start gap-3.5">
            <PlanThumbnail place={PLACES.austin} night={WHEN.kickoffFirstNight} seed={SEEDS.kickoff} stars={kickoffThings()} label="Q1 Sales Kickoff" />
            <PlanThumbnail place={PLACES.orlando} night={WHEN.christmasFirstNight} seed={SEEDS.christmas} stars={christmasThings()} />
            <PlanThumbnail size="page" place={{ ...PLACES.orlando, extras: { house: true, lights: true } }} night={WHEN.christmasEve} seed={SEEDS.christmas} stars={christmasPeople()} label="The family’s page" />
          </div>
        </Fig>
        <Fig width={358} caption={<><b>A place picture.</b> The place by day: solar noon on the first full day. No clouds, no sun, no moon, no words.</>}>
          <div className="overflow-hidden rounded-card shadow-card">
            <PlacePicture place={{ ...PLACES.orlando, extras: { house: 1.7, houseX: 0.4 } }} noon={WHEN.christmasNoon} />
          </div>
        </Fig>
        <Fig caption={<><b>Small skies</b> (44px): the sky at the moment a note is about. Only a note about right now shows weather, and only as the grey of the sky.</>}>
          <div className="flex gap-3">
            <SmallSky place={PLACES.orlando} at="2026-12-23T22:20:00Z">
              <Car strokeWidth={2} aria-hidden="true" />
            </SmallSky>
            <SmallSky place={PLACES.orlando} at="2026-12-23T17:00:00Z">
              <Sun strokeWidth={2} aria-hidden="true" />
            </SmallSky>
            <SmallSky place={PLACES.minneapolis} at={NOW} weather="snow">
              <Plane strokeWidth={2} aria-hidden="true" />
            </SmallSky>
            <SmallSky place={PLACES.tokyo} at={NOW}>
              <Moon strokeWidth={2} aria-hidden="true" />
            </SmallSky>
          </div>
        </Fig>
        <Fig width={358} caption={<><b>The Your sky strip</b>: the six most recent kept figures, and one sentence. One link.</>}>
          <YourSkyStrip href="/dev/sky/your-sky" home={PLACES.minneapolis} trips={KEPT}>
            <b>Six trips so far.</b> Every trip you finish is kept here. Christmas will be the seventh.
          </YourSkyStrip>
        </Fig>
      </Row>
      <Row>
        <Fig width={432} caption={<><b>The keepsake</b>: the picture “Send it to the family” sends (432 by 540, sent at 1080 by 1350), under that night’s real moon.</>}>
          <KeepsakeCard
            place={ORLANDO_GATHERING}
            night={WHEN.christmasEve}
            seed={SEEDS.christmas}
            stars={christmasPeople({ tom: "lit", ben: "lit" })}
            name="Hartley Family Christmas"
            where="Orlando, Florida · Dec 19–27, 2026"
            subject="The Hartley family as a constellation"
            facts={
              <>
                Nine of us. <MoonDot /> A full moon on Christmas Eve.
              </>
            }
          />
        </Fig>
      </Row>

    </GalleryPage>
  );
}
