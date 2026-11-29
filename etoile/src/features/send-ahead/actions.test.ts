import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// A signed-in user, and Next's request-only functions stubbed. vi.mock calls go before imports.
const session: { user: unknown } = { user: null };
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  requireUser: async () => session.user,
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

import { and, eq } from "drizzle-orm";
import { schema } from "@/db";
import type { Booking, User } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing";
import { seedExamplePlan } from "@/features/plans/seed";
import { loadPlanView } from "@/features/plans/view";
import type { SessionUser } from "@/lib/auth";
import { emptyBookingDetails, parseBookingDetails, type ShipmentDetails } from "@/lib/domain";
import { returnPlan, shipByPlan } from "@/lib/shipping";
import { addDays, compareDates, localDateOf } from "@/lib/time";
import {
  answerCarrier,
  changeDay,
  changeWhat,
  choosePlace,
  chooseSpeed,
  lookInside,
  notSending,
  openCarrier,
  planWayHome,
  remindAboutMail,
  removeSending,
  reworkDates,
  saveAddress,
  saveAnswer,
  saveLabel,
  saveTracking,
  setStanding,
  startSending,
  whoCarries,
} from "./actions";
import { carriersOf, findThing, labelOf, mailFor, noteOf, otherStaysOf, thingsOf, type Thing } from "./model";

const HOME = { kind: "home" as const, name: "Minneapolis", region: "Minnesota", postalCode: "55401", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };
const HOTEL = { kind: "lodging" as const, name: "Hotel Aurora", addressLines: ["200 Harbor Street"], locality: "Portland", region: "ME", postalCode: "04101", countryCode: "US", lat: 43.66, lon: -70.25, tz: "America/New_York" };

let t: TestDb;
let lydia: SessionUser;
let stranger: SessionUser;
/** A fresh copy of the example plan for every test: a rental house, and one box of gifts on its way. */
let planId: string;
let strangerPlanId: string;

function asSessionUser(row: User): SessionUser {
  const { passwordHash: _passwordHash, ...user } = row;
  void _passwordHash;
  return user;
}

async function addUser(email: string, name: string): Promise<SessionUser> {
  const [row] = await t.db.insert(schema.users).values({ email, name, passwordHash: "x", home: HOME, homeAirportIata: "MSP" }).returning();
  return asSessionUser(row);
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
}

const today = () => localDateOf(new Date(), HOME.tz);
const load = async (id: string = planId, user: SessionUser = lydia) => loadPlanView(user, id, { now: new Date(), include: ["sendAhead"] });
const boxes = async (id: string = planId): Promise<Booking[]> => t.db.select().from(schema.bookings).where(and(eq(schema.bookings.planId, id), eq(schema.bookings.kind, "shipment")));
const detailsOf = (booking: Booking): ShipmentDetails => booking.details as ShipmentDetails;
const redirected = (to: RegExp) => expect.objectContaining({ message: expect.stringMatching(to) });
const boxIn = (error: unknown): string => new URL(String((error as Error).message).replace("REDIRECT ", ""), "http://x").searchParams.get("box") ?? "";

/** A new thing sent through the first step, as the screen sends it. Gives back its id. */
async function send(fields: Record<string, string> = {}, id: string = planId): Promise<string> {
  try {
    await startSending(null, form({ planId: id, kind: "gift", count: "1", inside: "Wrapped gifts", to: "", ...fields }));
  } catch (error) {
    const box = boxIn(error);
    if (box) return box;
    throw error;
  }
  throw new Error("startSending did not move on");
}

const thingOf = async (box: string, id: string = planId): Promise<Thing> => {
  const thing = findThing(await load(id), box);
  if (!thing) throw new Error("no such thing");
  return thing;
};

/** A plan of Lydia's with nothing in it but, when asked, a stay. */
async function barePlan(stay: "hotel" | "unknown" | null, days = 40): Promise<{ id: string; stayId: string | null; first: string; last: string }> {
  const first = addDays(localDateOf(new Date(), HOTEL.tz), days);
  const last = addDays(first, 4);
  const [plan] = await t.db
    .insert(schema.plans)
    .values({ ownerId: lydia.id, template: "trip", title: "Maine in the fall", origin: HOME, destination: { kind: "city", name: "Portland", region: "Maine", countryCode: "US", tz: HOTEL.tz }, tz: HOTEL.tz, startDate: first, endDate: last, dateStatus: "fixed" })
    .returning();
  if (!stay) return { id: plan.id, stayId: null, first, last };
  const parsed = parseBookingDetails("lodging", { ...(stay === "hotel" ? { lodgingType: "hotel" } : {}), propertyName: "Hotel Aurora", place: HOTEL, checkInDate: first, checkOutDate: last });
  if (!parsed.ok) throw new Error(parsed.error);
  const [row] = await t.db.insert(schema.bookings).values({ planId: plan.id, kind: "lodging", status: "booked", title: "Hotel Aurora", confirmationCode: "AUR-88213", details: parsed.details }).returning();
  return { id: plan.id, stayId: row.id, first, last };
}

beforeAll(async () => {
  t = await createTestDb();
  lydia = await addUser("lydia@example.com", "Lydia Hartley");
  stranger = await addUser("someone.else@example.com", "Someone Else");
  strangerPlanId = (await seedExamplePlan(stranger, { now: new Date() })).planId!;
});
afterAll(() => t.close());
beforeEach(async () => {
  session.user = lydia;
  await t.db.delete(schema.plans).where(eq(schema.plans.ownerId, lydia.id));
  await t.db.update(schema.users).set({ exampleState: "seeded" }).where(eq(schema.users.id, lydia.id));
  planId = (await seedExamplePlan(lydia, { now: new Date() })).planId!;
});

describe("the example plan's box, as the screens read it", () => {
  it("is on its way with UPS, with its tracking link and the label written from the stay", async () => {
    const view = await load();
    const [thing] = thingsOf(view);
    expect(thingsOf(view)).toHaveLength(1);
    expect(thing).toMatchObject({ stage: "on_its_way", kind: "gift", count: 1, the: "the box", returning: false });
    expect(thing.destination).toMatchObject({ type: "vacation_rental", name: "Lakeside house" });
    expect(thing.item.tracking).toEqual([expect.objectContaining({ label: "Track on UPS", number: "1Z999AA10123456784" })]);
    // Sent and on time is settled: there is nothing left for her to do, so it is not a thing left.
    expect(thing.left).toBeNull();
    expect(thing.item.status.line).toMatch(/^1 box on its way/);
    const label = labelOf(view.data, thing.details, lydia);
    expect(label?.lines.slice(0, 2)).toEqual(["Lydia Hartley", "c/o Marisol Vega"]);
    expect(carriersOf(thing).carriers.map((carrier) => carrier.name).slice(0, 3)).toEqual(["UPS", "FedEx", "USPS"]);
  });
});

