import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Stand-ins for the request: a cookie jar and request headers. vi.mock calls go before imports.
const jar = new Map<string, string>();
const requestHeaders = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string, options?: { maxAge?: number }) => void (options?.maxAge === 0 ? jar.delete(name) : jar.set(name, value)),
  }),
  headers: async () => ({ get: (name: string) => requestHeaders.get(name.toLowerCase()) ?? null }),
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
import { createTestDb, type TestDb } from "@/db/testing";
import { findPlanData } from "@/features/plans/queries";
import { seedExamplePlan } from "@/features/plans/seed";
import { setSitePasscode } from "@/lib/guest";
import { newToken } from "@/lib/ids";
import type { PlanData } from "@/lib/plan-data";
import { addDays } from "@/lib/time";
import { enterPasscode, findMyself, readGuestConfirmation, replyAsGuest, replyByName, saveGuestArrival, saveGuestDiet, takeBringItem } from "./actions";

// The example plan every account starts with (nine people in three households, its page up),
// and a second account's copy of it: a token or an id from one must do nothing on the other.

const NOW = new Date();
const home = { kind: "home" as const, name: "Minneapolis", tz: "America/Chicago" };

let t: TestDb;
let mine: PlanData;
let theirs: PlanData;
let address = 10;

function form(fields: Record<string, string | string[]>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (Array.isArray(value)) for (const one of value) data.append(name, one);
    else data.set(name, value);
  }
  return data;
}

async function addAccount(email: string): Promise<PlanData> {
  const [user] = await t.db.insert(schema.users).values({ email, name: "Lydia Hartley", passwordHash: "x", home }).returning();
  await t.db.insert(schema.clocks).values({ userId: user.id, place: home, isHome: true });
  const seeded = await seedExamplePlan({ id: user.id, home }, { now: NOW });
  const data = await findPlanData({ id: user.id }, seeded.planId!);
  if (!data) throw new Error("The example plan was not made");
  return data;
}

const reload = async (data: PlanData) => (await findPlanData({ id: data.plan.ownerId }, data.plan.id))!;
const partyOf = (data: PlanData, name: string) => data.parties.find((party) => party.name === name)!;
const personOf = (data: PlanData, name: string) => data.people.find((person) => person.name === name)!;
const link = (data: PlanData, party: string) => ({ slug: data.site!.slug, token: partyOf(data, party).guestToken });

beforeAll(async () => {
  t = await createTestDb();
  mine = await addAccount("lydia@example.com");
  theirs = await addAccount("other@example.com");
});
afterAll(() => t.close());
beforeEach(() => {
  jar.clear();
  requestHeaders.clear();
  vi.stubEnv("TRUSTED_PROXY_COUNT", "1");
  // A new address for every test, so no test meets another's limit.
  address += 1;
  requestHeaders.set("x-forwarded-for", `203.0.113.${address}`);
});
afterEach(() => vi.unstubAllEnvs());

