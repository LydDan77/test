import { Share } from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Wordmark } from "@/components/brand/mark";
import { PlanThumbnail } from "@/components/sky";
import { Button } from "@/components/ui/button";
import { PageCard } from "@/components/ui/card";
import { ShareOrCopyButton } from "@/components/ui/share-or-copy";
import { Status } from "@/components/ui/status";
import { PLACES, SEEDS, WHEN, christmasPeople } from "../../sky/samples";
import { Group, Row, Specimen } from "../parts";

export const metadata: Metadata = { title: "The kit: Home and travel day" };

// /dev/kit/home: the one part Home and Travel day added to the system, in every use.
//
//   <ShareOrCopyButton>  (src/components/ui/share-or-copy.tsx)
//
// It is the system's <Button> with one behaviour: on a phone it opens the phone's own share
// sheet; where there is none it copies the same words and says so on the button for a moment.
// Everything else on Home and Travel day is built from parts that were already here: see the
// whole of Home at /dev/sky/home, and the real screens at "/" (add the etoile_now cookie, or
// `node scripts/shot.mjs / --days 23`, for Travel day).
//
// Not served in production.

const KIT = "/dev/kit" as Route;

export default function KitHomePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto w-full max-w-[1100px] px-4 pt-6 pb-24 rail:px-8">
      <div className="flex items-center justify-between gap-4">
        <Wordmark />
        <Link href={KIT} className="inline-flex min-h-11 items-center text-15 font-bold underline decoration-star-ink decoration-2 underline-offset-4">
          The whole kit
        </Link>
      </div>
      <h1 className="moment mt-3 text-32">Home and travel day</h1>
      <p className="mt-1.5 max-w-[44rem] text-18 text-ink-2">
        One part was added for these two screens: a button that sends something on to other people. <strong className="text-ink">Press them: on a computer each copies; on a phone each opens the share sheet.</strong>
      </p>

      <Group
        id="share"
        title="Share, or copy"
        note="A page’s address, or a short message, sent the way she already sends things. With no share sheet it copies the same words and the button says “Copied” for a moment (a screen reader hears it too). It keeps its width when its words change, so nothing beside it moves."
      >
        <Specimen label="A page’s address" note="“Share” on the family’s page card. It sends the address of the page; nothing else rides along.">
          <Row>
            <ShareOrCopyButton icon="share" title="Hartley Family Christmas" path="/hartley-christmas">
              Share
            </ShareOrCopyButton>
            <ShareOrCopyButton icon="share" title="Hartley Family Christmas" path="/hartley-christmas" copied="Link copied">
              Share the page
            </ShareOrCopyButton>
          </Row>
        </Specimen>

        <Specimen label="A message" sky note="“Tell everyone: 9:30” on travel day’s plate: the one white button of the screen. It sends one sentence, and the page’s address when the page is up.">
          <ShareOrCopyButton kind="light" size="main" icon="send" title="Hartley Family Christmas" text="We’re leaving home at 9:30 AM for our 11:45 AM flight (DL 1482). We land in Orlando at 4:00 PM." path="/hartley-christmas">
            Tell everyone: 9:30
          </ShareOrCopyButton>
        </Specimen>

        <Specimen label="Where it stands: the family’s page, on Home" note="The card is the system’s own (<PageCard>); only its button is new. Before the page is shared the button is an ordinary link to the Share page tool instead.">
          <PageCard
            thumb={
              <Link href={KIT} aria-label="Open the family’s page" className="flex-none rounded-chip">
                <PlanThumbnail size="page" place={{ ...PLACES.orlando, extras: { house: true, lights: true } }} night={WHEN.christmasEve} seed={SEEDS.christmas} stars={christmasPeople()} />
              </Link>
            }
            address="etoile.app/hartley-christmas"
            status={<Status kind="going">7 of 9 have replied</Status>}
            action={
              <ShareOrCopyButton icon="share" title="Hartley Family Christmas" path="/hartley-christmas">
                Share
              </ShareOrCopyButton>
            }
          />
        </Specimen>

        <Specimen label="Beside the plain button it is built on" note="Same height, same pill, same icon size: it is a <Button>, so every kind and size of button can be one.">
          <Row>
            <Button icon={Share}>Share</Button>
            <ShareOrCopyButton icon="share" title="A trip" path="/a-trip">
              Share
            </ShareOrCopyButton>
            <ShareOrCopyButton kind="outline" icon="send" title="A trip" text="We land at 4:00 PM.">
              Tell everyone
            </ShareOrCopyButton>
          </Row>
        </Specimen>
      </Group>
    </main>
  );
}
