import { ArrowLeft, ArrowRight, RotateCw } from "lucide-react";
import type { Route } from "next";
import { unstable_rethrow } from "next/navigation";
import { CornerLink, MoonDot, YourSky, YourSkyEmpty } from "@/components/sky";
import { Button, RoundButton } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { countWord } from "@/lib/constellation";
import { requestNow } from "@/lib/request";
import { skyPlace } from "@/lib/sky";
import { KEPT_BUCKET, keptNoteKey, type AfterTrip, type Keepsake } from "./keep";
import { loadYourSky, YOUR_SKY_LIMIT, type YourSkyData } from "./queries";
import { SendKeepsake } from "./send-keepsake";

// Your sky (DESIGN.md section 7, "Your sky"; drawn in 7-signature.png and, empty, in
// states.png): every trip that is over, kept as its constellation, over the sky of home.
//
//   <Suspense fallback={<YourSkyLoading />}><YourSkyScreen /></Suspense>
//
// <YourSky> and <YourSkyEmpty> are whole screens: they bring their own <main>, the tabs step
// aside and the page behind the column is night. So there is no <Page> here.
//
// Sky for looking, paper for doing: this screen holds one white button ("Send it to the
// family", for a get-together), the round glass buttons in its corners, every kept trip as one
// link, and one small underlined link when money is still owed. Everything else that is left
// to wrap up after a trip is a note in Heads up, on paper.

const BACK = <RoundButton kind="glass" icon={ArrowLeft} label="Back to You" href="/you" />;

/** Before her sky is known: night at once, and nothing that could turn out to be wrong. */
export function YourSkyLoading() {
  return (
    <YourSkyEmpty home={skyPlace({ name: "home", tz: "UTC" }, { kind: "none" })} back={BACK} kicker="" title="Your sky">
      <span role="status">Opening your sky…</span>
    </YourSkyEmpty>
  );
}

export async function YourSkyScreen() {
  const user = await requireUser("/you/sky");
  const now = await requestNow();
  const home = skyPlace(user.home);

  let sky: YourSkyData;
  try {
    sky = await loadYourSky(user, { now });
  } catch (error) {
    // redirect() and notFound() travel as errors: let those through.
    unstable_rethrow(error);
    console.error("[your sky] could not be opened:", error instanceof Error ? error.message : error);
    return <YourSkyFailed home={home} />;
  }

  return <YourSkyView sky={sky} />;
}

/** Her sky could not be read: what happened, what is safe, and one button to try again. Still night, never a blank page. */
export function YourSkyFailed({ home }: { home: ReturnType<typeof skyPlace> }) {
  return (
    <YourSkyEmpty
      home={home}
      back={BACK}
      kicker="Your kept trips are safe."
      title="We couldn’t open your sky just now."
      action={
        <Button kind="light" size="main" href="/you/sky" icon={RotateCw}>
          Try again
        </Button>
      }
    >
      <span role="alert">Nothing was lost: every trip you finished is still kept. It usually works again in a moment.</span>
    </YourSkyEmpty>
  );
}

/**
 * The screen, from what loadYourSky() gave. It loads nothing, so the gallery can show it in
 * every state (/dev/kit/heads-up/your-sky).
 */
export function YourSkyView({ sky }: { sky: YourSkyData }) {
  const { newest, after, home } = sky;
  if (!newest) return <Empty home={home} coming={sky.coming} />;

  const picture = `/plans/${newest.id}/keepsake`;
  // In the week after, sending the picture also puts its Heads up note away.
  const done = after ? { key: keptNoteKey(newest.id), bucket: KEPT_BUCKET } : undefined;
  const sender = { src: picture, title: newest.name, line: newest.line, fileName: newest.fileName, label: newest.send.label, done };
  const wrapUp = wrapUpLines(after);
  const note = (
    <>
      {newest.send.offered ? newest.send.note : null}
      {wrapUp}
    </>
  );

  return (
    <YourSky
      home={home}
      back={BACK}
      // "only if she asks": the picture of any kept trip can be had from the corner
      share={<SendKeepsake corner {...sender} />}
      kicker={after?.headline ? after.kicker : undefined}
      title={after?.headline ?? "Your sky"}
      newest={{
        name: newest.name,
        where: newest.where,
        seed: newest.seed,
        stars: newest.stars,
        subject: `The constellation of ${newest.name}, kept`,
        facts: <Facts keepsake={newest} />,
      }}
      // The one white button is for a get-together. A trip of her own keeps the section only for what is left to wrap up.
      send={newest.send.offered ? <SendKeepsake {...sender} /> : wrapUp ? <></> : undefined}
      sendNote={newest.send.offered || wrapUp ? note : undefined}
      earlierTitle={sky.total > 1 ? `That makes ${countWord(sky.total).toLowerCase()}.` : undefined}
      earlierLead={
        sky.notShown > 0
          ? `Every trip you finish is kept here for good. These are the newest ${YOUR_SKY_LIMIT}. Tap one to open it again.`
          : "Every trip you finish is kept here for good. Tap one to open it again."
      }
      earlier={sky.earlier}
    />
  );
}

/** The line of facts: who came, then one true thing from that night's sky. The small moon stands between them on a bright night. */
function Facts({ keepsake }: { keepsake: Keepsake }) {
  const bright = keepsake.moon === "full moon" || keepsake.moon === "nearly full moon";
  if (keepsake.facts.length === 0) return null;
  if (keepsake.facts.length === 1) return <>{keepsake.facts[0]}</>;
  return (
    <>
      {keepsake.facts[0]} {bright ? <MoonDot /> : null}
      {keepsake.facts[1]}
    </>
  );
}

/** What is left to wrap up in the week after, as one or two quiet sentences; money carries its one small link, on a line of its own. */
function wrapUpLines(after: AfterTrip | null) {
  if (!after || (!after.money && !after.page)) return null;
  const link = after.money?.action;
  return (
    <>
      <span className="mt-3 block">{[after.page?.text, after.money?.text].filter(Boolean).join(" ")}</span>
      {link ? (
        <span className="block">
          <CornerLink href={link.href}>{link.label}</CornerLink>
        </span>
      ) : null}
    </>
  );
}

/** Before the first trip is over: what will be kept here, when the first one arrives, and one button to that trip. */
function Empty({ home, coming }: { home: ReturnType<typeof skyPlace>; coming: YourSkyData["coming"] }) {
  const days = coming?.daysToGo ?? null;
  const when = days === null ? "" : days > 1 ? `, ${days} days away` : days === 1 ? ", tomorrow" : ", under way now";
  return (
    <YourSkyEmpty
      home={home}
      back={BACK}
      action={
        coming ? (
          <Button kind="light" size="main" href={`/plans/${coming.id}` as Route} iconEnd={ArrowRight}>
            {coming.title.length <= 26 ? `Open ${coming.title}` : "Open the trip"}
          </Button>
        ) : (
          <Button kind="light" size="main" href="/plans/new" iconEnd={ArrowRight}>
            Plan something new
          </Button>
        )
      }
    >
      When a trip is over, its constellation is kept here for good.
      {coming ? ` Your first one is ${coming.title}${when}.` : " Plan one, and this is where it will end up."}
    </YourSkyEmpty>
  );
}
