import { Constellation, ConstellationFigure } from "@/components/sky";
import { PRESETS, figureFrame, type ConstellationOptions, type ConstellationStar, type StarState } from "@/lib/constellation";
import { Chapter, Fig, GalleryNav, NightBox, Row } from "../parts";
import { NAMES, christmasThings, proofPeople, proofThings } from "../samples";
import { notFound } from "next/navigation";

// /dev/sky/proof-constellations: the design's proof sheet "Constellations, at their extremes"
// (design-final/proof-constellations.png), drawn again from the app's own components, row for
// row and box for box, to hold beside the original.

type Settings = Partial<Omit<ConstellationOptions, "width" | "height" | "seed" | "stars">>;
const HOME: Settings = PRESETS.home.options;
const COVER: Settings = PRESETS.cover.options;
const GUEST: Settings = { ...PRESETS.invitation.options, labels: "all" };
const KEPT: Settings = { ...PRESETS.kept.options, labels: "all" };
const L: StarState = "lit";
const D: StarState = "hollow";
const N: StarState = "next";
const XMAS_MAGS = [1, 2, 2, 2, 2, 3, 2, 2, 3, 3] as const;
const xmasPeople = (states: StarState[], you?: number): ConstellationStar[] => states.map((state, i) => ({ id: `p${i}`, name: NAMES[i], state, mag: XMAS_MAGS[i], ...(you === i ? { you: true } : {}) }));

function Picture({ w, h, seed, stars, options, caption, frame, text }: { w: number; h: number; seed: number; stars: ConstellationStar[]; options: Settings; caption?: string; frame?: ConstellationOptions["frame"]; text?: React.ReactNode }) {
  return (
    <Fig width={w} caption={text}>
      <NightBox width={w} height={h}>
        <Constellation seed={seed} stars={stars} width={w} height={h} options={options} caption={caption} frame={frame} yours="Yours" list={false} />
      </NightBox>
    </Fig>
  );
}

