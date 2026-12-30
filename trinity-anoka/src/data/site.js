/**
 * THE FACTS FILE
 *
 * Almost everything that can go out of date lives here, in one place:
 * where we meet, when, who to call, who is who, where to give. Change it here
 * and every page, the footer, and the information Google reads all update
 * together.
 *
 * Where these facts came from: the church's own website and public calendar,
 * and two articles on the diocese's website, read in December 2026. Anything
 * still to be confirmed is listed in ./questions.js and shows up on the Launch
 * Checklist page and in the site's "draft notes".
 */

export const site = {
  name: 'Trinity Episcopal Church',
  short: 'Trinity',
  place: 'Anoka, Minnesota',
  // The line under the drawing in the church's logo.
  tagline: 'Following Christ since 1858',
  url: 'https://www.trinityanoka.org',
  founded: 1858,
  timeZone: 'America/Chicago',

  // Used in page titles and search results.
  seo: {
    titleSuffix: 'Trinity Episcopal Church, Anoka MN',
    description:
      'Trinity Episcopal Church in Anoka, Minnesota. Holy Eucharist every Sunday at 10 am at the Anoka Senior Center, 1500 6th Avenue. All people are welcome, without exception.',
  },

  // ---- Where we worship ---------------------------------------------------
  venue: {
    name: 'Anoka Senior Center',
    street: '1500 6th Avenue',
    city: 'Anoka',
    state: 'MN',
    zip: '55303',
    landmark: 'in George Green Park',
    // What we hand to Google Maps and Apple Maps for directions.
    mapsQuery: 'Anoka Senior Center, 1500 6th Ave, Anoka, MN 55303',
    // From the map link on the church's own website.
    geo: { lat: 45.1916229, lon: -93.3811658 },
  },
  // Our home from Christmas 1965 until January 2026. People still drive here.
  formerBuilding: { street: '1415 6th Avenue', corner: 'Sixth Avenue and South Street' },

  // ---- How to reach us ----------------------------------------------------
  phone: { display: '(763) 421-1196', href: 'tel:+17634211196' },
  email: 'admin@trinityanoka.org',
  office: {
    note: 'We do not keep office hours. Email is read on Wednesday mornings, so that is when you will hear back.',
  },
  // Where checks and letters should go now that we have left the building.
  mailingAddress: null,

  // ---- Online ---------------------------------------------------------------
  social: {
    youtube: 'https://www.youtube.com/@TrinityEpiscopalChurchAnokaMN',
    // Where the Sunday live stream and past services are.
    streams: 'https://www.youtube.com/@TrinityEpiscopalChurchAnokaMN/streams',
    // The old site links to two different channel ids. Once we know which is
    // right, paste it here and the Worship page will show the videos in place.
    youtubeChannelId: null,
    facebook: 'https://www.facebook.com/TrinityEpiscopalChurchAnokaMn',
  },

  // ---- Giving ---------------------------------------------------------------
  giving: {
    // Paste the link from the online giving service here once one is chosen.
    onlineUrl: null,
    // How the church appears in the Venmo app.
    venmoName: 'Trinity Episcopal Anoka',
    // The church's Venmo link, for example https://venmo.com/u/…
    venmoUrl: null,
    ein: '41-0991976',
  },

  // ---- The parish calendar ---------------------------------------------------
  // The church's public Google Calendar. This is the same one the old site used.
  calendarId: 'm74a70dva18gs8mp9rm4nqakrs@group.calendar.google.com',

  // ---- Forms and the email list ---------------------------------------------
  // Until these are filled in, the forms run in demo mode: they look and behave
  // like the real thing but do not send anything.
  forms: {
    newsletter: null,
    contact: null,
    visit: null,
  },
  newsletterName: 'the Trinity e-news',

  // ---- The wider church -------------------------------------------------------
  diocese: { name: 'Episcopal Church in Minnesota', url: 'https://episcopalmn.org' },
  denomination: { name: 'The Episcopal Church', url: 'https://www.episcopalchurch.org' },

  // ---- A notice across the top of every page -----------------------------------
  // Set `text` to show one. It disappears by itself after `until` (year-month-day),
  // so an old announcement can never be left up by accident.
  announcement: {
    text: null,
    href: null,
    until: null,
  },
};

