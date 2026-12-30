/**
 * The church year, worked out from the calendar.
 *
 * This is what lets the site name this Sunday, wear the season's color and
 * list the holy days ahead without anyone editing a page each week. It follows
 * the calendar of the Episcopal Church (Book of Common Prayer 1979).
 *
 * Dates are handled as plain calendar dates (UTC midnight), so daylight saving
 * time can never shift a Sunday.
 */

const DAY = 86400000;

export const ymd = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
export const addDays = (date, n) => new Date(date.getTime() + n * DAY);
export const diffDays = (a, b) => Math.round((a.getTime() - b.getTime()) / DAY);
export const sameDay = (a, b) => a.getTime() === b.getTime();
export const iso = (date) => date.toISOString().slice(0, 10);
const dow = (date) => date.getUTCDay(); // 0 is Sunday

const ORDINALS = [
  '', 'First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth',
  'Eleventh', 'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth',
  'Eighteenth', 'Nineteenth', 'Twentieth', 'Twenty-first', 'Twenty-second', 'Twenty-third',
  'Twenty-fourth', 'Twenty-fifth', 'Twenty-sixth', 'Twenty-seventh', 'Twenty-eighth',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Easter Day for a year (Gregorian calendar). */
export function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(year, month, day);
}

/** The First Sunday of Advent: the Sunday on or after November 27. */
export function adventStart(year) {
  const nov27 = ymd(year, 11, 27);
  return addDays(nov27, (7 - dow(nov27)) % 7);
}

/** The seasons, with the plain-English line we show beside each one. */
export const SEASONS = {
  advent: { name: 'Advent', color: 'blue', blurb: 'Four weeks of waiting and getting ready for Christmas.' },
  christmas: { name: 'Christmas', color: 'white', blurb: 'Twelve days, not one. The feast of God-with-us.' },
  epiphany: { name: 'Epiphany', color: 'green', blurb: 'The light spreads: stories of Jesus being made known.' },
  lent: { name: 'Lent', color: 'purple', blurb: 'Forty days of honesty, simplicity and turning around.' },
  'holy-week': { name: 'Holy Week', color: 'red', blurb: 'The last days of Jesus, walked one day at a time.' },
  easter: { name: 'Easter', color: 'white', blurb: 'Fifty days of resurrection. The great celebration.' },
  pentecost: { name: 'Pentecost', color: 'red', blurb: 'The Spirit arrives, and the church is sent out.' },
  ordinary: { name: 'The Season after Pentecost', color: 'green', blurb: 'The long green growing season of ordinary, faithful life.' },
};

/** The anchor dates of one calendar year. */
export function anchors(year) {
  const e = easter(year);
  const advent = adventStart(year);
  const epiphany = ymd(year, 1, 6);
  // The first Sunday after January 6 (January 7 to 13).
  const jan7 = ymd(year, 1, 7);
  const baptism = addDays(jan7, (7 - dow(jan7)) % 7);
  return {
    year,
    epiphany,
    baptism,
    ashWednesday: addDays(e, -46),
    lent1: addDays(e, -42),
    palmSunday: addDays(e, -7),
    maundyThursday: addDays(e, -3),
    goodFriday: addDays(e, -2),
    holySaturday: addDays(e, -1),
    easter: e,
    ascension: addDays(e, 39),
    pentecost: addDays(e, 49),
    trinitySunday: addDays(e, 56),
    allSaints: ymd(year, 11, 1),
    christTheKing: addDays(advent, -7),
    advent,
    christmasEve: ymd(year, 12, 24),
    christmas: ymd(year, 12, 25),
  };
}

/**
 * Everything we know about one day.
 * @param {Date} date a plain calendar date (use `ymd`)
 */