describe("startSending", () => {
  it("makes a planned send-ahead filled in from the stay, with the arithmetic's own dates", async () => {
    await t.db.update(schema.plans).set({ kindsNotNeeded: ["shipment"] }).where(eq(schema.plans.id, planId));
    await expect(startSending(null, form({ planId, kind: "gift", count: "2", inside: "Wrapped gifts and a power bank", to: "" }))).rejects.toThrow(redirected(/^REDIRECT \/plans\/[^/]+\/send-ahead\?box=[^&]+&step=where$/));

    const made = (await boxes()).find((row) => row.status === "planned")!;
    const details = detailsOf(made);
    const view = await load();
    const stay = view.data.bookings.find((row) => row.kind === "lodging")!;
    expect(made.title).toBe("2 boxes of gifts to Lakeside house");
    expect(details).toMatchObject({ shipmentKind: "gift", direction: "outbound", destinationType: "vacation_rental", lodgingBookingId: stay.id, recipientName: "Lydia Hartley", propertyName: "Lakeside house", originPostal: "55401", destinationPostal: "34786", serviceKey: "ups_ground" });
    // What the stay said about packages came along: the host said yes, once they have checked in.
    expect(details.propertyAnswers).toMatchObject({ confirmed: true, holdDays: 0 });
    // The stay's plain address is read from the stay, not copied: only an address of the property's own is kept.
    expect(details.propertyAnswers?.receivingAddress).toBeUndefined();
    expect(details.parcels).toEqual([{ status: "planned" }, { status: "planned" }]);
    expect(details.contents).toEqual([{ description: "Wrapped gifts and a power bank", quantity: 1, flags: ["lithium"] }]);

    // The dates are the shipping module's, for exactly these answers.
    const expected = shipByPlan({ destination: "vacation_rental", arrivalDate: details.arrivalDate!, service: "ups_ground", originPostalCode: "55401", destinationPostalCode: "34786", property: { confirmed: true, holdDays: 0 }, shipmentKind: "gift" });
    expect(details).toMatchObject({ shipByDate: expected.shipByDate, targetDeliveryDate: expected.targetDeliveryDate, latestRiskyDate: expected.latestRiskyDate });
    // The label carries her own mobile (the organizer's, from Who's coming) so the carrier can reach her.
    expect(details.labelLines).toEqual(["Lydia Hartley", "418 Lakeshore Loop", "Windermere, Florida 34786", "BOX 1 OF 2, PHONE 612-555-0142"]);

    const thing = findThing(view, made.id)!;
    expect(thing.item).toMatchObject({ planAgrees: true, shipByDate: expected.shipByDate });
    expect(thing.stage).toBe("planned");
    // Something is being sent, so "we don't need it" is taken back.
    expect((await t.db.select().from(schema.plans).where(eq(schema.plans.id, planId)))[0].kindsNotNeeded).toEqual([]);
  });

  it("says what is wrong and keeps what was typed", async () => {
    const before = (await boxes()).length;
    expect(await startSending(null, form({ planId, kind: "piano", count: "1", inside: "", to: "" }))).toMatchObject({ ok: false, error: "Choose what you’re sending." });
    expect(await startSending(null, form({ planId, kind: "gift", count: "0", inside: "Gifts", to: "" }))).toMatchObject({ ok: false, fieldErrors: { count: ["Send at least one."] }, values: { inside: "Gifts" } });
    expect(await startSending(null, form({ planId, kind: "gift", count: "11", inside: "", to: "" }))).toMatchObject({ ok: false, fieldErrors: { count: [expect.stringMatching(/^10 at most/)] } });
    expect(await startSending(null, form({ planId, kind: "gift", count: "two", inside: "", to: "" }))).toMatchObject({ ok: false, fieldErrors: { count: [expect.any(String)] } });
    expect(await startSending(null, form({ planId, kind: "gift", count: "1", inside: "x".repeat(201), to: "" }))).toMatchObject({ ok: false, fieldErrors: { inside: ["Keep it to one short line."] } });
    expect(await startSending(null, form({ planId, kind: "gift", count: "1", inside: "", to: "the moon" }))).toMatchObject({ ok: false });
    expect(await boxes()).toHaveLength(before);
  });

  it("starts at a post office when asked, with a service that delivers there", async () => {
    const box = await send({ kind: "mail", to: "usps_general_delivery", inside: "Letters" });
    const thing = await thingOf(box);
    expect(thing.details).toMatchObject({ shipmentKind: "mail", destinationType: "usps_general_delivery", serviceKey: "usps_ground_advantage" });
    expect(thing.details.lodgingBookingId).toBeUndefined();
    expect(thing.booking.title).toBe("Package to USPS General Delivery");
    expect(carriersOf(thing).carriers.map((carrier) => carrier.provider)).toEqual(["usps"]);
  });

  it("with a hotel on record: the front desk, the confirmation number on the label, and a note to send", async () => {
    const plan = await barePlan("hotel");
    const box = await send({ kind: "luggage", count: "2", inside: "Winter coats" }, plan.id);
    const view = await load(plan.id);
    const thing = findThing(view, box)!;
    expect(thing.details).toMatchObject({ destinationType: "hotel", reservationNumber: "AUR-88213", arrivalDate: plan.first, serviceKey: "lugless_ground" });
    expect(thing.booking.title).toBe("2 suitcases to Hotel Aurora");
    expect(thing.details.labelLines).toEqual(["Lydia Hartley", "c/o Hotel Aurora", expect.stringMatching(/^HOLD FOR GUEST, ARRIVING /), "CONF AUR-88213", "200 Harbor Street", "Portland, ME 04101", "BOX 1 OF 2"]);
    // A hotel holds a bag a few days: it is due before she arrives, never after.
    expect(compareDates(thing.item.targetDeliveryDate!, plan.first)).toBeLessThan(0);
    const note = noteOf(thing, lydia, labelOf(view.data, thing.details, lydia), view.data);
    expect(note?.audience).toBe("hotel");
    expect(note?.short).toContain("May I send 2 bags ahead");
    expect(thing.item.status.action?.key).toBe("message_property");
  });

  it("with no stay on record: nothing is guessed, and the thing asks to be finished", async () => {
    const plan = await barePlan(null);
    const box = await send({}, plan.id);
    const thing = await thingOf(box, plan.id);
    expect(thing.details.destinationType).toBeUndefined();
    expect(thing.details.shipByDate).toBeUndefined();
    expect(thing.item).toMatchObject({ shipByDate: null, plan: null });
    expect(thing.item.status.action?.key).toBe("finish_planning");
    expect(thing.booking.title).toBe("Box of gifts");
  });
});

