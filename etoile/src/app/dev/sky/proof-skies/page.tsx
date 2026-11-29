import { ClockPane, SkyStill } from "@/components/sky";
import { SKY_PRESETS, drawSky, horizonUnderWords, worstContrast, type HorizonKind, type SkyDrawOptions, type SkyExtras, type SkyPlace, type SkyWeather } from "@/lib/sky";
import { zonedToUtc } from "@/lib/time";
import { Chapter, Fig, GalleryNav, Row } from "../parts";
import { HOME_TZ, PLACES, reading } from "../samples";
import { notFound } from "next/navigation";

// /dev/sky/proof-skies: the design's proof sheet "Skies, at their extremes"
// (design-final/proof-skies.png), drawn again from the app's own components, row for row, to
// hold beside the original. Under each clock is the lowest contrast of white words against the
// sky behind them, worked out from the numbers the sky is drawn with (src/lib/sky/ink.ts).
// Small words need 4.5; the big time needs 3.

const MOON_DATE = "2026-11-26T20:41:00Z";

const KINDS: [HorizonKind, string, string, { lat: number; lon: number; seed: number; at: string; extras?: SkyExtras }][] = [
  ["palms", "A warm coast", "Orlando", { lat: 28.54, lon: -81.38, seed: 7, at: "2026-12-19T23:12:00Z" }],
  ["pines", "A northern lake", "Ely, Minnesota", { lat: 47.9, lon: -91.87, seed: 4, at: "2026-07-04T02:26:00Z" }],
  ["city", "A city", "Austin", { lat: 30.27, lon: -97.74, seed: 33, at: "2027-01-13T00:31:00Z", extras: { landmark: "austin" } }],
  ["mountains", "Mountains", "Denver", { lat: 39.74, lon: -104.99, seed: 15, at: "2027-02-13T00:58:00Z" }],
  ["desert", "Desert", "Phoenix", { lat: 33.45, lon: -112.07, seed: 19, at: "2027-03-20T02:12:00Z" }],
  ["snow", "Snow country", "Lutsen", { lat: 47.65, lon: -90.71, seed: 23, at: "2027-01-30T23:44:00Z" }],
  ["plains", "Open plains (not in the design; not yet given to any place)", "Omaha", { lat: 41.26, lon: -95.93, seed: 29, at: "2026-09-13T00:55:00Z" }],
  ["lake", "A plain lake", "Annecy", { lat: 45.9, lon: 6.13, seed: 17, at: "2026-08-14T19:10:00Z" }],
];

/** label, the sun's height, morning, the local clock reading */
const TIMES: [string, number, boolean, string][] = [
  ["Night", -30, false, "23:20"],
  ["First light", -8, true, "06:48"],
  ["Sunrise", 0.5, true, "07:26"],
  ["Morning", 12, true, "08:50"],
  ["Midday", 22, true, "12:10"],
  ["Golden hour", 6, false, "15:55"],
  ["Sunset", 0, false, "16:34"],
  ["Dusk", -7, false, "17:12"],
];
const WX: [SkyWeather, string][] = [
  ["clear", "Clear"],
  ["partly", "A few clouds"],
  ["overcast", "Overcast"],
  ["rain", "Light rain"],
  ["snow", "Light snow"],
];
const LONG: [string, string, string, string, string][] = [
  ["Minneapolis", "America/Chicago", "You and the girls", "One line, beside the house", "12:41"],
  ["San Francisco", "America/Los_Angeles", "Aunt Carol", "The tag drops under the name", "00:41"],
  ["Philadelphia", "America/New_York", "Marcus", "The tag drops", "12:41"],
  ["Salt Lake City", "America/Denver", "The sales team", "The tag drops", "00:41"],
  ["Mexico City", "America/Mexico_City", "Sofia", "The tag drops", "12:41"],
  ["Rio de Janeiro", "America/Sao_Paulo", "Luis", "The tag drops", "00:41"],
  ["Ho Chi Minh City", "Asia/Ho_Chi_Minh", "Mei", "The tag drops; the day sits by the 24-hour time", "12:41"],
  ["Santiago de Compostela", "Europe/Madrid", "Megan, until June", "A very long name wraps, and the clock grows", "00:41"],
];

/** The lowest contrast of white words on a clock drawn with these settings: the small words, and the big time. */
function contrasts(place: SkyPlace, sky: Partial<SkyDrawOptions>, width = 173): { words: string; time: string } {
  const { state } = drawSky({ id: "x", width, height: 172, ...SKY_PRESETS.clock, name: place.name, lat: place.lat, lon: place.lon, kind: "none", seed: place.seed, ...horizonUnderWords(123, 172), ...sky });
  const words = worstContrast(state, "#FFFFFF", [
    [14, 11, width - 12, 53],
    [14, 101, 62, 123],
  ]);
  const time = worstContrast(state, "#FFFFFF", [[14, 57, width - 20, 97]]);
  return { words: words.toFixed(1), time: time.toFixed(1) };
}