export function describe(date) {
  const year = date.getUTCFullYear();
  const a = anchors(year);
  const isSunday = dow(date) === 0;
  const weekday = WEEKDAYS[dow(date)];

  let season;
  let color;
  let title = null; // a proper name for the day, when it has one
  let note = null; // a short human line for weekdays without a name

  const sundayAfter = (start) => Math.floor(diffDays(date, start) / 7) + 1;

  if (date >= a.christmas || date < a.epiphany) {
    // ---- Christmas: December 25 through January 5
    season = 'christmas';
    color = 'white';
    const christmasDay = date >= a.christmas ? a.christmas : ymd(year - 1, 12, 25);
    const dayNumber = diffDays(date, christmasDay) + 1; // 1 to 12
    if (dayNumber === 1) title = 'Christmas Day';
    else if (date.getUTCMonth() === 0 && date.getUTCDate() === 1) title = 'The Holy Name of Our Lord';
    else if (isSunday) title = `The ${dayNumber <= 8 ? 'First' : 'Second'} Sunday after Christmas Day`;
    note = `The ${ORDINALS[dayNumber]} Day of Christmas`;
  } else if (date >= a.advent) {
    // ---- Advent
    season = 'advent';
    color = 'blue';
    if (sameDay(date, a.christmasEve)) {
      title = 'Christmas Eve';
      color = 'white';
    } else if (isSunday) {
      title = `The ${ORDINALS[sundayAfter(a.advent)]} Sunday of Advent`;
    }
  } else if (date < a.ashWednesday) {
    // ---- The Epiphany and the weeks after it
    season = 'epiphany';
    color = 'green';
    const lastSunday = addDays(a.ashWednesday, -3);
    if (sameDay(date, a.epiphany)) {
      title = 'The Epiphany';
      color = 'white';
    } else if (isSunday && sameDay(date, lastSunday)) {
      title = 'The Last Sunday after the Epiphany';
      color = 'white';
    } else if (isSunday && sameDay(date, a.baptism)) {
      title = 'The First Sunday after the Epiphany: The Baptism of Our Lord';
      color = 'white';
    } else if (isSunday) {
      title = `The ${ORDINALS[sundayAfter(a.baptism)]} Sunday after the Epiphany`;
    }
  } else if (date < a.palmSunday) {
    // ---- Lent
    season = 'lent';
    color = 'purple';
    if (sameDay(date, a.ashWednesday)) title = 'Ash Wednesday';
    else if (isSunday) title = `The ${ORDINALS[sundayAfter(a.lent1)]} Sunday in Lent`;
  } else if (date < a.easter) {
    // ---- Holy Week
    season = 'holy-week';
    color = 'red';
    if (sameDay(date, a.palmSunday)) title = 'Palm Sunday';
    else if (sameDay(date, a.maundyThursday)) { title = 'Maundy Thursday'; color = 'white'; }
    else if (sameDay(date, a.goodFriday)) title = 'Good Friday';
    else if (sameDay(date, a.holySaturday)) title = 'Holy Saturday';
    else title = `${weekday} in Holy Week`;
  } else if (date < a.pentecost) {
    // ---- Easter: fifty days
    season = 'easter';
    color = 'white';
    if (sameDay(date, a.easter)) title = 'Easter Day';
    else if (sameDay(date, a.ascension)) title = 'Ascension Day';
    else if (isSunday) title = `The ${ORDINALS[sundayAfter(a.easter)]} Sunday of Easter`;
  } else if (sameDay(date, a.pentecost)) {
    season = 'pentecost';
    color = 'red';
    title = 'The Day of Pentecost';
  } else {
    // ---- The long season after Pentecost
    season = 'ordinary';
    color = 'green';
    const nov = date.getUTCMonth() === 10;
    if (sameDay(date, a.trinitySunday)) {
      title = 'Trinity Sunday';
      color = 'white';
    } else if (sameDay(date, a.christTheKing)) {
      title = 'The Last Sunday after Pentecost: Christ the King';
      color = 'white';
    } else if (sameDay(date, a.allSaints)) {
      title = 'All Saints’ Day';
      color = 'white';
    } else if (isSunday && nov && date.getUTCDate() <= 7) {
      title = 'All Saints’ Sunday';
      color = 'white';
    } else if (isSunday) {
      title = `The ${ORDINALS[Math.floor(diffDays(date, a.pentecost) / 7)]} Sunday after Pentecost`;
    }
  }

  const s = SEASONS[season];
  return {
    date,
    iso: iso(date),
    weekday,
    isSunday,
    season,
    seasonName: s.name,
    seasonBlurb: s.blurb,
    color,
    title,
    note,
    /** The best single line for this day. */
    label: title || note || `${weekday} in ${s.name === 'The Season after Pentecost' ? 'the Season after Pentecost' : s.name}`,
  };
}

/** The Sunday on or after a date. */
export function sundayOnOrAfter(date) {
  return addDays(date, (7 - dow(date)) % 7);
}

/**
 * The principal days coming up, starting from a date.
 * These are certain (they come from the calendar); service times are not, and
 * live in src/data/site.js.
 */