describe("the send-ahead a new plan starts out waiting for", () => {
  /** A get-together as New makes one: Send ahead is in use, with one row nothing has been said about. */
  async function waitingPlan(): Promise<{ id: string; rowId: string }> {
    const plan = await barePlan("hotel");
    await t.db.update(schema.plans).set({ kindsInUse: ["shipment"] }).where(eq(schema.plans.id, plan.id));
    const [row] = await t.db.insert(schema.bookings).values({ planId: plan.id, kind: "shipment", status: "needed", title: "Send ahead", details: emptyBookingDetails("shipment") }).returning();
    return { id: plan.id, rowId: row.id };
  }

  it("is not something being sent, and the first thing she sends takes it over", async () => {
    const plan = await waitingPlan();
    expect(thingsOf(await load(plan.id))).toEqual([]);
    // It cannot be acted on as if it were a box.
    expect(await setStanding(null, form({ planId: plan.id, box: plan.rowId, stage: "waiting" }))).toMatchObject({ ok: false });

    const box = await send({}, plan.id);
    expect(box).toBe(plan.rowId);
    const rows = await boxes(plan.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "planned", title: "Box of gifts to Hotel Aurora" });
    expect(thingsOf(await load(plan.id))).toHaveLength(1);
  });

  it("is let go when she is not sending anything, and comes back into use when she does after all", async () => {
    const plan = await waitingPlan();
    await expect(notSending(null, form({ planId: plan.id }))).rejects.toThrow(redirected(/^REDIRECT \/plans\/[a-z0-9]+$/));
    expect(await boxes(plan.id)).toEqual([]);
    let view = await load(plan.id);
    expect(view.data.plan.kindsNotNeeded).toEqual(["shipment"]);
    expect(view.tools.find((tool) => tool.tool === "send-ahead")?.tone).toBe("off");
    expect(view.thingsLeft.items.some((item) => item.kind === "send-ahead")).toBe(false);

    await send({}, plan.id);
    view = await load(plan.id);
    expect(view.data.plan.kindsNotNeeded).toEqual([]);
    expect(view.thingsLeft.items.some((item) => item.kind === "send-ahead")).toBe(true);
    // With something on its way to being sent, "nothing" is no longer an answer.
    expect(await notSending(null, form({ planId: plan.id }))).toMatchObject({ ok: false });
    expect(await boxes(plan.id)).toHaveLength(1);
  });
});

describe("another account's plan", () => {
  it("is refused by every action", async () => {
    const theirs = (await boxes(strangerPlanId))[0];
    const fields = { planId: strangerPlanId, box: theirs.id };
    const calls: (() => Promise<unknown>)[] = [
      () => startSending(null, form({ planId: strangerPlanId, kind: "gift", count: "1", inside: "", to: "" })),
      () => changeWhat(null, form({ ...fields, count: "2", inside: "" })),
      () => choosePlace(null, form({ ...fields, to: "ups_access_point" })),
      () => saveAddress(null, form({ ...fields, type: "hotel", name: "X", address: "1 Main St\nPortland, ME 04101" })),
      () => changeDay(null, form({ ...fields, day: addDays(today(), 30) })),
      () => chooseSpeed(null, form({ ...fields, service: "ups_2nd_day_air" })),
      () => reworkDates(null, form(fields)),
      () => saveAnswer(null, form({ ...fields, answer: "yes" })),
      () => saveLabel(null, form({ ...fields, recipient: "Me", confirmation: "", contact: "" })),
      () => openCarrier({ ...fields, provider: "ups" }),
      () => answerCarrier({ planId: strangerPlanId, handoffId: "nope", outcome: "booked" }),
      () => saveTracking(null, form({ ...fields, tracking: "1Z999AA10123456784", carrier: "" })),
      () => setStanding(null, form({ ...fields, stage: "waiting" })),
      () => planWayHome(null, form(fields)),
      () => removeSending(null, form(fields)),
      () => remindAboutMail(null, form({ planId: strangerPlanId, option: "hold_mail" })),
      () => notSending(null, form({ planId: strangerPlanId })),
    ];
    for (const call of calls) await expect(call()).rejects.toThrow("NOT_FOUND");
    // Nothing of theirs changed.
    expect((await boxes(strangerPlanId))[0]).toEqual(theirs);
  });

  it("a booking of theirs named inside her own plan is not found either", async () => {
    const theirs = (await boxes(strangerPlanId))[0];
    expect(await setStanding(null, form({ planId, box: theirs.id, stage: "waiting" }))).toMatchObject({ ok: false, error: expect.stringMatching(/no longer on this trip/) });
    expect(await removeSending(null, form({ planId, box: theirs.id }))).toMatchObject({ ok: false });
    expect(await saveTracking(null, form({ planId, box: theirs.id, tracking: "1Z999AA10123456784", carrier: "" }))).toMatchObject({ ok: false });
    expect(await openCarrier({ planId, box: theirs.id, provider: "ups" })).toMatchObject({ ok: false });
    // A booking of her own that is not a send-ahead is not one either.
    const stay = (await t.db.select().from(schema.bookings).where(and(eq(schema.bookings.planId, planId), eq(schema.bookings.kind, "lodging"))))[0];
    expect(await removeSending(null, form({ planId, box: stay.id }))).toMatchObject({ ok: false });
    expect((await t.db.select().from(schema.bookings).where(eq(schema.bookings.id, stay.id)))).toHaveLength(1);
    expect((await boxes(strangerPlanId))[0]).toEqual(theirs);
  });
});

describe("changeWhat", () => {
  it("changes how many and what is inside, and keeps a title of ours in step", async () => {
    const box = await send();
    await expect(changeWhat(null, form({ planId, box, count: "3", inside: "Gifts and 2 bottles of wine" }))).rejects.toThrow(redirected(/step=where$/));
    const thing = await thingOf(box);
    expect(thing.count).toBe(3);
    expect(thing.booking.title).toBe("3 boxes of gifts to Lakeside house");
    expect(thing.details.contents[0]).toMatchObject({ description: "Gifts and 2 bottles of wine", flags: ["alcohol"] });
    expect(thing.details.labelLines.at(-1)).toBe("BOX 1 OF 3, PHONE 612-555-0142");
    // Opened from the thing's own screen, it goes back there.
    await expect(changeWhat(null, form({ planId, box, count: "1", inside: "", edit: "1" }))).rejects.toThrow(redirected(/send-ahead\?box=[a-z0-9]+$/));
    expect((await thingOf(box)).details.contents).toEqual([]);
  });

  it("leaves a title somebody else wrote alone, and keeps tracking numbers when boxes are added", async () => {
    const example = (await boxes())[0];
    await expect(changeWhat(null, form({ planId, box: example.id, count: "2", inside: "Wrapped gifts", edit: "1" }))).rejects.toThrow(redirected(/box=/));
    const after = (await boxes()).find((row) => row.id === example.id)!;
    expect(after.title).toBe("Gift box to the lake house");
    expect(detailsOf(after).parcels.map((parcel) => [parcel.status, parcel.trackingNumber])).toEqual([["shipped", "1Z999AA10123456784"], ["shipped", undefined]]);
  });

  it("refuses a count that is not one", async () => {
    const box = await send();
    expect(await changeWhat(null, form({ planId, box, count: "0", inside: "" }))).toMatchObject({ ok: false, fieldErrors: { count: ["Send at least one."] } });
    expect((await thingOf(box)).count).toBe(1);
  });
});

