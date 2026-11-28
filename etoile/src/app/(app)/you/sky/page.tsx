import { ArrowLeft, ArrowRight } from "lucide-react";
import type { Metadata, Route } from "next";
import { Suspense } from "react";
import { YourSky, YourSkyEmpty } from "@/components/sky";
import { Button, RoundButton } from "@/components/ui/button";
import { loadKeptTrips } from "@/features/home/kept";
import { listPlans } from "@/features/plans/queries";
import { requireUser } from "@/lib/auth";
import { countWord } from "@/lib/constellation";
import { requestNow } from "@/lib/request";
import { skyPlace } from "@/lib/sky";

export const metadata: Metadata = { title: "Your sky" };

// Your sky (DESIGN.md section 7, "Your sky"; drawn in 7-signature.png and, empty, in
// states.png): every trip that is over, kept as its constellation, over the sky of home.
// <YourSky> and <YourSkyEmpty> are whole screens: they bring their own <main>, the tabs step
// aside and the page behind the column is night. So there is no <Page> here.
//
// Not here yet: the one button, "Send it to the family" (the picture it sends is
// keepsakeSvg() in src/components/sky/keepsake-image.ts; sending is the screens' to wire), the
// true thing from that night's sky beside "Nine of us.", and the "Welcome home" greeting on
// the morning after a trip.

export default function YourSkyPage() {
  return (
    <Suspense fallback={<main aria-busy="true" className="min-h-dvh" />}>
      <Kept />
    </Suspense>
  );
}

async function Kept() {
  const user = await requireUser("/you/sky");
  const now = await requestNow();
  const home = skyPlace(user.home);
  const back = <RoundButton kind="glass" icon={ArrowLeft} label="Back to You" href="/you" />;
  const { trips, total } = await loadKeptTrips(user, { now, limit: 24 });

  if (trips.length === 0) {
    const coming = (await listPlans(user, { now })).find((plan) => plan.status === "upcoming" || plan.status === "in_progress");
    const days = coming?.daysToGo ?? null;
    return (
      <YourSkyEmpty
        home={home}
        back={back}
        action={
          coming ? (
            <Button kind="light" size="main" href={`/plans/${coming.id}` as Route} iconEnd={ArrowRight}>
              Open {coming.title}
            </Button>
          ) : (
            <Button kind="light" size="main" href="/plans/new" iconEnd={ArrowRight}>
              Plan something new
            </Button>
          )
        }
      >
        When a trip is over, its constellation is kept here for good.
        {coming ? ` Your first one is ${coming.title}${days !== null && days > 0 ? `, ${days} ${days === 1 ? "day" : "days"} away` : ""}.` : ""}
      </YourSkyEmpty>
    );
  }

  const [newest, ...earlier] = trips;
  return (
    <YourSky
      home={home}
      back={back}
      title="Your sky"
      newest={{
        name: newest.name,
        where: newest.where,
        seed: newest.seed,
        stars: newest.stars,
        // who came, for a get-together; a trip of her own never counts or names anybody
        facts: newest.who ? `${newest.who}.` : undefined,
      }}
      earlierTitle={total > 1 ? `That makes ${countWord(total).toLowerCase()}.` : undefined}
      earlier={earlier}
    />
  );
}