describe("replyAsGuest", () => {
  it("records “I’m coming” for everyone the household’s link is for", async () => {
    const result = await replyAsGuest(null, form({ ...link(mine, "Dana and Chris"), reply: "yes" }));
    expect(result).toMatchObject({ ok: true });
    const after = await reload(mine);
    for (const name of ["Dana Hartley", "Chris Okafor"]) {
      const person = after.people.find((candidate) => candidate.name === name) ?? after.people.find((candidate) => candidate.partyId === partyOf(mine, "Dana and Chris").id);
      expect(person).toMatchObject({ rsvpStatus: "yes", rsvpVia: "personal_link" });
      expect(person!.rsvpAt).toBeInstanceOf(Date);
    }
    expect(after.people.filter((person) => person.rsvpStatus === "yes")).toHaveLength(9);
  });

  it("takes a different answer for each person, and lets them change it", async () => {
    const party = partyOf(mine, "Dana and Chris");
    const [first, second] = mine.people.filter((person) => person.partyId === party.id);
    const result = await replyAsGuest(null, form({ ...link(mine, "Dana and Chris"), [`reply:${first.id}`]: "yes", [`reply:${second.id}`]: "no" }));
    expect(result).toMatchObject({ ok: true, replies: { [first.id]: "yes", [second.id]: "no" } });
    const after = await reload(mine);
    expect(after.people.find((person) => person.id === first.id)?.rsvpStatus).toBe("yes");
    expect(after.people.find((person) => person.id === second.id)?.rsvpStatus).toBe("no");
  });

  it("ignores a person outside the household, whatever the form says", async () => {
    const ruth = personOf(mine, "Ruth Hartley");
    const before = ruth.rsvpStatus;
    const stranger = theirs.people[0];
    const party = partyOf(mine, "Dana and Chris");
    const own = mine.people.find((person) => person.partyId === party.id)!;
    await replyAsGuest(null, form({ ...link(mine, "Dana and Chris"), [`reply:${own.id}`]: "yes", [`reply:${ruth.id}`]: "no", [`reply:${stranger.id}`]: "no" }));
    const after = await reload(mine);
    expect(after.people.find((person) => person.id === ruth.id)?.rsvpStatus).toBe(before);
    expect((await reload(theirs)).people.find((person) => person.id === stranger.id)?.rsvpStatus).toBe(stranger.rsvpStatus);
  });

  it("refuses an answer that is not one, and a form with no answer", async () => {
    expect(await replyAsGuest(null, form({ ...link(mine, "Dana and Chris"), reply: "definitely" }))).toMatchObject({ ok: false });
    expect(await replyAsGuest(null, form({ ...link(mine, "Dana and Chris") }))).toMatchObject({ ok: false, error: expect.stringContaining("I’m coming") });
  });

  it("refuses a token from another plan, on either page", async () => {
    const foreign = partyOf(theirs, "Dana and Chris").guestToken;
    const result = await replyAsGuest(null, form({ slug: mine.site!.slug, token: foreign, reply: "no" }));
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("doesn’t work any more") });
    expect(await replyAsGuest(null, form({ slug: mine.site!.slug, token: newToken(), reply: "no" }))).toMatchObject({ ok: false });
    expect(await replyAsGuest(null, form({ slug: mine.site!.slug, token: "junk", reply: "no" }))).toMatchObject({ ok: false });
    // Nothing moved on the other plan.
    const after = await reload(theirs);
    expect(after.people.filter((person) => person.rsvpStatus === "no")).toHaveLength(0);
  });

  it("answers her own questions with the reply, and says which one is missing", async () => {
    const question = { id: "q-shirt-size1", label: "T-shirt size?", type: "choice" as const, options: ["S", "M", "L"], required: true };
    await t.db
      .update(schema.sites)
      .set({ rsvpQuestions: [...mine.site!.rsvpQuestions, question] })
      .where(eq(schema.sites.id, mine.site!.id));
    const missing = await replyAsGuest(null, form({ ...link(mine, "The Seattle Hartleys"), reply: "yes", questions: "1" }));
    expect(missing).toMatchObject({ ok: false, fieldErrors: { [`q:${question.id}`]: [expect.any(String)] } });
    const result = await replyAsGuest(null, form({ ...link(mine, "The Seattle Hartleys"), reply: "yes", questions: "1", [`q:${question.id}`]: "M", message: "See you there" }));
    expect(result).toMatchObject({ ok: true });
    const after = await reload(mine);
    const seattle = after.people.filter((person) => person.partyId === partyOf(mine, "The Seattle Hartleys").id);
    expect(seattle.every((person) => person.rsvpAnswers[question.id] === "M")).toBe(true);
    expect(seattle.filter((person) => person.messageToHost === "See you there")).toHaveLength(1);
    await t.db.update(schema.sites).set({ rsvpQuestions: mine.site!.rsvpQuestions }).where(eq(schema.sites.id, mine.site!.id));
  });

  it("is refused once replies are closed", async () => {
    await t.db.update(schema.sites).set({ repliesOpen: false }).where(eq(schema.sites.id, mine.site!.id));
    expect(await replyAsGuest(null, form({ ...link(mine, "Dana and Chris"), reply: "yes" }))).toMatchObject({ ok: false, error: expect.stringContaining("closed") });
    await t.db.update(schema.sites).set({ repliesOpen: true }).where(eq(schema.sites.id, mine.site!.id));
  });
});