describe("where it waits", () => {
  it("moves to a carrier's counter and back to the stay at one tap", async () => {
    const box = await send();
    await expect(choosePlace(null, form({ planId, box, to: "fedex_hold_at_location" }))).rejects.toThrow(redirected(/step=where$/));
    let thing = await thingOf(box);
    expect(thing.details).toMatchObject({ destinationType: "fedex_hold_at_location", serviceKey: "fedex_ground" });
    expect(thing.details.lodgingBookingId).toBeUndefined();
    expect(thing.details.propertyName).toBeUndefined();
    expect(thing.destination).toMatchObject({ name: "FedEx Hold at Location", lines: [] });
    expect(thing.item.planAgrees).toBe(true);
    expect(carriersOf(thing).carriers.map((carrier) => carrier.provider)).toEqual(["fedex"]);
    // No host to ask at a pickup point.
    expect(noteOf(thing, lydia, null, (await load()).data)).toBeNull();

    await expect(choosePlace(null, form({ planId, box, to: "stay", edit: "1" }))).rejects.toThrow(redirected(/send-ahead\?box=[a-z0-9]+$/));
    thing = await thingOf(box);
    expect(thing.details).toMatchObject({ destinationType: "vacation_rental", propertyName: "Lakeside house" });
    expect(thing.destination.stay).not.toBeNull();
  });

  it("an Amazon Locker is for an Amazon order: the one page to open is Amazon's", async () => {
    const box = await send();
    await expect(choosePlace(null, form({ planId, box, to: "amazon_locker" }))).rejects.toThrow(redirected(/step=where$/));
    const thing = await thingOf(box);
    expect(carriersOf(thing).carriers).toEqual([expect.objectContaining({ provider: "amazon", name: "Amazon" })]);
    expect(labelOf((await load()).data, thing.details, lydia)?.lines).toEqual([]);
  });

  it("refuses a place that is not one, and a stay of unknown kind until she says what it is", async () => {
    const box = await send();
    expect(await choosePlace(null, form({ planId, box, to: "the moon" }))).toMatchObject({ ok: false });

    const plan = await barePlan("unknown");
    const other = await send({}, plan.id);
    expect((await thingOf(other, plan.id)).details.destinationType).toBeUndefined();
    expect(await choosePlace(null, form({ planId: plan.id, box: other, to: "stay" }))).toMatchObject({ ok: false, error: "Choose what kind of place it is." });
    expect(await choosePlace(null, form({ planId: plan.id, box: other, to: "stay", as: "castle" }))).toMatchObject({ ok: false });
    await expect(choosePlace(null, form({ planId: plan.id, box: other, to: "stay", as: "hotel" }))).rejects.toThrow(redirected(/step=where$/));
    expect((await thingOf(other, plan.id)).details).toMatchObject({ destinationType: "hotel", reservationNumber: "AUR-88213" });

    const none = await barePlan(null);
    const third = await send({}, none.id);
    expect(await choosePlace(null, form({ planId: none.id, box: third, to: "stay" }))).toMatchObject({ ok: false, error: expect.stringMatching(/no stay on this trip yet/) });
  });

  it("takes an address of her own, and names the counter she picked", async () => {
    const box = await send();
    await expect(saveAddress(null, form({ planId, box, type: "relative_home", name: "Grandma’s house", address: "12 Elm Street\nOrlando, FL 32801" }))).rejects.toThrow(redirected(/step=where$/));
    let thing = await thingOf(box);
    expect(thing.details).toMatchObject({ destinationType: "relative_home", propertyName: "Grandma’s house", destinationPostal: "32801" });
    expect(thing.details.lodgingBookingId).toBeUndefined();
    expect(thing.destination.lines).toEqual(["12 Elm Street", "Orlando, FL 32801"]);
    expect(thing.details.labelLines).toEqual(["Lydia Hartley", "12 Elm Street", "Orlando, FL 32801", "PHONE 612-555-0142"]);
    expect(thing.booking.title).toBe("Box of gifts to Grandma’s house");

    await expect(choosePlace(null, form({ planId, box, to: "ups_access_point" }))).rejects.toThrow(redirected(/step=where$/));
    // With no `type` it names the pickup point on record.
    await expect(saveAddress(null, form({ planId, box, type: "", name: "The UPS Store", address: "7600 Dr Phillips Blvd\nOrlando, FL 32819" }))).rejects.toThrow(redirected(/step=where$/));
    thing = await thingOf(box);
    expect(thing.details).toMatchObject({ destinationType: "ups_access_point", propertyName: "The UPS Store", destinationPostal: "32819", serviceKey: "ups_ground" });
    expect(thing.details.labelLines).toEqual(["Lydia Hartley", "HOLD FOR PICKUP", "The UPS Store", "7600 Dr Phillips Blvd", "Orlando, FL 32819", "PHONE 612-555-0142"]);
  });

  it("says which part of an address is missing", async () => {
    const box = await send();
    expect(await saveAddress(null, form({ planId, box, type: "castle", name: "X", address: "Y" }))).toMatchObject({ ok: false, fieldErrors: { type: ["Choose what kind of place it is."] } });
    expect(await saveAddress(null, form({ planId, box, type: "hotel", name: "", address: "1 Main St" }))).toMatchObject({ ok: false, fieldErrors: { name: [expect.any(String)] }, values: { address: "1 Main St" } });
    expect(await saveAddress(null, form({ planId, box, type: "hotel", name: "Hotel", address: "" }))).toMatchObject({ ok: false, fieldErrors: { address: [expect.any(String)] } });
    // No `type`, and the thing is not at a pickup point: it is a place of her own, and its kind is what is missing.
    expect(await saveAddress(null, form({ planId, box, type: "", name: "The UPS Store", address: "1 Main St" }))).toMatchObject({ ok: false, fieldErrors: { type: ["Choose what kind of place it is."] } });
    expect((await thingOf(box)).details.destinationType).toBe("vacation_rental");
  });

  it("says what an empty form lacks, field by field, and never that the thing is gone (F39)", async () => {
    const box = await send();
    // "Where is it going?" with nothing filled in, as the screen sends it.
    const empty = await saveAddress(null, form({ planId, box, own: "1", type: "", name: "", address: "" }));
    expect(empty).toMatchObject({
      ok: false,
      error: "Choose what kind of place it is.",
      fieldErrors: { type: ["Choose what kind of place it is."], name: [expect.stringMatching(/^Add the name of the place/)], address: [expect.stringMatching(/^Add the address/)] },
    });
    expect(JSON.stringify(empty)).not.toMatch(/no longer on this trip/);
    // The same form for a thing that is at a pickup point: still a place of her own, still its kind that is missing.
    await expect(choosePlace(null, form({ planId, box, to: "ups_access_point" }))).rejects.toThrow(redirected(/step=where$/));
    expect(await saveAddress(null, form({ planId, box, own: "1", type: "", name: "", address: "" }))).toMatchObject({ ok: false, fieldErrors: { type: [expect.any(String)], name: [expect.any(String)], address: [expect.any(String)] } });
    // Naming the pickup point itself asks only for its name and its address.
    const counter = await saveAddress(null, form({ planId, box, type: "", name: "", address: "" }));
    expect(counter).toMatchObject({ ok: false, fieldErrors: { name: [expect.stringMatching(/as the carrier lists it/)], address: [expect.any(String)] } });
    expect((counter as { fieldErrors?: Record<string, string[]> }).fieldErrors?.type).toBeUndefined();
  });

  it("sends it to another place she saved under Stay, and only to a stay of this plan (F16)", async () => {
    const box = await send();
    const june = parseBookingDetails("lodging", { lodgingType: "family_home", propertyName: "Grandma June’s house", place: { kind: "lodging", name: "Grandma June’s house", addressLines: ["12 Elm Street"], locality: "Orlando", region: "FL", postalCode: "32801", countryCode: "US", tz: "America/New_York" } });
    if (!june.ok) throw new Error(june.error);
    const [stay] = await t.db.insert(schema.bookings).values({ planId, kind: "lodging", status: "booked", title: "Grandma June’s house", details: june.details }).returning();
    expect(otherStaysOf(await load())).toEqual([{ bookingId: stay.id, name: "Grandma June’s house", type: "relative_home", line: "12 Elm Street, Orlando, FL 32801" }]);

    const before = await thingOf(box);
    await expect(choosePlace(null, form({ planId, box, to: `stay:${stay.id}` }))).rejects.toThrow(redirected(/step=where$/));
    const thing = await thingOf(box);
    // The day she arrives is the trip's own; the box goes to the house, where someone can take it in.
    expect(thing.details).toMatchObject({ destinationType: "relative_home", lodgingBookingId: stay.id, propertyName: "Grandma June’s house", destinationPostal: "32801", arrivalDate: before.details.arrivalDate });
    expect(thing.destination).toMatchObject({ name: "Grandma June’s house", lines: ["12 Elm Street", "Orlando, FL 32801"] });
    // It is waiting before she arrives, where the rental's box landed after her.
    expect(compareDates(thing.item.targetDeliveryDate!, thing.details.arrivalDate!)).toBeLessThan(0);
    expect(thing.item.plan?.lateBy).toBeNull();

    // A stay of somebody else's plan, a booking that is not a stay, and junk are all refused.
    const theirs = (await t.db.select().from(schema.bookings).where(and(eq(schema.bookings.planId, strangerPlanId), eq(schema.bookings.kind, "lodging"))))[0];
    expect(await choosePlace(null, form({ planId, box, to: `stay:${theirs.id}` }))).toMatchObject({ ok: false });
    expect(await choosePlace(null, form({ planId, box, to: `stay:${box}` }))).toMatchObject({ ok: false });
    expect(await choosePlace(null, form({ planId, box, to: "stay:nothing" }))).toMatchObject({ ok: false });
    expect((await thingOf(box)).details.lodgingBookingId).toBe(stay.id);
  });
});

