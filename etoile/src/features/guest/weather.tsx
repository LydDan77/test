import "server-only";

import { NowClock } from "@/components/sky";
import { FinePrint } from "@/components/ui/asides";
import { Skeleton } from "@/components/ui/states";
import { WordsCard } from "@/components/ui/page-parts";
import type { UnitSystem } from "@/lib/domain";
import { FORECAST_DAYS, forecastHorizon, getCurrentConditions, getForecast, getTypicalWeather } from "@/lib/intel/providers";
import { DATA_SOURCES, weatherSourceCredit } from "@/lib/intel/sources";
import type { SkyPlace } from "@/lib/sky";
import { addDays, compareDates, formatDate, localDateOf, type LocalDate } from "@/lib/time";
import { forecastWords, typicalWords, type WeatherWords } from "./weather-words";

// The two parts of a shared page that wait on an outside source: the sky over the place right
// now, and the forecast for the dates in words. Each is rendered in its own <Suspense>, so a
// slow or silent weather service never holds the page: the clock is drawn at once from the sun
// alone and takes its weather when it arrives, and the packing card shows its place quietly
// until there is something to say. Neither ever throws: a source that is down has no say.

type Where = { lat?: number; lon?: number; tz: string };

/** "Right now in Orlando", with the weather the source reports. Falls back to the clock alone. */
export async function LiveClock({ place, label, where, units, now, weather }: { place: SkyPlace; /** The words over the time: "Right now in Orlando". */ label?: string; where: Where; units: UnitSystem; now: Date; weather: boolean }) {
  if (!weather || where.lat === undefined || where.lon === undefined) return <NowClock place={place} label={label} now={now.toISOString()} />;
  const reading = await getCurrentConditions({ lat: where.lat, lon: where.lon, tz: where.tz }, { units, now }).catch(() => null);
  return <NowClock place={place} label={label} now={now.toISOString()} reading={reading} />;
}

/** The same clock before the weather has answered: the sky from the sun alone, the time ticking. */
export function ClockWaiting({ place, label, now }: { place: SkyPlace; label?: string; now: Date }) {
  return <NowClock place={place} label={label} now={now.toISOString()} />;
}

/** The forecast for the plan's dates, in words, and what to pack. Renders nothing when no source has anything to say. */
export async function PackingCard({ place, startDate, endDate, units, now }: { place: { lat: number; lon: number; tz: string; name: string }; startDate: LocalDate; endDate: LocalDate; units: UnitSystem; now: Date }) {
  let words: WeatherWords | null = null;
  let credit: { text: string; url: string } | null = null;
  const point = { lat: place.lat, lon: place.lon, tz: place.tz };

  if (compareDates(startDate, forecastHorizon(now, place.tz)) <= 0) {
    const forecast = await getForecast(point, { units, now }).catch(() => null);
    if (forecast?.ok) {
      const days = forecast.data.days.filter((day) => compareDates(day.date, startDate) >= 0 && compareDates(day.date, endDate) <= 0);
      const last = forecast.data.days[forecast.data.days.length - 1]?.date;
      words = forecastWords(days, forecast.data.units, { partial: Boolean(last && compareDates(last, endDate) < 0) });
      if (words) {
        const source = weatherSourceCredit(forecast.data.source);
        credit = { text: source.requiredCredit, url: source.url };
      }
    }
  }
  if (!words) {
    // The same years as Heads up asks for (the provider's default), so the two say the same numbers (finding P12).
    const typical = await getTypicalWeather(point, { startDate, endDate }, { units, now }).catch(() => null);
    if (typical?.ok) {
      words = typicalWords(typical.data, place.name);
      credit = { text: DATA_SOURCES.typicalWeather.requiredCredit, url: DATA_SOURCES.typicalWeather.url };
    }
  }
  if (!words) {
    // Beyond the forecast's reach and nothing to say about the usual weather either: say when the forecast will be here.
    const from = addDays(startDate, -(FORECAST_DAYS - 1));
    const ahead = compareDates(from, localDateOf(now, place.tz)) > 0;
    return <WordsCard>{ahead ? `The forecast reaches about two weeks ahead. It will be here from ${formatDate(from, { weekday: true })}.` : "The forecast isn’t answering just now. Try again in a little while."}</WordsCard>;
  }
  return (
    <>
      <WordsCard facts={[{ label: "In the suitcase", text: words.pack }]}>{words.line}</WordsCard>
      {credit ? (
        <FinePrint>
          <a href={credit.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center underline underline-offset-2">
            {credit.text}
          </a>
        </FinePrint>
      ) : null}
    </>
  );
}

/** The packing card while the forecast is on its way: its paper at its size, no words yet. */
export function PackingWaiting() {
  return (
    <div aria-hidden="true" className="rounded-card bg-surface p-4 shadow-card">
      <Skeleton className="h-[18px] w-11/12" />
      <Skeleton className="mt-2.5 h-[18px] w-3/5" />
      <Skeleton className="mt-5 h-4 w-2/5" />
      <Skeleton className="mt-2 h-[18px] w-4/5" />
    </div>
  );
}