describe("a page that has been taken down", () => {
  beforeAll(async () => {
    await t.db.update(schema.sites).set({ status: "unpublished" }).where(eq(schema.sites.id, theirs.site!.id));
  });
  afterAll(async () => {
    await t.db.update(schema.sites).set({ status: "published" }).where(eq(schema.sites.id, theirs.site!.id));
  });

  it("takes nothing from any guest action", async () => {
    const who = link(theirs, "Dana and Chris");
    const bring = theirs.tasks.find((task) => task.kind === "bring" && !task.claimedByPersonId)!;
    const gone = { ok: false, error: expect.stringContaining("doesn’t work any more") };
    expect(await replyAsGuest(null, form({ ...who, reply: "yes" }))).toMatchObject(gone);
    expect(await saveGuestArrival(null, form({ ...who, mode: "drive" }))).toMatchObject(gone);
    expect(await saveGuestDiet(null, form({ ...who, [`diet:${theirs.people[0].id}`]: "nuts" }))).toMatchObject(gone);
    expect(await takeBringItem(null, form({ ...who, taskId: bring.id, take: "1" }))).toMatchObject(gone);
    expect(await readGuestConfirmation(null, form({ ...who, text: "Alaska Airlines AS 1054 SEA to MCO" }))).toMatchObject(gone);
    expect(await findMyself(null, form({ slug: theirs.site!.slug, name: "Ruth" }))).toMatchObject({ ok: false });
    expect(await replyByName(null, form({ slug: theirs.site!.slug, name: "Ruth Hartley", reply: "no" }))).toMatchObject({ ok: false });
    const after = await reload(theirs);
    expect(after.tasks.find((task) => task.id === bring.id)?.claimedByPersonId).toBeNull();
    expect(after.people.find((person) => person.name === "Ruth Hartley")?.rsvpStatus).toBe("yes");
  });

  it("is the same for a page past its take-down day", async () => {
    await t.db.update(schema.sites).set({ status: "published", unpublishOn: "2020-01-01" }).where(eq(schema.sites.id, theirs.site!.id));
    expect(await replyAsGuest(null, form({ ...link(theirs, "Dana and Chris"), reply: "yes" }))).toMatchObject({ ok: false });
    await t.db.update(schema.sites).set({ unpublishOn: theirs.site!.unpublishOn }).where(eq(schema.sites.id, theirs.site!.id));
  });
});

