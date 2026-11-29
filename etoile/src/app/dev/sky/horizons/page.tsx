import { SkyStill } from "@/components/sky";
import { HORIZON_KINDS, SKY_PRESETS, SKY_WEATHERS } from "@/lib/sky";
import { Chapter, Fig, GalleryPage, Row } from "../parts";
import { NOW } from "../samples";
import { notFound } from "next/navigation";

// /dev/sky/horizons: every horizon the sky can draw, on the first night, by day and at night,
// the three skylines, a get-together's house and lights, and every weather.

export default function SkyHorizonsPage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <GalleryPage current="/dev/sky/horizons" title="Horizons" lead="Every kind of place, at the moment a plate is drawn for, by day and at deep night; and every weather.">
      <Chapter title="Every horizon">The horizon is chosen from what is known about the place. Each at the moment a plate is drawn for (the first night, just after sunset) and by day.</Chapter>
      {(
        [
          ["First night", { alt: -8.6 }],
          ["By day", { alt: 24, sun: false }],
          ["Night", { alt: -30 }],
        ] as [string, { alt: number; sun?: boolean }][]
      ).map(([label, moment]) => (
        <Row key={label} label={label}>
          {HORIZON_KINDS.filter((kind) => kind !== "none").map((kind) => (
            <Fig key={kind} width={220} caption={kind}>
              <div className="relative isolate h-[156px] overflow-hidden rounded-[18px]">
                <SkyStill width={220} height={156} options={{ name: kind, kind, seed: 7, ...moment, horizon: 0.74, unit: 0.62, safe: 0.4, deep: label === "By day" ? undefined : 0.6, clouds: 0, moon: false, field: 0.4, sunX: 0.3 }} />
              </div>
            </Fig>
          ))}
        </Row>
      ))}
      <Row label="Skylines">
        {(["london", "tokyo", "austin"] as const).map((landmark) => (
          <Fig key={landmark} width={292} caption={`A city, with the skyline of ${landmark[0].toUpperCase()}${landmark.slice(1)}`}>
            <div className="relative isolate h-[208px] overflow-hidden rounded-[18px]">
              <SkyStill width={292} height={208} options={{ name: landmark, kind: "city", seed: landmark === "london" ? 12 : landmark === "tokyo" ? 21 : 33, alt: -8.6, extras: { landmark }, horizon: 0.74, unit: 0.62, deep: 0.6, clouds: 0, moon: false, field: 0.4, sunX: 0.3 }} />
            </div>
          </Fig>
        ))}
        <Fig width={292} caption="A get-together: a lit house and string lights">
          <div className="relative isolate h-[208px] overflow-hidden rounded-[18px]">
            <SkyStill width={292} height={208} options={{ name: "Orlando", kind: "palms", seed: 7, alt: -8.6, extras: { house: 1.2, houseX: 0.42, lights: true }, horizon: 0.74, unit: 0.62, deep: 0.6, clouds: 0, moon: false, field: 0.4, sunX: 0.3 }} />
          </div>
        </Fig>
        <Fig width={292} caption="The same on a northern lake">
          <div className="relative isolate h-[208px] overflow-hidden rounded-[18px]">
            <SkyStill width={292} height={208} options={{ name: "Ely", kind: "pines", seed: 4, alt: -8.6, extras: { house: 1.2 }, horizon: 0.74, unit: 0.62, deep: 0.6, clouds: 0, moon: false, field: 0.4, sunX: 0.3 }} />
          </div>
        </Fig>
      </Row>
      <Row label="Every weather">
        {SKY_WEATHERS.map((weather) => (
          <Fig key={weather} width={220} caption={weather}>
            <div className="relative isolate h-[156px] overflow-hidden rounded-[18px]">
              <SkyStill width={220} height={156} options={{ ...SKY_PRESETS.clock, name: "Minneapolis", lat: 44.98, lon: -93.27, kind: "pines", seed: 4, at: NOW, weather }} />
            </div>
          </Fig>
        ))}
      </Row>

    </GalleryPage>
  );
}
