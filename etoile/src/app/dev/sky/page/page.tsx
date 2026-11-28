import { NowClock, PlacePicture, PlanThumbnail } from "@/components/sky";
import { InvitationDemo } from "../demos";
import { NOW, PLACES, SEEDS, WHEN, christmasPeople, reading } from "../samples";

// /dev/sky/page: the top of the family's page as the drawn one has it (5-page.png), to hold
// beside that picture: the invitation, "Right now in Orlando", and the place picture.

export default function SkyInvitationPage() {
  return (
    <main className="mx-auto w-full max-w-[430px] pb-24">
      <InvitationDemo />
      <div className="relative -mt-7 rounded-t-sheet bg-bg px-4 pt-4 pb-10">
        <NowClock place={PLACES.orlando} reading={reading("Clear", 74)} now={NOW} frozen />
        <h2 className="mt-7 mb-1.5 flex min-h-11 items-center text-20 font-bold text-ink">Where we’re staying</h2>
        <div className="overflow-hidden rounded-card bg-surface shadow-card">
          <PlacePicture place={{ ...PLACES.orlando, extras: { house: 1.7, houseX: 0.4 } }} noon={WHEN.christmasNoon} />
          <div className="p-4">
            <h3 className="moment text-24 text-ink">Lakeside house</h3>
            <p className="mt-1 text-17 text-ink-2">Right on the lake, with room for all nine of us.</p>
          </div>
        </div>
        <h2 className="mt-7 mb-1.5 flex min-h-11 items-center text-20 font-bold text-ink">The family’s page, as a card</h2>
        <div className="flex gap-4 rounded-card bg-surface p-3.5 shadow-card">
          <PlanThumbnail size="page" place={{ ...PLACES.orlando, extras: { house: true, lights: true } }} night={WHEN.christmasEve} seed={SEEDS.christmas} stars={christmasPeople()} label="The family’s page" />
          <p className="font-code pt-1 text-15 font-medium text-ink">etoile.app/lafond-christmas</p>
        </div>
      </div>
    </main>
  );
}