describe("replying without a link", () => {
  const who = (name: string) => findMyself(null, form({ slug: mine.site!.slug, name }));
  const sayByName = (name: string, reply: string) => replyByName(null, form({ slug: mine.site!.slug, name, reply }));
  const personNow = async (name: string) => (await reload(mine)).people.find((person) => person.name === name)!;
  // Two people who have been sent the page and have not answered: the only ones a typed name may reply for.
  beforeAll(async () => {
    const partyId = partyOf(mine, "Dana and Chris").id;
    await t.db.insert(schema.people).values([
      { planId: mine.plan.id, partyId, name: "Nadia Okafor", rsvpStatus: "invited" },
      { planId: mine.plan.id, partyId, name: "Milo Okafor", rsvpStatus: "invited" },
    ]);
  });
  afterAll(async () => {
    await setSitePasscode(mine.plan.id, null);
    for (const name of ["Nadia Okafor", "Milo Okafor"]) await t.db.delete(schema.people).where(and(eq(schema.people.planId, mine.plan.id), eq(schema.people.name, name)));
  });

  it("takes a whole name, and only a whole name: no prefix, no first name alone (S1)", async () => {
    expect(await who("  nadia   OKAFOR ")).toEqual({ ok: true });
    expect(await who("Okafor, Milo")).toEqual({ ok: true });
    for (const typed of ["ru", "na", "nadia", "Nadia O", "milo", "wa", "okafor", "Nadia Okafor Hartley"]) {
      expect(await who(typed), typed).toMatchObject({ ok: false, error: expect.stringContaining("can’t take a reply for that name") });
    }
    expect(await who("x")).toMatchObject({ ok: false });
  });

  it("says nothing about the list: no stored name, no reply, and one sentence for every kind of no (S1)", async () => {
    const yes = await who("nadia okafor");
    // "You can reply here", and not one word more.
    expect(Object.keys(yes).sort()).toEqual(["ok"]);
    // Not on the list, replied through her own link (Ruth), recorded by the organizer (June, a
    // child of the host's household), and a first name shared by nobody: the same answer.
    const answers = await Promise.all(["Ignatius Reilly", "Ruth Hartley", "June Hartley", "Zelda"].map(who));
    for (const answer of answers) expect(answer).toMatchObject({ ok: false });
    const sentences = new Set(answers.map((answer) => (answer.ok ? "" : answer.error)));
    expect(sentences.size).toBe(1);
    for (const answer of answers) {
      // (What comes back besides is only what was typed, for the field to keep.)
      const text = JSON.stringify({ ...answer, values: undefined });
      for (const leaked of ["\"yes\"", "\"reply\"", "\"first\"", "canReply", "Ruth", "June", "Hartley"]) expect(text, leaked).not.toContain(leaked);
    }
  });

  it("does not let a typed name change a reply that came through a link or from the organizer", async () => {
    // Ruth replied through her own link in the example.
    expect(await sayByName("Ruth Hartley", "no")).toMatchObject({ ok: false, error: expect.stringContaining("can’t take a reply for that name") });
    expect((await personNow("Ruth Hartley")).rsvpStatus).toBe("yes");
    expect((await personNow("Ruth Hartley")).needsHostConfirmation).toBe(false);
  });

  it("records a reply for someone who has not answered yet, marked as unconfirmed and as coming from the page (S1)", async () => {
    const [person] = await t.db
      .insert(schema.people)
      .values({ planId: mine.plan.id, partyId: partyOf(mine, "Dana and Chris").id, name: "Tomasz Rivers", rsvpStatus: "invited" })
      .returning();
    expect(await sayByName("tomasz", "yes")).toMatchObject({ ok: false });
    const result = await sayByName("Tomasz Rivers", "yes");
    expect(result).toEqual({ ok: true, reply: "yes" });
    const [after] = await t.db.select().from(schema.people).where(eq(schema.people.id, person.id));
    expect(after).toMatchObject({ rsvpStatus: "yes", rsvpVia: "site_form", needsHostConfirmation: true });
    // The same person may change the answer they gave here; it stays unconfirmed.
    expect(await sayByName("rivers tomasz", "no")).toEqual({ ok: true, reply: "no" });
    const [again] = await t.db.select().from(schema.people).where(eq(schema.people.id, person.id));
    expect(again).toMatchObject({ rsvpStatus: "no", needsHostConfirmation: true });
    // … but not back and forth without end.
    const flips: boolean[] = [];
    for (let i = 0; i < 6; i++) flips.push((await sayByName("Tomasz Rivers", i % 2 ? "no" : "yes")).ok);
    expect(flips.slice(0, 4)).toEqual([true, true, true, true]);
    expect(flips[5]).toBe(false);
    await t.db.delete(schema.people).where(eq(schema.people.id, person.id));
  });

  it("answers nobody once replies are closed, or while names are hidden on the page (S1)", async () => {
    const closed = { ok: false, error: expect.stringContaining("can’t take a reply for that name") };
    await t.db.update(schema.sites).set({ repliesOpen: false }).where(eq(schema.sites.id, mine.site!.id));
    expect(await who("Nadia Okafor")).toMatchObject(closed);
    expect(await sayByName("Nadia Okafor", "yes")).toMatchObject(closed);
    await t.db.update(schema.sites).set({ repliesOpen: true, whoIsComing: "hidden" }).where(eq(schema.sites.id, mine.site!.id));
    expect(await who("Nadia Okafor")).toMatchObject(closed);
    expect(await sayByName("Nadia Okafor", "yes")).toMatchObject(closed);
    // The Replies part switched off for people with only the address is the same.
    const sections = mine.site!.sections.map((section) => (section.type === "rsvp" ? { ...section, enabled: false } : section));
    await t.db.update(schema.sites).set({ whoIsComing: mine.site!.whoIsComing, sections }).where(eq(schema.sites.id, mine.site!.id));
    expect(await who("Nadia Okafor")).toMatchObject(closed);
    await t.db.update(schema.sites).set({ sections: mine.site!.sections }).where(eq(schema.sites.id, mine.site!.id));
    expect((await personNow("Nadia Okafor")).rsvpStatus).toBe("invited");
    expect(await who("Nadia Okafor")).toEqual({ ok: true });
  });

  it("is refused behind a passcode this browser has not entered", async () => {
    expect(await setSitePasscode(mine.plan.id, "lake house")).toEqual({ ok: true });
    expect(await who("Nadia Okafor")).toMatchObject({ ok: false });
    expect(await enterPasscode(null, form({ slug: mine.site!.slug, passcode: "wrong one" }))).toMatchObject({ ok: false, fieldErrors: { passcode: [expect.any(String)] } });
    expect(await enterPasscode(null, form({ slug: mine.site!.slug, passcode: "lake house" }))).toEqual({ ok: true });
    // The browser is remembered now.
    expect(await who("Nadia Okafor")).toEqual({ ok: true });
    await setSitePasscode(mine.plan.id, null);
  });
});