export const fullAddress = `${site.venue.street}, ${site.venue.city}, ${site.venue.state} ${site.venue.zip}`;
export const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(site.venue.mapsQuery)}`;
export const appleMapsUrl = `https://maps.apple.com/?daddr=${encodeURIComponent(site.venue.mapsQuery)}`;
export const mapEmbedUrl = `https://www.google.com/maps?q=${encodeURIComponent(site.venue.mapsQuery)}&z=17&output=embed`;
export const calendarEmbedUrl = `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(site.calendarId)}&ctz=${encodeURIComponent(site.timeZone)}&mode=AGENDA&showTitle=0&showPrint=0&showCalendars=0&showTz=0&showTabs=0`;
export const calendarSubscribeUrl = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(site.calendarId)}`;

/** The main menu, in order. `note` is the short line shown in the phone menu and the footer. */
export const nav = [
  { href: '/plan-your-visit/', label: 'I’m new', note: 'A first Sunday' },
  { href: '/worship/', label: 'Worship', note: 'What we do and why' },
  { href: '/our-story/', label: 'Our story', note: '1858 to now' },
  { href: '/neighbors/', label: 'Neighbors', note: 'Serving Anoka, finding help' },
  { href: '/events/', label: 'Calendar', note: 'This week and the days ahead' },
  { href: '/give/', label: 'Give', note: 'In person, by mail, by Venmo' },
  { href: '/contact/', label: 'Contact', note: 'Write, call, ask for prayer' },
];

// ---- When we gather ---------------------------------------------------------
// These match the church's public calendar as of December 2026.
export const weekly = [
  {
    id: 'sunday',
    when: 'Sundays',
    time: '10:00 am',
    name: 'Holy Eucharist',
    note: 'At the Anoka Senior Center and live on YouTube. Coffee afterwards.',
  },
  {
    id: 'morning-prayer',
    when: 'Wednesdays',
    time: '9:30 am',
    name: 'Morning Prayer',
    note: 'A short service of psalms, readings and prayers.',
    tbc: 'morning-prayer',
  },
];
export const monthly = [
  { when: 'First Wednesday', time: '10:30 am', name: 'Worship Team', note: 'Plans the services.' },
  { when: 'Third Tuesday', time: '6:00 pm', name: 'Church Council', note: 'Our elected leaders.' },
  { when: 'Third Wednesday', time: '10:00 am', name: 'Trinity Guild', note: 'September to May. All are welcome. Bring a bag lunch.' },
  { when: 'Fourth Wednesday', time: '10:00 am', name: 'Mission Team', note: 'Plans our work with neighbors.' },
];

// ---- People -------------------------------------------------------------------
// Taken from the staff page of the church's website. Keep these short.
export const clergy = [
  {
    id: 'dave',
    name: 'The Rev. Dave McEachron',
    short: 'Fr. Dave',
    role: 'Vicar',
    photo: 'dave',
    alt: 'Fr. Dave McEachron, smiling, in a gray jacket and clerical collar.',
    bio: 'Dave is a priest of the Episcopal Church in Minnesota and serves Trinity part time. He grew up in southern California, has lived in Minnesota for almost fifteen years, and loves history, movies and board games.',
    invite: 'He would love to meet with you: for a general chat about faith or what is going on in your life, with questions about ministry, for the sacrament of reconciliation, or to pray.',
  },
  {
    id: 'bob',
    name: 'The Rev. Robert Pierson',
    short: 'Fr. Bob',
    role: 'Priest Associate',
    photo: 'bob',
    alt: 'Fr. Bob Pierson, smiling, in a black clerical shirt.',
    bio: 'Bob was ordained a Roman Catholic priest in 1984 and received as an Episcopal priest in 2016. He served two small churches in New York’s Hudson Valley, moved to Blaine in 2023, and has been with Trinity since that July. He serves without pay.',
    invite: 'He chairs the Mission Outreach Team, leads the monthly Circle of Care, and presides at the altar about twice a month.',
  },
];
export const musicians = [
  {
    id: 'erin',
    name: 'Erin Berg',
    role: 'Music Director',
    photo: 'erin',
    alt: 'Erin Berg singing at the keyboard in the room at the Senior Center.',
    bio: 'Music Director since September 2019. Erin taught elementary music for 35 years, has sung with the Minnesota Chorale since 1996, and plays piano and harp.',
  },
  {
    id: 'stephen',
    name: 'Stephen Berg',
    role: 'Music Assistant',
    photo: 'stephen',
    alt: 'Stephen Berg playing guitar at a microphone in the room at the Senior Center.',
    bio: 'With us since 2019. Stephen plays guitar, bass, drums, lute and Irish bouzouki, and writes songs.',
  },
];
// Trinity is a mission of the diocese, so its elected leaders are a Church
// Council (also called the Bishop's Committee), not a vestry. Three-year terms.
export const council = {
  year: 2026,
  members: [
    { name: 'Belva Williams', role: 'Co-Warden' },
    { name: 'Glenn Hibbard', role: 'Co-Warden' },
    { name: 'Julie Schoephoerster', role: 'Treasurer' },
    { name: 'Jayne Neal' },
    { name: 'Kay Stickney' },
    { name: 'Fr. Bob Pierson' },
  ],
};

// ---- What we do with our neighbors ----------------------------------------------
export const partners = [
  {
    name: 'Meals on Wheels',
    since: 'Since 1976',
    text: 'Trinity was one of the founders. Our volunteers deliver for a week about every six weeks, in Anoka and Coon Rapids. It takes at least ten of us.',
    tbc: 'meals-on-wheels',
  },
  {
    name: 'ACBC Food Shelf',
    since: 'Every month',
    text: 'We have sent the Anoka County Brotherhood Council food shelf $600 a month since the pandemic began, and we hold a food drive each March.',
    href: 'https://www.acbcfoodshelf.com/',
    tbc: 'acbc',
  },
  {
    name: 'Family Promise',
    since: 'In Anoka County',
    text: 'We partner with Family Promise, which supports families through housing insecurity until they are on their feet again.',
    href: 'https://www.familypromiseanoka.org/',
  },
  {
    name: 'St. James, Liberia',
    since: 'Every quarter',
    text: 'Our sister church. We take up a collection for St. James four times a year.',
  },
  {
    name: 'United Thank Offering',
    since: 'Twice a year',
    text: 'Small thank-you gifts, saved up at home and gathered in by Kay Stickney.',
  },
];

/** Where the story has been told. Add new articles at the top. */
export const press = [
  {
    author: 'Belva Williams',
    title: 'Trinity, Anoka is on the Move!',
    source: 'Episcopal Church in Minnesota',
    date: 'July 14, 2026',
    href: 'https://episcopalmn.org/blog/faithful-innovation/trinity-anoka-move',
  },
  {
    title: 'Trinity, Anoka: George Green Park Experiment Meeting Our Neighbors!',
    source: 'Episcopal Church in Minnesota',
    date: 'August 12, 2025',
    href: 'https://episcopalmn.org/blog/faithful-innovation/trinity-anoka-george-green-park-experiment-meeting-our-neighbors',
  },
  {
    title: 'A Centuries-Old Minnesota Parish Starts Afresh',
    source: 'The Living Church',
    date: 'October 10, 2026',
    href: null,
  },
];

/** Our history, in the church's own dates. */
export const chronicle = [
  { year: '1858', when: 'September', text: 'Trinity is founded. Anoka has 500 inhabitants and four other congregations: Congregational, Methodist, Roman Catholic and Baptist. Minnesota has been a state for four months. We meet in a schoolhouse.' },
  { year: '1860', when: 'July', text: 'The first church is consecrated, at the corner of Fourth Avenue and Jackson Street. It seats about ninety.' },
  { year: '1933', when: 'September 17 and 18', text: 'The seventy-fifth anniversary. The bulletin cover is on this page.' },
  { year: '1965', when: 'Christmas', text: 'The second church, at Sixth Avenue and South Street, is ready in time for Christmas. The baby boom has filled the Sunday school, and the sanctuary is built to hold 300.' },
  { year: '1976', text: 'Trinity helps found Meals on Wheels in Anoka. We are still delivering.' },
  { year: '2008', text: 'One hundred and fifty years.' },
  { year: '2024', when: 'Fall', text: 'The budget forces the question of how Trinity will go on. More than a year of discernment follows. Closing and merging are both considered, and set aside.' },
  { year: '2025', when: 'July 27', text: 'Seven of us carry forty-eight bottles of water and a couple of bags of popsicles to a concert in George Green Park.' },
  { year: '2026', when: 'January', text: 'We begin worshipping at the Anoka Senior Center, across the street, and get the building ready to hand to the diocese.' },
];
