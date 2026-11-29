import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const currentUser = { id: "", name: "Lydia Hartley" };
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  requireUser: async () => currentUser,
}));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import { schema } from "@/db";
import type { User } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { findPlanData } from "@/features/plans/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import { planViewFrom } from "@/features/plans/view";
import { settledByTool, tasksModel } from "@/features/tasks/model";
import type { SessionUser } from "@/lib/auth";
import { icsForItems } from "@/lib/calendar";
import { parseBookingDetails } from "@/lib/domain";
import type { PlanData } from "@/lib/plan-data";
import { utcToZoned } from "@/lib/time";
import { addScheduleItem } from "./actions";
import { calendarChoices, calendarFileName, calendarItemsOf } from "./calendar";
import { itemFormContext, itemNeeds, pickDays, scheduleModel, type DayModel, type ScheduleView } from "./model";
import { dateBlockWords, dayWords, needsWords, whoWords } from "./words";

// The example plan every account starts with, 23 days before it begins: Dec 19 to 27 in
// Orlando, three households flying in from three cities, a stay, a pickup with its driver,
// three lots of food, five key moments each with its day and its place, and every essential
// to-do ticked. It is a demonstration (decision 1): from its first day on it is put away by
// itself. So a test that needs something still open, or the trip under way, says so with one
// of the changes below; the rows are the example's own.
const NOW = new Date("2026-11-26T21:30:00Z");
const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };

let t: TestDb;
let lydia: SessionUser;
let planId: string;

async function viewAt(now: Date = NOW): Promise<ScheduleView> {
  const data = await findPlanData(lydia, planId);
  if (!data) throw new Error("The example plan is gone");
  return planViewFrom(data, lydia, { now, include: ["schedule"] });
}

const daysOf = (view: ScheduleView) => scheduleModel(view).blocks.filter((block): block is DayModel => block.kind === "day");

type Change = (data: PlanData) => PlanData;
/** The same rows as a plan of her own: it can be under way, and over. */
const hers: Change = (data) => ({ ...data, plan: { ...data.plan, isExample: false } });
/** These moments have a day and nothing else yet: no time, not "all day", no place. */
const loose =
  (...titles: string[]): Change =>
  (data) => ({ ...data, items: data.items.map((item) => (titles.includes(item.title) ? { ...item, allDay: false, startsAt: null, endsAt: null, place: null } : item)) });
/** The airport pickup is only planned, with no driver; it and two more to-dos are not ticked yet. */
const unsettled: Change = (data) => ({
  ...data,
  bookings: data.bookings.map((booking) => (booking.details.kind === "ride" ? { ...booking, status: "planned" as const, details: { ...booking.details, driverPersonId: undefined } } : booking)),
  arrivals: data.arrivals.map((arrival) => (arrival.direction === "arrival" ? { ...arrival, driverPersonId: null } : arrival)),
  tasks: data.tasks.map((task) => (["Arrange airport pickups", "Confirm who cooks what", "Tell Marisol which day the box arrives"].includes(task.title) ? { ...task, done: false, doneAt: null } : task)),
});

async function viewWith(now: Date, ...changes: Change[]): Promise<ScheduleView> {
  const data = await findPlanData(lydia, planId);
  if (!data) throw new Error("The example plan is gone");
  return planViewFrom(changes.reduce((rows, change) => change(rows), data), lydia, { now, include: ["schedule"] });
}

beforeAll(async () => {
  t = await createTestDb();
  const [row] = await t.db.insert(schema.users).values({ email: "lydia@example.com", name: "Lydia Hartley", passwordHash: "x", home: HOME, homeAirportIata: "MSP" }).returning();
  const { passwordHash: _hash, ...user } = row as User;
  void _hash;
  lydia = user;
  currentUser.id = user.id;
  const seeded = await seedExamplePlan(lydia, { now: NOW });
  planId = seeded.planId!;
});
afterAll(() => t.close());

