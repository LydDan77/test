import { AddPlacePane, ClockPane, NowClock, WorldClock } from "@/components/sky";
import type { SkyPlace } from "@/lib/sky";
import { zonedToUtc } from "@/lib/time";
import { Chapter, Fig, GalleryPage, Row } from "../parts";
import { HOME_TZ, NOW, PLACES, reading } from "../samples";
import { notFound } from "next/navigation";

// /dev/sky/clocks: the world clock in every state, skies across the day and every kind of
// weather. Every clock is held at the moment the drawn screens are pinned to (Thu Nov 26, 2026,
// 2:41 PM in Minneapolis), except the one marked "live".

const at = (local: string, tz: string) => zonedToUtc(local, tz).toISOString();
const HOURS = ["00:20", "03:20", "06:48", "08:50", "12:10", "15:55", "17:12", "21:20"];

export default function SkyClocksPage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <GalleryPage current="/dev/sky/clocks" title="The world clock" lead="Clock panes in every state, skies across the day in three places, and the five kinds of weather.">
      {/* ------------------------------------------------------------------ the world clock */}
      <Chapter title="The world clock">The place, who is there, the 12-hour time with the 24-hour time beneath it in the mono face, the relation to home, and the weather in words, over that place’s sky this minute. A clock asks its own width which size of time fits; a city is never cut.</Chapter>
      <Row label="Home’s four">
        <div className="w-[358px] max-w-full flex-none">
          <WorldClock>
            <ClockPane place={PLACES.minneapolis} home homeTz={HOME_TZ} who="You and the girls" reading={reading("Light snow", 27)} now={NOW} frozen href="/dev/sky" />
            <ClockPane place={PLACES.orlando} homeTz={HOME_TZ} who="All nine of you, Dec 19" reading={reading("Clear", 74)} now={NOW} frozen href="/dev/sky" />
            <ClockPane place={PLACES.london} homeTz={HOME_TZ} who="Megan" reading={reading("Light rain", 46)} now={NOW} frozen href="/dev/sky" />
            <ClockPane place={PLACES.tokyo} homeTz={HOME_TZ} who="Ben" reading={reading("A few clouds", 48)} now={NOW} frozen href="/dev/sky" />
          </WorldClock>
        </div>
        <div className="w-[358px] max-w-full flex-none">
          <WorldClock columns={1}>
            <ClockPane place={PLACES.london} homeTz={HOME_TZ} who="Megan · until June" reading={reading("Light rain", 46)} now={NOW} frozen />
          </WorldClock>
          <p className="mt-2 text-13 font-medium text-ink-2">One to a row (the world-clock screen): at 358 wide a clock shows the 56px time.</p>
        </div>
      </Row>
      <Row label="What it knows">
        <Fig width={173} caption={<><b>Live.</b> A reading from the last half hour.</>}>
          <ClockPane place={PLACES.minneapolis} home homeTz={HOME_TZ} who="You and the girls" reading={reading("Light snow", 27)} now={NOW} frozen />
        </Fig>
        <Fig width={173} caption={<><b>Last known.</b> Older than 30 minutes: it says when.</>}>
          <ClockPane place={PLACES.minneapolis} home homeTz={HOME_TZ} who="You and the girls" reading={reading("Light snow", 27, NOW, 51)} now={NOW} frozen />
        </Fig>
        <Fig width={173} caption={<><b>Estimated.</b> No reading: the sky from the sun alone, and no weather line.</>}>
          <ClockPane place={PLACES.minneapolis} home homeTz={HOME_TZ} who="You and the girls" reading={null} now={NOW} frozen />
        </Fig>
        <Fig width={173} caption={<><b>Nobody linked</b> to the place: the line is left out.</>}>
          <ClockPane place={PLACES.london} homeTz={HOME_TZ} reading={reading("Overcast", 44)} now={NOW} frozen />
        </Fig>
        <Fig width={173} caption={<><b>No coordinates</b> (a place known by its zone): the sun goes by the clock there.</>}>
          <ClockPane place={{ name: "Chicago", tz: "America/Chicago", kind: "city", seed: 3 }} homeTz="America/New_York" who="Aunt Carol" now={NOW} frozen />
        </Fig>
        <Fig width={173} caption={<><b>Before the time is known</b> it holds its place, then follows this device: this one is live.</>}>
          <ClockPane place={PLACES.tokyo} homeTz={HOME_TZ} who="Ben" />
        </Fig>
      </Row>
      <Row label="Her settings">
        <Fig width={173} caption="12-hour only: no second line">
          <ClockPane place={PLACES.orlando} homeTz={HOME_TZ} who="12-hour only" clock={{ style: "12h" }} reading={reading("Clear", 74)} now={NOW} frozen />
        </Fig>
        <Fig width={173} caption="24-hour time">
          <ClockPane place={PLACES.orlando} homeTz={HOME_TZ} who="24-hour" clock={{ style: "24h" }} reading={reading("Clear", 74)} now={NOW} frozen />
        </Fig>
        <Fig width={173} caption="The 24-hour time written 15:41">
          <ClockPane place={PLACES.orlando} homeTz={HOME_TZ} who="With a colon" clock={{ militaryStyle: "14:41" }} reading={reading("Clear", 74)} now={NOW} frozen />
        </Fig>
        <Fig width={173} caption="With the zone’s short name">
          <ClockPane place={PLACES.orlando} homeTz={HOME_TZ} who="With the zone" zone reading={reading("Clear", 74)} now={NOW} frozen />
        </Fig>
        <Fig width={173} caption="A day ahead">
          <ClockPane place={PLACES.tokyo} homeTz={HOME_TZ} who="Ben" reading={reading("A few clouds", 48)} now={NOW} frozen />
        </Fig>
        <Fig width={173} caption="A half-hour zone">
          <ClockPane place={{ name: "Adelaide", lat: -34.93, lon: 138.6, tz: "Australia/Adelaide", kind: "lake", seed: 31 }} homeTz={HOME_TZ} who="Priya" reading={reading("Clear", 81)} now={NOW} frozen />
        </Fig>
      </Row>
      <Row label="First run">
        <div className="w-[358px] max-w-full flex-none">
          <WorldClock>
            <ClockPane place={PLACES.minneapolis} home homeTz={HOME_TZ} who="You’re here" reading={reading("Light snow", 27)} now={NOW} frozen />
            <AddPlacePane href="/dev/sky" />
          </WorldClock>
        </div>
        <Fig width={358} caption={<><b>“Right now in Orlando”</b>, on a guest’s page: the 56px time, the weather in a glass tag.</>}>
          <NowClock place={PLACES.orlando} reading={reading("Clear", 74)} now={NOW} frozen />
        </Fig>
      </Row>
      <Row label="Wide">
        <div className="w-full min-w-0 flex-1 basis-[700px]">
          <WorldClock roomy>
            <ClockPane place={PLACES.minneapolis} home homeTz={HOME_TZ} who="You and the girls" reading={reading("Light snow", 27)} now={NOW} frozen />
            <ClockPane place={PLACES.orlando} homeTz={HOME_TZ} who="All nine of you, Dec 19" reading={reading("Clear", 74)} now={NOW} frozen />
            <ClockPane place={PLACES.london} homeTz={HOME_TZ} who="Megan" reading={reading("Light rain", 46)} now={NOW} frozen />
            <ClockPane place={PLACES.tokyo} homeTz={HOME_TZ} who="Ben" reading={reading("A few clouds", 48)} now={NOW} frozen />
          </WorldClock>
          <p className="mt-2 text-13 font-medium text-ink-2">The row asks its own width: one to a row under 323px, two to a row, four in a row from 688px.</p>
        </div>
      </Row>

      {/* ------------------------------------------------------------------ skies across the day */}
      <Chapter title="Skies across the day">A clock shows the sky that is. Colour comes from the sun’s real height over that place; stars and the moon, in its true phase, appear as it darkens. Eight moments of Nov 26, 2026 in three places, with no reading (so each is drawn from the sun alone).</Chapter>
      {([PLACES.minneapolis, PLACES.orlando, PLACES.london] as SkyPlace[]).map((place) => (
        <Row key={place.name} label={place.name}>
          {HOURS.map((hour) => (
            <div key={hour} className="w-[173px] flex-none">
              <ClockPane place={place} home={place.tz === HOME_TZ} homeTz={HOME_TZ} now={at(`2026-11-26T${hour}`, place.tz)} frozen />
            </div>
          ))}
        </Row>
      ))}

      <Chapter title="Five kinds of weather">Weather lives in the clocks and nowhere else. It greys the sky, covers the sun or moon, and for rain and snow adds one small layer that falls. Whatever the weather, the part of the sky behind the words is held dark enough for white text. Anything else a reading can say (fog, mist, haze) is drawn as overcast.</Chapter>
      {(
        [
          ["By day", PLACES.minneapolis, "2026-11-26T12:10"],
          ["At dusk", PLACES.london, "2026-11-26T16:25"],
          ["At night", PLACES.tokyo, "2026-11-26T23:20"],
        ] as [string, SkyPlace, string][]
      ).map(([label, place, local]) => (
        <Row key={label} label={label}>
          {(["Clear", "A few clouds", "Overcast", "Light rain", "Light snow", "Fog"] as const).map((words) => (
            <div key={words} className="w-[173px] flex-none">
              <ClockPane place={place} home={place.tz === HOME_TZ} homeTz={HOME_TZ} who={words} reading={reading(words, 34, at(local, place.tz))} now={at(local, place.tz)} frozen />
            </div>
          ))}
        </Row>
      ))}

    </GalleryPage>
  );
}