describe("saveGuestArrival", () => {
  async function newHousehold(name: string) {
    const [party] = await t.db.insert(schema.parties).values({ planId: mine.plan.id, name, sortOrder: 9 }).returning();
    const [person] = await t.db.insert(schema.people).values({ planId: mine.plan.id, partyId: party.id, name, rsvpStatus: "yes" }).returning();
    return { party, person, link: { slug: mine.site!.slug, token: party.guestToken } };
  }
  const arrivalOf = async (partyId: string, direction: "arrival" | "departure" = "arrival") =>
    (
      await t.db
        .select()
        .from(schema.arrivals)
        .where(and(eq(schema.arrivals.partyId, partyId), eq(schema.arrivals.direction, direction)))
    )[0];

  it("records “driving, about 4 PM” as told by the guest", async () => {
    const made = await newHousehold("Tom Rivers");
    const result = await saveGuestArrival(null, form({ ...made.link, mode: "drive", date: mine.plan.startDate!, time: "16:00", from: "Atlanta", ride: "no" }));
    expect(result).toMatchObject({ ok: true });
    const row = await arrivalOf(made.party.id);
    expect(row).toMatchObject({ mode: "drive", source: "guest", fromLabel: "Atlanta", rideNeed: "not_needed", tz: "America/New_York", personIds: [made.person.id], planId: mine.plan.id });
    // 4:00 PM in Orlando.
    expect(row.scheduledAt?.toISOString()).toBe(new Date(`${mine.plan.startDate}T21:00:00Z`).toISOString());
  });

  it("records a flight and a ride that is needed, and changes it when saved again", async () => {
    const made = await newHousehold("Megan Vale");
    await saveGuestArrival(null, form({ ...made.link, mode: "flight", date: mine.plan.startDate!, time: "15:05", flight: "dl 1482", ride: "yes" }));
    let row = await arrivalOf(made.party.id);
    expect(row).toMatchObject({ mode: "flight", carrier: "DL", number: "1482", rideNeed: "needs_ride", source: "guest" });
    // Everyone else on this plan lands at Orlando's airport, so this flight does too.
    expect(row.toPlace).toMatchObject({ kind: "airport", iata: "MCO" });
    await saveGuestArrival(null, form({ ...made.link, mode: "flight", date: mine.plan.startDate!, time: "17:40", flight: "DL 2200" }));
    row = await arrivalOf(made.party.id);
    expect(row).toMatchObject({ number: "2200", rideNeed: "needs_ride" });
    expect((await t.db.select().from(schema.arrivals).where(eq(schema.arrivals.partyId, made.party.id))).length).toBe(1);
  });

  it("leaves a flight the organizer saved alone, and takes only the answer about the ride", async () => {
    const seattle = partyOf(mine, "The Seattle Hartleys");
    const before = await arrivalOf(seattle.id);
    expect(before.bookingId).not.toBeNull();
    const result = await saveGuestArrival(null, form({ ...link(mine, "The Seattle Hartleys"), mode: "drive", date: mine.plan.startDate!, time: "09:00", ride: "no" }));
    expect(result).toMatchObject({ ok: true, arrivalId: before.id });
    const after = await arrivalOf(seattle.id);
    expect(after).toMatchObject({ mode: "flight", bookingId: before.bookingId, source: "booking", rideNeed: "not_needed" });
    expect(after.scheduledAt).toEqual(before.scheduledAt);
  });

  it("says what is wrong with a time without a day, a day far from the trip and a way of travelling that is not one", async () => {
    const made = await newHousehold("Priya Shah");
    expect(await saveGuestArrival(null, form({ ...made.link, mode: "drive", time: "16:00" }))).toMatchObject({ ok: false, fieldErrors: { date: [expect.any(String)] } });
    expect(await saveGuestArrival(null, form({ ...made.link, mode: "drive", date: addDays(mine.plan.startDate!, 200), time: "16:00" }))).toMatchObject({ ok: false, fieldErrors: { date: ["Check the day"] } });
    expect(await saveGuestArrival(null, form({ ...made.link, mode: "teleport" }))).toMatchObject({ ok: false, fieldErrors: { mode: [expect.any(String)] } });
    expect(await arrivalOf(made.party.id)).toBeUndefined();
  });

  it("refuses a token from another plan", async () => {
    const foreign = partyOf(theirs, "Dana and Chris");
    const before = (await t.db.select().from(schema.arrivals).where(eq(schema.arrivals.partyId, foreign.id))).length;
    expect(await saveGuestArrival(null, form({ slug: mine.site!.slug, token: foreign.guestToken, mode: "drive", direction: "arrival" }))).toMatchObject({ ok: false });
    expect((await t.db.select().from(schema.arrivals).where(eq(schema.arrivals.partyId, foreign.id))).length).toBe(before);
  });
});