describe("words", () => {
  it("writes a day without a comma, and its two halves for a date block", () => {
    expect(dayWords("2026-12-24")).toBe("Thu Dec 24");
    expect(dateBlockWords("2026-12-24")).toEqual({ weekday: "Thu", date: "Dec 24" });
  });

  it("says who something is for in a few words", () => {
    const people = [
      { id: "a", name: "Ruth Hartley" },
      { id: "b", name: "Walt Hartley" },
      { id: "c", name: "June Hartley" },
      { id: "d", name: "Rob Hartley" },
      { id: "e", name: "Lydia Hartley" },
    ];
    expect(whoWords({ personIds: [], everyone: true }, people)).toBe("Everyone");
    expect(whoWords({ personIds: ["a", "b"], everyone: false }, people)).toBe("Ruth and Walt");
    expect(whoWords({ personIds: ["a", "b", "c", "d"], everyone: false }, people)).toBe("4 people");
    expect(whoWords({ personIds: ["a", "b", "c", "d", "e"], everyone: false }, people)).toBe("Everyone");
    // Someone who has since left the list is skipped, never an error.
    expect(whoWords({ personIds: ["a", "gone"], everyone: false }, people)).toBe("Ruth");
    expect(whoWords({ personIds: ["gone"], everyone: false }, people)).toBeNull();
  });

  it("leaves out someone who has said they can't make it (F4)", () => {
    const people = [
      { id: "a", name: "Ruth Hartley", rsvpStatus: "yes" },
      { id: "b", name: "Walt Hartley", rsvpStatus: "yes" },
      { id: "c", name: "Dan Kowalski", rsvpStatus: "no" },
      { id: "d", name: "Rob Hartley", rsvpStatus: "invited" },
    ];
    expect(whoWords({ personIds: ["a", "b", "c"], everyone: false }, people)).toBe("Ruth and Walt");
    // Everyone who is still coming is "Everyone", with or without the one who said no on the list.
    expect(whoWords({ personIds: ["a", "b", "c", "d"], everyone: false }, people)).toBe("Everyone");
    expect(whoWords({ personIds: ["a", "b", "d"], everyone: false }, people)).toBe("Everyone");
    // Something that was only theirs names nobody.
    expect(whoWords({ personIds: ["c"], everyone: false }, people)).toBeNull();
  });

  it("says what a key moment still needs, by the same rule as the plan's things left", () => {
    expect(needsWords({ timed: true, allDay: false, hasPlace: true })).toBeNull();
    expect(needsWords({ timed: false, allDay: true, hasPlace: true })).toBeNull();
    expect(needsWords({ timed: false, allDay: false, hasPlace: false })).toBe("a time and a place");
    expect(needsWords({ timed: true, allDay: false, hasPlace: false })).toBe("a place");
    expect(needsWords({ timed: false, allDay: false, hasPlace: true })).toBe("a time");
    expect(itemNeeds({ isKeyMoment: false, status: "confirmed", startsAt: null, allDay: false, place: null })).toBeNull();
    expect(itemNeeds({ isKeyMoment: true, status: "cancelled", startsAt: null, allDay: false, place: null })).toBeNull();
  });
});

