<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Étoile: working rules

Read this before you write anything. It is the short version of the build spec. The foundation
(project, database, accounts, time library, tooling) exists; everything else is being built by
several engineers at the same time, in this one tree.

**The look is chosen and built.** Every screen is made from the design system in
`src/components/` (see "Design: building a screen" below, and the gallery at `/dev/kit`). Do not
style one-off markup in a feature folder: if a screen needs something the system lacks, add it to
the system.

## Commands

```bash
scripts/dev-ensure.sh                      # make sure THE development server is up on :3000 (safe to repeat)
npm run typecheck                          # route types, then tsc --noEmit
npx vitest run src/lib/time/dates.test.ts  # one unit-test file
E2E_MODE=dev npx playwright test e2e/auth.spec.ts   # one end-to-end spec, against the dev server
node scripts/shot.mjs /plans --name plans  # four screenshots: desktop + phone, light + dark; prints their paths
npx eslint src/features/people             # lint your own files
```

- **One development server, on port 3000.** `scripts/dev-ensure.sh` starts it if needed and never
  starts a second one. Never run `next dev` yourself. It owns the local database in `.data/`:
  no other process may open that directory. Its output is in `.dev.log`.
  `scripts/dev-ensure.sh --restart` restarts it; `--status` and `--stop` do what they say.
  It never restarts a server that is running unless you pass `--restart`: if it tells you the
  server is not answering, read `.dev.log` first, because a restart interrupts everybody.
  The server listens on this machine only: use `http://localhost:3000`.
  - **A page does not update by itself when a file is saved: load it again.** In development
    every page stays off Next's live-reload channel (`src/components/shell/live-reload-script.ts`,
    put in the `<head>` by the root layout). On a shared server that channel reloads every open
    page whenever anyone's compile lands, and in this version of Next.js it can tell a page to
    reload for ever, a few times a second. Working alone and wanting hot reload back:
    `ETOILE_LIVE_RELOAD=on scripts/dev-ensure.sh --restart`.
  - `next.config.ts` sets `experimental.devValidationWorker: false`. Leave it: with the worker,
    the server grew by about 2 GB a minute while pages were served and was killed for memory
    every five minutes (8.7 GB after four minutes with it, 2.8 GB without, same traffic).
  - When a new server is started, what the last one wrote is kept; the script says where. Read
    it to learn why that one ended, before starting to guess.
- **End-to-end specs run against the development server by default.** `E2E_MODE=dev` says so
  explicitly; `npm run e2e` (not for you to run) builds and tests a production server instead.
- **Type-check with `npm run typecheck`**, not bare `npx tsc --noEmit`: it regenerates the route
  types first. Without that, a route someone added or removed since the last run shows up as
  errors in `.next/types/validator.ts`. Other people's unfinished files may show errors: fix only
  the ones in files you own, and run it again before you finish.
- **Screenshots** land in the session's `shots/` folder as
  `<name>-<run>-{desktop,phone}-{light,dark}.png`, where `<run>` is four characters that are new
  on every run (the folder is shared, and two people shooting `/` must not overwrite each other).
  **Open the paths it prints**, not a name you remember. `shot.mjs` signs up a fresh test account
  through the real form (add `--user <email>` to reuse one it printed earlier, `--signed-out` for
  a visitor). Fix what looks wrong, at both widths, in both themes.
  - It exits 1 when the page answered with an error or sent the browser somewhere else (to
    sign-in, say): the picture is saved, but it is not a picture of your page. `--allow-errors`
    if an error page is what you meant to shoot.
  - **Another day.** `--days 23` looks at the page as if it were 23 days from now (a fresh
    account's example plan starts 23 days out, so that is its travel day; `--days 33` is after
    it); `--now 2026-12-19T15:00:00Z` names the moment. Outside production a cookie named
    `etoile_now` makes `requestNow()` answer that time (`src/lib/request.ts`); a Playwright spec
    sets the same cookie with `context.addCookies` and the browser's clock with
    `page.clock.setFixedTime`. Server actions still use the real clock.
  - A long page is captured whole, with the fixed tab bar (or the rail) at the foot of the
    picture, as the drawn screens show it: the tool makes the window as tall as the page.
  - Hold each picture next to the drawn screen it corresponds to (`design-final/*.png` in the
    session's scratchpad) and fix the differences.
- **Do not run** `npm install`, `next build`, `drizzle-kit generate`, `npm run e2e`, or a
  formatter over the whole tree. Dependencies and the database schema are frozen. If you need a
  package or a column, say so in your report. (The schema has three migrations: `0000_init`,
  and `0001`/`0002` from the foundation's own review. The development database applies new
  ones by itself when the server starts.)
- **Never `npx playwright install`.** The browser is already on the machine and
  `@playwright/test` is pinned to match it.

## Where things go, and who owns what

```
src/app/                 routes only: page.tsx, layout.tsx, route.ts. Thin. No logic.
  page.tsx               "/": landing when signed out, Home when signed in
  (auth)/sign-in, sign-up
  (app)/                 signed-in app: plans/, plans/[planId]/{flights,stay,car,…}, heads-up/, you/
  (site)/[slug]/         public share pages
  api/                   route handlers: health, typeahead, exports
  dev/                   /dev/kit and /dev/sky: the design system's galleries (not in production)
src/features/<feature>/  one folder per feature: components, actions.ts, queries.ts
src/components/          the design system: ui/ (components), shell/ (tabs, rail, page column),
                         brand/ (mark, wordmark), sky/ (skies, constellations, clocks, keepsake)
src/lib/                 pure logic, no React: time/, domain/, auth/, guest/, cache.ts, rate-limit.ts, …
src/db/                  schema.ts (frozen), index.ts (getDb), people.ts (removePerson), testing.ts (createTestDb)
drizzle/                 generated migrations (frozen)
e2e/                     Playwright specs, one file per feature; shared steps in e2e/support/
scripts/                 dev-ensure.sh, shot.mjs
```

- **Ownership is strict.** Your task lists the paths you own. Do not edit files outside them. If
  you need a change elsewhere, first try to solve it inside your own paths; if you cannot, make
  the smallest possible change and list it under "changes outside my paths" in your report.
  Never reformat or reorganise files you do not own.
- A new top-level route needs two more edits (both are "outside your paths": list them): the
  word goes into `RESERVED_SLUGS` in `src/lib/slugs.ts` (a test fails until it does), and, if the
  route needs an account, into the `matcher` in `src/proxy.ts`.
- Signing out is `signOut` (this device) or `signOutEverywhere` (every device) from
  `@/features/auth/actions`; `changePassword` is there too (fields `currentPassword`,
  `newPassword`; it signs every other device out). A session lasts 30 days without a visit and
  90 days at most.
- If the development server shows an error from a file you do not own, wait a minute and try
  again: someone is in the middle of an edit.

## Design: building a screen

The authority is `design-final/DESIGN.md` in the session's scratchpad (everything visual, and
the words people see) and the drawn screens beside it. This is the short version. The idea:
**every trip is a constellation; every yes lights a star; when the trip is over you keep it in
your sky.**