describe("the day, the speed and the dates", () => {
  it("moves the dates with the day she arrives", async () => {
    const box = await send();
    const before = (await thingOf(box)).item;
    const later = addDays((await thingOf(box)).details.arrivalDate!, 14);
    await expect(changeDay(null, form({ planId, box, day: later }))).rejects.toThrow(redirected(/step=where$/));
    const after = (await thingOf(box)).item;
    expect(compareDates(after.shipByDate!, before.shipByDate!)).toBeGreaterThan(0);
    expect(after.planAgrees).toBe(true);

    expect(await changeDay(null, form({ planId, box, day: "next week" }))).toMatchObject({ ok: false, fieldErrors: { day: ["Choose the day."] } });
    expect(await changeDay(null, form({ planId, box, day: addDays(today(), -1) }))).toMatchObject({ ok: false, fieldErrors: { day: [expect.stringMatching(/has passed/)] } });
    expect(await changeDay(null, form({ planId, box, day: addDays(today(), 900) }))).toMatchObject({ ok: false });
    expect((await thingOf(box)).details.arrivalDate).toBe(later);
  });

  it("takes a faster speed its carrier offers, and no other", async () => {
    const box = await send();
    const slow = (await thingOf(box)).item.shipByDate!;
    await expect(chooseSpeed(null, form({ planId, box, service: "ups_2nd_day_air" }))).rejects.toThrow(redirected(/step=where$/));
    const thing = await thingOf(box);
    expect(thing.details.serviceKey).toBe("ups_2nd_day_air");
    expect(compareDates(thing.item.shipByDate!, slow)).toBeGreaterThan(0);

    expect(await chooseSpeed(null, form({ planId, box, service: "fedex_2day" }))).toMatchObject({ ok: false });
    expect(await chooseSpeed(null, form({ planId, box, service: "teleport" }))).toMatchObject({ ok: false });
    expect((await thingOf(box)).details.serviceKey).toBe("ups_2nd_day_air");
  });

  it("works the dates out again when what is on record no longer gives them", async () => {
    const box = await send();
    const row = (await boxes()).find((booking) => booking.id === box)!;
    const good = detailsOf(row).shipByDate!;
    // Somebody (an import, an older version) left a date the arithmetic would not give.
    await t.db.update(schema.bookings).set({ details: { ...detailsOf(row), shipByDate: addDays(good, -3) } }).where(eq(schema.bookings.id, box));
    expect((await thingOf(box)).item).toMatchObject({ planAgrees: false, shipByDate: addDays(good, -3) });

    expect(await reworkDates(null, form({ planId, box }))).toEqual({ ok: true });
    expect((await thingOf(box)).item).toMatchObject({ planAgrees: true, shipByDate: good });
  });
});

describe("what the property said", () => {
  it("records a yes at one tap, what they told her, and taking it back", async () => {
    const plan = await barePlan("hotel");
    const box = await send({}, plan.id);
    const id = plan.id;
    const usual = (await thingOf(box, id)).item.targetDeliveryDate!;
    expect((await thingOf(box, id)).details.propertyAnswers?.confirmed).toBe(false);

    expect(await saveAnswer(null, form({ planId: id, box, answer: "yes" }))).toEqual({ ok: true });
    expect((await thingOf(box, id)).details.propertyAnswers?.confirmed).toBe(true);

    await expect(saveAnswer(null, form({ planId: id, box, answer: "details", hold: "7", fee: "12.50", address: "Package Room\n200 Harbor Street\nPortland, ME 04101" }))).rejects.toThrow(redirected(/step=where$/));
    const thing = await thingOf(box, id);
    expect(thing.details.propertyAnswers).toMatchObject({ confirmed: true, holdDays: 7, feePerBox: { amount: 1250, currency: "USD" }, receivingAddress: "Package Room\n200 Harbor Street\nPortland, ME 04101" });
    // They hold it a week: it may arrive earlier than the usual three days.
    expect(compareDates(thing.item.targetDeliveryDate!, usual)).toBeLessThanOrEqual(0);
    expect(thing.item.planAgrees).toBe(true);
    expect(thing.details.labelLines).toContain("Package Room");

    expect(await saveAnswer(null, form({ planId: id, box, answer: "undo" }))).toEqual({ ok: true });
    expect((await thingOf(box, id)).details.propertyAnswers).toMatchObject({ confirmed: false, holdDays: 7 });
  });

  it("refuses an answer it cannot read", async () => {
    const box = await send();
    expect(await saveAnswer(null, form({ planId, box, answer: "details", hold: "7", fee: "about ten", address: "" }))).toMatchObject({ ok: false, fieldErrors: { fee: [expect.any(String)] }, values: { hold: "7" } });
    expect(await saveAnswer(null, form({ planId, box, answer: "details", hold: "400", fee: "", address: "" }))).toMatchObject({ ok: false, fieldErrors: { hold: [expect.any(String)] } });
    expect(await saveAnswer(null, form({ planId, box, answer: "maybe" }))).toMatchObject({ ok: false });
  });
});