describe("the example plan's schedule", () => {
  it("opens on the days when nothing is left for Schedule, with one button to add something", async () => {
    const view = await viewAt();
    const model = scheduleModel(view);
    expect(model.name).toBe("Schedule");
    // Every key moment has its day and its place: Schedule is not among the things left.
    expect(view.thingsLeft.items.find((item) => item.kind === "schedule")).toBeUndefined();
    expect(model.sentence).toMatchObject({ title: "9 days in Orlando, day by day.", next: null });
    expect(model.action).toEqual({ icon: "add", label: "Add something", href: `/plans/${planId}/schedule/add` });
    expect(model.empty).toBe(false);
    expect(model.earlier).toBe(0);
    expect(model.loose).toEqual([]);
  });

  it("opens with what the plan says is left, and the button that starts on it", async () => {
    const view = await viewWith(NOW, loose("Everyone arrives, pizza night", "A day at the parks", "Beach day"));
    const model = scheduleModel(view);
    // The same sentence the trip shows for Schedule: the two can never disagree.
    const thing = view.thingsLeft.items.find((item) => item.kind === "schedule")!;
    expect(model.sentence.title).toBe(thing.sentence);
    expect(model.sentence.title).toBe("3 key moments need a time and a place.");
    expect(model.action).toMatchObject({ icon: "finish", label: "Start with “Everyone arrives, pizza night”" });
    const first = view.data.items.find((item) => item.title === "Everyone arrives, pizza night")!;
    expect(model.action.href).toBe(`/plans/${planId}/schedule/${first.id}`);
  });

  it("lists the days in order, with days in a row that are empty said once", async () => {
    const model = scheduleModel(await viewAt());
    expect(model.blocks.map((block) => (block.kind === "day" ? block.label : `gap: ${block.label}`))).toEqual([
      "Sat Dec 19",
      "gap: Dec 20–21",
      "Tue Dec 22",
      "gap: Wed Dec 23",
      "Thu Dec 24",
      "Fri Dec 25",
      "Sat Dec 26",
      "Sun Dec 27",
    ]);
    const days = model.blocks.filter((block): block is DayModel => block.kind === "day");
    expect(days.map((day) => day.note)).toEqual(["Day 1", "Day 4", "Day 6", "Day 7", "Day 8", "Day 9"]);
    expect(days.every((day) => !day.today && day.nowAfter === null)).toBe(true);
    // A day with nothing on it is one quiet line, alone or in a run (D11): "Add" goes straight to
    // a single day, and to "Pick a day" for several.
    expect(model.blocks[3]).toMatchObject({ kind: "gap", days: 1, label: "Wed Dec 23", addHref: `/plans/${planId}/schedule/add?day=2026-12-23` });
    expect(model.blocks[1]).toMatchObject({ kind: "gap", days: 2, addHref: `/plans/${planId}/schedule/add` });
  });

  it("shows the stay and the food from the bookings, each opening its booking in its own tool", async () => {
    const view = await viewAt();
    const [first] = daysOf(view);
    const titles = first.stops.map((stop) => stop.title);
    expect(titles).toContain("Check in at Lakeside house");
    // A whole-day moment leads its day; one with no time yet would come last.
    expect(titles[0]).toBe("Everyone arrives, pizza night");
    const waiting = daysOf(await viewWith(NOW, loose("Everyone arrives, pizza night")))[0].stops.map((stop) => stop.title);
    expect(waiting[waiting.length - 1]).toBe("Everyone arrives, pizza night");

    const stay = view.data.bookings.find((booking) => booking.kind === "lodging")!;
    const checkIn = first.stops.find((stop) => stop.title === "Check in at Lakeside house")!;
    expect(checkIn).toMatchObject({ own: false, href: `/plans/${planId}/stay/${stay.id}`, status: { shape: "done", label: "Booked" }, detail: "8 nights", who: "Everyone", onPage: false });
    expect(checkIn.time).toMatchObject({ kind: "at", tz: "America/New_York" });

    // Something only planned says so.
    expect(first.stops.find((stop) => stop.title.startsWith("Groceries"))?.status).toEqual({ shape: "going", label: "Planned" });
  });

  it("does not name someone who has said no beside the stay they were down for (F4)", async () => {
    const data = (await findPlanData(lydia, planId))!;
    const id = (name: string) => data.people.find((person) => person.name === name)!.id;
    const named = (ids: string[], no: string[]) =>
      planViewFrom(
        {
          ...data,
          // Only the stay itself says who it is for: no room lists, nobody's own "staying at".
          people: data.people.map((person) => ({ ...person, lodgingBookingId: null, ...(no.includes(person.id) ? { rsvpStatus: "no" as const } : {}) })),
          bookings: data.bookings.map((booking) => (booking.details.kind === "lodging" ? { ...booking, personIds: ids, details: { ...booking.details, rooms: [] } } : booking)),
        },
        lydia,
        { now: NOW, include: ["schedule"] },
      );
    const checkIn = (view: ScheduleView) => daysOf(view)[0].stops.find((stop) => stop.title === "Check in at Lakeside house")!;
    const three = [id("Ruth Hartley"), id("Walt Hartley"), id("Dana Hartley")];
    expect(checkIn(named(three, [])).who).toBe("Ruth, Walt and Dana");
    expect(checkIn(named(three, [id("Dana Hartley")])).who).toBe("Ruth and Walt");
    // A booking that lists all nine is still "Everyone" once one of them has said no.
    expect(checkIn(named(data.people.map((person) => person.id), [id("Dana Hartley")])).who).toBe("Everyone");
  });

  it("says a day’s travel once, as a row that opens to who lands when, on the place’s own clocks (D11)", async () => {
    const view = await viewAt();
    const days = daysOf(view);
    const first = days[0];
    // Three households fly in from three cities: not four flight legs in three cities' times.
    expect(first.stops.filter((stop) => stop.title.startsWith("Flight "))).toEqual([]);
    const travel = first.stops.filter((stop) => stop.inside);
    expect(travel).toHaveLength(1);
    const [arriving] = travel;
    expect(arriving).toMatchObject({ title: "Everyone flies in", detail: "3 flights", status: { shape: "done", label: "All booked" }, href: `/plans/${planId}/flights`, until: { word: "the last lands", tz: "America/New_York" } });
    const clockThere = (stop: { time: { kind: string; at?: string } }) => utcToZoned(stop.time.at!, "America/New_York").time;
    // Each household is one row, however many planes it changes, at the time it lands in Orlando and in that order.
    expect(arriving.inside!.map((stop) => [clockThere(stop), stop.title, stop.detail])).toEqual([
      ["16:00", "The Minneapolis Hartleys land", "DL 1482 from Minneapolis"],
      ["18:20", "Dana and Chris land", "UA 1722 and UA 2041 from Portland, changing in Denver"],
      ["18:50", "Ruth and Walt land", "AS 1054 from Seattle"],
    ]);
    // The row is at the first landing, and each landing opens its own booking in Flights.
    expect(arriving.time).toEqual(arriving.inside![0].time);
    for (const stop of arriving.inside!) {
      const booking = view.data.bookings.find((row) => row.id === stop.href.split("/").pop());
      expect(booking?.kind).toBe("flight");
      expect(stop.status).toEqual({ shape: "done", label: "Booked" });
    }

    // The way home, the same: when each household leaves Orlando.
    const last = days[days.length - 1];
    const leaving = last.stops.find((stop) => stop.inside)!;
    expect(leaving).toMatchObject({ title: "Everyone flies home", detail: "3 flights", until: { word: "the last leaves" } });
    expect(leaving.inside!.map((stop) => [clockThere(stop), stop.title, stop.detail])).toEqual([
      ["08:15", "Ruth and Walt fly home", "AS 1055 to Seattle"],
      ["11:05", "The Minneapolis Hartleys fly home", "DL 1483 to Minneapolis"],
      ["12:10", "Dana and Chris fly home", "UA 1138 and UA 573 to Portland, changing in Denver"],
    ]);
    // A change of planes in Denver is not a thing on the family's schedule: no day is made for it, and no row.
    expect(days.flatMap((day) => day.stops).filter((stop) => /Denver to|to Denver/.test(stop.title))).toEqual([]);
  });

  it("reads every day top to bottom in one clock: no time is earlier than the one above it (D11)", async () => {
    for (const day of daysOf(await viewAt())) {
      const times = day.stops.filter((stop) => stop.time.kind === "at").map((stop) => (stop.time.kind === "at" ? utcToZoned(stop.time.at, stop.time.tz) : null)!);
      expect(times.map((time) => time.time), day.label).toEqual([...times.map((time) => time.time)].sort());
      for (const stop of day.stops) {
        if (!stop.inside) continue;
        const inside = stop.inside.map((inner) => (inner.time.kind === "at" ? utcToZoned(inner.time.at, inner.time.tz).time : ""));
        expect(inside, stop.title).toEqual([...inside].sort());
      }
    }
  });

  it("keeps her own flights leg by leg when hers is the day’s only journey, and says anyone else’s as a landing", async () => {
    const view = await viewAt();
    const flights = view.data.bookings.filter((booking) => booking.kind === "flight");
    const mine = flights.find((booking) => booking.personIds.includes(view.data.people.find((person) => person.role === "organizer")!.id))!;
    // Only her own household flies: she sees each flight she has to catch, with the time it leaves.
    const alone = planViewFrom({ ...view.data, bookings: view.data.bookings.filter((booking) => booking.kind !== "flight" || booking.id === mine.id) }, lydia, { now: NOW, include: ["schedule"] });
    const [first] = daysOf(alone);
    const leg = first.stops.find((stop) => stop.title === "Flight DL 1482, Minneapolis to Orlando")!;
    expect(leg).toMatchObject({ href: `/plans/${planId}/flights/${mine.id}`, who: "5 people", until: { word: "Lands", tz: "America/New_York", note: "Orlando time" } });
    expect(first.stops.some((stop) => stop.inside)).toBe(false);

    // Only another household flies that day: one row, said the way the place sees it.
    const theirs = flights.find((booking) => booking.id !== mine.id && booking.details.kind === "flight" && booking.details.segments.some((segment) => segment.originIata === "SEA"))!;
    const others = planViewFrom({ ...view.data, bookings: view.data.bookings.filter((booking) => booking.kind !== "flight" || booking.id === theirs.id) }, lydia, { now: NOW, include: ["schedule"] });
    const landing = daysOf(others)[0].stops.find((stop) => stop.title === "Ruth and Walt land")!;
    expect(landing).toMatchObject({ detail: "AS 1054 from Seattle", href: `/plans/${planId}/flights/${theirs.id}`, time: { kind: "at", tz: "America/New_York" } });
    expect(landing.inside).toBeUndefined();
    expect(daysOf(others).flatMap((day) => day.stops).filter((stop) => stop.title.startsWith("Flight "))).toEqual([]);
  });

  it("says a change of clocks once, on the first thing that happens on them", async () => {
    const days = daysOf(await viewAt());
    const notes = days.flatMap((day) => day.stops).filter((stop) => stop.zoneNote !== null);
    // Landing comes before check-in at the same minute: nobody checks in before they land.
    expect(notes.map((stop) => [stop.title, stop.zoneNote])).toEqual([["Everyone flies in", "Orlando time from here (1 hour ahead of Minneapolis)"]]);
    expect(days[0].stops.slice(0, 3).map((stop) => stop.title)).toEqual(["Everyone arrives, pizza night", "Everyone flies in", "Check in at Lakeside house"]);
  });

  it("marks what she added: where it is changed, what it still needs, and whether the page shows it", async () => {
    const view = await viewAt();
    const stops = daysOf(view).flatMap((day) => day.stops);
    const dinner = stops.find((stop) => stop.title === "Christmas Eve dinner")!;
    const item = view.data.items.find((row) => row.title === "Christmas Eve dinner")!;
    expect(dinner).toMatchObject({ own: true, href: `/plans/${planId}/schedule/${item.id}`, status: null, onPage: true, where: "Lakeside house", who: "Everyone" });
    expect(dinner.until).toMatchObject({ word: "Until", note: null });
    // A whole day with its place is settled: a day needs no hour.
    const parks = stops.find((stop) => stop.title === "A day at the parks")!;
    expect(parks).toMatchObject({ own: true, time: { kind: "all_day" }, where: "Lake Buena Vista", status: null });
    expect(stops.filter((stop) => stop.status?.shape === "wait")).toEqual([]);

    // A key moment with a day and nothing else says what it still needs.
    const open = daysOf(await viewWith(NOW, loose("Everyone arrives, pizza night", "A day at the parks", "Beach day"))).flatMap((day) => day.stops);
    expect(open.find((stop) => stop.title === "A day at the parks")).toMatchObject({ own: true, time: { kind: "none" }, status: { shape: "wait", label: "Needs a time and a place" } });
    expect(open.filter((stop) => stop.status?.shape === "wait").map((stop) => stop.title)).toEqual(["Everyone arrives, pizza night", "A day at the parks", "Beach day"]);
  });

  it("offers every day of the plan when adding, what she added leading each summary", async () => {
    const days = pickDays(await viewAt());
    expect(days.map((day) => `${day.weekday} ${day.monthDay}`)).toEqual(["Sat Dec 19", "Sun Dec 20", "Mon Dec 21", "Tue Dec 22", "Wed Dec 23", "Thu Dec 24", "Fri Dec 25", "Sat Dec 26", "Sun Dec 27"]);
    expect(days[0]).toMatchObject({ title: "Everyone arrives, pizza night and 8 more", sub: "Day 1", href: `/plans/${planId}/schedule/add?day=2026-12-19` });
    expect(days[1]).toMatchObject({ title: "Nothing yet", sub: "Day 2" });
    expect(days[5].title).toBe("Christmas Eve dinner and 1 more");
  });

  it("fills the form in with what the plan knows, and with a thing's own answers when changing it", async () => {
    const view = await viewAt();
    const fresh = itemFormContext(view, "2026-12-23");
    expect(fresh).toMatchObject({ dayLabel: "Wed Dec 23", zone: "Orlando time", page: "the family’s page", session: false, itemId: undefined });
    expect(fresh.people).toHaveLength(9);
    // The plan has its key moments already: something added now is not one unless she says so.
    expect(fresh.values).toMatchObject({ title: "", when: "time", who: "everyone", onPage: true, keyMoment: false });
    // On a plan with none yet, the first thing she adds is taken for one.
    const bare = { ...view, data: { ...view.data, items: [] } };
    expect(itemFormContext(bare, "2026-12-23").values.keyMoment).toBe(true);
    // Where everyone is staying, without what she typed about it for herself.
    expect(fresh.stay?.name).toBe("Lakeside house");
    expect(fresh.stay?.place).not.toHaveProperty("notes");
    expect(fresh.stay?.place).not.toHaveProperty("phone");

    const item = view.data.items.find((row) => row.title === "Christmas Eve dinner")!;
    const changing = itemFormContext(view, item.localDate, item);
    expect(changing.itemId).toBe(item.id);
    expect(changing.values).toMatchObject({ title: "Christmas Eve dinner", when: "time", startTime: "18:00", endTime: "20:00", who: "everyone", onPage: true, keyMoment: true });
    expect(changing.values.place?.name).toBe("Lakeside house");
    const beach = view.data.items.find((row) => row.title === "Beach day")!;
    expect(itemFormContext(view, beach.localDate, beach).values).toMatchObject({ when: "all_day", startTime: "", endTime: "" });
    expect(itemFormContext(view, beach.localDate, { ...beach, allDay: false, startsAt: null, endsAt: null }).values).toMatchObject({ when: "none", startTime: "", endTime: "" });
  });
});