describe("readGuestConfirmation", () => {
  const pasted = (year: string) =>
    [
      "Alaska Airlines",
      "Confirmation code: KXWQPL",
      "Flight AS 1054",
      `Departs Seattle (SEA) Sat, Dec 19, ${year} 8:10 AM`,
      `Arrives Orlando (MCO) Sat, Dec 19, ${year} 4:50 PM`,
    ].join("\n");

  it("reads the flight that lands, for the guest to check, and stores nothing", async () => {
    const year = mine.plan.startDate!.slice(0, 4);
    const before = (await t.db.select().from(schema.arrivals).where(eq(schema.arrivals.planId, mine.plan.id))).length;
    const result = await readGuestConfirmation(null, form({ ...link(mine, "Dana and Chris"), text: pasted(year) }));
    expect(result).toMatchObject({ ok: true, flight: "AS 1054", time: "16:50", airport: "MCO", from: "Seattle" });
    // The confirmation code is not handed back.
    expect(JSON.stringify(result)).not.toContain("KXWQPL");
    expect((await t.db.select().from(schema.arrivals).where(eq(schema.arrivals.planId, mine.plan.id))).length).toBe(before);
  });

  it("says so when there is no flight in what was pasted", async () => {
    expect(await readGuestConfirmation(null, form({ ...link(mine, "Dana and Chris"), text: "See you at the lake house, love Ruth" }))).toMatchObject({ ok: false, fieldErrors: { text: [expect.any(String)] } });
    expect(await readGuestConfirmation(null, form({ ...link(mine, "Dana and Chris"), text: "hi" }))).toMatchObject({ ok: false });
  });
});