export function holyDaysFrom(date, count = 6) {
  const out = [];
  for (const year of [date.getUTCFullYear(), date.getUTCFullYear() + 1]) {
    const a = anchors(year);
    out.push(
      { key: 'epiphany', date: a.epiphany, name: 'The Epiphany', blurb: 'The Magi arrive, and Christmas gives way to the season of light.' },
      { key: 'ash-wednesday', date: a.ashWednesday, name: 'Ash Wednesday', blurb: 'Lent begins with ashes and an honest word about being human.' },
      { key: 'palm-sunday', date: a.palmSunday, name: 'Palm Sunday', blurb: 'Palms, a procession, and the start of Holy Week.' },
      { key: 'maundy-thursday', date: a.maundyThursday, name: 'Maundy Thursday', blurb: 'The Last Supper, and the command to love one another.' },
      { key: 'good-friday', date: a.goodFriday, name: 'Good Friday', blurb: 'The quietest, starkest day of the year.' },
      { key: 'easter', date: a.easter, name: 'Easter Day', blurb: 'Alleluia. Christ is risen. Bring everyone you know.' },
      { key: 'pentecost', date: a.pentecost, name: 'The Day of Pentecost', blurb: 'Wear red. The Spirit shows up.' },
      { key: 'trinity-sunday', date: a.trinitySunday, name: 'Trinity Sunday', blurb: 'Our name day. A good Sunday to come and see who we are.' },
      { key: 'all-saints', date: a.allSaints, name: 'All Saints’ Day', blurb: 'We remember, by name, the people we love and see no longer.' },
      { key: 'advent', date: a.advent, name: 'The First Sunday of Advent', blurb: 'The church’s new year. The waiting begins.' },
      { key: 'christmas-eve', date: a.christmasEve, name: 'Christmas Eve', blurb: 'Candlelight, carols, and the old story told again.' },
    );
  }
  return out
    .filter((d) => d.date >= date)
    .sort((x, y) => x.date - y.date)
    .slice(0, count);
}

/** The whole year at a glance, for the church-year strip on the Worship page. */
export function yearMap(date) {
  // The church year runs Advent to Advent. Find the one we are in.
  const y = date.getUTCFullYear();
  const start = date >= adventStart(y) ? adventStart(y) : adventStart(y - 1);
  const a = anchors(start.getUTCFullYear() + 1);
  const end = a.advent;
  const spans = [
    { season: 'advent', from: start, to: ymd(start.getUTCFullYear(), 12, 25) },
    { season: 'christmas', from: ymd(start.getUTCFullYear(), 12, 25), to: a.epiphany },
    { season: 'epiphany', from: a.epiphany, to: a.ashWednesday },
    { season: 'lent', from: a.ashWednesday, to: a.palmSunday },
    { season: 'holy-week', from: a.palmSunday, to: a.easter },
    { season: 'easter', from: a.easter, to: a.pentecost },
    { season: 'ordinary', from: a.pentecost, to: end },
  ];
  const total = diffDays(end, start);
  return spans.map((s) => ({
    ...s,
    name: SEASONS[s.season].name,
    color: SEASONS[s.season].color,
    blurb: SEASONS[s.season].blurb,
    days: diffDays(s.to, s.from),
    share: diffDays(s.to, s.from) / total,
    current: date >= s.from && date < s.to,
    progress: date >= s.from && date < s.to ? diffDays(date, s.from) / diffDays(s.to, s.from) : null,
  }));
}

// ---------- formatting helpers ----------

export const monthName = (date) => MONTHS[date.getUTCMonth()];
export const shortMonth = (date) => MONTHS[date.getUTCMonth()].slice(0, 3);
export const longDate = (date) => `${WEEKDAYS[dow(date)]}, ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
export const monthDay = (date) => `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;

/**
 * Today's calendar date in Anoka, wherever the reader (or the build server) is.
 * @returns {{ date: Date, hour: number }}
 */
export function todayIn(timeZone = 'America/Chicago', now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hour12: false,
  }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return { date: ymd(get('year'), get('month'), get('day')), hour: get('hour') % 24 };
}

/**
 * The Sunday a visitor is most likely asking about: today until early
 * afternoon on a Sunday, otherwise the next one.
 */
export function upcomingSunday(timeZone = 'America/Chicago', now = new Date()) {
  const { date, hour } = todayIn(timeZone, now);
  if (dow(date) === 0 && hour < 13) return date;
  return sundayOnOrAfter(addDays(date, 1));
}