describe("on a day of the trip", () => {
  it("marks today, folds the days before it away, and puts the line for now between the stops", async () => {
    // 3:00 PM in Orlando on Christmas Eve: before the catering arrives.
    const afternoon = scheduleModel(await viewWith(new Date("2026-12-24T20:00:00Z"), hers));
    expect(afternoon.sentence).toMatchObject({ title: "Today is Thu Dec 24.", lead: null });
    expect(afternoon.sentence.next?.title).toMatch(/^Catering from/);
    expect(afternoon.action).toMatchObject({ icon: "add", label: "Add something to today", href: `/plans/${planId}/schedule/add?day=2026-12-24` });
    const today = afternoon.blocks.find((block): block is DayModel => block.kind === "day" && block.today)!;
    expect(today.label).toBe("Thu Dec 24");
    expect(today.nowAfter).toBe(0);
    // Dec 19, the two empty days, Dec 22 and Dec 23 come before it.
    expect(afternoon.earlier).toBe(4);
    expect(afternoon.blocks.filter((block) => block.kind === "day" && block.today)).toHaveLength(1);

    // 6:30 PM: the catering and the start of dinner are behind her.
    const evening = scheduleModel(await viewWith(new Date("2026-12-24T23:30:00Z"), hers));
    expect(evening.blocks.find((block): block is DayModel => block.kind === "day" && block.today)?.nowAfter).toBe(2);
  });

  it("keeps an empty today as a day of its own, even inside a run of empty days", async () => {
    const model = scheduleModel(await viewWith(new Date("2026-12-20T17:00:00Z"), hers));
    const labels = model.blocks.map((block) => (block.kind === "day" ? `${block.label}${block.today ? " (today)" : ""}` : `gap: ${block.label}`));
    expect(labels.slice(0, 4)).toEqual(["Sat Dec 19", "Sun Dec 20 (today)", "gap: Mon Dec 21", "Tue Dec 22"]);
    expect(model.sentence.title).toBe("Today is Sun Dec 20.");
    expect(model.earlier).toBe(1);
  });

  it("folds away a day that is over even before the trip starts, and shows every day of a trip that is over (D11)", async () => {
    // Something of hers three weeks before the trip, looked at a week later.
    await t.db.insert(schema.itineraryItems).values({ planId, type: "event", status: "confirmed", title: "Order the cake", localDate: "2026-11-20", startTz: "America/New_York", allDay: true, visibility: "private" });
    try {
      const before = scheduleModel(await viewAt());
      expect(before.blocks[0]).toMatchObject({ kind: "day", label: "Fri Nov 20" });
      expect(before.earlier).toBe(1);
      // After the last day the schedule is the record of how the days went: nothing is folded.
      const after = scheduleModel(await viewAt(new Date("2027-01-05T17:00:00Z")));
      expect(after.sentence.title).toBe("Here’s how the days went.");
      expect(after.earlier).toBe(0);
    } finally {
      await t.db.delete(schema.itineraryItems).where(and(eq(schema.itineraryItems.planId, planId), eq(schema.itineraryItems.title, "Order the cake")));
    }
  });

  it("puts a check-out that closes after everyone has flown before the flight, in words and not as an hour (T31)", async () => {
    const view = await viewAt();
    const stay = view.data.bookings.find((booking) => booking.kind === "lodging")!;
    if (stay.details.kind !== "lodging") throw new Error("not a stay");
    // The hotel allows until 1:00 PM; the last of the three flights home leaves at 12:10 PM.
    const late = parseBookingDetails("lodging", { ...stay.details, checkOutTime: "13:00" });
    if (!late.ok) throw new Error(late.error);
    const moved = planViewFrom({ ...view.data, bookings: view.data.bookings.map((booking) => (booking.id === stay.id ? { ...booking, details: late.details } : booking)) }, lydia, { now: NOW, include: ["schedule"] });
    const lastDay = daysOf(moved).at(-1)!;
    expect(lastDay.stops.map((stop) => stop.title)).toEqual(["Check out of Lakeside house", "Everyone flies home"]);
    expect(lastDay.stops[0]).toMatchObject({ time: { kind: "words", words: "Before you fly" }, until: { word: "Check-out is until", tz: "America/New_York", note: "after UA 1138 has left" } });
    expect(utcToZoned(lastDay.stops[0].until!.at, "America/New_York").time).toBe("13:00");

    // As the example has it (check-out 10:00 AM, two households still there until later), it stays at its own hour.
    const usual = daysOf(view).at(-1)!;
    expect(usual.stops.map((stop) => [stop.title, stop.time.kind])).toEqual([
      ["Everyone flies home", "at"],
      ["Check out of Lakeside house", "at"],
    ]);
  });
});

