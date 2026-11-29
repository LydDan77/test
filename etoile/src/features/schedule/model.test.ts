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
import { tasksModel } from "@/features/tasks/model";
import type { SessionUser } from "@/lib/auth";
import { icsForItems } from "@/lib/calendar";
import { parseBookingDetails } from "@/lib/domain";
import { addScheduleItem } from "./actions";
import { calendarChoices, calendarFileName, calendarItemsOf } from "./calendar";
import { itemFormContext, itemNeeds, pickDays, scheduleModel, type DayModel, type ScheduleView } from "./model";
import { dateBlockWords, dayWords, needsWords, whoWords } from "./words";

// The example plan every account starts with, 23 days before it begins: Dec 19 to 27 in
// Orlando, three households flying in from three cities, a stay, a pickup, three lots of food,
// and five key moments of which two have a time and a place.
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
  it("opens with what the plan says is left, and the button that starts on it", async () => {
    const view = await viewAt();
    const model = scheduleModel(view);
    expect(model.name).toBe("Schedule");
    // The same sentence the trip shows for Schedule: the two can never disagree.
    const thing = view.thingsLeft.items.find((item) => item.kind === "schedule")!;
    expect(model.sentence.title).toBe(thing.sentence);
    expect(model.sentence.title).toBe("3 key moments need a time and a place.");
    expect(model.action).toMatchObject({ icon: "finish", label: "Start with “Everyone arrives, pizza night”" });
    const first = view.data.items.find((item) => item.title === "Everyone arrives, pizza night")!;
    expect(model.action.href).toBe(`/plans/${planId}/schedule/${first.id}`);
    expect(model.empty).toBe(false);
    expect(model.earlier).toBe(0);
    expect(model.loose).toEqual([]);
  });

  it("lists the days in order, with days in a row that are empty said once", async () => {
    const model = scheduleModel(await viewAt());
    expect(model.blocks.map((block) => (block.kind === "day" ? block.label : `gap: ${block.label}`))).toEqual([
      "Sat Dec 19",
      "gap: Sun Dec 20 to Mon Dec 21",
      "Tue Dec 22",
      "Wed Dec 23",
      "Thu Dec 24",
      "Fri Dec 25",
      "Sat Dec 26",
      "Sun Dec 27",
    ]);
    const days = model.blocks.filter((block): block is DayModel => block.kind === "day");
    expect(days.map((day) => day.note)).toEqual(["Day 1", "Day 4", "Day 5", "Day 6", "Day 7", "Day 8", "Day 9"]);
    expect(days.every((day) => !day.today && day.nowAfter === null)).toBe(true);
    // A single empty day is still a day: it says nothing is planned and offers to add something.
    expect(days[2]).toMatchObject({ label: "Wed Dec 23", stops: [], addHref: `/plans/${planId}/schedule/add?day=2026-12-23`, anchor: "d-2026-12-23" });
    const gap = model.blocks[1];
    expect(gap).toMatchObject({ kind: "gap", days: 2, addHref: `/plans/${planId}/schedule/add` });
  });

  it("shows the flights and the stay from the bookings, each opening its booking in its own tool", async () => {
    const view = await viewAt();
    const [first] = daysOf(view);
    const titles = first.stops.map((stop) => stop.title);
    expect(titles.filter((title) => title.startsWith("Flight "))).toHaveLength(4);
    expect(titles).toContain("Check in at Lakeside house");
    expect(titles[titles.length - 1]).toBe("Everyone arrives, pizza night");

    const stay = view.data.bookings.find((booking) => booking.kind === "lodging")!;
    const checkIn = first.stops.find((stop) => stop.title === "Check in at Lakeside house")!;
    expect(checkIn).toMatchObject({ own: false, href: `/plans/${planId}/stay/${stay.id}`, status: { shape: "done", label: "Booked" }, detail: "8 nights", who: "Everyone", onPage: false });
    expect(checkIn.time).toMatchObject({ kind: "at", tz: "America/New_York" });

    const flight = first.stops.find((stop) => stop.title.includes("Minneapolis to Orlando"))!;
    const booking = view.data.bookings.find((row) => row.id === flight.href.split("/").pop())!;
    expect(booking.kind).toBe("flight");
    expect(flight.href).toBe(`/plans/${planId}/flights/${booking.id}`);
    // A flight says when it lands, on the clocks of where it lands; its length is on its own screen.
    expect(flight.until).toMatchObject({ word: "Lands", tz: "America/New_York", note: "Orlando time" });
    expect(flight.detail).toBeNull();
    expect(flight.who).toBe("5 people");

    // Something only planned says so.
    expect(first.stops.find((stop) => stop.title.startsWith("Groceries"))?.status).toEqual({ shape: "going", label: "Planned" });
  });

  it("says a change of clocks once, on the first thing that happens on them, never on a flight", async () => {
    const days = daysOf(await viewAt());
    const notes = days.flatMap((day) => day.stops).filter((stop) => stop.zoneNote !== null);
    expect(notes.map((stop) => [stop.title, stop.zoneNote])).toEqual([["Check in at Lakeside house", "Orlando time from here (1 hour ahead of Minneapolis)"]]);
  });

  it("marks what she added: where it is changed, what it still needs, and whether the page shows it", async () => {
    const view = await viewAt();
    const stops = daysOf(view).flatMap((day) => day.stops);
    const dinner = stops.find((stop) => stop.title === "Christmas Eve dinner")!;
    const item = view.data.items.find((row) => row.title === "Christmas Eve dinner")!;
    expect(dinner).toMatchObject({ own: true, href: `/plans/${planId}/schedule/${item.id}`, status: null, onPage: true, where: "Lakeside house", who: "Everyone" });
    expect(dinner.until).toMatchObject({ word: "Until", note: null });
    const parks = stops.find((stop) => stop.title === "A day at the parks")!;
    expect(parks).toMatchObject({ own: true, time: { kind: "none" }, status: { shape: "wait", label: "Needs a time and a place" } });
    expect(stops.filter((stop) => stop.status?.shape === "wait").map((stop) => stop.title)).toEqual(["Everyone arrives, pizza night", "A day at the parks", "Beach day"]);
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
    const loose = view.data.items.find((row) => row.title === "Beach day")!;
    expect(itemFormContext(view, loose.localDate, loose).values).toMatchObject({ when: "none", startTime: "", endTime: "" });
  });
});