function ProofClock({ place, time, weather, words, who, degrees, narrow = false, caption }: { place: SkyPlace; time: [string, number, boolean, string]; weather: SkyWeather; words: string; who: string; degrees: number; narrow?: boolean; caption?: string }) {
  const now = zonedToUtc(`2026-11-26T${time[3]}`, place.tz).toISOString();
  const sky = { alt: time[1], morning: time[2], at: MOON_DATE, weather };
  const c = contrasts(place, sky, narrow ? 158 : 173);
  return (
    <Fig width={narrow ? undefined : 173} caption={<><b>{caption ?? who}</b><br /><span className="font-code">words {c.words} · time {c.time}</span></>}>
      <div style={{ width: narrow ? 158 : 173 }}>
        <ClockPane place={place} home={place.tz === HOME_TZ} homeTz={HOME_TZ} who={who} reading={reading(words, degrees, now)} now={now} frozen skyOverride={sky} />
      </div>
    </Fig>
  );
}

export default function ProofSkiesPage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="min-w-full bg-[#E4E7F0] px-4 pt-6 pb-14 dark:bg-bg rail:w-max rail:px-14 rail:pt-12">
      <GalleryNav current="/dev/sky/proof-skies" />
      <h1 className="moment mt-2 text-[34px] leading-[1.1] text-ink">Skies, at their extremes</h1>
      <p className="mt-2 max-w-[760px] text-17 text-ink-2">Every picture below comes from the app’s own sky (src/lib/sky): no photographs, no image files.</p>

      <Chapter title="Kinds of destination">A plate’s sky is always the same moment: the first night you will have there, just as the stars come out, and always clear. The place gives it a latitude and longitude (which set the colour and the hour) and one of these horizons.</Chapter>
      <Row>
        {KINDS.map(([kind, label, where, o]) => (
          <Fig key={kind} width={292} caption={<><b>{label}</b> · <code className="font-code">{kind}</code></>}>
            <div className="relative isolate h-[208px] overflow-hidden rounded-[18px]">
              <SkyStill width={292} height={208} options={{ name: where, kind, lat: o.lat, lon: o.lon, seed: o.seed, at: o.at, extras: o.extras, horizon: 0.74, unit: 0.62, safe: 0.4, deep: 0.6, clouds: 0, moon: false, field: 0.4, sunX: 0.3 }} />
              <b className="absolute top-3 left-3.5 text-15 leading-none font-bold text-on-sky">{where}</b>
            </div>
          </Fig>
        ))}
      </Row>

      <Chapter title="Eight times of day">A clock shows the sky that is. Colour comes from the sun’s real height over that city; stars and the moon (in its true phase) appear as it darkens. Under each clock is the lowest contrast of its white words against the sky behind them. Small words need 4.5; the big time needs 3.</Chapter>
      <Row label="Clear" className="flex-nowrap">
        {TIMES.map((t) => (
          <ProofClock key={t[0]} place={PLACES.minneapolis} time={t} weather="clear" words="Clear" degrees={27} who={t[0]} />
        ))}
      </Row>
      <Row label="Snow" className="flex-nowrap">
        {TIMES.map((t) => (
          <ProofClock key={t[0]} place={PLACES.minneapolis} time={t} weather="snow" words="Light snow" degrees={27} who={t[0]} />
        ))}
      </Row>

      <Chapter title="Five kinds of weather">Weather lives in the clocks and nowhere else. It greys the sky, covers the sun or moon, and for rain and snow adds one small layer that falls (only its position animates). Whatever the weather, the part of the sky behind the words is held dark enough for white text.</Chapter>
      <Row label="By day">
        {WX.map(([weather, words]) => (
          <ProofClock key={weather} place={PLACES.minneapolis} time={TIMES[4]} weather={weather} words={words} degrees={34} who={words} />
        ))}
      </Row>
      <Row label="At dusk">
        {WX.map(([weather, words]) => (
          <ProofClock key={weather} place={PLACES.london} time={TIMES[7]} weather={weather} words={words} degrees={46} who={words} />
        ))}
      </Row>
      <Row label="At night">
        {WX.map(([weather, words]) => (
          <ProofClock key={weather} place={PLACES.london} time={TIMES[0]} weather={weather} words={words} degrees={41} who={words} />
        ))}
      </Row>

      <Chapter title="Long city names, on a 360px phone">A city is never cut. Home is marked with a house in the glass tag, so her own city keeps the whole line. If another city does not fit beside its tag, the tag drops to the next line; a very long name wraps to a second line and the clock grows, taking the clock beside it in its row with it. The time shown is the widest there is.</Chapter>
      <Row label="158px" className="flex-nowrap">
        {LONG.map(([city, tz, who, caption, local], i) => (
          <ProofClock
            key={city}
            place={{ ...PLACES.minneapolis, name: city, tz }}
            time={["", i % 2 ? -30 : 12, true, local]}
            weather="clear"
            words="Clear"
            degrees={61}
            who={who}
            narrow
            caption={caption}
          />
        ))}
      </Row>
    </main>
  );
}