describe("a plan with no dates yet", () => {
  it("lists the days that have something on them, and offers those when adding", async () => {
    const view = await viewAt();
    const data = { ...view.data, plan: { ...view.data.plan, startDate: null, endDate: null } };
    const undated = planViewFrom(data, lydia, { now: NOW, include: ["schedule"] });
    const model = scheduleModel(undated);
    const labels = model.blocks.map((block) => (block.kind === "day" ? block.label : `gap: ${block.label}`));
    // No day of the plan is known, so there are no empty days to offer: only the days things are on.
    expect(labels).toEqual(["Sat Dec 19", "Tue Dec 22", "Thu Dec 24", "Fri Dec 25", "Sat Dec 26", "Sun Dec 27"]);
    expect(model.blocks.every((block) => block.kind === "day" && block.note === null)).toBe(true);
    expect(pickDays(undated).map((day) => day.monthDay)).toEqual(["Dec 19", "Dec 22", "Dec 24", "Dec 25", "Dec 26", "Dec 27"]);
    expect(pickDays(undated)[0].sub).toBeNull();
  });
});

describe("gaps and clashes", () => {
  it("says a night with no bed on its day, with the way to Stay", async () => {
    const before = await viewAt();
    const stay = before.data.bookings.find((booking) => booking.kind === "lodging")!;
    if (stay.details.kind !== "lodging") throw new Error("not a stay");
    const shorter = parseBookingDetails("lodging", { ...stay.details, checkOutDate: "2026-12-24" });
    if (!shorter.ok) throw new Error(shorter.error);
    await t.db.update(schema.bookings).set({ details: shorter.details }).where(eq(schema.bookings.id, stay.id));
    try {
      const view = await viewAt();
      const noBed = view.schedule.conflicts.find((conflict) => conflict.kind === "no_bed")!;
      expect(noBed.date).toBe("2026-12-24");
      const day = daysOf(view).find((entry) => entry.date === "2026-12-24")!;
      const shown = day.conflicts.find((conflict) => conflict.key === noBed.key)!;
      expect(shown.sentence).toMatch(/^Nowhere to stay on /);
      expect(shown.fix).toEqual({ label: "Open Stay", href: `/plans/${planId}/stay` });
    } finally {
      await t.db.update(schema.bookings).set({ details: stay.details }).where(eq(schema.bookings.id, stay.id));
    }
  });

  it("offers to change her own thing when it clashes with another", async () => {
    const form = new FormData();
    for (const [name, value] of Object.entries({ planId, day: "2026-12-24", title: "Carols on the dock", when: "time", startTime: "18:30", endTime: "19:30", who: "everyone", keyMoment: "on" })) form.set(name, value);
    const added = await addScheduleItem(null, form);
    if (!added.ok) throw new Error(added.error);
    try {
      const view = await viewAt();
      const overlap = view.schedule.conflicts.find((conflict) => conflict.kind === "overlap" && conflict.itemKeys.includes(`item:${added.itemId}`));
      expect(overlap).toBeDefined();
      const all = [...scheduleModel(view).loose, ...daysOf(view).flatMap((day) => day.conflicts)];
      const shown = all.find((conflict) => conflict.key === overlap!.key)!;
      expect(shown.fix?.label).toMatch(/^Change /);
      expect(shown.fix?.href).toMatch(new RegExp(`^/plans/${planId}/schedule/[0-9a-z]{12}$`));
    } finally {
      await t.db.delete(schema.itineraryItems).where(and(eq(schema.itineraryItems.id, added.itemId), eq(schema.itineraryItems.planId, planId)));
    }
  });
});

