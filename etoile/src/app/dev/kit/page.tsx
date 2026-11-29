import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bell,
  CalendarCheck,
  CalendarClock,
  Car,
  ClipboardPaste,
  CloudOff,
  Gift,
  House,
  Luggage,
  MapPin,
  MessageCircle,
  Navigation,
  Newspaper,
  Package,
  Pizza,
  Plane,
  PlaneLanding,
  PlaneTakeoff,
  RotateCw,
  Search,
  Send,
  Share,
  ShoppingBasket,
  Sun,
  Sunset,
  UsersRound,
  Utensils,
  WandSparkles,
  Waves,
  X,
  Check,
  Undo2,
} from "lucide-react";
import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Mark, Wordmark } from "@/components/brand/mark";
import { ShellNavPreview } from "@/components/shell/chrome";
import { PaperOverCover } from "@/components/shell/page";
import { BrandLink, MeLink, TopBarFrame } from "@/components/shell/top-bar";
import { Avatar, AvatarStack, tintAt } from "@/components/ui/avatar";
import { Bubble } from "@/components/ui/bubble";
import { FirstRunPlate, PlacePicture, PlanThumbnail, SkyStill, SmallSky } from "@/components/sky";
import { Button, ButtonPair, ChangeButton, MoreButton, RoundButton } from "@/components/ui/button";
import { AskCard, Card, ItemCard, PageCard, PictureCard, WhoCard } from "@/components/ui/card";
import { Checkbox, RadioCards, Segmented, Switch } from "@/components/ui/choice-inputs";
import { CopyChip } from "@/components/ui/copy-chip";
import { DateInput, FieldStack, MoneyInput, Select, TextArea, TextInput, TimeInput } from "@/components/ui/field";
import { Assure, FlowBar, FlowIntro, PasteCard, Steps } from "@/components/ui/flow";
import { NumberStepper } from "@/components/ui/number-stepper";
import { AirportField, PlaceField } from "@/components/ui/place-field";
import {
  BringRow,
  ChoiceRow,
  DateBlock,
  DayRow,
  LookList,
  LookRow,
  NoteRow,
  NowLine,
  PeopleGrid,
  PersonCell,
  PlanRow,
  RowList,
  StopNote,
  StopRow,
  WhereRow,
  WhoIsList,
  WhoIsRow,
} from "@/components/ui/rows";
import { ClosingLine, Lead, ScreenTitle, Section, SectionHead, SectionSub } from "@/components/ui/section";
import { Answer, SheetPaper } from "@/components/ui/sheet-paper";
import { StarGlyph } from "@/components/ui/star-glyph";
import { EmptyState, ErrorState, Loading, Skeleton, SkeletonCard, SkeletonRows, SkeletonTiles, SkeletonTitle } from "@/components/ui/states";
import { Status, StatusShape, type StatusKind } from "@/components/ui/status";
import { FromNowTag, GlassTag, Hint, Mono, Tag } from "@/components/ui/tag";
import { ThemeChoice } from "@/components/ui/theme-choice";
import { Tiles, ToolTile } from "@/components/ui/tile";
import { Time } from "@/components/ui/time";
import { ToastPill } from "@/components/ui/toast";
import { toolMeta } from "@/components/ui/tools";
import { allLit, pendingStars } from "@/lib/constellation";
import { SKY_PRESETS, placeOptions } from "@/lib/sky";
import type { PlanTool } from "@/lib/templates";
import { PLACES, SEEDS, WHEN, christmasPeople, christmasThings, kickoffThings } from "../sky/samples";
import { BusyDemo, ControlledChoices, DeleteSheetDemo, HeldChoicesDemo, PlaceSheetDemo, SheetDemo, ToastDemo } from "./demos";
import { Group, Row, Specimen, Stack } from "./parts";

export const metadata: Metadata = { title: "The kit" };

// /dev/kit: every component of the design system, in every state, on paper and (for the few
// things that may stand on one) on a sky. It is how to learn the system and how to check it:
// open it at 390 and at 1440, in light and in dark (node scripts/shot.mjs /dev/kit --signed-out).
// Grouped as DESIGN.md section 7. Not served in production.
//
// The sample content is the design's own: the Hartley family's Christmas in Orlando.

const HERE = "/dev/kit" as Route;

const GROUPS = [
  ["type", "Type and colour"],
  ["brand", "Brand"],
  ["buttons", "Buttons"],
  ["status", "Status"],
  ["tiles", "Tiles"],
  ["cards", "Cards"],
  ["page-cards", "Cards of a shared page"],
  ["rows", "List rows"],
  ["flow", "A guided flow"],
  ["sheet", "Sheet"],
  ["shell", "Top bar and tabs"],
  ["inputs", "Inputs"],
  ["chips", "Chips and tags"],
  ["toast", "Toast"],
  ["states", "Empty, loading, errors"],
  ["time", "Time"],
  ["headings", "Headings"],
] as const;

const SWATCHES: { name: string; className: string; note: string; ring?: boolean }[] = [
  { name: "bg", className: "bg-bg", note: "The page", ring: true },
  { name: "surface", className: "bg-surface", note: "Cards, tiles, sheets", ring: true },
  { name: "surface-2", className: "bg-surface-2", note: "Quiet fills" },
  { name: "surface-3", className: "bg-surface-3", note: "Tracks, the grabber" },
  { name: "line", className: "bg-line", note: "Hairlines" },
  { name: "ink", className: "bg-ink", note: "Text, ticks" },
  { name: "ink-2", className: "bg-ink-2", note: "Supporting text" },
  { name: "ink-3", className: "bg-ink-3", note: "The quietest text" },
  { name: "primary", className: "bg-primary", note: "The main button" },
  { name: "star", className: "bg-star", note: "A lit star; the gold circle" },
  { name: "star-ink", className: "bg-star-ink", note: "Starlight on paper; focus" },
  { name: "next-bg", className: "bg-next-bg edge-next", note: "The glow behind what needs you" },
  { name: "next-ink", className: "bg-next-ink", note: "Words on the glow" },
  { name: "plate", className: "bg-plate", note: "A plate’s fallback night" },
  { name: "tint-gold", className: "bg-tint-gold", note: "Initials" },
  { name: "tint-dawn", className: "bg-tint-dawn", note: "Initials" },
  { name: "tint-day", className: "bg-tint-day", note: "Initials" },
  { name: "tint-dusk", className: "bg-tint-dusk", note: "Initials" },
];

const SCALE: { token: string; className: string; sample: string; use: string }[] = [
  { token: "text-13", className: "text-13 font-bold", sample: "Tab labels, kickers", use: "13 · 600, 700 · the smallest allowed" },
  { token: "text-15", className: "text-15 font-semibold", sample: "Supporting lines, statuses", use: "15 · 400, 600, 700" },
  { token: "text-17", className: "text-17", sample: "Body, buttons, row titles", use: "17 · 400, 700" },
  { token: "text-18", className: "text-18", sample: "The one sentence under a title", use: "18 · 400, 700" },
  { token: "text-20", className: "text-20 font-bold", sample: "Section headings", use: "20 · 700" },
  { token: "text-24", className: "moment text-24", sample: "Names on cards", use: "24 · Fraunces 500" },
  { token: "text-28", className: "moment text-28", sample: "3 things left", use: "28 · Fraunces 500" },
  { token: "text-32", className: "moment text-32", sample: "Good afternoon, Lydia.", use: "32 · Fraunces 500" },
  { token: "text-40", className: "tabular text-40 font-semibold tracking-[-0.025em]", sample: "2:41", use: "40 · Figtree 600 · the time on a clock" },
  { token: "text-56", className: "tabular text-56 font-semibold tracking-[-0.025em]", sample: "9:30", use: "56 · Figtree 600 · the one big time" },
];