describe("saveLabel", () => {
  it("writes the name, the number and the care-of on the label", async () => {
    const box = await send();
    await expect(saveLabel(null, form({ planId, box, recipient: "Lydia M. Hartley", confirmation: "", contact: "Marisol Vega" }))).rejects.toThrow(redirected(/step=label$/));
    const thing = await thingOf(box);
    expect(thing.details.labelLines.slice(0, 2)).toEqual(["Lydia M. Hartley", "c/o Marisol Vega"]);
    expect(await saveLabel(null, form({ planId, box, recipient: "", confirmation: "", contact: "" }))).toMatchObject({ ok: false, fieldErrors: { recipient: ["Add the name that goes on the label."] } });
    expect((await thingOf(box)).details.recipientName).toBe("Lydia M. Hartley");
  });
});

describe("going to a carrier, and coming back", () => {
  it("puts the visit on record, and a yes puts the carrier on the booking", async () => {
    const box = await send();
    const opened = await openCarrier({ planId, box, provider: "fedex" });
    expect(opened).toMatchObject({ ok: true, visit: { provider: "fedex", name: "FedEx" } });
    if (!opened.ok) return;
    // A second tap in the same minute is the same visit.
    expect(await openCarrier({ planId, box, provider: "fedex" })).toMatchObject({ ok: true, visit: { handoffId: opened.visit.handoffId } });
    const rows = await t.db.select().from(schema.handoffs).where(eq(schema.handoffs.bookingId, box));
    expect(rows).toEqual([expect.objectContaining({ provider: "fedex", url: "https://www.fedex.com/en-us/shipping/ground.html", linkGrade: "observed", outcome: null })]);

    expect(await answerCarrier({ planId, handoffId: opened.visit.handoffId, outcome: "booked" })).toMatchObject({ ok: true, box, outcome: "booked" });
    const thing = await thingOf(box);
    expect(thing.booking).toMatchObject({ status: "booked", provider: "fedex", vendorName: "FedEx" });
    // Her carrier's own days: a house gets FedEx Home Delivery, and the dates are its own.
    expect(thing.details.serviceKey).toBe("fedex_home_delivery");
    expect(thing.item.planAgrees).toBe(true);
    expect(thing.stage).toBe("planned");

    // Asked once: a second answer changes nothing.
    expect(await answerCarrier({ planId, handoffId: opened.visit.handoffId, outcome: "not_this_one" })).toMatchObject({ ok: true, outcome: "booked" });
    expect((await thingOf(box)).booking.provider).toBe("fedex");
  });

  it("still looking and not this one leave the booking as it was", async () => {
    const box = await send();
    const first = await openCarrier({ planId, box, provider: "ups" });
    if (!first.ok) throw new Error("not opened");
    expect(await answerCarrier({ planId, handoffId: first.visit.handoffId, outcome: "still_looking" })).toMatchObject({ ok: true, outcome: "still_looking" });
    expect((await thingOf(box)).booking).toMatchObject({ status: "planned", provider: null });
  });

  it("refuses a carrier that is not offered, a visit that is not hers and an answer that is not one", async () => {
    const box = await send();
    expect(await openCarrier({ planId, box, provider: "pigeon" })).toMatchObject({ ok: false });
    expect(await openCarrier({ planId, box: "", provider: "ups" })).toMatchObject({ ok: false });
    expect(await answerCarrier({ planId, handoffId: "nothing", outcome: "booked" })).toMatchObject({ ok: false });
    expect(await answerCarrier({ planId, handoffId: "nothing", outcome: "maybe" })).toMatchObject({ ok: false });

    // A visit that belongs to another account's plan.
    session.user = stranger;
    const theirs = (await boxes(strangerPlanId))[0];
    const visit = await openCarrier({ planId: strangerPlanId, box: theirs.id, provider: "ups" });
    session.user = lydia;
    if (!visit.ok) throw new Error("not opened");
    expect(await answerCarrier({ planId, handoffId: visit.visit.handoffId, outcome: "booked" })).toMatchObject({ ok: false });
    expect((await t.db.select().from(schema.handoffs).where(eq(schema.handoffs.id, visit.visit.handoffId)))[0].outcome).toBeNull();
  });
});