describe("the calendar", () => {
  it("holds what is booked and what she added, and leaves out what is only planned", async () => {
    const view = await viewAt();
    const items = calendarItemsOf(view);
    const titles = items.map((item) => item.title);
    expect(titles).toContain("Christmas Eve dinner");
    expect(titles).toContain("Stay: Lakeside house");
    expect(titles.filter((title) => /^(AS|DL|UA) \d+ /.test(title)).length).toBeGreaterThanOrEqual(6);
    // The groceries and the pickup are only planned: a calendar should not show them yet.
    expect(titles.some((title) => /Groceries/.test(title))).toBe(false);
    // In time order.
    const firstFlight = items.findIndex((item) => /^UA 1722/.test(item.title));
    expect(firstFlight).toBeGreaterThanOrEqual(0);
    expect(firstFlight).toBeLessThan(titles.indexOf("Christmas Eve dinner"));

    const file = icsForItems(items, { now: NOW, calendarName: view.plan.title });
    expect(file).toContain("SUMMARY:Christmas Eve dinner");
    expect(file).toContain("DTSTART:20261224T230000Z");
    // Nothing private is in it: no confirmation code of any booking.
    for (const booking of view.data.bookings) if (booking.confirmationCode) expect(file).not.toContain(booking.confirmationCode);
  });

  it("offers each thing by itself with Google and Outlook, and names the file after the plan", async () => {
    const view = await viewAt();
    const dinner = calendarChoices(view).find((choice) => choice.title === "Christmas Eve dinner")!;
    expect(dinner.when).toContain("6:00 PM");
    expect(dinner.links.map((link) => link.provider)).toEqual(["google", "outlook_personal"]);
    expect(dinner.links[0].url).toMatch(/^https:\/\/calendar\.google\.com\//);
    expect(calendarFileName("Hartley Family Christmas")).toBe("Hartley-Family-Christmas.ics");
    expect(calendarFileName("  ¡¿?!  ")).toBe("schedule.ics");
  });
});

describe("the things to do", () => {
  it("as the example opens: one to-do left, the essential ones ticked", async () => {
    const tasks = tasksModel(await viewAt());
    expect(tasks.todo.map((task) => [task.title, task.sub, task.essential])).toEqual([["Hold the mail", "By Wed Dec 16", false]]);
    expect(tasks.pack).toHaveLength(2);
    expect(tasks.done.map((task) => task.title).sort()).toEqual(["Arrange airport pickups", "Ask about dietary needs", "Confirm who cooks what", "Send everyone the link to the page", "Tell Marisol which day the box arrives"]);
    expect(tasks.sentence).toEqual({ title: "3 things to do.", lead: "Next: Hold the mail, by Wed Dec 16." });
    expect(tasks.brief).toBe("3 left. Next: Hold the mail, by Wed Dec 16.");
  });

  it("counts what is open, names the next one, and says who took what from the bring list", async () => {
    const view = await viewWith(NOW, unsettled);
    const tasks = tasksModel(view);
    expect(tasks.todo.map((task) => task.title)).toEqual(["Arrange airport pickups", "Confirm who cooks what", "Hold the mail", "Tell Marisol which day the box arrives"]);
    expect(tasks.todo[0]).toMatchObject({ sub: "Rob · by Sat Dec 12", essential: true, done: false });
    expect(tasks.todo[1].note).toMatch(/^Christmas Eve is catered/);
    expect(tasks.pack).toHaveLength(2);
    expect(tasks.done).toHaveLength(2);
    expect(tasks.open).toBe(6);
    expect(tasks.sentence).toEqual({ title: "6 things to do.", lead: "Next: Arrange airport pickups, by Sat Dec 12." });
    expect(tasks.brief).toBe("6 left. Next: Arrange airport pickups, by Sat Dec 12.");
    expect(tasks.bring.map((task) => [task.title, task.taken])).toEqual([
      ["Board games", "Ruth’s bringing these"],
      ["Christmas cookies (3)", "Walt’s bringing these"],
      ["Beach towels (9)", null],
    ]);
    expect(tasks.page).toBe("the family’s page");
    expect(tasks.pageLive).toBe(true);
    // The organizer is "you" where people are chosen from.
    expect(tasks.people.find((person) => person.name.startsWith("Lydia"))?.name).toBe("Lydia Hartley (you)");
  });

  it("says a day that has passed as what to do, never as a late chore", async () => {
    const late = tasksModel(await viewWith(new Date("2026-12-14T15:00:00Z"), unsettled));
    expect(late.todo[0].sub).toBe("Rob · as soon as you can");
    expect(late.sentence.lead).toBe("Next: Arrange airport pickups, as soon as you can.");
    expect(JSON.stringify(late)).not.toMatch(/was due/i);
  });

  it("a to-do, and a thing to bring, of someone who has said no reads as nobody's again (F4)", async () => {
    const view = await viewWith(NOW, unsettled);
    const rob = view.data.people.find((person) => person.name === "Rob Hartley")!;
    const ruth = view.data.people.find((person) => person.name === "Ruth Hartley")!;
    const without = (gone: string[]) => tasksModel({ ...view, data: { ...view.data, people: view.data.people.map((person) => (gone.includes(person.id) ? { ...person, rsvpStatus: "no" as const } : person)) } });

    // As stored: Rob has the pickups, Ruth is bringing the board games.
    expect(tasksModel(view).todo[0]).toMatchObject({ title: "Arrange airport pickups", sub: "Rob · by Sat Dec 12", values: { who: rob.id } });

    const after = without([rob.id, ruth.id]);
    // The to-do is still there, with its day and nobody's name; the sheet starts from "Nobody yet".
    expect(after.todo[0]).toMatchObject({ title: "Arrange airport pickups", sub: "By Sat Dec 12", values: { who: "" } });
    // What Ruth was bringing is open for someone else; Walt's is untouched.
    expect(after.bring.map((task) => [task.title, task.taken, task.values.who])).toEqual([
      ["Board games", null, ""],
      ["Christmas cookies (3)", "Walt’s bringing these", view.data.people.find((person) => person.name === "Walt Hartley")!.id],
      ["Beach towels (9)", null, ""],
    ]);
    expect(JSON.stringify(after)).not.toContain("Rob ·");
  });

  it("never leaves a to-do open beside a tool that says the same thing is settled (F37)", async () => {
    const view = await viewWith(NOW, unsettled);
    const pickups = view.data.tasks.find((task) => task.ruleKey === "template:airport-pickups")!;
    // The example's pickup is only planned: the to-do is open, and Rides is the way to do it.
    expect(tasksModel(view).todo[0]).toMatchObject({ title: "Arrange airport pickups", byTool: null, go: { label: "Open Rides", href: `/plans/${planId}/rides` } });

    // The ride it is tied to is reserved: done, among what is done, with nothing to untick.
    const reserved = { ...view, data: { ...view.data, bookings: view.data.bookings.map((booking) => (booking.id === pickups.bookingId ? { ...booking, status: "booked" as const } : booking)) } };
    const settled = tasksModel(reserved);
    expect(settled.todo.map((task) => task.title)).not.toContain("Arrange airport pickups");
    expect(settled.done.find((task) => task.title === "Arrange airport pickups")).toMatchObject({ done: true, byTool: "Rides", sub: "Settled in Rides", go: null });
    expect(settled.open).toBe(tasksModel(view).open - 1);

    // A plan's own starting to-do with no booking behind it: Rides saying everyone is covered settles it.
    const untied = { ...view, data: { ...view.data, tasks: view.data.tasks.map((task) => (task.id === pickups.id ? { ...task, bookingId: null } : task)) } };
    expect(settledByTool({ ...pickups, bookingId: null }, untied)).toBeNull();
    const covered = { ...untied, tools: view.tools.map((tool) => (tool.tool === "rides" ? { ...tool, tone: "done" as const, thing: null } : tool)) };
    expect(settledByTool({ ...pickups, bookingId: null }, covered)).toBe("rides");
    expect(tasksModel(covered).done.some((task) => task.title === "Arrange airport pickups" && task.byTool === "Rides")).toBe(true);

    // "Note the project code" is done once the plan has one; until then it leads to where the code is typed.
    const code = { ...pickups, id: "code", bookingId: null, ruleKey: "template:project-code", title: "Note the project code" };
    const work = { ...view, data: { ...view.data, tasks: [code] } };
    expect(tasksModel(work).todo[0]).toMatchObject({ byTool: null, go: { label: "Add the project code", href: `/plans/${planId}/money/project-code` } });
    expect(tasksModel({ ...work, data: { ...work.data, plan: { ...work.data.plan, projectCode: "ACME-2027" } } }).done[0]).toMatchObject({ title: "Note the project code", byTool: "Money" });
    // One she ticked herself stays hers to untick.
    expect(settledByTool({ ...code, done: true }, work)).toBeNull();
  });
});
