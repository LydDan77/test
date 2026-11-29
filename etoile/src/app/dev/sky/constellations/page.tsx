import { ArrowRight } from "lucide-react";
import { Constellation, ConstellationFigure } from "@/components/sky";
import { Button } from "@/components/ui/button";
import { PRESETS, allLit, type ConstellationStar } from "@/lib/constellation";
import { Chapter, Fig, GalleryPage, NightBox, Row } from "../parts";
import { KEPT, SEEDS, christmasPeople, christmasThings, proofPeople, proofThings } from "../samples";
import { notFound } from "next/navigation";

// /dev/sky/constellations: a plan's figure in every state and at every size it is drawn at.
// The proof sheet (/dev/sky/proof-constellations) takes the generator to its extremes.

const everyState: ConstellationStar[] = [
  { id: "lit", name: "Lit", state: "lit", mag: 1 },
  { id: "lit2", name: "Lit", state: "lit", mag: 2 },
  { id: "hollow", name: "Hollow", state: "hollow", mag: 2, href: "#hollow" },
  { id: "next", name: "Car", state: "next", mag: 2, href: "#next" },
  { id: "gone", name: "Gone", state: "gone", mag: 2 },
  { id: "small", name: "Small", state: "lit", mag: 3 },
];

export default function SkyConstellationsPage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <GalleryPage current="/dev/sky/constellations" title="Constellations" lead="One plan has one figure. Here it is in every state and at every size it is drawn at.">
      {/* ------------------------------------------------------------------ constellations */}
      <Chapter title="Constellations, at every size and state">One plan has one figure, drawn from one seed. A star is a yes: lit. Hollow is not yet. Hollow with a ring is the one that needs you. A deleted thing is a faint point, so nothing else moves.</Chapter>
      <Row label="States">
        <Fig width={330} caption="Lit (the brightest drawn as starlight), hollow, ringed with its tag, gone, and a small companion">
          <NightBox width={330} height={188}>
            <Constellation seed={12} stars={everyState} width={330} height={188} options={{ labels: "all", links: "named", pad: [26, 60, 30, 60], size: 1.14, line: 1.1, maxLine: 74 }} subject="Every state a star can have" />
          </NightBox>
        </Fig>
        <Fig width={330} caption="A tag that cannot be pressed is glass, never gold">
          <NightBox width={330} height={188}>
            <Constellation seed={SEEDS.christmas} stars={christmasThings()} width={330} height={188} options={{ ...PRESETS.home.options, links: undefined }} />
          </NightBox>
        </Fig>
        <Fig width={330} caption="Nothing yet: a plan with no stars">
          <NightBox width={330} height={188}>
            <Constellation seed={1} stars={[]} width={330} height={188} options={PRESETS.home.options} />
          </NightBox>
        </Fig>
      </Row>
      <Row label="Sizes">
        <Fig width={53} caption="53: the strip">
          <NightBox width={53} height={50} className="rounded-[10px]">
            <ConstellationFigure seed={SEEDS.christmas} stars={allLit(christmasThings())} {...PRESETS.strip} />
          </NightBox>
        </Fig>
        <Fig width={92} caption="92: a thumbnail">
          <NightBox width={92} height={92}>
            <ConstellationFigure seed={SEEDS.christmas} stars={christmasThings()} {...PRESETS.thumbnail} />
          </NightBox>
        </Fig>
        <Fig width={112} caption="112 by 76: the after-card">
          <NightBox width={112} height={76}>
            <ConstellationFigure seed={SEEDS.christmas} stars={christmasThings()} {...PRESETS.after} />
          </NightBox>
        </Fig>
        <Fig width={166} caption="166 by 112: travel day, all lit">
          <NightBox width={166} height={112}>
            <ConstellationFigure seed={SEEDS.christmas} stars={allLit(christmasThings())} {...PRESETS.leave} />
          </NightBox>
        </Fig>
        <Fig width={174} caption="174 by 104: kept, in the gallery (22 people)">
          <NightBox width={174} height={104}>
            <ConstellationFigure seed={KEPT[1].seed} stars={KEPT[1].stars} {...PRESETS.past} />
          </NightBox>
        </Fig>
        <Fig width={330} caption="330 by 188: Home">
          <NightBox width={330} height={188}>
            <Constellation seed={SEEDS.christmas} stars={christmasThings()} {...PRESETS.home} caption="Each thing you book lights a star." />
          </NightBox>
        </Fig>
        <Fig width={390} caption="390 by 228: a cover">
          <NightBox width={390} height={228}>
            <Constellation seed={SEEDS.christmas} stars={christmasThings()} {...PRESETS.cover} />
          </NightBox>
        </Fig>
      </Row>
      <Row label="">
        <Fig width={358} caption="358 by 196: an invitation">
          <NightBox width={358} height={196}>
            <Constellation seed={SEEDS.christmas} stars={christmasPeople({ viewer: "tom" })} {...PRESETS.invitation} yours="Yours" />
          </NightBox>
        </Fig>
        <Fig width={358} caption="358 by 272: the newest kept figure">
          <NightBox width={358} height={272}>
            <Constellation seed={SEEDS.christmas} stars={christmasPeople({ tom: "lit", ben: "lit" })} {...PRESETS.kept} />
          </NightBox>
        </Fig>
        <Fig width={432} caption="432 by 222: the keepsake card">
          <NightBox width={432} height={222}>
            <Constellation seed={SEEDS.christmas} stars={christmasPeople({ tom: "lit", ben: "lit" })} {...PRESETS.keepsake} />
          </NightBox>
        </Fig>
      </Row>
      <Row label="How many">
        {[1, 3, 10, 14, 30].map((n) => (
          <Fig key={n} width={330} caption={`${n} ${n === 1 ? "thing" : "things"}`}>
            <NightBox width={330} height={188}>
              <Constellation seed={SEEDS.christmas} stars={proofThings(SEEDS.christmas, n, n === 1 ? 0 : n <= 3 ? 1 : 3)} {...PRESETS.home} />
            </NightBox>
          </Fig>
        ))}
        <Fig width={330} caption="40 people">
          <NightBox width={330} height={188}>
            <Constellation seed={5} stars={proofPeople(5, 40, 9, 28)} width={330} height={188} options={{ ...PRESETS.invitation.options, pad: [16, 40, 20, 40] }} yours="Yours" />
          </NightBox>
        </Fig>
      </Row>
      <Row label="It draws itself">
        <Fig width={390} caption="The first time a figure scrolls into view it draws itself: lit stars in order, each line after its star, then the rest. With reduced motion it is simply complete.">
          <NightBox width={390} height={228}>
            <Constellation seed={SEEDS.christmas} stars={christmasThings()} {...PRESETS.cover} draw />
          </NightBox>
        </Fig>
        <Fig width={358} caption={<>Go on to the <b>proof sheets</b> for the generators at their extremes, and to <b>Your sky</b> for what is kept.</>}>
          <div className="flex flex-wrap gap-2">
            <Button href="/dev/sky/proof-constellations" iconEnd={ArrowRight}>
              Constellations
            </Button>
            <Button href="/dev/sky/proof-skies" iconEnd={ArrowRight}>
              Skies
            </Button>
            <Button href="/dev/sky/your-sky" iconEnd={ArrowRight}>
              Your sky
            </Button>
          </div>
        </Fig>
      </Row>
    </GalleryPage>
  );
}