describe("saveTracking", () => {
  it("recognises the carrier, marks it as on its way and gives the link to follow it", async () => {
    const box = await send();
    await expect(saveTracking(null, form({ planId, box, tracking: " 1z 999 aa1 01 2345 678 4 ", carrier: "" }))).rejects.toThrow(redirected(/send-ahead\?box=[a-z0-9]+$/));
    const thing = await thingOf(box);
    expect(thing.details.parcels).toEqual([expect.objectContaining({ status: "shipped", trackingNumber: "1Z999AA10123456784", carrierDetected: "ups" })]);
    expect(thing.booking).toMatchObject({ status: "booked", provider: "ups", vendorName: "UPS" });
    expect(thing.stage).toBe("on_its_way");
    expect(thing.item.tracking).toEqual([{ parcel: 0, number: "1Z999AA10123456784", url: "https://www.ups.com/track?loc=en_US&tracknum=1Z999AA10123456784", label: "Track on UPS" }]);
    // Sent and on time is settled: there is nothing left for her to do, so it is not a thing left.
    expect(thing.left).toBeNull();
    expect(thing.item.status.line).toMatch(/^1 box on its way/);
  });

  it("says so when a number looks wrong, and saves it only when she says it is right", async () => {
    const box = await send();
    // One character off: the check digit does not agree.
    const typo = await saveTracking(null, form({ planId, box, tracking: "1Z999AA10123456785", carrier: "" }));
    expect(typo).toMatchObject({ ok: false, canInsist: true, fieldErrors: { tracking: [expect.stringMatching(/looks like a UPS number/)] }, values: { tracking: "1Z999AA10123456785" } });
    expect(await saveTracking(null, form({ planId, box, tracking: "hello", carrier: "" }))).toMatchObject({ ok: false, canInsist: true, fieldErrors: { tracking: [expect.stringMatching(/No carrier uses a number shaped like this/)] } });
    expect((await thingOf(box)).stage).toBe("planned");

    await expect(saveTracking(null, form({ planId, box, tracking: "1Z999AA10123456785", carrier: "", anyway: "1" }))).rejects.toThrow(redirected(/box=/));
    expect((await thingOf(box)).details.parcels[0]).toMatchObject({ status: "shipped", trackingNumber: "1Z999AA10123456785" });
  });

  it("never saves what looks like a payment card, and asks who is carrying a number several carriers could own", async () => {
    const box = await send();
    expect(await saveTracking(null, form({ planId, box, tracking: "4111 1111 1111 1111", carrier: "", anyway: "1" }))).toMatchObject({ ok: false, fieldErrors: { tracking: [expect.stringMatching(/card number/)] } });
    expect((await thingOf(box)).details.parcels[0].trackingNumber).toBeUndefined();

    const shared = await saveTracking(null, form({ planId, box, tracking: "123456789012", carrier: "" }));
    expect(shared).toMatchObject({ ok: false, canInsist: true, fieldErrors: { tracking: [expect.stringMatching(/FedEx/)] } });
    expect(await saveTracking(null, form({ planId, box, tracking: "123456789012", carrier: "pigeon" }))).toMatchObject({ ok: false, fieldErrors: { carrier: [expect.any(String)] } });
    await expect(saveTracking(null, form({ planId, box, tracking: "123456789012", carrier: "fedex" }))).rejects.toThrow(redirected(/box=/));
    const thing = await thingOf(box);
    expect(thing.details.parcels[0]).toMatchObject({ trackingNumber: "123456789012", carrierDetected: "fedex", status: "shipped" });
    expect(thing.item.tracking[0].label).toBe("Track on FedEx");
  });

  it("takes one number per box, and says so when there are too many or none", async () => {
    const box = await send({ count: "2" });
    expect(await saveTracking(null, form({ planId, box, tracking: "", carrier: "" }))).toMatchObject({ ok: false, fieldErrors: { tracking: [expect.stringMatching(/^Paste the tracking number/)] } });
    expect(await saveTracking(null, form({ planId, box, tracking: "1Z999AA10123456784\n1Z999AA10123456784\n1Z999AA10123456784", carrier: "" }))).toMatchObject({ ok: false, fieldErrors: { tracking: [expect.stringMatching(/3 numbers for 2 boxes/)] } });
    await expect(saveTracking(null, form({ planId, box, tracking: "1Z999AA10123456784", carrier: "" }))).rejects.toThrow(redirected(/box=/));
    const thing = await thingOf(box);
    // One has gone and one has not: it is still to send, and the one that went keeps its number.
    expect(thing.details.parcels.map((parcel) => parcel.status)).toEqual(["shipped", "planned"]);
    expect(thing.stage).toBe("planned");
  });
});

describe("setStanding", () => {
  it("settles it when it arrives: the tile on the trip says so", async () => {
    const example = (await boxes())[0];
    await expect(setStanding(null, form({ planId, box: example.id, stage: "waiting" }))).rejects.toThrow(redirected(/send-ahead\?box=[a-z0-9]+&arrived=1$/));
    const view = await load();
    const thing = findThing(view, example.id)!;
    expect(thing.stage).toBe("waiting");
    expect(thing.details.parcels[0]).toMatchObject({ status: "delivered", trackingNumber: "1Z999AA10123456784" });
    expect(thing.left).toBeNull();
    expect(view.tools.find((tool) => tool.tool === "send-ahead")).toMatchObject({ state: "1 box arrived", tone: "done" });
    // Saying it again is not news: no second announcement.
    expect(await setStanding(null, form({ planId, box: example.id, stage: "waiting" }))).toEqual({ ok: true, stage: "waiting" });
  });

  it("moves every box at one tap: a problem, on its way, planned again", async () => {
    const box = await send({ count: "2" });
    expect(await setStanding(null, form({ planId, box, stage: "on_its_way" }))).toEqual({ ok: true, stage: "on_its_way" });
    let thing = await thingOf(box);
    expect(thing.details.parcels.map((parcel) => parcel.status)).toEqual(["shipped", "shipped"]);
    expect(thing.booking.status).toBe("booked");
    expect(thing.stage).toBe("on_its_way");

    expect(await setStanding(null, form({ planId, box, stage: "problem" }))).toEqual({ ok: true, stage: "problem" });
    thing = await thingOf(box);
    expect(thing.stage).toBe("problem");
    expect(thing.left?.sentence).toBe("Check on the 2 boxes.");

    expect(await setStanding(null, form({ planId, box, stage: "planned" }))).toEqual({ ok: true, stage: "planned" });
    thing = await thingOf(box);
    expect(thing.booking.status).toBe("planned");
    expect(thing.stage).toBe("planned");
  });

  it("refuses a stage that is not one", async () => {
    const example = (await boxes())[0];
    expect(await setStanding(null, form({ planId, box: example.id, stage: "lost at sea" }))).toMatchObject({ ok: false });
    expect(detailsOf((await boxes())[0]).parcels[0].status).toBe("shipped");
  });
});

describe("planWayHome", () => {
  it("plans the same thing home, handed over by the day she leaves and never after it (F14)", async () => {
    const example = (await boxes())[0];
    let home = "";
    try {
      await planWayHome(null, form({ planId, box: example.id }));
    } catch (error) {
      home = boxIn(error);
    }
    expect(home).not.toBe("");
    const view = await load();
    const stay = view.data.bookings.find((row) => row.kind === "lodging")!;
    const checkOut = stay.details.kind === "lodging" ? stay.details.checkOutDate! : "";
    const thing = findThing(view, home)!;
    expect(thing).toMatchObject({ returning: true, stage: "planned", kind: "gift", count: 1 });
    expect(thing.booking.title).toBe("Box of gifts home");
    const expected = returnPlan({ checkoutDate: checkOut, service: "ups_ground", originPostalCode: "34786", destinationPostalCode: "55401", shipmentKind: "gift" });
    expect(thing.details).toMatchObject({ direction: "return", arrivalDate: checkOut, originPostal: "34786", destinationPostal: "55401", serviceKey: "ups_ground", shipByDate: expected.shipOnDate, targetDeliveryDate: expected.arrivesByDate });
    expect(thing.details.destinationType).toBeUndefined();
    expect(thing.item).toMatchObject({ shipByDate: expected.shipOnDate, targetDeliveryDate: expected.arrivesByDate });
    // She hands it over while she is still there.
    expect(compareDates(thing.details.shipByDate!, checkOut)).toBeLessThanOrEqual(0);
    // The gifts were given: what comes home in the box is hers to say, not a copy of the way out.
    expect(findThing(view, example.id)!.inside).not.toBe("");
    expect(thing.inside).toBe("");

    // Asked again, it is the same one.
    await expect(planWayHome(null, form({ planId, box: example.id }))).rejects.toThrow(redirected(new RegExp(`box=${home}$`)));
    expect(await boxes()).toHaveLength(2);
    // The way home has no way home of its own.
    expect(await planWayHome(null, form({ planId, box: home }))).toMatchObject({ ok: false });
  });

  it("says so when nobody knows the day she leaves", async () => {
    const [plan] = await t.db.insert(schema.plans).values({ ownerId: lydia.id, template: "trip", title: "Someday", origin: HOME, tz: HOME.tz }).returning();
    const box = await send({}, plan.id);
    expect(await planWayHome(null, form({ planId: plan.id, box }))).toMatchObject({ ok: false, error: expect.stringMatching(/the day you leave/) });
  });
});

