# Trinity Episcopal Church, Anoka: the website

A replacement for the Google Sites website at www.trinityanoka.org. This is a
working draft, built in December 2026. Nothing here is live yet.

## See it

You need Node 22 or newer.

```
npm install
npm run dev
```

Then open http://localhost:4321. The page reloads as you edit.

To see exactly what would be published:

```
npm run build
npm run preview
```

To show it to someone who has none of this installed, make the one-file
preview:

```
npm run build
npm run bundle
```

That writes `preview/trinity-preview.html`: the whole draft in a single file,
with every page, picture and font inside it, so it can be emailed or put on a
flash drive and opened with a double-click. Its forms are in demonstration mode
and it asks search engines not to list it. The file is made from everything
else here, so it is not kept in the repository.

The same file can be put up as a shared page that opens from a link. Shown that
way it sits inside a frame that cannot save files, print, load other websites
or remember ticks on the checklist, so those parts say so where a button would
otherwise do nothing. Each page has a name in the address (`#worship`,
`#launch-checklist`), so a link can open on any of them.

## The idea

Trinity left its building in January 2026 and now worships in a rented room
across the street. The site is designed as the next issue of the parish
bulletin, made from things that already belong to the church:

- the pen drawing from Trinity's logo, in the masthead
- the thick-and-thin rules from the cover of the 1933 anniversary bulletin
- one red, used the way a prayer book uses it, for instructions and feast days
- the church's own words and photographs
- a street map drawn to scale, because the first problem to solve is that
  people still drive to the old address

The headline, "The church across the street," is what members called
themselves when they handed out water in George Green Park in 2025. Since the
move it is literally true, and it tells a visitor where to look.

## Where things live

| To change | Open |
| --- | --- |
| Address, service time, phone, email, links | `src/data/site.js` |
| Clergy, musicians, council, partners, the history dates | `src/data/site.js` |
| Photographs, their descriptions and credits | `src/data/photos.js` and `src/assets/photos/` |
| The words on a page | `src/pages/` (one file per page) |
| Questions still waiting on an answer | `src/data/questions.js` |
| Old web addresses that forward to new pages | `src/data/redirects.js` |
| Colors, type and layout | `src/styles/site.css` |
| Draft or live | `src/data/draft.js` |

`src/data/site.js` is the one to know. Change a fact there and every page, the
footer and the information Google reads all change together.

## What looks after itself

Nobody has to edit these:

- **This Sunday.** The box names the coming Sunday in the church year and
  moves on by itself every week.
- **The season.** The ribbon and the line at the top of the page follow the
  church calendar (`src/lib/church-year.js`, which has its own tests).
- **Holy days.** The list of red-letter days drops each day once it has passed.
- **The forecast.** The Sunday box shows the forecast for ten o'clock in Anoka
  from Open-Meteo, a free weather service. If it cannot be reached the line is
  simply left out.
- **Announcements.** The notice across the top (`announcement` in
  `src/data/site.js`) takes an end date and removes itself after it.

The parish calendar is still the church's public Google Calendar, so whoever
keeps that up to date does not need to learn anything new.

The dates are worked out when the site is built and checked again in the
visitor's browser. Set the host to rebuild once a week (most hosts can do this
on a schedule) so that search engines see the right Sunday too.

## Draft mode

`src/data/draft.js` holds one switch. While `DRAFT` is `true`:

- search engines are asked to stay away
- a **Draft notes** button appears on every page and highlights each statement
  that nobody at the church has confirmed yet
- forms look and behave like the real thing but send nothing
- `/launch-checklist/` lists every open question, grouped for a meeting, and
  can be printed

Every fact on the site came from the church's old website, its public
calendar, or two articles on the diocese's website. Anything else is marked
and listed on the checklist. Set `DRAFT` to `false` only when that list is
empty.

## Things to turn on before launch

All of these are settings in `src/data/site.js`. Each one is `null` for now,
and the page copes without it.

| Setting | What happens when it is filled in |
| --- | --- |
| `forms.contact`, `forms.visit` | The contact and "tell us you are coming" forms send for real. Each takes the address a form service gives you (Formspree, Basin and Web3Forms all work). |
| `forms.newsletter` | The email sign-up slip sends for real. This is the first job of the email project: the address comes from whichever email service the church chooses. |
| `giving.onlineUrl` | A fourth way to give, "Online", appears on the Give page. |
| `giving.venmoUrl` | A button opens the church's Venmo profile directly. |
| `mailingAddress` | The address appears on the Give and Contact pages. |
| `social.youtubeChannelId` | Sunday's video can be played on the Worship page. |

## Old addresses

Links to the old Google Sites pages (`/services`, `/about-us/staff`,
`/contact-us` and the rest) forward to the matching new page. The list is in
`src/data/redirects.js`. Building the site writes it out as `vercel.json` and
`public/_redirects`, which between them cover Vercel, Netlify and Cloudflare
Pages.

## Checks

```
npm test             # the church calendar: Easter, seasons, feast days
npm run build
npm run check-links  # every link between pages, in the built site
```

## Publishing

The build is plain files in `dist/`, so any static host will do. Point the
host at this folder, with `npm run build` as the build command and `dist` as
the output folder.

## Permissions to settle

- **Photographs.** Two come from the diocese's articles and are credited to
  the Episcopal Church in Minnesota. The rest are from Trinity's old website.
  Ask before publishing, and replace any the church would rather not use.
- **The drawing.** `public/trinity-mark.svg` was traced from the small logo on
  the old site. If the church has the original artwork, use that instead.
- **The map.** Drawn from OpenStreetMap data, which asks for the credit that
  appears under it.
- **The type.** Sorts Mill Goudy, Atkinson Hyperlegible Next and Figtree are
  free to use and embed. Their licenses are in `src/assets/fonts/`.

## A note on `npm audit`

`npm audit` reports advisories in tools Astro uses while building. They concern
how those tools handle hostile input files. This site builds only its own
files and publishes plain HTML, so nothing in the published site is affected.
Updating Astro when a fixed release is out will clear them.