describe("saveGuestDiet", () => {
  it("records what each person of the household cannot eat, and nobody else’s", async () => {
    const seattle = mine.people.filter((person) => person.partyId === partyOf(mine, "The Seattle Hartleys").id);
    const outsider = personOf(mine, "Rob Hartley");
    const result = await saveGuestDiet(null, form({ ...link(mine, "The Seattle Hartleys"), [`diet:${seattle[0].id}`]: "vegetarian, no shellfish", [`diet:${seattle[1].id}`]: "nothing", [`diet:${outsider.id}`]: "everything" }));
    expect(result).toMatchObject({ ok: true, saved: 2 });
    const after = await reload(mine);
    expect(after.people.find((person) => person.id === seattle[0].id)?.dietaryTags).toEqual(expect.arrayContaining(["vegetarian", "shellfish_allergy"]));
    expect(after.people.find((person) => person.id === seattle[1].id)).toMatchObject({ dietaryTags: [], dietaryNote: null });
    expect(after.people.find((person) => person.id === outsider.id)).toMatchObject({ dietaryTags: outsider.dietaryTags, dietaryNote: outsider.dietaryNote });
  });

  it("refuses words that go on for ever, and a token from another plan", async () => {
    const seattle = mine.people.filter((person) => person.partyId === partyOf(mine, "The Seattle Hartleys").id);
    expect(await saveGuestDiet(null, form({ ...link(mine, "The Seattle Hartleys"), [`diet:${seattle[0].id}`]: "x".repeat(600) }))).toMatchObject({ ok: false, fieldErrors: { [`diet:${seattle[0].id}`]: [expect.any(String)] } });
    expect(await saveGuestDiet(null, form({ slug: mine.site!.slug, token: partyOf(theirs, "The Seattle Hartleys").guestToken, [`diet:${seattle[0].id}`]: "nuts" }))).toMatchObject({ ok: false });
  });
});

describe("takeBringItem", () => {
  const open = (data: PlanData) => data.tasks.find((task) => task.kind === "bring" && !task.claimedByPersonId)!;
  const taken = (data: PlanData) => data.tasks.find((task) => task.kind === "bring" && task.claimedByPersonId)!;
  const taskNow = async (id: string) => (await t.db.select().from(schema.tasks).where(eq(schema.tasks.id, id)))[0];

  it("takes a thing nobody has, in the name of a grown-up of the household, and puts it back", async () => {
    const task = open(mine);
    const who = link(mine, "Dana and Chris");
    expect(await takeBringItem(null, form({ ...who, taskId: task.id, take: "1" }))).toMatchObject({ ok: true, taken: true });
    const claimed = await taskNow(task.id);
    const household = mine.people.filter((person) => person.partyId === partyOf(mine, "Dana and Chris").id).map((person) => person.id);
    expect(household).toContain(claimed.claimedByPersonId);
    expect(await takeBringItem(null, form({ ...who, taskId: task.id, take: "0" }))).toMatchObject({ ok: true, taken: false });
    expect((await taskNow(task.id)).claimedByPersonId).toBeNull();
  });

  it("does not take what someone else is bringing, or give it back for them", async () => {
    const task = taken(mine);
    const who = link(mine, "Dana and Chris");
    expect(await takeBringItem(null, form({ ...who, taskId: task.id, take: "1" }))).toMatchObject({ ok: false, error: expect.stringContaining("Someone else") });
    expect(await takeBringItem(null, form({ ...who, taskId: task.id, take: "0" }))).toMatchObject({ ok: false });
    expect((await taskNow(task.id)).claimedByPersonId).toBe(task.claimedByPersonId);
  });

  it("lets another household take what someone who has since said no was bringing (F4)", async () => {
    const task = taken(mine);
    const was = task.claimedByPersonId!;
    const who = link(mine, "Dana and Chris");
    await t.db.update(schema.people).set({ rsvpStatus: "no" }).where(eq(schema.people.id, was));
    try {
      // Nobody who is coming has it: it cannot be "given back" by a stranger, but it can be taken.
      expect(await takeBringItem(null, form({ ...who, taskId: task.id, take: "0" }))).toMatchObject({ ok: false, error: expect.stringContaining("Nobody had taken") });
      expect(await takeBringItem(null, form({ ...who, taskId: task.id, take: "1" }))).toMatchObject({ ok: true, taken: true });
      const household = mine.people.filter((person) => person.partyId === partyOf(mine, "Dana and Chris").id).map((person) => person.id);
      expect(household).toContain((await taskNow(task.id)).claimedByPersonId);
    } finally {
      await t.db.update(schema.people).set({ rsvpStatus: "yes" }).where(eq(schema.people.id, was));
      await t.db.update(schema.tasks).set({ claimedByPersonId: was, claimedByName: null }).where(eq(schema.tasks.id, task.id));
    }
  });

  it("refuses a thing from another plan’s list, a to-do, and a token from another plan", async () => {
    const who = link(mine, "Dana and Chris");
    const foreign = open(theirs);
    expect(await takeBringItem(null, form({ ...who, taskId: foreign.id, take: "1" }))).toMatchObject({ ok: false, error: expect.stringContaining("no longer on the list") });
    expect((await taskNow(foreign.id)).claimedByPersonId).toBeNull();
    const todo = mine.tasks.find((task) => task.kind === "todo")!;
    expect(await takeBringItem(null, form({ ...who, taskId: todo.id, take: "1" }))).toMatchObject({ ok: false });
    expect(await takeBringItem(null, form({ ...who, taskId: "", take: "1" }))).toMatchObject({ ok: false });
    const mineOpen = open(mine);
    expect(await takeBringItem(null, form({ slug: mine.site!.slug, token: partyOf(theirs, "Dana and Chris").guestToken, taskId: mineOpen.id, take: "1" }))).toMatchObject({ ok: false });
    expect((await taskNow(mineOpen.id)).claimedByPersonId).toBeNull();
  });
});