type TileSample = { tool: PlanTool; status: StatusKind; words: string };
const CHRISTMAS: TileSample[] = [
  { tool: "flights", status: "done", words: "All 9 booked" },
  { tool: "stay", status: "done", words: "Booked: Lakeside house" },
  { tool: "car", status: "next", words: "Needs you" },
  { tool: "rides", status: "done", words: "Airport pickup planned" },
  { tool: "food", status: "going", words: "2 deliveries set, groceries to go" },
  { tool: "send-ahead", status: "done", words: "1 box on its way, arrives Dec 21" },
  { tool: "people", status: "going", words: "7 of 9 have replied" },
  { tool: "schedule", status: "done", words: "5 things planned" },
  { tool: "money", status: "plain", words: "$4,280 so far" },
  { tool: "page", status: "done", words: "Live" },
];

const FAMILY = [
  { name: "Lydia", coming: true, you: true },
  { name: "Nora", coming: true },
  { name: "Elsie", coming: true },
  { name: "June", coming: true },
  { name: "Ruth", coming: true },
  { name: "Dale", coming: true },
  { name: "Megan", coming: true },
  { name: "Tom", coming: false },
  { name: "Ben", coming: false },
];

// Sat Dec 19, 2026 in Minneapolis and Orlando.
const AT_930 = "2026-12-19T15:30:00Z"; // 9:30 AM in Minneapolis
const AT_1630 = "2026-12-19T21:30:00Z"; // 4:30 PM in Orlando
const HOME_TZ = "America/Chicago";
const THERE_TZ = "America/New_York";
const AS_12H = { timeStyle: "12h", militaryStyle: "1441", show24hEverywhere: false } as const;
const AS_24H = { timeStyle: "24h", militaryStyle: "14:41", show24hEverywhere: false } as const;
const WITH_COLON = { timeStyle: "12h_with_24h", militaryStyle: "14:41", show24hEverywhere: false } as const;
const EVERYWHERE = { timeStyle: "12h_with_24h", militaryStyle: "1441", show24hEverywhere: true } as const;