describe("on a day of the trip", () => {
  it("marks today, folds the days before it away, and puts the line for now between the stops", async () => {
    // 3:00 PM in Orlando on Christmas Eve: before the catering arrives.
    const afternoon = scheduleModel(await viewAt(new Date("2026-12-24T20:00:00Z")));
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
    const evening = scheduleModel(await viewAt(new Date("2026-12-24T23:30:00Z")));
    expect(evening.blocks.find((block): block is DayModel => block.kind === "day" && block.today)?.nowAfter).toBe(2);
  });

  it("keeps an empty today as a day of its own, even inside a run of empty days", async () => {
    const model = scheduleModel(await viewAt(new Date("2026-12-20T17:00:00Z")));
    const labels = model.blocks.map((block) => (block.kind === "day" ? `${block.label}${block.today ? " (today)" : ""}` : `gap: ${block.label}`));
    expect(labels.slice(0, 4)).toEqual(["Sat Dec 19", "Sun Dec 20 (today)", "Mon Dec 21", "Tue Dec 22"]);
    expect(model.sentence.title).toBe("Today is Sun Dec 20.");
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
  it("counts what is open, names the next one, and says who took what from the bring list", async () => {
    const view = await viewAt();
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

  it("says a day that has passed plainly", async () => {
    const late = tasksModel(await viewAt(new Date("2026-12-14T15:00:00Z")));
    expect(late.todo[0].sub).toBe("Rob · was due Sat Dec 12");
    expect(late.sentence.lead).toBe("Arrange airport pickups was due Sat Dec 12.");
  });
});