export default function ProofConstellationsPage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="min-w-full bg-[#E4E7F0] px-4 pt-6 pb-14 dark:bg-bg rail:w-max rail:px-14 rail:pt-12">
      <GalleryNav current="/dev/sky/proof-constellations" />
      <h1 className="moment mt-2 text-[34px] leading-[1.1] text-ink">Constellations, at their extremes</h1>
      <p className="mt-2 max-w-[760px] text-17 text-ink-2">Every picture below comes from the app’s own layout (src/lib/constellation). Lit is a yes. Hollow is not yet. Hollow with a ring is the one that needs you.</p>

      <Chapter title="One plan, one figure">Hartley Family Christmas, seed 26. The planner’s view reads its ten things off the first ten slots. The guests’ view reads its nine people off the first nine slots of the same shape. What is kept, and what the family is sent, is that same figure with everything lit. A trip has one silhouette whoever is looking.</Chapter>
      <Row label="One plan">
        <Picture w={390} h={228} seed={26} stars={christmasThings()} options={COVER} text={<><b>Lydia’s view:</b> ten things, three left</>} />
        <Picture w={358} h={196} seed={26} stars={xmasPeople([L, L, L, L, L, L, L, N, D], 7)} options={GUEST} text={<><b>Tom’s view:</b> nine people, seven coming. His own star is ringed and says “You”</>} />
        <Picture w={358} h={272} seed={26} stars={xmasPeople([L, L, L, L, L, L, L, L, L])} options={KEPT} text={<><b>Kept in her sky, and sent to the family:</b> everyone who came</>} />
        <Picture w={358} h={272} seed={26} stars={xmasPeople([L, L, L, L, L, L, L, L, D])} options={KEPT} text={<><b>If Ben could not come:</b> a kept figure shows only who came. Nothing is ever kept hollow</>} />
      </Row>

      <Chapter title="A figure never moves">The figure is fitted to its box once, from its shape alone, and stays there. As things are settled, the star that was hollow comes on, its lines turn gold, and the gold tag goes to the next star. Nothing else changes place. The tag sits beside its star if there is a clean seat, then out on a leader line, then in the lane along the bottom, then carrying the name alone.</Chapter>
      <Row label="Home">
        <Picture w={330} h={188} seed={26} stars={christmasThings([L, L, N, L, L, D, L, D, L, L])} options={HOME} caption="Each thing you book lights a star." text={<><b>3 left.</b> The car is first</>} />
        <Picture w={330} h={188} seed={26} stars={christmasThings([L, L, L, L, L, D, L, N, L, L])} options={HOME} caption="Eight stars lit. Two to go." text={<><b>2 left.</b> The tag takes the lane and the caption gives way</>} />
        <Picture w={330} h={188} seed={26} stars={christmasThings([L, L, L, L, L, N, L, L, L, L])} options={HOME} caption="Nine stars lit. One to go." text={<b>1 left</b>} />
        <Picture w={330} h={188} seed={26} stars={christmasThings([L, L, L, L, L, L, L, L, L, L])} options={HOME} caption="Every star is lit." text={<b>All set</b>} />
      </Row>
      <Row label="A cover">
        <Picture w={390} h={228} seed={26} stars={christmasThings([L, L, N, L, L, D, L, D, L, L])} options={COVER} text={<b>3 left</b>} />
        <Picture w={390} h={228} seed={26} stars={christmasThings([L, L, L, L, L, D, L, N, L, L])} options={COVER} text={<b>2 left</b>} />
        <Picture w={390} h={228} seed={26} stars={christmasThings([L, L, L, L, L, N, L, L, L, L])} options={COVER} text={<b>1 left</b>} />
      </Row>

      <Chapter title="Things to arrange: 3, 6, 10, 12, 20 and 30">One generator, five different plans. Read along a row: each column is the same plan growing, and its figure never rearranges, it only gains stars. Shown at the size of the card on Home (330 by 188), where only the star that needs you carries a name. Past twelve, new stars are small companions; the figure keeps its main shape.</Chapter>
      {[26, 7, 3, 14, 41].map((seed, r) => (
        <Row key={seed} label={`Plan ${r + 1}`} className="flex-nowrap">
          {[3, 6, 10, 12, 20, 30].map((n) => {
            const left = n <= 3 ? 1 : n <= 6 ? 2 : 3;
            return <Picture key={n} w={330} h={188} seed={seed} stars={proofThings(seed, n, left)} options={HOME} caption="Each thing you book lights a star." text={r === 0 ? <><b>{n} things</b>, {left} left</> : undefined} />;
          })}
        </Row>
      ))}

      <Chapter title="At the size of a trip’s cover, with the names of what is left">The cover names only the stars that are still hollow, at 15px. Those, and the gold tag, are the only things in the picture that can be pressed; a lit star never is. A name never lies across a gold line, a star or another name, and never sits nearer to another star than to its own. If its only seat lies over a dotted line, the dots stop under it. One that cannot sit cleanly is left off the picture and stays in the list underneath.</Chapter>
      <Row label="Cover" className="flex-nowrap">
        {(
          [
            [3, 1],
            [10, 3],
            [12, 4],
            [20, 3],
            [30, 5],
          ] as const
        ).map(([n, left]) => (
          <Picture key={n} w={390} h={228} seed={26} stars={proofThings(26, n, left)} options={COVER} text={<><b>{n} things</b>, {left} left</>} />
        ))}
      </Row>

      <Chapter title="People: 1, 3, 9, 14, 22 and 40">A guest list is the same figure, read by person, on the page the guests see. Up to twelve people there is a name beside every star; the guest who is looking has their own star ringed, with “You” in a glass tag (it names them; it cannot be pressed). Past twelve the figure simply keeps growing and only your own star is named. One person is a single star: the brand’s own north star.</Chapter>
      <Row label="Guests">
        <Picture w={358} h={196} seed={20} stars={proofPeople(20, 1, 0, 0)} options={GUEST} text={<b>Just you</b>} />
        <Picture w={358} h={196} seed={20} stars={proofPeople(20, 3, 1, 2)} options={GUEST} text={<><b>3 people</b>, 2 coming</>} />
        <Picture w={358} h={196} seed={26} stars={proofPeople(26, 9, 2, 7)} options={GUEST} text={<><b>9 people</b>, 7 coming</>} />
      </Row>
      <Row label="">
        <Picture w={358} h={196} seed={7} stars={proofPeople(7, 14, 3, 9)} options={{ ...GUEST, labels: "auto" }} text={<><b>14 people</b>, 11 coming</>} />
        <Picture w={358} h={196} seed={3} stars={proofPeople(3, 22, 4, 15)} options={{ ...GUEST, labels: "auto" }} text={<><b>22 people</b>, 18 coming</>} />
        <Picture w={358} h={196} seed={5} stars={proofPeople(5, 40, 9, 28)} options={{ ...GUEST, labels: "auto" }} text={<><b>40 people</b>, 31 coming</>} />
      </Row>

      <Chapter title="The same figure at every size">A trip’s constellation is also its mark. Small, it loses its names and keeps its shape.</Chapter>
      <Row label="Sizes">
        <Fig width={56} caption="56">
          <NightBox width={56} height={56}>
            <ConstellationFigure seed={26} stars={proofThings(26, 10, 3)} width={56} height={56} options={{ pad: [8, 8, 8, 8], size: 0.3 }} />
          </NightBox>
        </Fig>
        <Fig width={92} caption="92">
          <NightBox width={92} height={92}>
            <ConstellationFigure seed={26} stars={proofThings(26, 10, 3)} width={92} height={92} options={{ pad: [10, 10, 10, 10], size: 0.4 }} />
          </NightBox>
        </Fig>
        <Fig width={159} caption="travel day, all lit">
          <NightBox width={159} height={112}>
            <ConstellationFigure seed={26} stars={proofThings(26, 10, 0)} width={159} height={112} options={PRESETS.leave.options} />
          </NightBox>
        </Fig>
        <Picture w={330} h={188} seed={26} stars={proofThings(26, 10, 3)} options={HOME} caption="Each thing you book lights a star." text="330: the card on Home" />
        <Picture w={390} h={228} seed={26} stars={proofThings(26, 10, 3)} options={COVER} text="390: a trip’s cover" />
        <Fig width={176} caption="kept in Your sky: 22 people">
          <NightBox width={176} height={104}>
            <ConstellationFigure seed={3} stars={proofThings(3, 22, 0)} width={176} height={104} options={PRESETS.past.options} />
          </NightBox>
        </Fig>
      </Row>

      <Chapter title="A figure never reshapes">Each thing keeps the slot it was given the day it was added. Delete one and its star fades to a faint point; everything else stays where it was. Add one and it joins at the end.</Chapter>
      <Row label="One plan">
        <Picture w={390} h={208} seed={26} stars={proofThings(26, 10, 3)} options={{ labels: "all", labelSize: 13, pad: [18, 56, 20, 56], maxLine: 74, size: 1.08 }} text={<><b>Ten things</b>, every one named</>} />
        <Picture w={390} h={208} seed={26} stars={proofThings(26, 10, 3, { gone: 3 })} frame={figureFrame(26, 10).frame} options={{ labels: "all", labelSize: 13, pad: [18, 56, 20, 56], maxLine: 74, size: 1.08 }} text={<><b>“Rides” deleted.</b> No other star has moved</>} />
        <Picture w={390} h={208} seed={26} stars={proofThings(26, 11, 4)} options={{ labels: "all", labelSize: 13, pad: [18, 56, 20, 56], maxLine: 74, size: 1.08 }} text={<><b>“Park tickets” added.</b> The frame makes room; every star keeps its neighbours</>} />
      </Row>

      <Chapter title="Hard names">A long name is cut at 18 letters with an ellipsis (the full name is always in the list underneath). Names are escaped, so an ampersand or an angle bracket is just text.</Chapter>
      <Row label="Names">
        <Picture
          w={390}
          h={208}
          seed={9}
          stars={proofThings(9, 6, 2, { names: ["International travel insurance", "Rental car with three child seats", "Tom & Jerry’s <b>bar</b>", "Stay", "Groceries", "Dinner at Mom & Dad’s"] })}
          options={{ labels: "all", labelSize: 13, links: "named", bleed: 14, pad: [18, 60, 20, 60], maxLine: 74, size: 1.08 }}
        />
        <Picture
          w={390}
          h={208}
          seed={20}
          stars={proofPeople(20, 9, 2, 7, { names: ["Bartholomew-Alexander", "Nora", "Elsie", "Wilhelmina", "Ruth", "Dale", "Megan", "Tom & Co", "Ben"] })}
          options={{ labels: "all", labelSize: 15, youWord: "You", pad: [16, 56, 16, 56], maxLine: 64, size: 1.05 }}
        />
      </Row>
    </main>
  );
}