describe("removeSending", () => {
  it("takes it off the trip, and only it", async () => {
    const box = await send();
    await expect(removeSending(null, form({ planId, box }))).rejects.toThrow(redirected(/\/send-ahead$/));
    expect((await boxes()).map((row) => row.title)).toEqual(["Gift box to the lake house"]);
    expect(await removeSending(null, form({ planId, box }))).toMatchObject({ ok: false });
  });
});

describe("her own mail", () => {
  it("puts one reminder on the to-do list, however often she asks", async () => {
    const bare = await barePlan("hotel");
    expect(await remindAboutMail(null, form({ planId: bare.id, option: "hold_mail" }))).toEqual({ ok: true });
    expect(await remindAboutMail(null, form({ planId: bare.id, option: "hold_mail" }))).toEqual({ ok: true });
    const tasks = await t.db.select().from(schema.tasks).where(eq(schema.tasks.planId, bare.id));
    expect(tasks).toEqual([expect.objectContaining({ kind: "todo", essential: false, done: false, source: "rule", ruleKey: "send-ahead:mail:hold_mail", title: "Ask USPS to hold your mail" })]);
    expect(tasks[0].dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // It is a to-do, not a thing of the plan: nothing is added to "things left".
    const view = await load(bare.id);
    expect(view.thingsLeft.items.some((item) => item.kind === "task" && item.target.taskId === tasks[0].id)).toBe(false);
  });

  it("never adds a second to-do beside the plan’s own “Hold the mail” (F37)", async () => {
    // The example plan starts with "Hold the mail" from its template: that IS the reminder.
    const mail = async () => (await t.db.select().from(schema.tasks).where(eq(schema.tasks.planId, planId))).filter((task) => /mail/i.test(task.title));
    expect((await mail()).map((task) => task.ruleKey)).toEqual(["template:hold-mail"]);
    const hold = mailFor(await load(), lydia).choices.find((choice) => choice.key === "hold_mail")!;
    expect(hold.reminder).toMatchObject({ ruleKey: "template:hold-mail", title: "Hold the mail" });
    expect(await remindAboutMail(null, form({ planId, option: "hold_mail" }))).toEqual({ ok: true });
    expect((await mail()).map((task) => task.ruleKey)).toEqual(["template:hold-mail"]);

    // A trip too long for a hold: the reminder to forward the mail takes that to-do over, with its day and its words.
    const [long] = await t.db
      .insert(schema.plans)
      .values({ ownerId: lydia.id, template: "trip", title: "Two months away", origin: HOME, tz: HOME.tz, startDate: addDays(today(), 60), endDate: addDays(today(), 120), dateStatus: "fixed" })
      .returning();
    await t.db.insert(schema.tasks).values({ planId: long.id, kind: "todo", title: "Hold the mail", dueDate: addDays(today(), 57), source: "template", ruleKey: "template:hold-mail" });
    const forward = mailFor(await load(long.id), lydia).choices.find((choice) => choice.key === "premium_forwarding")!;
    expect(forward.reminder).toBeNull();
    expect(forward.remindOn).toBe(addDays(today(), 46));
    expect(await remindAboutMail(null, form({ planId: long.id, option: "premium_forwarding" }))).toEqual({ ok: true });
    const after = await t.db.select().from(schema.tasks).where(eq(schema.tasks.planId, long.id));
    expect(after).toEqual([expect.objectContaining({ ruleKey: "template:hold-mail", title: "Set up mail forwarding with USPS", dueDate: addDays(today(), 46), done: false })]);
    expect(mailFor(await load(long.id), lydia).choices.find((choice) => choice.key === "premium_forwarding")!.reminder).toMatchObject({ id: after[0].id });
    // Something else altogether (seeing what arrives at home) is a to-do of its own.
    expect(await remindAboutMail(null, form({ planId: long.id, option: "informed_delivery" }))).toEqual({ ok: true });
    expect((await t.db.select().from(schema.tasks).where(eq(schema.tasks.planId, long.id))).map((task) => task.ruleKey).sort()).toEqual(["send-ahead:mail:informed_delivery", "template:hold-mail"]);
  });

  it("refuses an option that has nothing to arrange", async () => {
    expect(await remindAboutMail(null, form({ planId, option: "general_delivery" }))).toMatchObject({ ok: false });
    expect(await remindAboutMail(null, form({ planId, option: "carrier pigeon" }))).toMatchObject({ ok: false });
  });
});

describe("reading as she types", () => {
  it("says what should not travel this way, in plain words", async () => {
    const found = await lookInside({ inside: "Wrapped gifts, a power bank and 2 bottles of wine" });
    expect(found).toMatchObject({ ok: true });
    if (!found.ok) return;
    expect(found.warnings.map((warning) => [warning.title, warning.blocked])).toEqual([
      ["Alcohol", true],
      ["Loose batteries and power banks", false],
    ]);
    expect(found.warnings[0].text).toContain("You can’t ship beer, wine or spirits yourself.");
    expect(await lookInside({ inside: "Wrapped gifts and stockings" })).toEqual({ ok: true, warnings: [] });
    expect(await lookInside({ inside: "   " })).toEqual({ ok: true, warnings: [] });
  });

  it("names the carrier of a tracking number", async () => {
    expect(await whoCarries({ tracking: "1Z999AA10123456784" })).toEqual({ ok: true, carrier: "UPS", sure: true, message: null });
    expect(await whoCarries({ tracking: "1Z999AA10123456785" })).toMatchObject({ ok: true, carrier: "UPS", sure: false, message: expect.stringMatching(/one character seems off/) });
    expect(await whoCarries({ tracking: "4111111111111111" })).toMatchObject({ ok: true, carrier: null, sure: false });
    expect(await whoCarries({ tracking: "" })).toEqual({ ok: true, carrier: null, sure: false, message: null });
  });
});

it("a send-ahead somebody else made, with little on record, is still something the screens can read", async () => {
  const parsed = parseBookingDetails("shipment", { shipmentKind: "gear" });
  if (!parsed.ok) throw new Error(parsed.error);
  const [row] = await t.db.insert(schema.bookings).values({ planId, kind: "shipment", status: "planned", title: "Skis", details: parsed.details }).returning();
  const thing = await thingOf(row.id);
  expect(thing).toMatchObject({ kind: "gear", count: 1, stage: "planned", inside: "", the: "the bag" });
  expect(thing.item.status.action?.key).toBe("finish_planning");
});
