import { ArrowRight, CalendarClock, Car, Share, Sun } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { AppShell } from "@/components/shell/app-shell";
import { Page } from "@/components/shell/page";
import { ClockPane, HomePlate, PlanThumbnail, SmallSky, WorldClock, YourSkyStrip } from "@/components/sky";
import { Button, MoreButton } from "@/components/ui/button";
import { PageCard } from "@/components/ui/card";
import { NoteRow, PlanRow, RowList } from "@/components/ui/rows";
import { ScreenTitle, Section, SectionHead } from "@/components/ui/section";
import { Status, type StatusKind } from "@/components/ui/status";
import { Tiles, ToolTile } from "@/components/ui/tile";
import { toolMeta } from "@/components/ui/tools";
import { starCaption } from "@/lib/constellation";
import type { PlanTool } from "@/lib/templates";
import { HOME_TZ, KEPT, NOW, PLACES, SEEDS, WHEN, christmasPeople, christmasThings, kickoffThings, reading } from "../samples";
import { notFound } from "next/navigation";

// /dev/sky/home: the whole of Home, as drawn (1-home.png, home-1024.png, home-1280.png,
// home-desktop.png, home-dark.png), built from the system and nothing else, inside the real
// shell. It is the picture to hold beside those drawings, and the pattern the Home screen
// itself follows (src/features/home/home.tsx): the same parts in the same order, with a
// person's own plans in them. Clocks are held at the drawn moment.
//
// The layout: one column on a phone; one wide column from 960; from 1340 two columns, where
// the plate stands beside the clocks, the bookings beside everything on the right, and Your
// sky follows the bookings (<Page roomy>, and the wide: classes on each part below).

const TRIP = "/dev/sky/trip" as Route;
const HEADS_UP = "/dev/kit" as Route;
const CLOCKS = "/dev/sky/clocks" as Route;

const TILES: [PlanTool, StatusKind, string][] = [
  ["flights", "done", "All 9 booked"],
  ["stay", "done", "Booked: Lakeside house"],
  ["car", "next", "Needs you"],
  ["rides", "done", "Airport pickup planned"],
  ["food", "going", "2 deliveries set, groceries to go"],
  ["send-ahead", "done", "1 box on its way, arrives Dec 21"],
];