export default function KitPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <main className="mx-auto w-full max-w-[430px] px-4 pt-[env(safe-area-inset-top)] pb-24 rail:max-w-[1128px] rail:px-12 rail:pt-6">
      <header className="flex h-[52px] items-center justify-between">
        <BrandLink />
        <Tag>Not in production</Tag>
      </header>
      <ScreenTitle title="The kit">Every part of the design system, in every state. <strong>Build screens from these, and add to them rather than styling one-off markup.</strong></ScreenTitle>
      <p className="mt-3 max-w-[44rem] text-15 text-ink-2">
        The rules are in DESIGN.md and, in short form, in the design section of AGENTS.md. Look at this page at 390 and at 1440 wide, in light and in dark. Four
        whole screens, built only from these parts, to hold against the drawings:
      </p>
      <nav aria-label="Whole screens" className="mt-3 flex flex-wrap gap-2">
        <KitLink href="/dev/kit/flow">A guided flow</KitLink>
        <KitLink href="/dev/kit/flow?sheet=1">With its sheet open</KitLink>
        <KitLink href="/dev/kit/flow?state=form">A form with a mistake</KitLink>
        <KitLink href="/dev/kit/flow?state=error">Something went wrong</KitLink>
        <KitLink href="/dev/kit/focus">Where the keyboard goes</KitLink>
      </nav>
      <p className="mt-6 text-13 font-bold text-ink-3">On this page</p>
      <nav aria-label="Groups" className="mt-2 flex flex-wrap gap-2">
        {GROUPS.map(([id, title]) => (
          <a key={id} href={`#${id}`} className="inline-flex min-h-11 items-center rounded-pill bg-surface-2 px-4 text-15 font-bold text-ink">
            {title}
          </a>
        ))}
      </nav>

      {/* ------------------------------------------------------------------ type and colour */}
      <Group id="type" title="Type and colour" note="Three colours carry the interface: night, snow and starlight. Two families and a mono, ten sizes, steps of four. If a screen needs an eleventh size or a fourth colour, the screen is wrong.">
        <Specimen label="Colour tokens" wide note="Every one switches with the theme, so components need no dark: variants. Type them as bg-surface, text-ink-2, border-line.">
          <ul className="grid grid-cols-2 gap-x-4 gap-y-3 rail:grid-cols-6">
            {SWATCHES.map((swatch) => (
              <li key={swatch.name} className="min-w-0">
                <span className={`block h-14 rounded-chip ${swatch.className} ${swatch.ring ? "edge" : ""}`} />
                <span className="mt-1.5 block font-code text-13 font-medium">{swatch.name}</span>
                <span className="block text-13 text-ink-2">{swatch.note}</span>
              </li>
            ))}
          </ul>
        </Specimen>
        <Specimen label="The ten sizes" wide>
          <ul className="divide-y divide-line">
            {SCALE.map((size) => (
              <li key={size.token} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-2.5">
                <span className={size.className}>{size.sample}</span>
                <span className="font-code text-13 font-medium text-ink-2">
                  {size.token} · {size.use}
                </span>
              </li>
            ))}
          </ul>
        </Specimen>
        <Specimen label="Three faces" note="Fraunces is for moments, at 20px and up: the greeting, a trip’s name, the question in a step. A label, a status, a button or a paragraph is Figtree. The mono is for the 24-hour time and web addresses.">
          <Stack>
            <p className="moment text-28">A moment, in Fraunces.</p>
            <p className="moment text-28 font-normal italic">A kept trip, in its italic.</p>
            <p className="text-17">Everything you read and press, in Figtree.</p>
            <p>
              <Mono>1441 · etoile.app/hartley-christmas</Mono>
            </p>
          </Stack>
        </Specimen>
        <Specimen label="Shape and depth" note="Radii: 28 a sheet, 24 a card, 20 a tile, 14 a field or a small picture, a pill for buttons and tags. Paper has a shadow and no border; in dark the shadow becomes a 1px light edge.">
          <div className="grid grid-cols-3 gap-3 text-center text-13 font-bold text-ink-2">
            <span className="grid h-20 place-items-center rounded-card bg-surface shadow-card">card</span>
            <span className="grid h-20 place-items-center rounded-tile bg-surface shadow-card">tile</span>
            <span className="grid h-20 place-items-center rounded-chip bg-surface shadow-card">chip</span>
            <span className="grid h-20 place-items-center rounded-card bg-plate text-on-plate-2 shadow-sky">sky</span>
            <span className="grid h-20 place-items-center rounded-t-sheet bg-surface shadow-float">sheet</span>
            <span className="grid h-11 place-items-center self-center rounded-pill bg-surface shadow-float">pill</span>
          </div>
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ brand */}
      <Group id="brand" title="Brand" note="The mark is the logo, not a status. It stands with the wordmark, before a guest’s greeting, and before the one closing line at the foot of a screen, and nowhere else. Never use it, or any lone sparkle, as decoration.">
        <Specimen label="Mark and wordmark">
          <Row className="gap-6">
            <Wordmark />
            <Wordmark size="l" />
          </Row>
          <Row className="mt-4 gap-6">
            <Mark size="s" />
            <Mark />
            <Mark size="l" />
          </Row>
        </Specimen>
        <Specimen label="Mark and wordmark" sky>
          <Row className="gap-6">
            <Wordmark onNight />
            <Mark size="s" onNight />
            <Mark onNight />
          </Row>
        </Specimen>
        <Specimen label="The first plate" note="The mark drawn large and lit, on a plate’s sky just after sunset: what a person sees before they have a constellation of their own, on the landing page and on Home on their first day (<FirstRunPlate>, src/components/sky).">
          <FirstRunPlate place={PLACES.minneapolis} night={WHEN.firstRunTonight} />
        </Specimen>
        <Specimen label="The two stars that may leave the sky" note="The ringed star beside the words “needs you” and in a flow bar; the lit star in a toast, on a guest’s “You’re coming” button and in a flow bar. No others: not a bullet, a rating, a badge or a loading mark.">
          <Row className="gap-5">
            <StarGlyph kind="next" className="size-6" />
            <StarGlyph kind="lit" className="size-[26px]" />
            <span className="grid size-11 place-items-center rounded-chip bg-plate">
              <StarGlyph kind="next" onNight className="size-[26px]" />
            </span>
            <span className="grid size-11 place-items-center rounded-chip bg-plate">
              <StarGlyph kind="lit" onNight className="size-[26px]" />
            </span>
          </Row>
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ buttons */}
      <Group id="buttons" title="Buttons" note="A button says what will happen (“Find a minivan”, “Tell everyone: 9:30”), never “Submit” or “OK”. One filled button per screen; everything else is quieter. Pressed, a button eases to 97%.">
        <Specimen label="Main, on paper" note="56 tall, full width, 18px. The one action of a step or form.">
          <Stack>
            <Button kind="primary" size="main">
              Save the booking
            </Button>
            <Button kind="primary" size="main" icon={RotateCw}>
              Try again
            </Button>
            <Button kind="soft" size="main" iconEnd={ArrowUpRight}>
              Try Expedia instead
            </Button>
          </Stack>
        </Specimen>
        <Specimen label="Main, and glass" sky note="White on a sky, with its own soft shadow. One glass button may sit beside it, for the other answer (<ButtonPair>). After a guest replies the white button itself turns to glass and carries the lit star.">
          <Stack>
            <Button kind="light" size="main" icon={Car} iconEnd={ArrowRight}>
              Find a minivan
            </Button>
            <ButtonPair>
              <Button kind="light" size="pair">
                I’m coming
              </Button>
              <Button kind="glass" size="pair">
                Can’t make it
              </Button>
            </ButtonPair>
            <ButtonPair replied>
              <Button kind="glass" size="pair" aria-pressed="true" lead={<StarGlyph kind="lit" className="size-[26px]" />}>
                You’re coming
              </Button>
              <Button kind="glass" size="pair">
                Change reply
              </Button>
            </ButtonPair>
          </Stack>
        </Specimen>
        <Specimen label="A card’s own action, and quieter ones" note="52 tall. Primary only on the gold “needs you” card. Soft for “Nudge them”, “Share”, “Get directions”. Outline for “Paste confirmation”.">
          <Row>
            <Button kind="primary" iconEnd={ArrowRight}>
              Find a minivan
            </Button>
            <Button kind="soft" icon={Send}>
              Nudge them
            </Button>
            <Button kind="soft" icon={Share}>
              Share
            </Button>
            <Button kind="outline" icon={ClipboardPaste}>
              Paste confirmation
            </Button>
          </Row>
        </Specimen>
        <Specimen label="As a link, to another site, full width" note="Give a button an href and it is a link. With `external` it opens in a new tab.">
          <Stack>
            <Row>
              <Button kind="soft" href={HERE} iconEnd={ArrowRight}>
                Book their flights
              </Button>
              <Button kind="soft" href="https://example.com/" external iconEnd={ArrowUpRight}>
                See cars on Kayak
              </Button>
            </Row>
            <Button kind="soft" block icon={MapPin}>
              Get directions
            </Button>
          </Stack>
        </Specimen>
        <Specimen label="Disabled" note="A flat fill, quiet words, no shadow.">
          <Stack>
            <Button kind="primary" size="main" disabled>
              Save the booking
            </Button>
            <Row>
              <Button kind="soft" disabled icon={Send}>
                Nudge them
              </Button>
              <Button kind="outline" disabled>
                Paste confirmation
              </Button>
            </Row>
          </Stack>
        </Specimen>
        <Specimen label="Busy" note="The button keeps its size, says what is happening and ignores presses. No spinners. Press the second one to see it change.">
          <Stack>
            <Button kind="primary" size="main" busy busyLabel="Opening Kayak…">
              Find a minivan
            </Button>
            <BusyDemo />
          </Stack>
        </Specimen>
        <Specimen label="Words that do not fit wrap inside the button">
          <div className="max-w-[240px]">
            <Button kind="primary" size="main" iconEnd={ArrowRight}>
              Order groceries for arrival night
            </Button>
          </div>
        </Specimen>
        <Specimen label="Change, round, more">
          <Stack>
            <Row>
              <ChangeButton what="pick up" />
              <RoundButton icon={ArrowLeft} label="Back to the trip" />
              <RoundButton icon={X} label="Close" />
              <RoundButton icon={Share} label="Share this trip" />
            </Row>
            <MoreButton>See everything for this trip</MoreButton>
          </Stack>
        </Specimen>
        <Specimen label="Round" sky note="In the top corners of a cover or of Your sky: back, share.">
          <div className="flex justify-between">
            <RoundButton kind="glass" icon={ArrowLeft} label="Back to Home" />
            <RoundButton kind="glass" icon={Share} label="Share this trip" />
          </div>
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ status */}
      <Group id="status" title="Status" note="A word plus a shape. Never colour alone, never a shape alone. For a thing in a plan, lit means a tick and a tick means lit. Paper only: in a sky the same thing is a star.">
        <Specimen label="The six kinds">
          <Stack>
            <Status kind="done">All 9 booked</Status>
            <Status kind="going">7 of 9 have replied</Status>
            <Status kind="wait">Team dinner not booked yet</Status>
            <Status kind="none">Not needed</Status>
            <Status kind="plain">$4,280 so far</Status>
            <Status kind="next">Needs you</Status>
          </Stack>
        </Specimen>
        <Specimen label="Small, and wrapping" note="13px under a name, in a kicker, on a stop. Long words wrap beside the shape.">
          <Stack>
            <Status kind="done" size="s">
              Coming
            </Status>
            <Status kind="wait" size="s">
              No reply yet
            </Status>
            <Status kind="next" size="s" center>
              Car · needs you
            </Status>
            <div className="max-w-[180px]">
              <Status kind="going">2 deliveries set, groceries to go</Status>
            </div>
          </Stack>
        </Specimen>
        <Specimen label="The shapes">
          <Row className="gap-5">
            {(["done", "going", "wait", "none", "next"] as const).map((kind) => (
              <StatusShape key={kind} kind={kind} className="size-6" />
            ))}
          </Row>
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ tiles */}
      <Group id="tiles" title="Tiles" note="A tool: its icon, its plain name, and where it stands as a word plus a shape. The whole tile is one link. The ten tools, always in this order. One tile is gold: the tool that holds the plan’s next thing.">
        <Specimen label="Everything for this trip">
          <Tiles>
            {CHRISTMAS.map((sample) => {
              const tool = toolMeta(sample.tool);
              return <ToolTile key={tool.key} href={HERE} icon={tool.icon} name={tool.name} status={sample.status} words={sample.words} />;
            })}
          </Tiles>
        </Specimen>
        <Specimen label="Other states" note="Not started, not needed, some of it settled, and just done (a gold edge that fades over 1.6 seconds; reload to see it).">
          <Tiles>
            <ToolTile href={HERE} icon={Utensils} name="Food" status="wait" words="Team dinner not booked yet" />
            <ToolTile href={HERE} icon={Car} name="Car" status="none" words="Not needed" />
            <ToolTile href={HERE} icon={Plane} name="Flights" status="next" words="11 of 14 booked. Needs you" />
            <ToolTile href={HERE} icon={Car} name="Car" status="done" words="Booked: a minivan" fresh />
          </Tiles>
          <MoreButton href={HERE} className="mt-3">
            See everything for this trip
          </MoreButton>
        </Specimen>
        <Specimen label="Three to a row" wide note="Home’s wide layout (<Tiles roomy>): three to a row and 16 apart from 960 wide.">
          <Tiles roomy>
            {CHRISTMAS.slice(0, 6).map((sample) => {
              const tool = toolMeta(sample.tool);
              return <ToolTile key={tool.key} href={HERE} icon={tool.icon} name={tool.name} status={sample.status} words={sample.words} />;
            })}
          </Tiles>
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ cards */}
      <Group id="cards" title="Cards" note="Paper on the page: white, radius 24, 16 padding. One card per screen is gold: the first thing that needs you. A second thing that needs you, and anything that is only a suggestion, is a white card with a soft button.">
        <Specimen label="What is left on a trip">
          <Stack>
            <ItemCard
              next
              icon={Car}
              kicker="Car"
              title="Find the minivan."
              sub="Book by Dec 5. Holiday rentals sell out."
              action={
                <Button kind="primary" href={HERE} iconEnd={ArrowRight}>
                  Find a minivan
                </Button>
              }
            />
            <ItemCard
              icon={UsersRound}
              kicker="Who’s coming"
              title="Tom and Ben haven’t replied."
              sub="We’ll text each of them the link. Ben’s waits until it’s morning in Tokyo."
              action={
                <Button kind="soft" icon={Send}>
                  Nudge them
                </Button>
              }
            />
            <ItemCard
              icon={ShoppingBasket}
              kicker="Food"
              title="Order groceries for arrival night."
              sub="Ordering opens Dec 12."
              action={
                <Button kind="soft" icon={Bell}>
                  Remind me Dec 12
                </Button>
              }
            />
          </Stack>
        </Specimen>
        <Specimen label="On Heads up" note="Every item also says why she is seeing it and where it came from.">
          <Stack className="gap-2.5">
            <ItemCard
              as="article"
              next
              icon={Car}
              title="Book the minivan by Dec 5."
              text="Holiday rentals in Orlando sell out."
              why="For your Christmas trip"
              from="From today’s rental prices"
              action={
                <Button kind="primary" href={HERE} iconEnd={ArrowRight}>
                  Find a minivan
                </Button>
              }
            />
            <ItemCard
              as="article"
              icon={Plane}
              title="3 people still need flights for the kickoff."
              text="Priya, Marcus and Dana. Fares to Austin usually go up after Dec 15."
              why="For the Q1 Sales Kickoff, Jan 12–15"
              from="From this week’s fares to Austin"
              action={
                <Button kind="soft" href={HERE} iconEnd={ArrowRight}>
                  Book their flights
                </Button>
              }
            />
            <ItemCard as="article" icon={Gift} title="Ship the gift box by Dec 10 so it arrives Dec 21." why="For Send ahead, on your Christmas trip" from="From UPS holiday shipping times" action={<Button kind="soft" icon={Package}>Send it ahead</Button>} />
            <ItemCard as="article" icon={Newspaper} title="Airlines add extra flights to Florida for the holidays" why="Because you’re flying to Orlando" from="Associated Press, 2 hours ago" />
          </Stack>
        </Specimen>
        <Specimen label="A plain card, and the next real event" note="When every star is lit the list goes away and the next real event is the only card.">
          <Stack>
            <Card>
              <p className="text-17">A card holds one thing. Paper has a shadow and no border.</p>
            </Card>
            <ItemCard align="center" icon={PlaneTakeoff} title="You leave Saturday at 9:30 AM." sub="We’ll remind you the night before." />
            <ItemCard
              icon={Pizza}
              title="Pizza night: order it for 8:30 PM?"
              sub="Eight of you will be at the house by then. Ben lands at 9:40 PM, so save him a slice."
              action={
                <Button kind="soft" iconEnd={ArrowRight}>
                  Order pizza for 8:30
                </Button>
              }
            />
          </Stack>
        </Specimen>
      </Group>

      <Group id="page-cards" title="Cards of a shared page" note="The family’s page (and the team’s) is a web page for people who have never heard of the app: the same paper, no app chrome. These are its cards, and the card that stands for the page on Home.">
        <Specimen label="The family’s page, on Home" note="The thumbnail is the plan’s figure as its guests see it (<PlanThumbnail size=“page”>), and the picture of the stay is the place by day (<PlacePicture>), both from src/components/sky. An address with no hyphen still wraps inside its card.">
          <PageCard
            thumb={
              <Link href={HERE} aria-label="Open the family’s page" className="flex-none rounded-chip">
                <PlanThumbnail size="page" place={{ ...PLACES.orlando, extras: { house: true, lights: true } }} night={WHEN.christmasEve} seed={SEEDS.christmas} stars={christmasPeople()} />
              </Link>
            }
            address="etoile.app/hartley-christmas"
            status={<Status kind="going">7 of 9 have replied</Status>}
            action={
              <Button kind="soft" icon={Share}>
                Share
              </Button>
            }
          />
        </Specimen>
        <Specimen label="Where we’re staying">
          <PictureCard
            picture={<PlacePicture place={{ ...PLACES.orlando, extras: { house: 1.7, houseX: 0.4 } }} noon={WHEN.christmasNoon} />}
            title="Lakeside house"
            action={
              <Button kind="soft" block icon={Navigation}>
                Get directions
              </Button>
            }
          >
            Right on the lake, with room for all nine of us.
          </PictureCard>
        </Specimen>
        <Specimen label="Who’s coming, in a glance">
          <WhoCard people={FAMILY.map((person, index) => ({ name: person.name, tint: tintAt(index), waiting: !person.coming }))}>
            Lydia, Nora, Elsie, June, Ruth, Dale and Megan are coming. Still waiting on Tom and Ben.
          </WhoCard>
        </Specimen>
        <Specimen label="A question, and the foot of the page">
          <AskCard
            title="Questions?"
            action={
              <Button kind="soft" icon={MessageCircle}>
                Text Lydia
              </Button>
            }
          >
            Text Lydia.
          </AskCard>
          <ClosingLine quiet mark={<Mark size="s" />}>
            Made with Étoile
          </ClosingLine>
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ rows */}
      <Group id="rows" title="List rows" note="Rows sit inside one card, separated by a hairline, each at least 72 tall. A row leads with a picture, then one bold line and one quieter line. If the row does something, its button or chevron is inside it.">
        <Specimen label="Short notes" note="A note about a place leads with a small sky (<SmallSky>, src/components/sky): that place’s sky at the moment the note is about, behind a white icon. The note about the thing that needs you leads with the gold circle.">
          <RowList>
            <NoteRow
              href={HERE}
              lead={
                <SmallSky place={PLACES.orlando} at="2026-12-23T22:20:00Z">
                  <Car strokeWidth={2} aria-hidden="true" />
                </SmallSky>
              }
            >
              <strong>Wed Dec 23 is the worst day to drive.</strong> Leave before 10&nbsp;AM or after 8&nbsp;PM.
            </NoteRow>
            <NoteRow href={HERE} icon={CalendarClock} next>
              <strong>Book the minivan by Dec&nbsp;5.</strong> Holiday rentals sell out.
            </NoteRow>
            <NoteRow href={HERE} icon={Sun}>
              <strong>Orlando in late December</strong> is usually 73 and sunny.
            </NoteRow>
          </RowList>
        </Specimen>
        <Specimen label="Days of the plan">
          <RowList as="ol">
            <DayRow weekday="Sat" date="Dec 19" title="Everyone arrives" sub="Pizza night" icon={Pizza} />
            <DayRow weekday="Thu" date="Dec 24" title="Christmas Eve dinner" sub="6:00 PM" icon={Utensils} />
            <DayRow weekday="Fri" date="Dec 25" title="Christmas morning" sub="Brunch at 10:00 AM" icon={Gift} />
            <DayRow weekday="Sat" date="Dec 26" title="Beach day" icon={Waves} />
          </RowList>
        </Specimen>
        <Specimen label="Filled-in answers" note="“Here’s what we’ll look for”: what the app already knows, each with a Change pill, and the reason on its own row underneath.">
          <LookList>
            <LookRow icon={MapPin} label="Pick up" value="Orlando airport (MCO)" sub="Sat Dec 19, 4:30 PM" because="30 minutes after you land" becauseIcon={PlaneLanding} change={{ href: HERE }} />
            <LookRow icon={CalendarCheck} label="Drop off" value="Sun Dec 27, 9:00 AM" sub="Same place" change={{ href: HERE }} />
            <LookRow icon={Car} label="Car" value="A minivan, 7 seats" change={{ href: HERE }} />
          </LookList>
        </Specimen>
        <Specimen label="Things to bring" note="No star beside “What to bring”: a star is a yes to the plan.">
          <RowList as="ul">
            <BringRow title="Board games" status={<Status kind="done">Megan’s bringing these</Status>} />
            <BringRow title="Beach towels" status={<Status kind="done">Ruth’s bringing these</Status>} />
            <BringRow title="Christmas cookies" status={<Status kind="wait">Nobody yet</Status>} action={<Button kind="primary">I’ll bring it</Button>} />
          </RowList>
        </Specimen>
        <Specimen label="Stops on travel day" note="Each time stands on its own, so it is shown both ways. On paper: a sky never carries a list.">
          <RowList className="pr-1.5">
            <NowLine>
              <b>Now</b> 8:12 AM. You’re at home.
            </NowLine>
            <StopRow href={HERE} time={<Time at="2026-12-19T15:15:00Z" tz={HOME_TZ} variant="lockup" size="s" />} title="Your ride arrives" sub="One car for the four of you." />
            <StopRow
              href={HERE}
              time={<Time at="2026-12-19T17:45:00Z" tz={HOME_TZ} variant="lockup" size="s" />}
              title="Fly to Orlando"
              sub="Delta 1482 · Gate F6"
              tag={
                <Status kind="done" size="s">
                  On time, checked 8:05 AM
                </Status>
              }
            />
            <StopRow
              href={HERE}
              time={<Time at="2026-12-19T21:00:00Z" tz={THERE_TZ} variant="lockup" size="s" />}
              title="Land in Orlando"
              sub="3:00 PM at home. 76°, sunny."
              tag={<StopNote>Orlando time from here on</StopNote>}
            />
            <StopRow time={<Time at={AT_1630} tz={THERE_TZ} variant="lockup" size="s" />} title="Pick up the minivan" sub="Desk by baggage claim B." />
          </RowList>
        </Specimen>
        <Specimen label="Who’s where" note="At most three initials and a count; the names are always written out. The initials share one column, so every name starts on the same line.">
          <WhoIsList>
            <WhoIsRow people={[{ name: "Lydia" }, { name: "Nora" }, { name: "Elsie" }, { name: "June" }]} names="You, Nora, Elsie and June" status={<Status kind="wait">At home. Leaving 9:30 AM</Status>} />
            <WhoIsRow people={[{ name: "Megan", tint: "dawn" }]} names="Megan" status={<Status kind="going">In the air from London</Status>} asOf="British Airways, 8:05 AM" />
            <WhoIsRow people={[{ name: "Ruth", tint: "day" }, { name: "Dale", tint: "gold" }]} names="Ruth and Dale" status={<Status kind="going">Driving down from Atlanta</Status>} asOf="Ruth shared this at 7:40 AM" />
            <WhoIsRow people={[{ name: "Tom", tint: "dusk" }]} names="Tom" status={<Status kind="wait">Flies from Denver at 12:20 PM</Status>} />
          </WhoIsList>
        </Specimen>
        <Specimen label="People">
          <PeopleGrid>
            {FAMILY.map((person, index) => (
              <PersonCell
                key={person.name}
                name={person.name}
                you={person.you}
                tint={tintAt(index)}
                waiting={!person.coming}
                status={
                  <Status kind={person.coming ? "done" : "wait"} size="s">
                    {person.coming ? "Coming" : "No reply yet"}
                  </Status>
                }
              />
            ))}
          </PeopleGrid>
        </Specimen>
        <Specimen label="Places to search, and big choices" note="Each is its own card. A place to search ends with an out-arrow; a choice with a chevron.">
          <Stack className="gap-2.5">
            <WhereRow href="https://example.com/" external name="Kayak" sub="Compares all the rental companies" />
            <WhereRow href="https://example.com/" external name="Expedia" sub="Good if you want to add insurance" />
            <ChoiceRow href={HERE} icon={Luggage} title="A trip" sub="Flights, a place to stay, a car" />
            <ChoiceRow href={HERE} icon={House} title="A family get-together" sub="A page to share, who’s coming, what to bring" />
          </Stack>
        </Specimen>
        <Specimen label="Another plan, and the date block" note="The thumbnail is the plan’s own figure over its own horizon (<PlanThumbnail>, src/components/sky): no names, and its ring does not breathe. The third row is a plan whose things are still on their way: every star a faint point.">
          <Stack>
            <PlanRow href={HERE} thumb={<PlanThumbnail place={PLACES.austin} night={WHEN.kickoffFirstNight} seed={SEEDS.kickoff} stars={kickoffThings()} />} name="Q1 Sales Kickoff" where="Austin · Jan 12–15" status={<Status kind="next">3 people still need flights</Status>} />
            <PlanRow href={HERE} thumb={<PlanThumbnail place={PLACES.orlando} night={WHEN.christmasFirstNight} seed={SEEDS.christmas} stars={allLit(christmasThings())} />} name="Spring break" where="San Diego · Mar 20–27" status={<Status kind="done">All set</Status>} />
            <PlanRow href={HERE} thumb={<PlanThumbnail place={PLACES.minneapolis} night={WHEN.firstRunTonight} seed={9} stars={pendingStars(9, 8)} pending />} name="Duluth, July Fourth" where="Loading…" />
            <Row>
              <DateBlock weekday="Sat" date="Dec 19" />
              <DateBlock weekday="Thu" date="Dec 24" />
            </Row>
          </Stack>
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ flow */}
      <Group id="flow" title="A guided flow" note="One question per screen: the bar, the steps, the question, what this will change, what we already know, the choices or the field, a line of reassurance, a way out. The tab bar steps aside. The whole screen is <FlowScaffold>; these are its parts.">
        <Specimen label="The flow bar" note="The square of night holds the ringed star when this tool holds the plan’s next thing, the lit star when everything in it is settled, otherwise the tool’s own icon. The names start straight after the back button on every screen. The bar also names the browser’s tab: “Rental car · Hartley Family Christmas · Étoile”.">
          <Stack className="gap-1">
            {/* tab={false}: these are specimens, not this page's own bar, so they leave the browser tab's name alone */}
            <FlowBar tab={false} tool="Rental car" trip="Hartley Family Christmas" mark="next" backHref={HERE} closeHref={HERE} />
            <FlowBar tab={false} tool="Flights" trip="Hartley Family Christmas" mark="lit" backHref={HERE} closeHref={HERE} />
            <FlowBar tab={false} tool="Schedule" trip="Hartley Family Christmas" mark={toolMeta("schedule").icon} backHref={HERE} closeHref={HERE} />
            <FlowBar tab={false} tool="World clock" backHref={HERE} backLabel="Back to Home" closeHref={HERE} />
            <FlowBar tab={false} tool="Your name" backHref={HERE} backLabel="Back to You" />
          </Stack>
        </Specimen>
        <Specimen label="The steps" note="Done: an ink circle with a tick. Now: an ink circle with its number, in bold. To come: an outlined circle. The row stays one row: when the names would not all fit, only the current step keeps its name (a screen reader still hears them all).">
          <Stack className="gap-4">
            <Steps names={["Your trip", "Search", "Save it"]} step={1} />
            <Steps names={["Your trip", "Search", "Save it"]} step={2} />
            <Steps names={["Your trip", "Search", "Save it"]} step={3} />
            <Steps names={["Who", "When", "Where", "Tell them"]} step={3} />
          </Stack>
        </Specimen>
        <Specimen label="The steps, with names too long for one row" note="Shorter names are better (“Who lands · Rides · Tell them”). When they are long all the same, the row keeps its one line.">
          <Stack className="gap-4">
            <Steps names={["Who lands when", "Choose rides", "Tell everyone"]} step={1} />
            <Steps names={["Who lands when", "Choose rides", "Tell everyone"]} step={2} />
            <Steps names={["What you’re sending", "Where and when", "Get the label"]} step={3} />
            <Steps names={["Choose what shows", "Look it over", "Share"]} step={2} />
          </Stack>
        </Specimen>
        <Specimen label="The question">
          <FlowIntro title="Ready to search for your minivan." className="mt-0">
            We filled this in from your flights. Change anything that looks off.
          </FlowIntro>
        </Specimen>
        <Specimen label="Reassurance, and a way out">
          <Assure icon={Sunset} className="mt-0">
            Sunset is 5:33 PM that day, so you’ll drive to the house in daylight.
          </Assure>
          <Assure icon={WandSparkles}>The search opens already filled in. Just pick a car and book it there.</Assure>
          <PasteCard
            className="mt-5"
            title="Already booked it?"
            action={
              <Button kind="outline" icon={ClipboardPaste}>
                Paste confirmation
              </Button>
            }
          >
            Paste your confirmation and we’ll fill in the rest.
          </PasteCard>
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ sheet */}
      <Group id="sheet" title="Sheet" note="One question, asked over the screen: a kicker, the question, one sentence, at most three answers. The likely answer is first and filled with ink. No picture, no star. On a phone it rises from the bottom; from 960 wide it is a dialog in the middle. Three ways out without answering: the Close button in its corner, Escape, and the veil.">
        <Specimen label="Standing still">
          <SheetPaper closable kicker="Welcome back from Kayak" title="Did you book it?" sub="Tell us how it went and we’ll take it from here." className="motion:animate-none rail:motion:animate-none">
            <Answer likely icon={Check} title="Yes, I booked it" sub="Next: paste the confirmation" />
            <Answer icon={Search} title="Still looking" sub="We’ll keep your search ready" />
            <Answer icon={Undo2} title="Not this one" sub="Try Expedia or Turo instead" />
          </SheetPaper>
        </Specimen>
        <Specimen label="The real one" note="A modal dialog: the keyboard moves in, is held there, and returns to the button that opened it. The page behind does not scroll. This one starts on its first answer (focus=“first”): the likely answer does no harm.">
          <SheetDemo />
        </Specimen>
        <Specimen label="A question that removes something" note="The keyboard starts on the question itself (the default), never on “Yes”: a second press of Enter, or a key held a little long, deletes nothing.">
          <DeleteSheetDemo />
        </Specimen>
        <Specimen label="A sheet with a place field" note="It stands tall from the moment it opens, so the field is near the top and the list of places has the screen under it, above a phone’s keyboard. (Sign in to search.)">
          <PlaceSheetDemo />
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ shell */}
      <Group id="shell" title="Top bar and tabs" note="Five tabs, always the same: Home, Trips, New, Heads up, You. From 960 wide they become a rail with the wordmark above and “Plan something new” below, and the top bar keeps only the person’s initial. Heads up carries the number of things that need you; there is no badge at zero.">
        <Specimen label="The top bar">
          <TopBarFrame me={<MeLink name="Lydia" />} />
        </Specimen>
        <Specimen label="Paper over a cover" note="A trip’s screen and the family’s page open with a sky; the paper slides up over its last 28px (<PaperOverCover>, inside <Page bar={false} bleed>).">
          <div className="overflow-hidden rounded-card shadow-card">
            <div className="relative isolate h-28 bg-plate">
              <SkyStill width={398} height={112} labelled={false} options={{ ...placeOptions(PLACES.orlando), ...SKY_PRESETS.thumbnail, at: WHEN.christmasFirstNight }} />
            </div>
            <PaperOverCover className="px-4 pb-4 rail:px-4">
              <SectionHead title="3 things left" big />
              <SectionSub className="mb-0">Do these and Christmas is all set.</SectionSub>
            </PaperOverCover>
          </div>
        </Specimen>
        <Specimen label="The real shell" note="The first is the shell around a sample page, and a guided flow inside it, where the tabs step aside. Sign in to open the others.">
          <Row>
            <Button kind="soft" href={"/dev/kit/shell" as Route}>
              A sample page in the shell
            </Button>
            <Button kind="soft" href="/plans">
              Trips
            </Button>
            <Button kind="soft" href="/heads-up">
              Heads up
            </Button>
            <Button kind="soft" href="/you">
              You
            </Button>
          </Row>
        </Specimen>
        <Specimen label="The tabs, with Home current and two things that need you" wide bare note="At this window’s width: a tab bar under 960, a rail from 960.">
          {/* A transform makes this box the frame that the fixed bar is fixed to. */}
          <div className="relative h-[168px] overflow-hidden rounded-card bg-bg shadow-card [transform:translateZ(0)] rail:h-[440px]">
            <ShellNavPreview current="home" count={2} brand={<Wordmark size="l" />} />
          </div>
        </Specimen>
        <Specimen label="Heads up current, nothing needing you" wide bare>
          <div className="relative h-[168px] overflow-hidden rounded-card bg-bg shadow-card [transform:translateZ(0)] rail:h-[440px]">
            <ShellNavPreview current="heads-up" count={0} brand={<Wordmark size="l" />} />
          </div>
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ inputs */}
      <Group id="inputs" title="Inputs" note="Avoid a form: show the answer filled in with Change beside it. When typing is needed, one field per step where possible, never more than three. A mistake is explained under the field in a full sentence, with an icon and a heavier edge: never red, never colour alone.">
        <Specimen label="Text: empty, filled, optional, with a hint">
          <FieldStack>
            <TextInput label="Confirmation" name="kit-a" placeholder="K7QX2M" />
            <TextInput label="Confirmation" name="kit-b" defaultValue="K7QX2M" />
            <TextInput label="Who’s driving?" optional name="kit-c" placeholder="Name on the licence" />
            <TextInput label="Phone" type="tel" name="kit-d" placeholder="612 555 0143" hint="Only used to text you the night before." />
          </FieldStack>
        </Specimen>
        <Specimen label="Text: wrong, disabled, long">
          <FieldStack>
            <TextInput label="Confirmation" name="kit-e" defaultValue="Thanks for booking with us!" error="We couldn’t find a confirmation number in that. It’s usually six letters and numbers, like K7QX2M." />
            <TextInput label="Confirmation" name="kit-f" defaultValue="K7QX2M" disabled />
            <TextArea label="Paste your confirmation" name="kit-g" placeholder="The whole email is fine" hint="We’ll pull out the dates and the pickup spot." />
          </FieldStack>
        </Specimen>
        <Specimen label="A place, and an airport" note="They look the name up as you type (sign in first: the lookups answer only to a signed-in person) and hand back a PlaceRef. Down and Up move through the list, Enter chooses, Escape closes it.">
          <FieldStack>
            <PlaceField label="Where to?" name="kit-place" placeholder="Orlando" />
            <AirportField label="Flying into" name="kit-airport" placeholder="MSP" hint="A code, a city or part of the name." />
            <PlaceField label="Where to?" name="kit-place-2" placeholder="Orlando" error="Choose a place from the list, so we know its time zone." />
          </FieldStack>
        </Specimen>
        <Specimen label="Date, time, money, a long list">
          <FieldStack>
            <DateInput label="First day" name="kit-date" defaultValue="2026-12-19" />
            <TimeInput label="Pick-up time" name="kit-time" defaultValue="16:30" hint="Orlando time." />
            <MoneyInput label="What did it cost?" name="kit-money" defaultValue="412.80" />
            <MoneyInput label="What did it cost?" name="kit-money-2" currency="EUR" error="Enter one amount, like 412.80." defaultValue="412 for two" />
            <Select
              label="Country"
              name="kit-country"
              placeholder="Choose a country"
              defaultValue="US"
              options={[
                { value: "US", label: "United States" },
                { value: "CA", label: "Canada" },
                { value: "GB", label: "United Kingdom" },
                { value: "JP", label: "Japan" },
              ]}
            />
          </FieldStack>
        </Specimen>
        <Specimen label="One-tap choices" note="Big radio cards: the chosen one has a heavier edge and a tick, never colour alone. Arrow keys move between them.">
          <RadioCards
            label="How will Megan get to the house?"
            name="kit-ride"
            defaultValue="pickup"
            options={[
              { value: "pickup", title: "We’ll pick them up", sub: "Adds a stop to travel day", icon: Car },
              { value: "book", title: "Book them a car", sub: "Opens Uber or Lyft, filled in", icon: toolMeta("rides").icon },
              { value: "own", title: "They’ve got it", icon: Check },
              { value: "later", title: "Decide later", sub: "Not available for this arrival", icon: CalendarClock, disabled: true },
            ]}
          />
        </Specimen>
        <Specimen label="Segments, a number, switches, a tick box">
          <FieldStack>
            <Segmented
              label="Which way"
              name="kit-way"
              defaultValue="round"
              options={[
                { value: "one", label: "One way" },
                { value: "round", label: "Round trip" },
                { value: "multi", label: "Several stops" },
              ]}
            />
            {/* three answers on a phone: each stays on one line, chosen or not (no tick is added) */}
            <Segmented
              label="Are you coming?"
              name="kit-reply"
              defaultValue="no"
              options={[
                { value: "yes", label: "I’m coming" },
                { value: "no", label: "Can’t make it" },
                { value: "maybe", label: "Not sure yet" },
              ]}
            />
            <NumberStepper label="How many people" name="kit-people" min={1} max={40} defaultValue={9} unit={["person", "people"]} />
            <NumberStepper label="Checked bags" name="kit-bags" min={0} max={9} defaultValue={0} disabled />
            <Card className="py-1">
              <div className="divide-y divide-line">
                <Switch label="Who’s coming" sub="Guests see each other’s names" name="kit-s1" defaultChecked />
                <Switch label="What to bring" name="kit-s2" />
                <Switch label="The stay’s address" sub="Only people with their own link" name="kit-s3" disabled />
              </div>
            </Card>
            <Checkbox label="Text me the night before" name="kit-c1" defaultChecked />
            <Checkbox label="Tell everyone when I leave home" sub="One message, at 9:30 AM" name="kit-c2" />
            <Checkbox label="I’ve checked the dates with everyone" name="kit-c3" error="Tick this once the dates are settled, so we don’t book the wrong week." />
          </FieldStack>
        </Specimen>
        <Specimen label="Working together" note="The same controls, held by a client component.">
          <ControlledChoices />
        </Specimen>
        <Specimen label="Held through a save" note="React resets a form after its action runs. A choice a component holds stays as it is, on screen and in the next save.">
          <HeldChoicesDemo />
        </Specimen>
        <Specimen label="Light or dark" note="The theme, as three big choices with the current one ticked. A choice always wins over the system.">
          <ThemeChoice />
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ chips */}
      <Group id="chips" title="Chips and tags" note="None of these can be pressed, except the copy chip. The gold tag (“Car · needs you”) is not here: it is drawn by the constellation, it is always a link, and a tag on a sky that cannot be pressed is glass, never gold.">
        <Specimen label="Glass tags" sky>
          <Row>
            <GlassTag>3 things left</GlassTag>
            <GlassTag icon={Sun}>Clear, 74°</GlassTag>
            <GlassTag size="s">+1 hr</GlassTag>
            <GlassTag size="s">Tomorrow</GlassTag>
            <GlassTag size="l">3 things left</GlassTag>
            <FromNowTag>1 hr 18 min from now</FromNowTag>
          </Row>
        </Specimen>
        <Specimen label="A reason, a label, a web address">
          <Row>
            <Hint icon={PlaneLanding}>30 minutes after you land</Hint>
            <Hint>Because Megan lands first</Hint>
            <Tag>Example</Tag>
            <Tag>Draft</Tag>
          </Row>
          <p className="mt-3">
            <Mono>etoile.app/hartley-christmas</Mono>
          </p>
        </Specimen>
        <Specimen label="Copy" note="Tap it and the value is copied; it says “Copied” with a tick for two seconds, and a screen reader hears it.">
          <Stack className="items-start">
            <CopyChip label="Confirmation" value="K7QX2M" mono />
            <CopyChip label="Pick-up" value="Sat Dec 19, 4:30 PM" />
            <CopyChip label="The family’s page" value="etoile.app/hartley-christmas" mono />
          </Stack>
        </Specimen>
        <Specimen label="Initials" note="32, 44 and 56. A tint when coming, a dashed outline when there is no reply yet. The four tints are given out by order and mean nothing.">
          <Row>
            <Avatar name="Lydia" size="s" />
            <Avatar name="Nora" size="m" tint="dawn" />
            <Avatar name="Elsie" size="l" tint="day" />
            <Avatar name="June" size="l" tint="dusk" />
            <Avatar name="Tom" size="l" waiting />
            <Avatar name="Ben" size="m" waiting />
          </Row>
          <Stack className="mt-4">
            <AvatarStack people={FAMILY.map((person, index) => ({ name: person.name, tint: tintAt(index), waiting: !person.coming }))} />
            <AvatarStack people={FAMILY.slice(0, 4)} max={3} overlap={8} />
          </Stack>
        </Specimen>
        <Specimen label="Icon circles">
          <Row>
            <Bubble icon={Car} size="s" />
            <Bubble icon={Car} />
            <Bubble icon={Car} next />
            <Bubble icon={CloudOff} size="l" />
          </Row>
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ toast */}
      <Group id="toast" title="Toast" note="One quiet word from the app: how a saved action is heard as well as seen. It stays 2.6 seconds and is announced politely. The lit star when a star has come on; a tick when something was saved and nothing was lit. A mistake or a failure is never a toast, and a toast never repeats the screen’s own title.">
        <Specimen label="Standing still">
          <Stack>
            <ToastPill className="w-fit motion:animate-none">Your minivan is booked.</ToastPill>
            <ToastPill mark="tick" className="w-fit motion:animate-none">Added to Sat Dec 19.</ToastPill>
          </Stack>
        </Specimen>
        <Specimen label="The real one">
          <ToastDemo />
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ states */}
      <Group id="states" title="Empty, loading, errors" note="No star, no gold and no red in any of them. Nothing shakes. A star is never taken away to make a point.">
        <Specimen label="Nothing here yet">
          <EmptyState
            icon={Luggage}
            title="Nothing planned yet."
            action={
              <Button kind="primary" size="main" href={HERE}>
                Plan something new
              </Button>
            }
          >
            A trip, a family get-together or work travel: it shows up here once you start one.
          </EmptyState>
        </Specimen>
        <Specimen label="Something went wrong" note="What happened, what is safe, what to do next. Then “What we’re holding for you”, so the person can see nothing was lost.">
          <ErrorState
            icon={CloudOff}
            title="We couldn’t open Kayak just now."
            action={
              <Button kind="primary" size="main" icon={RotateCw}>
                Try again
              </Button>
            }
            second={
              <Button kind="soft" size="main" href="https://example.com/" external iconEnd={ArrowUpRight}>
                Try Expedia instead
              </Button>
            }
          >
            Your search is saved and nothing was lost. It’s usually back within a minute.
          </ErrorState>
          <Section gap="tight">
            <SectionHead title="What we’re holding for you" />
            <LookList>
              <LookRow icon={MapPin} label="Pick up" value="Orlando airport (MCO)" sub="Sat Dec 19, 4:30 PM" change={{ href: HERE }} />
              <LookRow icon={Car} label="Car" value="A minivan, 7 seats" change={{ href: HERE }} />
            </LookList>
          </Section>
        </Specimen>
        <Specimen label="Loading: a title, cards, rows" note="Paper first: each card at its real size with quiet blocks where its lines will be. No shimmer, no spinner.">
          <Loading label="Loading the sample">
            <SkeletonTitle />
            <SkeletonCard lines={3} action className="mt-6" />
            <SkeletonRows rows={3} className="mt-3" />
          </Loading>
        </Specimen>
        <Specimen label="Loading: tiles, and single blocks">
          <SkeletonTiles count={4} />
          <Row className="mt-4">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="size-11 rounded-full" />
            <Skeleton className="h-[52px] w-36 rounded-pill" />
          </Row>
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ time */}
      <Group id="time" title="Time" note="<Time> shows any time the way the person asked for it. A time that stands on its own is shown both ways, the 24-hour time smaller, directly beneath; a time inside a sentence is written once. A plan’s time does not tick; the ticking clocks are in src/components/sky.">
        <Specimen label="Standing on its own: a stop, a time, the one big time">
          <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
            <Time at={AT_930} tz={HOME_TZ} variant="lockup" size="s" />
            <Time at={AT_930} tz={HOME_TZ} variant="lockup" size="m" />
            <Time at={AT_930} tz={HOME_TZ} variant="lockup" size="l" />
          </div>
        </Specimen>
        <Specimen label="“Leave home by”" sky note="The only time on a plate: travel day’s, as a fixed lockup.">
          <p className="text-15 font-bold text-on-plate-2">Leave home by</p>
          <Time at={AT_930} tz={HOME_TZ} variant="lockup" size="l" onSky />
          <div className="mt-3 flex flex-wrap items-end gap-x-8 gap-y-3">
            <Time at={AT_1630} tz={THERE_TZ} variant="lockup" size="m" onSky />
            <Time at={AT_1630} tz={THERE_TZ} variant="lockup" size="m" onSky zone />
          </div>
        </Specimen>
        <Specimen label="Inside a sentence" note="Written once. The last line is someone who asked for the 24-hour time everywhere.">
          <Stack>
            <p>
              Megan is first to land, at <Time at="2026-12-19T20:05:00Z" tz={THERE_TZ} />.
            </p>
            <p>
              You leave home at <Time at={AT_930} tz={HOME_TZ} user={AS_24H} />.
            </p>
            <p>
              Ben lands at <Time at="2026-12-20T02:40:00Z" tz={THERE_TZ} user={EVERYWHERE} />, so save him a slice.
            </p>
          </Stack>
        </Specimen>
        <Specimen label="The person’s time style" note="12-hour with the 24-hour time (the default), written 1441 or 14:41; 12-hour only; 24-hour.">
          <div className="grid grid-cols-2 gap-x-6 gap-y-5">
            <Time at={AT_1630} tz={THERE_TZ} variant="lockup" size="m" />
            <Time at={AT_1630} tz={THERE_TZ} variant="lockup" size="m" user={WITH_COLON} />
            <Time at={AT_1630} tz={THERE_TZ} variant="lockup" size="m" user={AS_12H} />
            <Time at={AT_1630} tz={THERE_TZ} variant="lockup" size="m" user={AS_24H} />
          </div>
        </Specimen>
      </Group>

      {/* ------------------------------------------------------------------ headings */}
      <Group id="headings" title="Headings" note="Every screen opens by saying, in words a neighbour would use, the thing to do next. Sections are 28 apart, with a 20px heading and, where it helps, one link or one quiet note at the end of the line.">
        <Specimen label="A screen’s title and its one sentence">
          <ScreenTitle title="Good afternoon, Lydia.">
            Two things need you. First, <strong>a rental car for Christmas.</strong>
          </ScreenTitle>
        </Specimen>
        <Specimen label="Section headings">
          <SectionHead title="World clock" link={{ href: HERE, label: "Change places" }} />
          <SectionHead title="Who’s coming" note="7 of 9" />
          <SectionHead title="Needs you" star />
          <SectionHead title="3 things left" big />
          <SectionSub>Do these and Christmas is all set.</SectionSub>
          <Lead>The one sentence under a title, with <strong>the part that matters</strong> in bold.</Lead>
        </Specimen>
        <Specimen label="The closing line" note="One per screen at most, at its foot, led by the small mark.">
          <ClosingLine mark={<Mark size="s" />} className="mt-0">
            That’s everything. We’ll tell you if anything changes.
          </ClosingLine>
        </Specimen>
      </Group>
    </main>
  );
}

function KitLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href as Route} className="inline-flex min-h-11 items-center gap-1.5 rounded-pill bg-surface px-4 text-15 font-bold text-ink shadow-card">
      {children}
      <ArrowRight className="size-4 flex-none" strokeWidth={2} aria-hidden="true" />
    </Link>
  );
}