describe("limits", () => {
  const rows = async () => (await t.db.select({ key: schema.rateLimits.key }).from(schema.rateLimits)).length;

  it("stops a browser that keeps trying the name form, and says how long to wait", async () => {
    let last: Awaited<ReturnType<typeof findMyself>> | null = null;
    for (let attempt = 0; attempt < 14; attempt++) last = await findMyself(null, form({ slug: mine.site!.slug, name: "Nobody Here" }));
    expect(last).toMatchObject({ ok: false, error: expect.stringMatching(/^Too many tries\. Wait /) });
  });

  it("bounds the name form per page, whatever addresses the tries come from", async () => {
    let refused = 0;
    for (let attempt = 0; attempt < 130; attempt++) {
      requestHeaders.set("x-forwarded-for", `198.51.100.${attempt + 1}`);
      const result = await findMyself(null, form({ slug: theirs.site!.slug, name: `Guess Number${attempt}` }));
      if (!result.ok && /^Too many tries/.test(result.error)) refused++;
    }
    expect(refused).toBeGreaterThanOrEqual(1);
    // A household with its own link is not shut out by that (S9).
    expect(await replyAsGuest(null, form({ ...link(theirs, "Dana and Chris"), reply: "yes" }))).toMatchObject({ ok: true });
  });

  it("counts and stores nothing for addresses that are not a page (S9)", async () => {
    const before = await rows();
    for (let attempt = 0; attempt < 200; attempt++) {
      requestHeaders.set("x-forwarded-for", `192.0.2.${(attempt % 250) + 1}`);
      const slug = `made-up-page-${attempt}`;
      await findMyself(null, form({ slug, name: "Ruth Hartley" }));
      await replyByName(null, form({ slug, name: "Ruth Hartley", reply: "no" }));
      await replyAsGuest(null, form({ slug, token: newToken(), reply: "no" }));
      await saveGuestDiet(null, form({ slug, token: "junk" }));
      await enterPasscode(null, form({ slug, passcode: "letmein1" }));
    }
    expect(await rows()).toBe(before);
  });

  it("does not let junk aimed at a real page stop a household with a valid link (S9)", async () => {
    const before = await rows();
    for (let attempt = 0; attempt < 500; attempt++) {
      const result = await replyAsGuest(null, form({ slug: mine.site!.slug, token: attempt % 2 ? newToken() : "junk", reply: "no" }));
      expect(result.ok).toBe(false);
    }
    // Nothing was counted against the page, or stored at all …
    expect(await rows()).toBe(before);
    // … and the household's own link still works.
    expect(await replyAsGuest(null, form({ ...link(mine, "The Seattle Hartleys"), reply: "yes" }))).toMatchObject({ ok: true });
  });

  it("still stops one link that is pressed without end, and only that link", async () => {
    const dana = link(mine, "Dana and Chris");
    let last: Awaited<ReturnType<typeof replyAsGuest>> | null = null;
    for (let attempt = 0; attempt < 32; attempt++) last = await replyAsGuest(null, form({ ...dana, reply: "yes" }));
    expect(last).toMatchObject({ ok: false, error: expect.stringMatching(/^Too many tries\. Wait /) });
    expect(await replyAsGuest(null, form({ ...link(mine, "The Seattle Hartleys"), reply: "yes" }))).toMatchObject({ ok: true });
  });
});