export default function SkyHomePage() {
  // Not served in production. Each page says so itself: a layout's guard alone answers 404 but
  // still renders the page beside it, and its content would ship in the response.
  if (process.env.NODE_ENV === "production") notFound();
  const stars = christmasThings();
  return (
    <AppShell>
      <Page roomy>
        <ScreenTitle roomy title="Good afternoon, Lydia.">
          Two things need you. First, <strong>a rental car for Christmas.</strong>
        </ScreenTitle>

        <HomePlate
          className="mt-3.5 rail:mt-7 wide:col-start-1"
          place={PLACES.orlando}
          night={WHEN.christmasFirstNight}
          seed={SEEDS.christmas}
          stars={stars}
          href={TRIP}
          name="Hartley Family Christmas"
          where="Orlando, Florida · Dec 19–27"
          meta="9 people · 23 days to go"
          left="3 things left"
          caption={starCaption(stars, { explain: true })}
          subject="Your Christmas trip as a constellation"
          roomy
          headingId="h-hero"
          action={
            <Button kind="light" size="main" roomy href={TRIP} icon={Car} iconEnd={ArrowRight}>
              Find a minivan
            </Button>
          }
        />

        <Section gap="roomy" className="wide:col-start-2 wide:mt-7" aria-labelledby="h-clock">
          <SectionHead roomy id="h-clock" title="World clock" link={{ href: CLOCKS, label: "Change places" }} className="wide:mb-2 wide:min-h-[38px]" />
          <WorldClock roomy>
            <ClockPane place={PLACES.minneapolis} home homeTz={HOME_TZ} who="You and the girls" reading={reading("Light snow", 27)} now={NOW} frozen href={CLOCKS} />
            <ClockPane place={PLACES.orlando} homeTz={HOME_TZ} who="All nine of you, Dec 19" reading={reading("Clear", 74)} now={NOW} frozen href={CLOCKS} />
            <ClockPane place={PLACES.london} homeTz={HOME_TZ} who="Megan" reading={reading("Light rain", 46)} now={NOW} frozen href={CLOCKS} />
            <ClockPane place={PLACES.tokyo} homeTz={HOME_TZ} who="Ben" reading={reading("A few clouds", 48)} now={NOW} frozen href={CLOCKS} />
          </WorldClock>
        </Section>

        <Section gap="roomy" className="wide:col-start-1" aria-labelledby="h-next">
          <SectionHead roomy id="h-next" title="Bookings for Christmas" link={{ href: TRIP, label: "Open trip" }} />
          <Tiles roomy>
            {TILES.map(([key, status, words]) => {
              const tool = toolMeta(key);
              return <ToolTile key={key} href={TRIP} icon={tool.icon} name={tool.name} status={status} words={words} />;
            })}
          </Tiles>
          <MoreButton href={TRIP} className="mt-3">
            See everything for this trip
          </MoreButton>
        </Section>

        {/* from 1340 these three run down the right-hand column, beside the bookings and Your sky */}
        <div className="wide:col-start-2 wide:row-span-2">
          <Section gap="roomy" aria-labelledby="h-heads">
            <SectionHead roomy id="h-heads" title="Heads up" link={{ href: HEADS_UP, label: "See all" }} />
            <RowList>
              <NoteRow
                href={HEADS_UP}
                lead={
                  <SmallSky place={PLACES.orlando} at="2026-12-23T22:20:00Z">
                    <Car strokeWidth={2} aria-hidden="true" />
                  </SmallSky>
                }
              >
                <strong>Wed Dec 23 is the worst day to drive.</strong> Leave before 10 AM or after 8 PM.
              </NoteRow>
              <NoteRow href={TRIP} icon={CalendarClock} next>
                <strong>Book the minivan by Dec 5.</strong> Holiday rentals sell out.
              </NoteRow>
              <NoteRow
                href={HEADS_UP}
                lead={
                  <SmallSky place={PLACES.orlando} at="2026-12-23T17:00:00Z">
                    <Sun strokeWidth={2} aria-hidden="true" />
                  </SmallSky>
                }
              >
                <strong>Orlando in late December</strong> is usually 73 and sunny.
              </NoteRow>
            </RowList>
          </Section>

          <Section gap="roomy" aria-labelledby="h-site">
            <SectionHead roomy id="h-site" title="The family’s page" />
            <PageCard
              roomy
              thumb={
                <Link href={"/dev/sky/page" as Route} aria-label="Open the family’s page" className="flex-none rounded-chip">
                  <PlanThumbnail size="page" roomy place={{ ...PLACES.orlando, extras: { house: true, lights: true } }} night={WHEN.christmasEve} seed={SEEDS.christmas} stars={christmasPeople()} />
                </Link>
              }
              address="etoile.app/hartley-christmas"
              status={<Status kind="going">7 of 9 have replied</Status>}
              action={
                <Button kind="soft" icon={Share} href={"/dev/sky/page" as Route}>
                  Share
                </Button>
              }
            />
          </Section>

          <Section gap="roomy" aria-labelledby="h-also">
            <SectionHead roomy id="h-also" title="Also coming up" />
            <PlanRow
              href={TRIP}
              thumb={<PlanThumbnail place={PLACES.austin} night={WHEN.kickoffFirstNight} seed={SEEDS.kickoff} stars={kickoffThings()} />}
              name="Q1 Sales Kickoff"
              where="Austin · Jan 12–15"
              status={<Status kind="next">3 people still need flights</Status>}
            />
          </Section>
        </div>

        <Section gap="roomy" className="wide:col-start-1" aria-labelledby="h-sky">
          <SectionHead roomy id="h-sky" title="Your sky" link={{ href: "/dev/sky/your-sky" as Route, label: "Open" }} />
          <YourSkyStrip href={"/dev/sky/your-sky" as Route} home={PLACES.minneapolis} trips={KEPT} roomy>
            <b>Six trips so far.</b> Every trip you finish is kept here. Christmas will be the seventh.
          </YourSkyStrip>
        </Section>
      </Page>
    </AppShell>
  );
}