**Look before you build:** open `/dev/kit` (every component, every state; `/dev/kit/flow` is one
whole step of a flow; `/dev/kit/shell` a tab, a guided step and a list tool inside the real
shell; `/dev/kit/focus` where the keyboard goes) and `/dev/sky` (skies, constellations, clocks; `/dev/sky/home` is the whole
of Home as drawn, inside the shell; `/dev/sky/trip`, `/dev/sky/page`, `/dev/sky/your-sky`,
`/dev/sky/keepsake` the other drawn screens' sky parts). Each component's file starts with what
it is for and how to call it. Real screens built this way: Home (`src/features/home/home.tsx`),
Trips, Heads up, You and Your sky (`src/app/(app)/`), the landing page.

The system has two halves and they are joined: paper (`ui/`, `shell/`, `brand/`) and sky
(`sky/`, with its pure halves `src/lib/sky` and `src/lib/constellation`). A paper component
that shows a picture takes it as a slot and the sky half fills it: `<PlanRow thumb>` and
`<PageCard thumb>` take a `<PlanThumbnail>`, `<NoteRow lead>` and `<ItemCard lead>` a
`<SmallSky>`, `<PictureCard picture>` a `<PlacePicture>`, `<FlowScaffold after>` an
`<AfterCard>`. Never leave a slot as flat night. Parts both halves show exist once: the time
lockup (`sky/lockup.tsx`, drawn by a clock and by `<Time variant="lockup">`), the glass tag
(`.sk-glass`, drawn by `<GlassTag>` and by the sky's own tags), `countWord()`.

### The ten rules (DESIGN.md section 14)

1. **One sentence, one button.** Every screen opens by saying, in words a neighbour would use,
   the thing to do next, with one filled button. Everything else is quieter.
2. **A star is a yes.** A thing settled, or a person coming. Never a rating, a favourite, a
   badge, a bullet, a loading mark or a decoration. For a thing in a plan, lit means a tick and
   a tick means lit.
3. **One plan, one figure.** One seed, one row of slots, read by thing or by person. A screen
   that needs a second shape for the same trip is wrong.
4. **Stars live in the sky; ticks live on paper.** In a night picture: lit, hollow, ringed. On
   paper: a word plus a tick, a half circle or a dashed circle (`<Status>`). Only two small
   stars ever leave the sky (`<StarGlyph>`): the ringed star beside "needs you" and in a flow
   bar; the lit star in a toast, on "You're coming" and in a flow bar.
5. **Five kinds of sky, each with one job** (a clock, a plate, a place picture, a small sky,
   Your sky). Weather falls only in clocks. Gold and lines only on plates and in Your sky.
6. **Sky for looking, paper for doing.** Lists, forms and choices are dark ink on paper; a sky
   never carries one. On a sky only these can be pressed: the one white main button, one glass
   button beside it, round glass buttons in a cover's corners, the gold tag, a named hollow
   star, a whole picture as one link. A gold tag is always pressable; a tag that cannot be
   pressed is glass.
7. **Gold means light, and one thing glows per paper screen:** the first thing that needs you,
   as its card (`<ItemCard next>`) and, on a trip, as its tool's tile. A second thing that needs
   you, and anything that is only a suggestion, is a white card with a soft button.
8. **One constellation at full size per screen,** and under it the same thing as a plain list
   with buttons. The picture celebrates; the list does the work.
9. **A figure never rearranges and never moves.** Stars are only added. Only the tag moves.
10. **Every time that stands on its own is shown both ways** (`<Time variant="lockup">`), the
    24-hour time smaller, directly beneath; a time inside a sentence is written once
    (`<Time>`). Every fact from outside says where it came from and when. A city is never cut.
    Three colours, two typefaces and a mono, ten sizes, steps of four: if a screen needs an
    eleventh size or a fourth colour, the screen is wrong.

### Tokens, as utilities (`src/app/globals.css`)

- **Colour:** only the tokens exist (`bg-surface`, `text-ink-2`, `border-line`, `bg-next-bg`,
  `text-on-plate-2` …); there is no default palette. Night (`ink`, `primary`), snow (`bg`,
  `surface`, `surface-2`, `surface-3`, `line`), starlight (`star`, `star-ink`, `next-*`).
  Never green, blue or red for a status or an error.
- **Type:** ten sizes and no others: `text-13 15 17 18 20 24 28 32 40 56` (each carries its line
  height). Figtree is the default. `moment` puts a line in Fraunces: only for moments at 20px
  and up (the greeting, a trip's name, the question in a step). `font-code` is the mono, for the
  24-hour time and web addresses. Type is in rem, so a person's larger text setting is kept.
  - A size brings its token's line height. Where the design gives a size another one, say both:
    `rail:text-24 rail:leading-[1.42]`. A bare `rail:text-24` quietly tightens the line.
  - `moment` is a utility, and a utility beats a component rule. So a Fraunces line inside a
    sky does not take `moment`: its `sk-` rule in `sky.css` sets the family (a kept trip's name
    is italic 400, a cover's name is tighter). On paper, change a moment line with utilities.
  - Boxes around words are in rem too (`min-h-[1.625rem]`, never `h-[26px]`): at 200% text the
    words must still be inside their glass, their block, their bar. Nothing is cut with an
    ellipsis that a person needs to read (a flow's bar and a toast wrap instead).
- **Space:** Tailwind's numbers are fixed steps of 4px (`p-4` is 16, `gap-3` is 12, `mt-7` is
  28). The page's side margin is 16; a card's padding is 16; sections are 28 apart.
- **Shape and depth:** `rounded-sheet` 28, `rounded-card` 24, `rounded-tile` 20, `rounded-chip`
  14, `rounded-pill`. `shadow-card` (paper), `shadow-sky` (night), `shadow-float` (sheets,
  toasts). Paper has no borders: an edge is `edge`, `edge-strong`, `edge-next` or `edge-glass`.
- **Width:** two breakpoints, `rail:` (960) and `wide:` (1340). Nothing else.
- **Touch:** nothing pressable under 44px either way (`min-h-11`); a card's own button is 52;
  the one main button is 56 (`<Button size="main">`).
- **Motion:** behind `motion:` always (`motion:animate-rise`, `motion:transition-transform`).
  Anything that loops (a sky's twinkle and weather, the ring of the star that needs you) is
  paused while it is off screen, and a picture drawn once on the server (a thumbnail, a small
  sky) does not move at all. If the page's scripts never arrive, `motion` is taken away after
  five seconds, so no picture waits for ever to draw itself.
- **Focus:** the ring is `--focus`: `--star-ink` on paper, pale starlight (`--focus-sky`) for
  anything pressed inside a sky, in both themes. Do not remove it. A ring drawn by hand (on a
  wrapper, on a peer) is `outline-3 outline-offset-3 outline-focus`. The page's foot is covered
  by the tab bar or a flow's pinned button: `scroll-padding-bottom` on `<html>` keeps a focused
  control clear of it.
- **Contrast themes:** edges here are box-shadows, which forced-colours mode removes. The block
  at the foot of `globals.css` gives fields, buttons, cards and plates an outline back. A new
  shape that says "chosen" with a fill takes `data-mark=""`.

### Which component to reach for

All in `src/components/ui/` unless said. Give any pressable one an `href` and it is a link;
without one it is a button (`type="button"` unless you say `submit`). The `href` is a typed
route, like `<Link>`'s: for a path built from a variable write ``href={`/plans/${id}` as Route}``;
for another site add `external` (it opens in a new tab).

| You need | Use |
| --- | --- |
| A screen with tabs; its column and top bar | `<Page>` (`shell/page`); `<Page roomy>` for Home; under a cover `<Page bar={false} bleed>` with the paper in `<PaperOverCover>`; `tab={[plan.title]}` names the browser's tab |
| A screen's title and its one sentence | `<ScreenTitle title>sentence</ScreenTitle>` |
| A section and its heading (with "See all", or a note like "7 of 9") | `<Section>`, `<SectionHead title link note star big live>`, `<SectionSub>` |
| The one action of a screen or step | `<Button kind="primary" size="main">` on paper, `kind="light"` on a sky |
| A quieter action; "Paste confirmation"; the other answer on a sky | `<Button>` (soft), `kind="outline"`, `kind="glass"` (`<ButtonPair>` for two side by side) |
| Back, close, share; "Change"; "See everything…" | `<RoundButton>` (`kind="glass"` on a sky, `"soft"` on paper, `"quiet"` on a white card or a sheet), `<ChangeButton what>`, `<MoreButton>` |
| A button that is working | `<Button busy busyLabel="Opening Kayak…">` (no spinners). It is `aria-disabled`, not `disabled`, so the keyboard's focus stays on it |
| Where something stands | `<Status kind="done\|going\|wait\|none\|plain\|next">words</Status>`: always a word plus a shape |
| A tool as a tile; the grid of tiles | `<ToolTile>`, `<Tiles>`; names, icons and order from `TOOLS` / `toolMeta()` (`ui/tools`) |
| A thing to do or to know, as a card | `<ItemCard>`; `next` for the one gold card; `why` and `from` on Heads up; its icon from `noteIcon(item.category)`, and for a note about a place `lead={<SmallSky …><NoteIcon category /></SmallSky>}` (`ui/note-icons`) |
| A plain card; a card that opens with a picture; the family's page on Home; "Questions?" | `<Card>`, `<PictureCard>`, `<PageCard>`, `<WhoCard>`, `<AskCard>` |
| Rows in one card | `<RowList>` with `<NoteRow>` (`still` for a note that is only read: a plain row, not a button), `<DayRow>`, `<BringRow>`, `<StopRow>`; `<WhoIsList>` + `<WhoIsRow>`; `<PeopleGrid>` + `<PersonCell>` |
| What the app already knows, with Change and the reason | `<LookList>` + `<LookRow because change>` |
| A seller's site to open; one of a few big choices; another plan | `<WhereRow>`, `<ChoiceRow>`, `<PlanRow>` |
| A guided flow (a tool) | `<FlowScaffold>`; its parts `<FlowBar>`, `<Steps>`, `<FlowIntro>`, `<Assure>`, `<PasteCard>`. `layout="list"` for a tool that is a list (below) |
| A question asked over the screen ("Did you book it?") | `<Sheet>` (`ui/sheet`, client) with up to three `<Answer>` (`ui/sheet-paper`). It has its own Close button. `focus="first"` only when the first answer does no harm (below) |
| Something she did was saved | `useToast()` (`ui/toast`): `toast("Your minivan is booked.")` when a star came on, `toast("Added to Sat Dec 19.", { mark: "tick" })` when nothing was lit; never for a mistake or a failure, never repeating the screen's title |
| The browser tab's name | Done for you by `<FlowScaffold>` / `<FlowBar>` (from `tool` and `trip`) and by `<Page tab={[…]}>`; elsewhere `<TabTitle parts={[plan.title]} />`, or `tabTitle(…)` for a string (`shell/tab-title`) |
| Typing | `<TextInput>`, `<TextArea>`, `<DateInput>`, `<TimeInput>`, `<MoneyInput>`, `<Select>`, `<NumberStepper>`, in a `<FieldStack>`; each takes `label`, `hint`, `error`, `optional` |
| A place or an airport (gives a `PlaceRef`) | `<PlaceField>`, `<AirportField>` (`ui/place-field`, client) |
| One of a few; on or off | `<RadioCards>` (one tap), `<Segmented>`, `<Switch>`, `<Checkbox>` |
| A time | `<Time at tz user>` in a sentence; `variant="lockup"` standing alone (`size="s"` a stop, `"l"` the one big time). The words a screen reader hears are inside the `<time>`: never put an `aria-label` on one |
| A value to paste elsewhere | `<CopyChip label value mono>`; several lines `<CopyBlock>`; a copy button of your own calls `copyText()` (`ui/copy-text`: it keeps the keyboard on the button when the clipboard refuses). Never write another copy helper |
| A tag on a sky; a reason; a small label; a web address | `<GlassTag>`, `<Hint>`, `<Tag>`, `<Mono>` |
| People as initials | `<Avatar>`, `<AvatarStack>` (always with the names written out) |
| Nothing here yet; something went wrong; loading | `<EmptyState>`, `<ErrorState>`, `<Loading>` around `<SkeletonCard>` / `<SkeletonRows>` / `<SkeletonTiles>` |
| A screen outside the shell (an `error.tsx`, a not-found page) | `<PlainScreen>` (`ui/plain-screen`): the wordmark as a link home, then your `<ErrorState headingLevel="h1">`. It reads no session, so a client component can render it. The app's own are `src/app/not-found.tsx` and `src/app/error.tsx` |
| The logo; the one closing line of a screen | `<Wordmark>`, `<Mark>` (`brand/mark`); `<ClosingLine mark={<Mark size="s" />}>` |
| Light or dark | `<ThemeChoice>` |

The sky half, all from `@/components/sky` (see `/dev/sky`). What to give them comes from the pure
halves: a place with `skyPlace(plan.destination, { date })` and its moment with
`firstNightAt(place, plan.startDate, now)` (`@/lib/sky`); a plan's stars with `seedFromId(plan.id)`
and `planThingStars()` / `planPeopleStars()` (`@/lib/constellation`; a `PlanView` already carries
`figure.stars`).

| You need | Use |
| --- | --- |
| Home's night card: the next trip, the tag, the one button | `<HomePlate place night seed stars href name where meta left caption action roomy>` |
| A trip's cover; the top of the family's page | `<TripCover>`; `<InvitationPlate>` with `<CornerLink>` |
| The world clock | `<WorldClock roomy>` around `<ClockPane place home homeTz who reading now clock href>`; `<AddPlacePane>` beside a lone home clock; `<NowClock>` on a guest's page |
| A plan's small picture (92px), or the page's (112 by 152) | `<PlanThumbnail>`, `size="page"` |
| What a step will change, in a flow | `<AfterCard tool="Car">` in `<FlowScaffold after>`: "This lights the car’s star." Only on the step where she is about to act |
| A star she has just lit, seen coming on | `fresh` on `<AfterCard>`, `<TripCover>`, `<HomePlate>`, `<Constellation>`, `<ConstellationFigure>` (the star's id) and on `<ToolTile>` (true): see "A star coming on" below |
| A place by day; the sky behind a note's icon | `<PlacePicture place noon>`; `<SmallSky place at>` |
| Travel day's "Leave home by" | `<LeavePlate>` |
| Someone with no plan yet (first run) | `<FirstRunPlate place night>`; with no place it is the same sky over nowhere in particular |
| A plan's figure only to look at, with every name (the landing page) | `<FigurePlate seed stars subject title>`: nothing on it can be pressed. Never a lone sparkle |
| Your sky | `<YourSkyStrip href home trips>` on Home, Trips and You; `<YourSky>` / `<YourSkyEmpty>` are whole screens (below). From 960 wide they paint the whole window: the newest figure in a 560 column, earlier trips three to a row (four from 1340) |
| The keepsake | `<KeepsakeCard>` on screen; `keepsakeSvg()` (`sky/keepsake-image`) is the 1080 by 1350 picture that is sent, served at `/plans/<id>/keepsake` |
| A figure or a sky by itself | `<Constellation>` (live: fitted to its box, links, motion) or `<ConstellationFigure>` (still, server); `<Sky>` or `<SkyStill>`. `<Sky wide={{ minWidth, options }}>` for a sky that fills a whole window (smaller land, fewer stars) |
| A plan whose things are still loading | `pending` on `<Constellation>`, `<ConstellationFigure>`, `<HomePlate>`, `<PlanThumbnail>`, with `pendingStars(seed, count)`: every slot a faint point, no lines. Never show a lit star before it is known to be lit |

- A figure's box is given its height by whoever places it (every `sk-…-stars` class does): the
  picture is laid over the box and never sizes it.
- Links are typed routes here as well (`href: Route`).

- **Server by default.** Client components: `Sheet`, `useToast`, `PlaceField`, `AirportField`,
  `NumberStepper`, `CopyChip`, `ThemeChoice`; in the sky, `Sky`, `Constellation` and the clocks
  (they measure their box, or tick). An icon (a function) cannot be passed from a server
  component to a client one: render those from a client component.
- `<FlowScaffold>`, `<StandaloneScreen>` and `<Page>` are server components (the shell reads the
  session): render them from a server component and put client parts inside them. A client
  component cannot import them.
- `<RadioCards>`, `<Segmented>`, `<Switch>` and `<Checkbox>` are real inputs: they work in a
  plain `<form action={…}>`. Pass `onChange` only from a client component. A choice a
  component holds (`value` or `checked`, with `onChange`) comes through a save as it is:
  React resets a form once its action has run, and these keep their own default in step, so
  the reset changes nothing. An input of your own that is held `checked` does not: use these.
- A sentence shown by a component keeps "Dec 5" and "10 AM" on one line by itself. For text you
  lay out yourself: `keepTogether()` (`ui/text`); `countWord()` spells a count ("Two").

### Laying out a screen

**Home.** `<Page roomy>`, then in this order (it is also the order the keyboard meets them):
`<ScreenTitle roomy>`, `<HomePlate roomy>`, the world clock, the bookings (`<Tiles roomy>`), a
`<div className="wide:col-start-2 wide:row-span-2">` holding Heads up, the plan's page and "Also
coming up", then Your sky. Every section is `<Section gap="roomy">` with `<SectionHead roomy>`.
From 1340 `<Page roomy>` is two columns: place each part with `wide:col-start-1` or
`wide:col-start-2` exactly as `src/app/dev/sky/home/page.tsx` does.

**A list screen (a tab: Trips, Heads up, You).** The page function stays synchronous; data
streams inside `<Suspense>` with skeletons as the fallback.

```tsx
<Page>
  <ScreenTitle title="Heads up">Two things need you. The rest is just good to know.</ScreenTitle>
  <Section aria-labelledby="h-needs">
    <SectionHead id="h-needs" title="Needs you" star />
    <div className="flex flex-col gap-2.5">
      <ItemCard next icon={Car} title="Book the minivan by Dec 5." text="Holiday rentals in Orlando sell out."
        why="For your Christmas trip" from="From today's rental prices"
        action={<Button kind="primary" href={carHref} iconEnd={ArrowRight}>Find a minivan</Button>} />
      <ItemCard icon={Plane} title="…" action={<Button href={…}>Book their flights</Button>} />
    </div>
  </Section>
  <ClosingLine mark={<Mark size="s" />}>That's everything. We'll tell you if anything changes.</ClosingLine>
</Page>
```

Order: the title and its sentence; the one thing that glows first; then sections 28 apart, each
a heading and one card of rows or a short stack of cards (10 to 12 apart); a closing line at
most once. Under a cover (a trip), use `<Page bar={false} bleed>` and put everything after the
cover in `<PaperOverCover>`, the paper that slides over the cover's last 28px.

**A tool screen and a guided flow (`/plans/[planId]/<tool>`).** A tool opens over the trip and
stands alone: no tabs, 430 wide at every width, back and close in its bar. One question per
screen; fill in everything the app already knows and let the person change it.

```tsx
<FlowScaffold tool="Rental car" trip={plan.title} mark="next" backHref={hub} closeHref={hub}
  steps={["Your trip", "Search", "Save it"]} step={2}
  title="Ready to search for your minivan."
  lead="We filled this in from your flights. Change anything that looks off."
  after={…}      {/* what this will change: the after-card from src/components/sky (the trip's small constellation) */}
  action={<Button kind="primary" size="main">…</Button>}>  {/* only when the step ends with one button: it is pinned to the bottom */}
  <Section gap="tight" aria-labelledby="h-look">
    <SectionHead id="h-look" title="Here's what we'll look for" />
    <LookList>
      <LookRow icon={MapPin} label="Pick up" value="Orlando airport (MCO)" sub="Sat Dec 19, 4:30 PM"
        because="30 minutes after you land" becauseIcon={PlaneLanding} change={{ href: … }} />
    </LookList>
    <Assure icon={Sunset}>Sunset is 5:33 PM that day, so you'll drive to the house in daylight.</Assure>
  </Section>
  <Section gap="tight">…<WhereRow href={kayakUrl} external name="Kayak" sub="Compares all the rental companies" />…</Section>
  <Section gap="tight"><PasteCard title="Already booked it?" action={…}>Paste your confirmation and we'll fill in the rest.</PasteCard></Section>
</FlowScaffold>
```

- The steps of each tool are in DESIGN.md section 7 ("The steps of each tool"); three or four
  at most. `mark` is `"next"` when this tool holds the plan's next thing, `"lit"` when
  everything in it is settled, otherwise the tool's icon (`toolMeta(key).icon`).
- A tool that has nothing to ask (it is settled) is the same screen without the step line:
  what is booked as `<LookList>` rows, each with Change, and one soft button for the next thing.
- When the person comes back from a seller's site, ask one question in a `<Sheet>`: "Did you
  book it?", with the likely answer first.
- **A sheet** always has a round Close button in its corner (it comes from `onClose`; you add
  nothing), as well as Escape and the veil. Where the keyboard starts is `focus`:
  - `"title"`, the default: on the question. Nothing can be pressed there, so a second Enter
    answers nothing. **Every question that removes, deletes, cancels or takes something down
    uses this**, and so does a sheet that holds a form.
  - `"first"`: on the first answer. Only when that answer does no harm ("Did you book it?",
    "Got it").
  A sheet that holds a `<PlaceField>` / `<AirportField>` stands tall by itself, so the list of
  places has room under the field. When a sheet closes and the button that opened it is gone,
  the keyboard goes to the page's heading.
- A failure is `icon` plus `title` plus `lead` on the same scaffold, a filled "Try again", a soft
  alternative, then "What we're holding for you" as a `<LookList>`. Nothing is a toast.
- **A star coming on.** The after-card says one fixed line and makes no promise about the
  count: `<AfterCard … tool="Car" />` reads "This lights the car’s star." (`tool` is the tool's
  name as its tile has it; the words are `afterCardLines()` of `@/lib/constellation`, so
  "Flights" reads "This lights the star for Flights."; `whose="your page’s"` instead, for a
  name that does not read well; no `title`, no `label`, no second line.) It stands only
  on the step where she is about to act, never on a list she opens every day. After the act,
  show the same card done, and say the count now that it is known:
  `<AfterCard … tool="Car" fresh="car">8 things left.</AfterCard>` reads "The car’s star
  is lit." and that star blooms as the screen arrives. Back on the trip, pass the same id on:
  `<TripCover … fresh={lit} />` (the figure stands complete and that one star blooms when the
  cover is seen), `<ToolTile … fresh={lit === tool.key} />` (its gold edge fades), and on Home
  `<HomePlate … fresh={lit} />`. `fresh` is the star's id in `stars` (a tool's key, a person's
  id); carry it in the address (`?lit=car`) so a reload shows it again and the next page does
  not. It is ignored unless that star is lit. A star that lights while the picture is already
  on screen blooms by itself: `fresh` is only for arriving.
- On a phone the shell hides its tabs for any address under `/plans/<id>/…` and for any screen
  that renders `<FlowScaffold>` or `<StandaloneScreen>` (the world clock). `<YourSky>` and
  `<YourSkyEmpty>` are whole screens of their own: each brings its `<main>`, asks the tabs to
  step aside and paints the whole window night. Use one as the page itself; do not wrap it in
  `<Page>` or `<StandaloneScreen>`.
- **On a computer (from 960 wide) a tool is one of two things, and the screen says which**
  with `layout` on `<FlowScaffold>` / `<StandaloneScreen>`:
  - `layout="step"` (the default): a guided step. One question, 430 wide, standing on a card
    in the middle of the window, with no rail. Searching, pasting, a short form.
  - `layout="list"`: a tool she reads and comes back to (Schedule, Who's coming, Money, a
    booking's own screen). It keeps the rail and lays out in the 720 column, as a tab does.
    `<FlowScaffold layout="list" tool="Schedule" trip={plan.title} …>`. Give the screen's
    loading skeleton the same (`<StandaloneScreen layout="list">`), or the rail arrives late.
  On a phone the two are the same screen.
- How the tabs step aside: `<Standalone />` (`shell/chrome`) counts itself on `<html>`
  (`data-bare`; `<Standalone list />` `data-aside`, which hides the tabs on a phone only;
  `<Standalone night />` also `data-night`) and the rules in `globals.css` answer.
  It is not React state, on purpose: do not hide the bar from a context or a prop. Never write
  `html:has(…)` for something a screen asks of the page: Next keeps the page you came from in
  the document, hidden, and it would go on asking.
- **The step line stays one row.** `<Steps>` works out from its names whether they fit; when
  they do not, only the current step keeps its name and the others stand as circles (a screen
  reader still hears every name). Short names are still better: two words at most.
- **The flow bar names the browser's tab**: "Rental car · Hartley Family Christmas · Étoile",
  from `tool` and `trip`. `tab="Change a cost"` on `<FlowScaffold>` / `<FlowBar>` when the tab
  should say more than the tool's name; `tab={false}` for a bar that is not its page's own.
  A page's static `metadata.title` is only the name while it loads: keep it as the tool's name.
- In the document the tabs come before the page (from 960 they are the first thing on screen),
  after a "Skip to the page" link. Lay a screen out in the order it is read: do not reorder
  with CSS `order`.

### Words, and access for everyone

- Words follow DESIGN.md section 12 and the vocabulary table in the build spec (section 3):
  Heads up, "3 things left", "Needs you", Stay, Car, Rides, Food, Send ahead, Who's coming,
  "I'm coming" / "Can't make it", Change (never Edit), Your sky. A button says what will happen
  ("Find a minivan"), never "Submit" or "OK". Never put the star metaphor in a button, a
  question or an instruction. Numbers are digits; times are "9:30 AM"; dates are "Sat Dec 19".
- Focus is always visible (a 3px starlight outline: do not remove it). Every input has a label
  (the field components wire label, hint and error). A status is a word plus a shape. A mistake
  is a sentence under its field with a heavier edge, never red. Things that change are
  announced (`live` on a heading, `role="status"`, `role="alert"`). A sheet is a modal dialog.
  Pictures have words; decoration is `aria-hidden`.
- **Where the keyboard goes, and what is read out, is done for you** (`shell/page-focus`, in
  the root layout). Do not write your own `focus()` or announcer for these:
  - *A page change*: the keyboard is put on the new page's `<h1>`, which is read out. So every
    screen has exactly one `<h1>` that names it (`<ScreenTitle>`, a flow's question, a cover's
    name), and it is on the page as early as it can be.
  - *The pressed button is gone* (removed, replaced, or `disabled` while it worked): if it
    comes back it gets the keyboard back and its new words are read; otherwise the page's
    heading does. Prefer `<Button busy>` to `disabled`: it never loses the keyboard at all.
  - *A step changes in place* (a flow's question changes while its pinned button is under the
    keyboard): the new question takes the keyboard and is read out.
  - *A mistake*: give the field its `error`. The sentence is an alert (spoken at once), and if
    the keyboard was on the button she pressed it is put on the first field that needs fixing.
    Do not also render the same sentence in a `role="alert"` of your own: show a form-level
    line only for a failure that belongs to no field.
  - *Something was saved*: that one is yours. Say it with `useToast()` (above), or with a
    `role="status"` line that is already on the page before its words change.
- A control repeated on one screen says what it is about (`aria-label="Remind me: check in for
  UA 1722"`), starting with its visible words. A `<SectionHead link>` takes it in the link:
  `link={{ href, label: "Open", "aria-label": "Open your sky" }}`.
- The count on the Heads up tab comes from `needsYouCount()` in
  `src/components/shell/needs-you.ts`, which asks `loadNeedsYouCount()` of the Home feature: the
  same set Home's sentence counts. Change what "needs you" means there, not in the shell.
  The tabs are part of the layout, which is not drawn again on a page change, so the count is
  asked for again when she arrives on a screen with tabs (`shell/live-needs-you`): an action
  that changes it and then sends her elsewhere needs to do nothing more.
- The system has its own browser spec, `e2e/kit.spec.ts` (the tabs stepping aside over twenty
  loads, Home's plate at four widths, the sheet and its Close button, a question that deletes,
  where the keyboard goes after a page change, a vanished button, a mistake and a changed
  step, the tab's name, the step line, a guided step's card and a list tool's rail, a place
  field, the stepper, a busy button, copy, the toast, large text, a contrast theme, a held
  choice through two saves). If you change a part it covers, run it:
  `E2E_MODE=dev npx playwright test e2e/kit.spec.ts`.

### Added in the fix rounds, one line each

Each of these exists and is in use; reach for it before writing your own. (Add to this list
when you add a prop: add, never rename or remove, while other people are building on it.)

| Prop or part | One line |
| --- | --- |
| `fresh` on a picture: the id of the star she has just lit | `<TripCover … stars={view.figure.stars} fresh={lit} />` (the same on `<HomePlate>`, `<Constellation>`, `<ConstellationFigure>`, `<AfterCard>`) |
| `fresh` on a tile: true for the tool she has just settled | `<ToolTile … status="done" words="Booked" fresh={lit === tool.key} />` |
| `tool` on the after-card: its one fixed line | `<AfterCard place={place} night={night} seed={seed} stars={view.figure.stars} href={hub} tool="Car" />` |
| `whose` instead of `tool`, for a name that does not read well | `<AfterCard … whose="your page’s" />` reads "This lights your page’s star." |
| `tab` on a screen with tabs: the browser tab's name | `<Page tab={[plan.title]}>` gives "Grandma June's 80th · Étoile" |
| `tab` on a flow: more than the tool's name, or nothing | `<FlowScaffold tool="Money" trip={plan.title} tab="Change a cost" …>`; `tab={false}` for a bar that is not its page's own |
| `<TabTitle>` / `tabTitle()`: the same name, where neither of those is rendered | `<TabTitle parts={["Your reply", plan.title]} />`; `tabTitle("Flights", plan.title)` for a string |
| `layout` on a tool: a list she comes back to keeps the rail on a computer | `<FlowScaffold layout="list" tool="Schedule" trip={plan.title} …>`, and its skeleton `<StandaloneScreen layout="list">` |
| `<PlainScreen>`: a screen outside the shell | `<PlainScreen><ErrorState headingLevel="h1" title="Something went wrong." action={…} /></PlainScreen>` |
| `headingLevel` on `<EmptyState>` / `<ErrorState>`: when it is the screen's own title | `<EmptyState headingLevel="h1" icon={Compass} title="We can’t find that page." />` |
| `copyText()`: the one copy helper | `const copied = await copyText(code);` (false: say so, and let her select it herself) |
| `focus` on a sheet: where the keyboard starts | `<Sheet … focus="first">` only when the first answer does no harm; the default is the question |
| `still` on a note row: only read, not pressed | `<NoteRow still icon={Sun}>Sunset is 5:33 PM.</NoteRow>` |
| A held choice in a form with an action | `<RadioCards name="mode" value={mode} onChange={setMode} options={…} />`: it stays chosen when React resets the form after a save (the same for `<Segmented>`, `<Switch checked onChange>`, `<Checkbox checked onChange>`). No hidden field, no `key` to remount it |
| `said` on a star: its place in the plain list under a picture | `planPeopleStars()` fills it in ("coming", "can’t make it", "maybe", "no reply yet"); a thing's star reads "done", "needs you" or "not done yet". Never "lit" |

### Adding to the system

If a screen needs a part that does not exist, add a component to `src/components/ui/` (one file,
a unique name, a comment at the top saying what it is for), built from the tokens and from the
parts that are there, and add it to `/dev/kit` in every state. Do not write the same cluster of
utility classes twice in feature code, and do not restyle a system component from outside with
`className` beyond placing it (margins, width).

A new page or route handler under `src/app/dev` starts with
`if (process.env.NODE_ENV === "production") notFound();` as its first statement: a layout's
guard alone answers 404 but still ships the page in the build. `src/app/dev/guard.test.ts`
fails until it does.

## Pages: static shell, then `<Suspense>`

This Next.js prerenders every page into a static shell (Cache Components). The page function
must be **synchronous** and read nothing at request time. Everything that reads `params`,
`searchParams`, the session or the database goes in an async child inside `<Suspense>`.
Reading them outside a boundary is a build error.

```tsx
// src/app/(app)/plans/[planId]/people/page.tsx
import { Suspense } from "react";
import { AddPersonForm } from "@/features/people/add-person-form";
import { listParties, listPeople } from "@/features/people/queries";
import { requirePlan, requireUser } from "@/lib/auth";

// 1. Synchronous: this is the static shell. No await, no session, no database.
export default function PeoplePage({ params }: PageProps<"/plans/[planId]/people">) {
  return (
    <main>
      <h1>Who&apos;s coming</h1>
      {/* 2. Anything that reads params, the session or the database goes inside <Suspense>. */}
      <Suspense fallback={<p>Loading…</p>}>
        <People params={params} />
      </Suspense>
    </main>
  );
}

// 3. The async child: await params, check the user, check the plan, then load.
async function People({ params }: Pick<PageProps<"/plans/[planId]/people">, "params">) {
  const { planId } = await params;
  const user = await requireUser(`/plans/${planId}/people`); // signed out: to /sign-in, and back after
  const plan = await requirePlan(user, planId);               // not theirs, or not there: not-found page
  const [people, parties] = await Promise.all([listPeople(plan.id), listParties(plan.id)]);
  return (
    <>
      {people.length === 0 ? <p>Nobody yet. Add the first person below.</p> : (
        <ul>{people.map((person) => <li key={person.id}>{person.name}</li>)}</ul>
      )}
      <AddPersonForm planId={plan.id} parties={parties} />
    </>
  );
}
```

- `PageProps<"/route">` and `LayoutProps<"/route">` are global types, generated for routes that
  exist. `params` and `searchParams` are promises: pass them down, await them inside the boundary.
- `getUser()`, `requireUser()` and `requirePlan()` come from `@/lib/auth`. All three read the
  session, so they only work inside `<Suspense>` (or in an action or route handler).
- Layouts are part of the shell too: never read the session in a layout body. Put a
  `<Suspense>` around the part that needs it.
- The current time is request data as well. On the server get it with `await requestNow()`
  (`@/lib/request`), inside the boundary, and pass it down as `now`; a bare `new Date()` in a
  component can be frozen into the shell. A clock that ticks is a client component that renders
  a placeholder on the server (`useSyncExternalStore` with a server snapshot of `null`).
- `<Link href>` is type-checked against real routes. For a path built from a variable, write
  ``href={`/plans/${plan.id}` as Route}`` (`import type { Route } from "next"`).
- Read the bundled guide before anything unusual: `node_modules/next/dist/docs/01-app/`.

## Server actions

Every mutation is a server action in `src/features/<feature>/actions.ts`. An action is a public
POST endpoint: it checks the user and the plan itself, every time.

```ts
// src/features/people/actions.ts
"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { fail, formText, invalid, ok, type ActionResult } from "@/lib/action";
import { findPartyInPlan, requirePlan, requireUser } from "@/lib/auth";

const addPersonSchema = z.object({
  partyId: z.string().min(1, "Choose a household"),
  name: z.string().min(1, "Enter a name").max(120, "Use a shorter name"),
});

export type AddPersonResult = ActionResult<{ personId: string }>;

export async function addPerson(_prev: AddPersonResult | null, formData: FormData): Promise<AddPersonResult> {
  // 1. Who is asking.
  const user = await requireUser();
  // 2. The plan, only if this user owns it. Anything else ends in the not-found page.
  const plan = await requirePlan(user, formText(formData, "planId"));

  // 3. Validate what was sent. Never throw for something a person can cause.
  const values = { partyId: formText(formData, "partyId"), name: formText(formData, "name") };
  const parsed = addPersonSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);

  // 4. Every id that came from the browser is checked against the plan before it is used.
  //    (requireParty(plan, id) does the same and ends in the not-found page instead.)
  const party = await findPartyInPlan(plan.id, parsed.data.partyId);
  if (!party) return fail("That household is no longer part of this plan.", { values });

  // 5. Write.
  const db = await getDb();
  const [person] = await db
    .insert(schema.people)
    .values({ planId: plan.id, partyId: party.id, name: parsed.data.name })
    .returning({ id: schema.people.id });

  // 6. Show the change. Pages read their data uncached at request time, so there is no cache
  //    to expire: refresh() re-renders the current route in the same response.
  refresh();
  return ok({ personId: person.id });
}
```

```tsx
// src/features/people/add-person-form.tsx
"use client";

import { useActionState } from "react";
import { addPerson, type AddPersonResult } from "./actions";

export function AddPersonForm({ planId, parties }: { planId: string; parties: { id: string; name: string }[] }) {
  const [state, formAction, pending] = useActionState<AddPersonResult | null, FormData>(addPerson, null);
  const failed = state && !state.ok ? state : null;
  return (
    <form action={formAction}>
      <input type="hidden" name="planId" value={planId} />
      <label>
        Name
        <input name="name" required defaultValue={failed?.values?.name} />
      </label>
      <label>
        Household
        <select name="partyId" defaultValue={failed?.values?.partyId}>
          {parties.map((party) => <option key={party.id} value={party.id}>{party.name}</option>)}
        </select>
      </label>
      {failed && <p role="alert">{failed.error}</p>}
      <button type="submit" disabled={pending}>Add person</button>
    </form>
  );
}
```

- The result is always `{ ok: true, … } | { ok: false, error, fieldErrors?, values? }`
  (`src/lib/action.ts`: `ok()`, `fail()`, `invalid(zodError, values)`). Return failures; throw
  only for bugs. `redirect()` and `notFound()` also throw: keep them outside `try`.
- React clears a form after its action runs. Send back what was typed in `values` and put it in
  `defaultValue`, as above. Never send a password back.
- After a write call `refresh()` (from `next/cache`). `revalidatePath` and `updateTag` are only
  for data you cached yourself with `"use cache"`.
- Render every field of a form with the form. Never stream one field into a form that is
  already on the page (a server component in its own `<Suspense>` inside the form): until React
  reveals it, the field is not in the form and a quick submit goes without it.
- A form submitted before the page's scripts have loaded is held and sent once React is ready.
  The guard is in `src/app/layout.tsx`; you get it for free. Do not remove it: without it a
  failed action answers with a blank page in a production build.
- **Public (guest) actions** take a slug and, where needed, a guest token. They never trust an id
  from the browser without checking it belongs to that page's plan, and they start with
  `rateLimit()`, **twice**: once per page and address, once per page alone. The address can be
  many addresses (and is `"unknown"` when no platform or proxy vouches for it), so the second
  limit is the one that really holds:
  ```ts
  const ip = await clientIp();
  if (ip !== UNKNOWN_ADDRESS) {
    const mine = await rateLimit(rateLimitKey("rsvp", slug, ip), { limit: 10, windowMs: 10 * 60_000 });
    if (!mine.ok) return fail(`Too many tries. Wait ${describeWait(mine.retryAfterMs)} and try again.`);
  }
  const page = await rateLimit(rateLimitKey("rsvp-page", slug), { limit: 200, windowMs: 10 * 60_000 });
  if (!page.ok) return fail(`Too many tries. Wait ${describeWait(page.retryAfterMs)} and try again.`);
  ```
  (`@/lib/rate-limit`, `@/lib/request`. Limits are off under `next dev`, on in unit tests and in
  production. `rateLimit()` goes by the database's clock; `now` is for tests only. A limit or a
  window that is not a positive number throws a `RangeError`.)
  - What to do with an unknown address is a decision, never a skipped check. Leave the
    per-address limit out, as above, only where one small allowance shared by every visitor
    would let a single stranger shut everybody out (a reply on a family's page, a new
    account), and only beside a limit that needs no address. Sign-in does the opposite: it
    counts its across-accounts limit against the one shared address.
  - A limit that is only counted when something specific happens later (an "already exists"
    answer) reads its count first with `rateLimitUsed(key, { windowMs })` and refuses early
    when it is used up. An attempt counted before the work that turned out not to be the thing
    the limit is for gives it back with `refundRateLimit(key)`.
- **Never show private fields on a share page:** confirmation codes, prices, emails, phone
  numbers, private notes, lodging access notes, door codes, guest tokens. See "Share pages" below:
  a share page never holds a `PlanData` at all.

## Share pages (`/[slug]`, `/[slug]/g/[guestToken]`)

Everything a share page needs to decide who is looking and what they may hold is in
`@/lib/guest`. Use it; do not write these again.

| Need | Use |
| --- | --- |
| Who is looking at `/[slug]` or a guest link | `await visitorFor(slug, guestToken?)` gives `{ state: "not_found" }`, `{ state: "locked", title }` (show only the passcode form) or `{ state: "open", viewer: "everyone" \| "guest", site, plan, party, person }` |
| Whose personal link this is, in a guest action | `await findGuestByToken(slug, token)` gives `{ site, plan, party, person }` or null. A token only works on its own plan's page; junk never reaches the database |
| A visitor enters the passcode | `await checkSitePasscode(slug, passcode)`: limited per page and per page + address, remembers the browser for 30 days in an HttpOnly cookie that ends when the passcode changes |
| The organizer sets or removes the passcode | `await setSitePasscode(plan.id, passcode \| null)` (after `requirePlan`). Never `hashPassword()` for a passcode |
| The data a share page works with | `toPublicPlanData(await loadPlanData({ id: visitor.plan.ownerId }, visitor.plan.id), visitor.viewer)`: a copy with only the fields a page may show. Hold that; never keep or pass on the `PlanData` |
| May this visitor see this section | `sectionIsVisibleTo(section, viewer)` (`@/lib/domain`). Never read `section.visibility` yourself: the Arrivals section is guests-only whatever is stored (`GUESTS_ONLY_SECTION_TYPES`), and `siteSectionSchema` stores it that way |

- `toPublicPlanData` works from short lists of fields that MAY appear; anything else, including
  a column added later, is left out. If a share page needs one more field, add it to the list in
  `src/lib/guest/public-data.ts` and to its test, and say so in your report. Do not select the
  column yourself on the side.
- A guest is "everyone" until they open a personal link or enter the passcode. People, parties
  and arrivals are empty for "everyone"; `counts` is always filled. Names still follow
  `site.whoIsComing`: that part is yours.
- A page that is taken down, or behind a passcode, must take everything made from it down too:
  its preview picture, its calendar file. Nothing a share page serves may be kept by a shared
  cache (`cache-control: private, no-store`), and Next's image optimizer is switched off in
  `next.config.ts` (nothing uses `next/image`; `/_next/image` would otherwise fetch any local
  path for anyone and keep it for hours). Do not switch it back on.

## The database

- `const db = await getDb()` from `@/db` is the only way in. Tables are `schema.users`,
  `schema.plans`, … (`src/db/schema.ts`; row types `Plan`, `NewPlan`, `Booking`, … are exported
  there). It works the same on the embedded local database and on hosted Postgres.
- `getDb()` is request-time: a component that calls it must be inside `<Suspense>`.
- **A plan screen starts from `PlanData`.** `const data = await loadPlanData(user, plan.id)`
  (`src/features/plans/queries.ts`) returns every row of the plan in one call: `plan, parties,
  people, arrivals, bookings, handoffs, items, tasks, expenses, settlements, site`
  (`src/lib/plan-data.ts`). Pass `data` (or the parts a function needs) plus `now` to the pure
  functions in `src/lib/` (timeline, conflicts, arrivals, readiness, money). Write a query of
  your own only for what `PlanData` does not hold. `PlanData` is the organizer's view: it never
  goes to a share page (see "Share pages").
- **What is left, and what it is called, comes from `@/lib/readiness`** (`computeReadiness`,
  `toolStates`, with `readinessConfigFor(data, now)` from `@/lib/intel/rules` as the config),
  and the plan's stars from `planThingStars()`. A screen shows those sentences as they are.
  The rules they keep, so no screen has to:
  - Nothing is "overdue". A day that has gone by reads "Book as soon as you can." or "Do this
    soon."; no sentence says "This was due". A thing whose moment has passed (a pickup after
    arrival day, groceries after their night, a to-do about getting ready once the trip has
    begun) drops out of the list instead of turning into a late chore.
  - A tool nobody has touched is not a chore: Send ahead with nothing named to send has no
    thing and no star, and Rides waits for flights. A trip or a work trip for one or two has
    no Share page to publish; Who's coming is under way ("1 of 2", "1 to add") until the list
    holds as many people as she said.
  - A box that is on its way is settled (a tick, a lit star). A to-do's star has no name in
    the picture; ringed, its tag reads "To do · needs you".
  - **When a guest says no** nothing is rewritten: `whatDependedOnDeclined(data, now)` lists
    what was counting on them (a ride they were driving, a meal they were bringing, a bed, a
    to-do), `declinedDriverOf()` and `declinedBringerOf()` answer for one booking, things
    left and the arrivals board treat the ride and the meal as open again, and Heads up says
    so in one note. A screen that names a driver or a cook asks these before it does.
  - **A to-do a tool has already done is done, ticked or not**: the plan's own starting
    to-dos "Arrange airport pickups" (once Rides shows a tick with nothing left) and "Note
    the project code" (once the plan has one) leave the things left by themselves. The To-do
    screen says the same by the same rule (`settledByTool` in `src/features/tasks/model.ts`):
    change the two together.
  - **An invite is a link to the page.** Until the page is up, the card reads "Publish the
    page, then invite your guests." and its button goes to Share page ("Review and
    publish"); once it is up, "Invite your guests." with "Copy the invite". It is one thing
    left either way.
  - **The example plan is never hers** (`plan.isExample`). `buildBriefing` keeps an example's
    notes out of "Needs you" and out of every count, marks each with `example: true`, and
    leaves them out of the lists across plans once she has a plan of her own (the example's
    own screen still gets them). A screen never counts an example's things as hers either.
- Put those queries in `src/features/<feature>/queries.ts`, starting with `import "server-only"`:
  ```ts
  // src/features/people/queries.ts
  import "server-only";

  import { asc, eq } from "drizzle-orm";
  import { getDb, schema } from "@/db";

  /** Everyone in a plan, by name. The caller has already checked the plan with requirePlan(). */
  export async function listPeople(planId: string) {
    const db = await getDb();
    return db.select().from(schema.people).where(eq(schema.people.planId, planId)).orderBy(asc(schema.people.name));
  }

  export async function listParties(planId: string) {
    const db = await getDb();
    return db
      .select({ id: schema.parties.id, name: schema.parties.name })
      .from(schema.parties)
      .where(eq(schema.parties.planId, planId))
      .orderBy(asc(schema.parties.sortOrder));
  }
  ```
- Ids are `newId()`, secrets are `newToken()` (`@/lib/ids`). Rows get their id by default.
- **Every id that comes from a browser is checked against the plan before it is used.** After
  `requirePlan`, that is `requireParty(plan, id)`, `requirePerson(plan, id)` or
  `requireBooking(plan, id)` (`@/lib/auth`; the not-found page when it is not part of the plan),
  or `findPartyInPlan` / `findPersonInPlan` / `findBookingInPlan` when you would rather return
  `fail("That household is no longer part of this plan.")`. For a list bound for a jsonb column:
  `await peopleInPlan(plan.id, sentIds)`.
  - The database backs this up where it can: a person's or an arrival's party, a hand-off's
    booking and a settlement's two people must be in the same plan, or the write fails
    (`isForeignKeyViolation`).
  - It cannot for the single-column links (`lodgingBookingId`, `driverPersonId`,
    `rideBookingId`, `assigneePersonId`, `paidByPersonId`, `bookingId` …) or for ids inside
    jsonb. Those are exactly as good as your check.
- **Ids inside jsonb can outlive what they name** (`personIds`, split `parts`, `attendeeIds`,
  seats, room lists, passengers, `arrivalIds`): they are not foreign keys. Every pure function
  that reads a `PlanData` skips an id it cannot find; none may throw on one.
- **Remove a person with `removePerson(plan.id, personId)`** (`@/db/people`), never with a bare
  delete. It takes them out of every jsonb list, and it refuses, with counts, when they paid for
  an expense, share one or have a payment recorded (`{ ok: false, reason: "has_money", … }`):
  say "Carol has payments recorded" and let the organizer deal with those first. (The database
  itself refuses to delete a person who has a settlement.)
- jsonb columns are typed with the domain types in `@/lib/domain` (`PlaceRef`, `Money`,
  `ZonedInstant`, `BookingDetails`, `ExpenseSplit`, `SiteSection`, `RsvpQuestion`, …), each with
  a Zod schema. TypeScript only checks the shape you claim: validate with the schema before
  writing anything a person or a provider sent.
  - **An input left empty arrives as `""`, and an optional text field in these schemas refuses
    `""`** (it accepts the field being absent). Pass form input through `withoutEmptyText(…)`
    (`@/lib/domain`) before a domain schema reads it, or write `formText(fd, "notes") || undefined`.
  - Text is cleaned for you: `formText()` and the `shortText` / `longText` schemas remove control
    characters (Postgres refuses U+0000), and `shortText` turns line breaks into spaces.
  - A web address stored through `httpUrlSchema` is trimmed and normalised; one with spaces, a
    line break or `user:password@` in it is refused.
- A booking's kind-specific fields are in `bookings.details`. Write them through
  `parseBookingDetails(kind, withoutEmptyText(input))`; read them with
  `switch (booking.details.kind)` or `isBookingOf(booking, "flight")`.
  - **`parsed.error` is developer wording** ("segments.0.arrivesAt: A flight lands after it takes
    off", "propertyName: Too small: expected string to have >=1 characters"). Log it; show the
    person a sentence of your own, or `invalid({ issues: parsed.issues }, values)` for messages
    beside the fields.
  - The schemas refuse a flight to the airport it left from, a return before the departure, a
    ship-by date after the target date and a "last possible day" before the recommended one.
    They do NOT refuse flight segments out of time order: the schedule reports that to the person.
- **Money** is whole minor units plus a three-letter currency (the database checks both; the
  columns are 64-bit). Read what a person typed with `parseMoneyInput(text, currency)`: it
  understands `1,234.50`, `1.234,50`, `1 234,50`, `$12` and `12,50 €`, and returns null, never a
  different amount, for anything that is not one clear number (`12 for 2`, `1e3`, `(5.00)`).
  Show money with `formatMoney()`; it never throws.
- `isUniqueViolation(error)` (`@/db/errors`) tells a taken slug or email from a real failure.
  A failed statement's error names the statement, the SQLSTATE and the constraint, and nothing
  else: the values it carried are removed before anything can log them (`src/db/redact.ts`).
  Set `DB_ERROR_DETAILS=1` on your own machine if you need to see them. Never log a row yourself.
- External feeds go through `cached(key, lifetimeMs, fetcher)` (`@/lib/cache`): one shared copy,
  the last good value when the source is down or does not answer within `timeoutMs` (10 s by
  default), never a throw. What comes back is always the JSON form of what the fetcher returned,
  on the first call as on a cache hit: a `Date` is a string, `undefined` fields are gone. Build
  your types for that.
  - A copy stamped more than five minutes ahead of the clock (stored while someone looked at
    another day with `--days` or the `etoile_now` cookie) is never served as fresh: it is
    fetched again. Code that reads a stored row itself with `peekCached()` and goes by its
    times asks `isStampedAhead(row.fetchedAt, now)` first.
- Hashing a password can now say "busy": `hashPassword()` and `verifyPassword()` throw a
  `PasswordBusyError` when too many hashes are waiting. Catch it with `isPasswordBusy(error)` and
  ask the person to try again in a moment. New passwords are checked with `passwordProblem()`
  (`@/lib/auth/password-rules`).

### Testing with a database

Unit tests sit next to the code (`*.test.ts`) and never touch the development database.
`createTestDb()` gives the test file a private in-memory Postgres with the real migrations, and
makes `getDb()` return it, so the code under test needs no special wiring:

```ts
// src/features/people/actions.test.ts
import { afterAll, beforeAll, expect, it, vi } from "vitest";

// A signed-in user, and Next's request-only functions stubbed. vi.mock calls go before imports.
const currentUser = { id: "" };
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  requireUser: async () => currentUser,
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`REDIRECT ${url}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
}));

import { schema } from "@/db";
import { createTestDb, type TestDb } from "@/db/testing";
import { addPerson } from "./actions";

let t: TestDb;
let planId: string;
let partyId: string;

beforeAll(async () => {
  t = await createTestDb();
  const home = { kind: "home" as const, name: "Chicago", tz: "America/Chicago" };
  const [user] = await t.db.insert(schema.users).values({ email: "lydia@example.com", name: "Lydia", passwordHash: "x", home }).returning();
  currentUser.id = user.id;
  const [plan] = await t.db.insert(schema.plans).values({ ownerId: user.id, template: "trip", title: "Trip", origin: home, tz: home.tz }).returning();
  planId = plan.id;
  const [party] = await t.db.insert(schema.parties).values({ planId, name: "The Hartleys" }).returning();
  partyId = party.id;
});
afterAll(() => t.close());

it("adds a person to the plan", async () => {
  const form = new FormData();
  form.set("planId", planId); form.set("partyId", partyId); form.set("name", "Theo");
  expect(await addPerson(null, form)).toMatchObject({ ok: true });
  expect((await t.db.select().from(schema.people)).map((p) => p.name)).toEqual(["Theo"]);
});
```

Pure logic (anything under `src/lib/` that takes plain data) needs none of this: call it.
Async Server Components cannot be rendered by Vitest; cover them with Playwright.

If your test stands in for `cookies()` from `next/headers`, make its `set` behave like a browser:
a cookie set with `maxAge: 0` is removed. That is how the session cookie is removed on sign-out
(`cookies().delete(name)` cannot remove a `__Host-` cookie, so it is not used):

```ts
set: (name: string, value: string, options?: { maxAge?: number }) => void (options?.maxAge === 0 ? jar.delete(name) : jar.set(name, value)),
```

Tests that send requests "from" different addresses set `TRUSTED_PROXY_COUNT=1`
(`vi.stubEnv`) and the `x-forwarded-for` header: without it `clientIp()` answers `"unknown"`.

### End-to-end specs

One spec per feature in `e2e/`, walking its main flow. Start each test with
`const account = await signUpFreshAccount(page)` from `e2e/support/account.ts` (a brand-new
account through the real form). Do not share an account between tests through a variable at the
top of the file. Find controls with `getByRole`; scope `getByRole("alert")` to a form
(`formAlert(page, "Save")`), because Next adds an alert node of its own to every page.

Import `test` and `expect` from `./support/test`, not from `@playwright/test`:
`import { expect, test, type Page } from "./support/test";`. It is Playwright's own `test`; in
development mode it also keeps every context of the spec (the ones opened with
`browser.newContext()` included) off the server's live-reload channel, so somebody else's edit
cannot reload a page in the middle of a test. A spec that keeps the plain `test` calls
`keepOffLiveReload(context)` from `e2e/support/live-reload.ts` itself; never copy that helper
into a spec again. Wait for a control to be alive before the first press on a page
(`Object.keys(element).some((key) => key.startsWith("__reactProps$"))`, as `alive()` in
`e2e/kit.spec.ts` does): the first visit after the server starts compiles the page, and a press
before React has the button is a press on nothing.

The shared steps (`signUpFreshAccount`, `submitSignIn`, `signOut`, `expectSignedIn`) do not depend
on what the auth pages or Home look like: they find the form by its password field, fill inputs
by their kind, submit with Enter, and read "signed in" from the session cookie. So after
`signUpFreshAccount(page)` the browser is signed in and off the sign-up page, and nothing more
is promised: **go to your own page next** (`await page.goto("/plans")`) instead of expecting a
heading on Home. `signOut(page)` works on any page.

## Time

All of it is in `@/lib/time` (pure, no React). Rules:

- An **instant** is a UTC timestamp (`timestamptz`, a `Date`, or an ISO string ending in `Z`) and
  always travels with an IANA zone: `{ at, tz }` (`ZonedInstant`), or two columns side by side.
  A string with no `Z` and no offset (`"2026-12-19T08:10"`, `"12/19/2026"`) is **not** an instant:
  every function here throws a `RangeError` on one, because JavaScript would read it in the zone
  of whatever machine runs the code. A wall-clock reading becomes an instant with
  `zonedToUtc(reading, tz)`.
- A **local date** is a `YYYY-MM-DD` string; a local time is `HH:mm`.
- A time is shown in the local time of the place where it happens. The zone comes from the
  place (`PlaceRef.tz`); the app never asks a person to choose a time zone.
- **Never call `new Date()` to mean "local time somewhere".** Take `now` as an argument and say
  which zone: `localDateOf(now, plan.tz)`, `formatClock(now, place.tz)`. The server's own zone is
  UTC; formatting without a zone is always wrong. (`now` comes from `await requestNow()` in a
  page, `new Date()` in an action, a fixed date in a test.)
- Never do date arithmetic with `Date` methods or by adding 86,400,000. Use the helpers.

| Need | Use |
| --- | --- |
| Local date-time in a zone to an instant (DST gaps and overlaps handled) | `zonedToUtc("2026-12-19T08:10", tz)` |
| What the clocks show somewhere at an instant | `utcToZoned(instant, tz)` gives `{ date, time, hour, …, weekday, offsetMinutes }` |
| A time for people | `formatClock(instant, tz, clockOptionsFor(user, "elsewhere"))` gives `.primary` ("2:41 PM") and `.secondary` (the 24-hour line, "1441 PST", **or null**: show it only when it is not null), plus `.h12`, `.h24.compact` ("1441"), `.h24.colon` ("14:41"), `.zone` |
| The same on a world clock | `formatClock(now, clock.place.tz, clockOptionsFor(user, "clock"))`: there `.secondary` is always the 24-hour line (unless the person chose a style without one) |
| "+3h", "+5h 30m" beside a clock | `offsetFromHome(tz, user.home.tz, now).label` (a real minus sign, `MINUS`, when behind) |
| "Tomorrow" / "Yesterday" beside a clock | `dayRelation(tz, user.home.tz, now)` (null when the day is the same) |
| Sunrise and sunset | `sunTimes(lat, lon, date, tz)` gives `{ kind: "normal" \| "polar_day" \| "polar_night", sunrise, sunset, … }` |
| Today somewhere; days until a date | `localDateOf(now, tz)`; `daysUntil(date, tz, now)` |
| Date arithmetic | `addDays`, `diffDays`, `compareDates`, `nightsBetween` |
| Business days (ship-by) | `addBusinessDays(date, -5, holidays)`, `businessDaysBetween`, `nextBusinessDay` |
| A date, written the one way | `formatDate(date, { weekday: true })` gives "Sat Dec 19": no comma, ever. "Dec 19" without the weekday; "Sat Dec 19, 2026" with `year`. Only the spelled-out day keeps a comma ("Saturday, December 19": `weekday: "long"`). Never build one by hand, and never take one apart: `weekdayName(date)` gives "Sat" (or "Saturday") for a date block |
| A range | `formatDateRange(start, end)` gives "Dec 19–26" (en dash; "Nov 28 – Dec 2" across months). With weekdays the join is a word: `formatDateRange(start, end, { weekday: true })` gives "Thu Jan 28 to Sun Jan 31" |
| "+1" beside an arrival time | `calendarDayDifference(departs, originTz, arrives, destinationTz)` |
| A zone fit to store | `canonicalTimeZone(tz)` gives the spelling to store ("america/chicago" becomes "America/Chicago") or null; `isIanaTimeZone(tz)` is true only for that spelling. "EST", "Etc/GMT+5" and "+05:30" are refused: fixed offsets with no daylight saving |

**The 24-hour line (product spec 3.4).** The smaller "1441 PST" line is always on for the world
clock and nowhere else, unless the person turned on "24-hour time everywhere"
(`users.show24hEverywhere`, off by default). You do not implement that rule: build the options
with `clockOptionsFor(user, "clock" | "elsewhere")` (pass `null` for a visitor with no account)
and render `.secondary` when it is not null. Schedule rows, the arrivals board, bookings and
share pages are all "elsewhere". `formatClock()` with no options is "elsewhere" with the setting
off.

Sunrise and sunset are good to about three minutes up to 62 degrees of latitude. Nearer the
poles `sunTimes().approximate` is true: write "about 11:40 AM" there.

## House rules

- Brand strings come from `BRAND` in `src/lib/brand.ts`. Never write the name inline.
- Words people see follow the build spec's vocabulary table: Heads up, Stay, Car, Rides, Food,
  Send ahead, Who's coming, Schedule, Money, Share page. Plain, warm, specific. Sentence case.
  No exclamation marks.
- Every control works by keyboard and has a visible focus. Every input has a label. Status is
  never shown by colour alone. Messages that appear use `role="alert"` or `role="status"`.
- Theme: `data-theme="light" | "dark"` on `<html>` overrides the system setting; absent means
  follow the system. It is kept in `localStorage` under `theme` and applied before first paint by
  the script in `src/app/layout.tsx` (`<ThemeChoice>` is the control). The colour tokens switch
  by themselves, so components need no `dark:` variant; it exists and follows the same rule.
- Motion: every animation and transition is written behind the `motion:` variant, which applies
  only while `<html>` has the class `motion`. The script in `src/app/layout.tsx` leaves the class
  off when the person has asked for reduced motion.
- Third-party CSS goes into the `vendor` cascade layer
  (`@import "pkg/style.css" layer(vendor);`), or it overrides every utility class.
- Every response carries a Content-Security-Policy (`next.config.ts`): scripts, styles, fonts and
  requests from this site only; images from any https address. If your feature must load
  something from another site **in the browser** (map tiles, for one), add that one origin to
  the matching line there and list it under "changes outside my paths". Fetching from a provider
  on the server needs nothing.
- No secrets in files. No telemetry. No new dependencies.
- Your report says plainly what works, what you ran and saw, what is missing or stubbed, and
  every change outside your paths. Do not claim something works unless you ran it.
