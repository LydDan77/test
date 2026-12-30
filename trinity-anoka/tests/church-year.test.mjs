import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ymd, iso, easter, adventStart, describe, holyDaysFrom, yearMap, upcomingSunday, todayIn,
} from '../src/lib/church-year.js';

test('Easter Day falls where the almanac says', () => {
  const known = {
    2024: '2024-03-31', 2025: '2025-04-20', 2026: '2026-04-05', 2027: '2027-03-28',
    2028: '2028-04-16', 2029: '2029-04-01', 2030: '2030-04-21', 2038: '2038-04-25',
  };
  for (const [year, date] of Object.entries(known)) assert.equal(iso(easter(Number(year))), date);
});

test('Advent starts on the right Sunday', () => {
  const known = {
    2022: '2022-11-27', 2023: '2023-12-03', 2024: '2024-12-01', 2025: '2025-11-30',
    2026: '2026-11-29', 2027: '2027-11-28', 2028: '2028-12-03',
  };
  for (const [year, date] of Object.entries(known)) assert.equal(iso(adventStart(Number(year))), date);
});

test('Christmas is twelve days and they are counted', () => {
  const d = describe(ymd(2026, 12, 30));
  assert.equal(d.season, 'christmas');
  assert.equal(d.color, 'white');
  assert.equal(d.label, 'The Sixth Day of Christmas');
  assert.equal(describe(ymd(2026, 12, 25)).label, 'Christmas Day');
  assert.equal(describe(ymd(2027, 1, 5)).label, 'The Twelfth Day of Christmas');
  assert.equal(describe(ymd(2027, 1, 1)).label, 'The Holy Name of Our Lord');
});

test('Sundays get their prayer book names', () => {
  const names = {
    '2026-11-29': 'The First Sunday of Advent',
    '2026-12-20': 'The Fourth Sunday of Advent',
    '2026-12-27': 'The First Sunday after Christmas Day',
    '2027-01-03': 'The Second Sunday after Christmas Day',
    '2027-01-10': 'The First Sunday after the Epiphany: The Baptism of Our Lord',
    '2027-01-17': 'The Second Sunday after the Epiphany',
    '2027-02-07': 'The Last Sunday after the Epiphany',
    '2027-02-14': 'The First Sunday in Lent',
    '2027-03-14': 'The Fifth Sunday in Lent',
    '2027-03-21': 'Palm Sunday',
    '2027-03-28': 'Easter Day',
    '2027-04-04': 'The Second Sunday of Easter',
    '2027-05-09': 'The Seventh Sunday of Easter',
    '2027-05-16': 'The Day of Pentecost',
    '2027-05-23': 'Trinity Sunday',
    '2027-05-30': 'The Second Sunday after Pentecost',
    '2027-11-07': 'All Saints’ Sunday',
    '2027-11-21': 'The Last Sunday after Pentecost: Christ the King',
    '2027-11-28': 'The First Sunday of Advent',
  };
  for (const [date, name] of Object.entries(names)) {
    const [y, m, d] = date.split('-').map(Number);
    assert.equal(describe(ymd(y, m, d)).title, name, date);
  }
});

test('named weekdays and their colors', () => {
  assert.equal(describe(ymd(2027, 1, 6)).title, 'The Epiphany');
  assert.equal(describe(ymd(2027, 2, 10)).title, 'Ash Wednesday');
  assert.equal(describe(ymd(2027, 2, 10)).color, 'purple');
  assert.equal(describe(ymd(2027, 3, 25)).title, 'Maundy Thursday');
  assert.equal(describe(ymd(2027, 3, 26)).title, 'Good Friday');
  assert.equal(describe(ymd(2027, 5, 6)).title, 'Ascension Day');
  assert.equal(describe(ymd(2026, 12, 24)).title, 'Christmas Eve');
  assert.equal(describe(ymd(2027, 5, 16)).color, 'red');
  assert.equal(describe(ymd(2027, 5, 23)).color, 'white');
  assert.equal(describe(ymd(2027, 7, 14)).color, 'green');
  assert.equal(describe(ymd(2027, 7, 14)).label, 'Wednesday in the Season after Pentecost');
  assert.equal(describe(ymd(2026, 12, 9)).color, 'blue');
});

test('every single day for ten years gets a season, a color and a label', () => {
  let day = ymd(2025, 1, 1);
  const end = ymd(2035, 1, 1);
  while (day < end) {
    const d = describe(day);
    assert.ok(d.season && d.color && d.label, iso(day));
    assert.ok(!/undefined/.test(d.label), `${iso(day)}: ${d.label}`);
    if (d.isSunday) assert.ok(d.title, `Sunday ${iso(day)} has no name`);
    day = new Date(day.getTime() + 86400000);
  }
});

test('the days ahead are in order and start from today', () => {
  const list = holyDaysFrom(ymd(2026, 12, 30), 6).map((d) => `${iso(d.date)} ${d.name}`);
  assert.deepEqual(list, [
    '2027-01-06 The Epiphany',
    '2027-02-10 Ash Wednesday',
    '2027-03-21 Palm Sunday',
    '2027-03-25 Maundy Thursday',
    '2027-03-26 Good Friday',
    '2027-03-28 Easter Day',
  ]);
});

test('the year map covers the whole year exactly once', () => {
  const map = yearMap(ymd(2026, 12, 30));
  assert.equal(map.filter((s) => s.current).length, 1);
  assert.equal(map.find((s) => s.current).season, 'christmas');
  const total = map.reduce((sum, s) => sum + s.share, 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
});

test('"this Sunday" means today until early afternoon, then next week', () => {
  // Sunday January 3, 2027, 9:00 am in Anoka (15:00 UTC)
  assert.equal(iso(upcomingSunday('America/Chicago', new Date('2027-01-03T15:00:00Z'))), '2027-01-03');
  // Same Sunday, 2:00 pm in Anoka
  assert.equal(iso(upcomingSunday('America/Chicago', new Date('2027-01-03T20:00:00Z'))), '2027-01-10');
  // Wednesday December 30, 2026
  assert.equal(iso(upcomingSunday('America/Chicago', new Date('2026-12-30T18:00:00Z'))), '2027-01-03');
  // Late Saturday night in Anoka is already Sunday in UTC: still Saturday here.
  assert.equal(iso(todayIn('America/Chicago', new Date('2027-01-03T04:30:00Z')).date), '2027-01-02');
});
