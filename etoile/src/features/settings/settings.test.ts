import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Stand-ins for the request: who is signed in, a cookie jar, and Next's request-only functions.
const session: { user: Record<string, unknown> | null } = { user: null };
vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  requireUser: async () => {
    if (!session.user) throw new Error("REDIRECT /sign-in");
    return session.user;
  },
}));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    // Like a browser: a cookie set with maxAge 0 is removed (that is how destroySession() removes it).
    set: (name: string, value: string, options?: { maxAge?: number }) => void (options?.maxAge === 0 ? jar.delete(name) : jar.set(name, value)),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => ({ get: () => null }),
}));
const refresh = vi.fn();
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), refresh: () => refresh() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

// The place search is never asked from tests: each test says what it would find.
const search: { places: PlaceRef[]; fail: boolean; asked: string[] } = { places: [], fail: false, asked: [] };
vi.mock("@/lib/places", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/places")>()),
  searchPlaces: async (query: string) => {
    search.asked.push(query);
    if (search.fail) throw new Error("the place service is down");
    return { ok: true as const, places: search.places, stale: false };
  },
}));
// Password checks can be made to say "busy", as they do when too many are waiting.
const hashing: { busy: boolean } = { busy: false };
vi.mock("@/lib/auth/password", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/auth/password")>();
  return {
    ...real,
    verifyPassword: async (password: string, hash: string) => {
      if (hashing.busy) throw new real.PasswordBusyError();
      return real.verifyPassword(password, hash);
    },
  };
});

import { and, eq } from "drizzle-orm";
import { schema } from "@/db";
import { createTestDb, type TestDb } from "@/db/testing";
import { seedExamplePlan } from "@/features/plans/seed";
import { hashPassword } from "@/lib/auth/password";
import { SESSION_COOKIE, hashSessionToken } from "@/lib/auth/session";
import type { PlaceRef } from "@/lib/domain";
import { newToken } from "@/lib/ids";
import { addressIsHeld } from "@/lib/guest";
import { chosenNewsSourceIds, newsSourceChoiceKey, offeredNewsSources } from "@/lib/intel/sources";
import { confirmHomeGuess, deleteAccount, exportMyData, setNewsSource, updateHome, updatePhone, updateSettings } from "./actions";
import { exportUserData, loadAccountContents, loadNewsChoices } from "./queries";
import { accountLosing, phoneProblem, userPhone } from "./words";

const chicago: PlaceRef = { kind: "home", name: "Chicago", tz: "America/Chicago" };
const minneapolis: PlaceRef = { kind: "city", name: "Minneapolis", region: "Minnesota", countryCode: "US", lat: 44.97997, lon: -93.26384, tz: "America/Chicago" };
const orlando: PlaceRef = { kind: "city", name: "Orlando", region: "Florida", countryCode: "US", lat: 28.53834, lon: -81.37924, tz: "America/New_York" };
const PASSWORD = "correct horse battery staple";

type TestUser = Omit<typeof schema.users.$inferSelect, "passwordHash">;
let t: TestDb;
let passwordHash: string;
let lydia: TestUser;
let mallory: TestUser;
let counter = 0;

async function addUser(name: string): Promise<TestUser> {
  counter += 1;
  const [row] = await t.db.insert(schema.users).values({ email: `user${counter}@example.com`, name, passwordHash, home: chicago }).returning();
  await t.db.insert(schema.clocks).values({ userId: row.id, place: chicago, isHome: true, label: "Home sweet home" });
  const { passwordHash: _hash, ...user } = row;
  void _hash;
  return user;
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const account = async (user: TestUser) => (await t.db.select().from(schema.users).where(eq(schema.users.id, user.id)))[0];
const clocksOf = (user: TestUser) => t.db.select().from(schema.clocks).where(eq(schema.clocks.userId, user.id));

beforeAll(async () => {
  t = await createTestDb();
  passwordHash = await hashPassword(PASSWORD);
});
afterAll(() => t.close());
beforeEach(async () => {
  lydia = await addUser("Lydia Hartley");
  mallory = await addUser("Mallory Quill");
  session.user = lydia;
  jar.clear();
  refresh.mockClear();
  search.places = [];
  search.fail = false;
  search.asked = [];
  hashing.busy = false;
});

describe("updateSettings", () => {
  it("changes only the settings that are sent", async () => {
    const before = await account(lydia);
    expect(before).toMatchObject({ timeStyle: "12h_with_24h", militaryStyle: "1441", show24hEverywhere: false, units: "imperial", theme: "system", currency: "USD", clockShowsWeather: true });

    expect(await updateSettings(null, form({ timeStyle: "24h" }))).toEqual({ ok: true });
    expect(refresh).toHaveBeenCalledTimes(1);
    const after = await account(lydia);
    expect(after.timeStyle).toBe("24h");
    const { timeStyle: _a, updatedAt: _b, ...restBefore } = before;
    const { timeStyle: _c, updatedAt: _d, ...restAfter } = after;
    void _a; void _b; void _c; void _d;
    expect(restAfter).toEqual(restBefore);
  });

  it("changes the name, time style, military style, units, theme and currency", async () => {
    expect(
      await updateSettings(null, form({ name: "  Lydia H. ", timeStyle: "12h", militaryStyle: "14:41", show24hEverywhere: "1", units: "metric", theme: "dark", currency: "eur", clockShowsWeather: "0" })),
    ).toEqual({ ok: true });
    expect(await account(lydia)).toMatchObject({
      name: "Lydia H.",
      timeStyle: "12h",
      militaryStyle: "14:41",
      show24hEverywhere: true,
      units: "metric",
      theme: "dark",
      currency: "EUR",
      clockShowsWeather: false,
    });
    expect(await updateSettings(null, form({ show24hEverywhere: "off", clockShowsWeather: "on", theme: "system" }))).toEqual({ ok: true });
    expect(await account(lydia)).toMatchObject({ show24hEverywhere: false, clockShowsWeather: true, theme: "system" });
  });

  it("takes a home airport it knows, by code, and clears it when sent empty", async () => {
    expect(await updateSettings(null, form({ homeAirport: "msp" }))).toEqual({ ok: true });
    expect((await account(lydia)).homeAirportIata).toBe("MSP");
    expect(await updateSettings(null, form({ homeAirport: "XQX" }))).toMatchObject({ ok: false, error: "We do not know that airport code. Pick the airport from the list." });
    expect(await updateSettings(null, form({ homeAirport: "Minneapolis" }))).toMatchObject({ ok: false });
    expect((await account(lydia)).homeAirportIata).toBe("MSP");
    expect(await updateSettings(null, form({ homeAirport: "" }))).toEqual({ ok: true });
    expect((await account(lydia)).homeAirportIata).toBeNull();
  });

  it("refuses values that are not on the list, and says which field", async () => {
    const before = await account(lydia);
    const cases: [Record<string, string>, string][] = [
      [{ name: "" }, "name"],
      [{ name: "x".repeat(81) }, "name"],
      [{ timeStyle: "13h" }, "timeStyle"],
      [{ militaryStyle: "2pm" }, "militaryStyle"],
      [{ units: "furlongs" }, "units"],
      [{ theme: "sepia" }, "theme"],
      [{ currency: "XXQ" }, "currency"],
      [{ currency: "dollars" }, "currency"],
    ];
    for (const [fields, field] of cases) {
      const result = await updateSettings(null, form({ ...fields, theme: fields.theme ?? "dark" }));
      expect(result.ok, JSON.stringify(fields)).toBe(false);
      if (!result.ok) {
        expect(result.fieldErrors?.[field], field).toBeTruthy();
        expect(result.values?.[field]).toBe(fields[field]);
      }
    }
    // One bad field stops the whole save: the theme sent alongside did not change either.
    expect(await account(lydia)).toEqual(before);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("does nothing, without complaint, when nothing is sent", async () => {
    expect(await updateSettings(null, new FormData())).toEqual({ ok: true });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("changes nobody else's settings, and needs someone signed in", async () => {
    await updateSettings(null, form({ name: "Changed", theme: "dark" }));
    expect(await account(mallory)).toMatchObject({ name: "Mallory Quill", theme: "system" });
    session.user = null;
    await expect(updateSettings(null, form({ name: "Nobody" }))).rejects.toThrow("REDIRECT /sign-in");
  });
});

describe("updateHome", () => {
  it("moves home, the home clock with it, and suggests the airport people there fly from", async () => {
    const result = await updateHome(null, form({ place: JSON.stringify(minneapolis) }));
    expect(result).toEqual({ ok: true, homeAirportIata: "MSP" });
    const after = await account(lydia);
    // Whatever kind of place was chosen, on the account it is home.
    expect(after.home).toEqual({ ...minneapolis, kind: "home" });
    expect(after.homeAirportIata).toBe("MSP");

    const clocks = await clocksOf(lydia);
    expect(clocks).toHaveLength(1);
    expect(clocks[0]).toMatchObject({ isHome: true, label: null });
    expect(clocks[0].place).toEqual({ ...minneapolis, kind: "home" });
    expect(refresh).toHaveBeenCalledTimes(1);

    // Mallory's home and clock are where they were.
    expect((await account(mallory)).home).toEqual(chicago);
    expect((await clocksOf(mallory))[0]).toMatchObject({ label: "Home sweet home" });
  });

  it("takes the airport the person chose over the suggestion, or none", async () => {
    expect(await updateHome(null, form({ place: JSON.stringify(orlando), homeAirport: "sfb" }))).toEqual({ ok: true, homeAirportIata: "SFB" });
    expect(await updateHome(null, form({ place: JSON.stringify(orlando), homeAirport: "" }))).toEqual({ ok: true, homeAirportIata: null });
    expect(await updateHome(null, form({ place: JSON.stringify(orlando) }))).toEqual({ ok: true, homeAirportIata: "MCO" });
    expect(await updateHome(null, form({ place: JSON.stringify(orlando), homeAirport: "XQX" }))).toMatchObject({ ok: false });
    // An airport as the home place is its own home airport; a place with no coordinates suggests none.
    const airport: PlaceRef = { kind: "airport", name: "Seattle-Tacoma International Airport", lat: 47.4438, lon: -122.3017, tz: "America/Los_Angeles", iata: "SEA" };
    expect(await updateHome(null, form({ place: JSON.stringify(airport) }))).toEqual({ ok: true, homeAirportIata: "SEA" });
    expect(await updateHome(null, form({ place: JSON.stringify(chicago) }))).toEqual({ ok: true, homeAirportIata: null });
  });

  it("refuses what is not a place, and leaves home alone", async () => {
    for (const place of ["", "Minneapolis", "{broken", JSON.stringify({ kind: "city", name: "Nowhere", tz: "CST" }), "null"]) {
      expect(await updateHome(null, form({ place })), place).toMatchObject({ ok: false, error: "Choose your home city from the list." });
    }
    expect((await account(lydia)).home).toEqual(chicago);
    expect((await clocksOf(lydia))[0].label).toBe("Home sweet home");
  });

  it("drops a plan's clock when home moves to the plan's place, and repairs a missing home clock", async () => {
    await seedExamplePlan(lydia);
    expect((await clocksOf(lydia)).map((clock) => clock.place.name).sort()).toEqual(["Chicago", "Orlando"]);
    await t.db.delete(schema.clocks).where(and(eq(schema.clocks.userId, lydia.id), eq(schema.clocks.isHome, true)));

    await updateHome(null, form({ place: JSON.stringify(orlando) }));
    // One clock: home, which is Orlando now. A second Orlando would say the same thing.
    const clocks = await clocksOf(lydia);
    expect(clocks).toHaveLength(1);
    expect(clocks[0]).toMatchObject({ isHome: true, source: "manual", planId: null });
    expect(clocks[0].place.name).toBe("Orlando");

    // Moving away again brings the plan's clock back.
    await updateHome(null, form({ place: JSON.stringify(minneapolis) }));
    expect((await clocksOf(lydia)).map((clock) => [clock.place.name, clock.source]).sort()).toEqual([["Minneapolis", "manual"], ["Orlando", "plan"]]);
  });
});

describe("home is asked, never assumed (decision 12; findings T1, P4, D9)", () => {
  const lisbon: PlaceRef = { kind: "city", name: "Lisbon", countryCode: "PT", lat: 38.7223, lon: -9.1393, tz: "Europe/Lisbon" };
  const chicagoIllinois: PlaceRef = { kind: "city", name: "Chicago", region: "Illinois", countryCode: "US", lat: 41.85003, lon: -87.65005, tz: "America/Chicago" };

  /** A trip made while her home was only the guess: it starts from a city's name and a zone, with no country. */
  async function tripFrom(origin: PlaceRef, title: string) {
    const [plan] = await t.db
      .insert(schema.plans)
      .values({ ownerId: lydia.id, template: "trip", title, origin, destination: lisbon, tz: lisbon.tz, startDate: "2027-03-10", endDate: "2027-03-17", expectedPeople: 2, kindsInUse: ["flight", "lodging"] })
      .returning();
    const [party] = await t.db.insert(schema.parties).values({ planId: plan.id, name: "Lydia Hartley", origin }).returning();
    await t.db.insert(schema.people).values({ planId: plan.id, partyId: party.id, name: "Lydia Hartley", role: "organizer", rsvpStatus: "yes" });
    return plan.id;
  }
  const planOf = async (id: string) => (await t.db.select().from(schema.plans).where(eq(schema.plans.id, id)))[0];
  const tasksOf = async (id: string) => (await t.db.select().from(schema.tasks).where(eq(schema.tasks.planId, id))).map((task) => task.ruleKey);

  it("when she sets her home, every plan that started from the guess takes it, and what follows is worked out again", async () => {
    const guessed = await tripFrom(chicago, "Lisbon in spring");
    const chosen = await tripFrom(orlando, "Lisbon from Orlando");
    const example = (await seedExamplePlan(lydia)).planId!;
    const exampleBefore = (await planOf(example)).origin;
    // Starting from nowhere in particular, the trip could not know it was abroad: no passport to-do.
    expect(await tasksOf(guessed)).not.toContain("template:passport");

    expect(await updateHome(null, form({ place: JSON.stringify(minneapolis) }))).toEqual({ ok: true, homeAirportIata: "MSP" });

    // The plan made from the guess starts from her home now, and so does her own household in it.
    const home = { ...minneapolis, kind: "home" };
    expect((await planOf(guessed)).origin).toEqual(home);
    expect((await t.db.select().from(schema.parties).where(eq(schema.parties.planId, guessed)))[0].origin).toEqual(home);
    // Minneapolis to Lisbon is a trip abroad: the passport to-do it never got is there.
    expect(await tasksOf(guessed)).toContain("template:passport");
    // A starting point she chose herself is hers: it is not replaced. Nor is anything of the example's.
    expect((await planOf(chosen)).origin).toEqual(orlando);
    expect((await planOf(example)).origin).toEqual(exampleBefore);
    // Nobody else's plans are touched.
    session.user = mallory;
    const theirs = (await t.db.insert(schema.plans).values({ ownerId: mallory.id, template: "trip", title: "Theirs", origin: chicago, destination: lisbon, tz: lisbon.tz }).returning())[0];
    session.user = lydia;
    await updateHome(null, form({ place: JSON.stringify(orlando) }));
    expect((await planOf(theirs.id)).origin).toEqual(chicago);
    // And a second move does not drag along a plan that now has a known start.
    expect((await planOf(guessed)).origin).toEqual(home);
  });

  it("'Yes' to the guess looks the city up and saves the one in her own zone, as if she had chosen it", async () => {
    const guessed = await tripFrom(chicago, "Lisbon in spring");
    // The search answers with a namesake elsewhere first, then a longer name, then the city itself.
    search.places = [
      { kind: "city", name: "Chicago", region: "Somewhere", countryCode: "ZA", lat: -19.9, lon: 30.0, tz: "Africa/Johannesburg" },
      { kind: "city", name: "Chicago Heights", region: "Illinois", countryCode: "US", lat: 41.506, lon: -87.6356, tz: "America/Chicago" },
      chicagoIllinois,
    ];
    expect(await confirmHomeGuess()).toEqual({ ok: true, chosen: true, name: "Chicago" });
    expect(search.asked).toEqual(["Chicago"]);
    const after = await account(lydia);
    expect(after.home).toEqual({ ...chicagoIllinois, kind: "home" });
    expect(after.homeAirportIata).toBe("ORD");
    expect((await clocksOf(lydia))[0].place).toEqual({ ...chicagoIllinois, kind: "home" });
    // The plan made from the guess starts from there now.
    expect((await planOf(guessed)).origin).toEqual({ ...chicagoIllinois, kind: "home" });
    expect(refresh).toHaveBeenCalledTimes(1);

    // Asked again once it is known (a second tab): nothing to do, and nothing is looked up.
    session.user = await account(lydia);
    search.asked = [];
    expect(await confirmHomeGuess()).toEqual({ ok: true, chosen: true, name: "Chicago" });
    expect(search.asked).toEqual([]);
  });

  it("stores nothing when the guess cannot be found for certain: she is sent to choose it herself", async () => {
    // Nothing by that name in her zone.
    search.places = [{ kind: "city", name: "Chicago", countryCode: "ZA", lat: -19.9, lon: 30.0, tz: "Africa/Johannesburg" }];
    expect(await confirmHomeGuess()).toEqual({ ok: true, chosen: false, name: "Chicago" });
    // The search is down.
    search.fail = true;
    expect(await confirmHomeGuess()).toEqual({ ok: true, chosen: false, name: "Chicago" });
    expect((await account(lydia)).home).toEqual(chicago);
    expect((await clocksOf(lydia))[0].label).toBe("Home sweet home");
    expect(refresh).not.toHaveBeenCalled();
    // And it needs someone signed in.
    session.user = null;
    await expect(confirmHomeGuess()).rejects.toThrow("REDIRECT /sign-in");
  });
});

describe("updatePhone", () => {
  it("keeps her number with her home place, as she wrote it, and takes it away again", async () => {
    expect(userPhone(lydia)).toBeNull();
    expect(await updatePhone(null, form({ phone: "  (612)  555-0142 " }))).toEqual({ ok: true });
    expect(refresh).toHaveBeenCalledTimes(1);
    const after = await account(lydia);
    expect(after.home).toEqual({ ...chicago, phone: "(612) 555-0142" });
    expect(userPhone(after)).toBe("(612) 555-0142");

    // Changing it replaces it; sending nothing removes it and leaves home as it was.
    session.user = after;
    expect(await updatePhone(null, form({ phone: "+44 20 7946 0958" }))).toEqual({ ok: true });
    expect(userPhone(await account(lydia))).toBe("+44 20 7946 0958");
    session.user = await account(lydia);
    expect(await updatePhone(null, form({ phone: "" }))).toEqual({ ok: true });
    expect((await account(lydia)).home).toEqual(chicago);
  });

  it("goes with her when home moves", async () => {
    await updatePhone(null, form({ phone: "612 555 0142" }));
    session.user = await account(lydia);
    expect(await updateHome(null, form({ place: JSON.stringify(orlando) }))).toMatchObject({ ok: true });
    const after = await account(lydia);
    expect(after.home).toEqual({ ...orlando, kind: "home", phone: "612 555 0142" });
    // The home clock is the place alone: her number is kept in one spot.
    expect((await clocksOf(lydia)).find((clock) => clock.isHome)!.place).toEqual({ ...orlando, kind: "home" });
  });

  it("takes no number, and no note, from the place a browser sends as home", async () => {
    expect(await updateHome(null, form({ place: JSON.stringify({ ...orlando, phone: "not hers", notes: "nor this" }) }))).toMatchObject({ ok: true });
    expect((await account(lydia)).home).toEqual({ ...orlando, kind: "home" });
    expect((await clocksOf(lydia)).find((clock) => clock.isHome)!.place).toEqual({ ...orlando, kind: "home" });
  });

  it("refuses what is not a phone number, says what to do, and hands back what was typed", async () => {
    for (const phone of ["call me", "12345", "1".repeat(16), "612 555 0142 or 612 555 0143 or the office, whichever"]) {
      const result = await updatePhone(null, form({ phone }));
      expect(result).toMatchObject({ ok: false, values: { phone } });
      expect(!result.ok && result.fieldErrors?.phone?.[0]).toBe(!result.ok && result.error);
    }
    expect(refresh).not.toHaveBeenCalled();
    expect((await account(lydia)).home).toEqual(chicago);
    expect(phoneProblem("612 555 0142")).toBeNull();
    expect(phoneProblem("612.555.0142 x12")).toBeNull();
    expect(phoneProblem("+1 (612) 555-0142")).toBeNull();
  });

  it("changes nobody else's number, and needs someone signed in", async () => {
    await updatePhone(null, form({ phone: "612 555 0142" }));
    expect(userPhone(await account(mallory))).toBeNull();
    session.user = null;
    await expect(updatePhone(null, form({ phone: "612 555 0142" }))).rejects.toThrow("REDIRECT /sign-in");
  });
});

describe("setNewsSource", () => {
  const choices = async (user: TestUser) => Object.fromEntries((await loadNewsChoices(user.id)).map((choice) => [choice.source.id, choice.on]));
  const marks = (user: TestUser) => t.db.select().from(schema.briefingStates).where(eq(schema.briefingStates.userId, user.id));

  it("starts with every offered source on, which is the sources that are on by default", async () => {
    expect(offeredNewsSources().map((source) => source.id)).toEqual(["bbc-news", "skift", "cdc-travel-notices"]);
    expect(await choices(lydia)).toEqual({ "bbc-news": true, skift: true, "cdc-travel-notices": true });
    expect(chosenNewsSourceIds([])).toEqual(["bbc-news", "skift", "cdc-travel-notices"]);
    expect(chosenNewsSourceIds(undefined)).toEqual(["bbc-news", "skift", "cdc-travel-notices"]);
  });

  it("turns a source off and on again, for her alone, where Heads up reads it", async () => {
    expect(await setNewsSource(null, form({ source: "skift", on: "0" }))).toEqual({ ok: true });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(await choices(lydia)).toEqual({ "bbc-news": true, skift: false, "cdc-travel-notices": true });
    expect(await choices(mallory)).toEqual({ "bbc-news": true, skift: true, "cdc-travel-notices": true });
    // What the Heads up loaders hand to getNews(): her marks, read back.
    expect(chosenNewsSourceIds(await marks(lydia))).toEqual(["bbc-news", "cdc-travel-notices"]);
    expect(chosenNewsSourceIds(await marks(mallory))).toEqual(["bbc-news", "skift", "cdc-travel-notices"]);

    // Twice off is still one row; on removes it.
    expect(await setNewsSource(null, form({ source: "skift", on: "0" }))).toEqual({ ok: true });
    expect(await marks(lydia)).toHaveLength(1);
    expect(await setNewsSource(null, form({ source: "skift", on: "1" }))).toEqual({ ok: true });
    expect(await marks(lydia)).toEqual([]);
    expect(await choices(lydia)).toEqual({ "bbc-news": true, skift: true, "cdc-travel-notices": true });
  });

  it("can turn every source off, and is not forgotten when old Heads up marks are", async () => {
    for (const source of offeredNewsSources()) await setNewsSource(null, form({ source: source.id, on: "0" }));
    expect(chosenNewsSourceIds(await marks(lydia))).toEqual([]);
    // Heads up forgets marks nobody has touched in half a year; a setting is dated out of its reach.
    const { writeHeadsUpState } = await import("@/features/heads-up/state");
    const planId = (await seedExamplePlan(lydia)).planId!;
    await writeHeadsUpState(lydia.id, { itemKey: `${planId}:something`, planId, state: "done", bucket: "0:x" }, new Date("2030-01-01T00:00:00Z"));
    expect(chosenNewsSourceIds(await marks(lydia))).toEqual([]);
  });

  it("refuses a source that is not offered: an unknown one, and one that is off for everyone", async () => {
    for (const source of ["", "nope", "npr-top", "https://example.com/feed"]) {
      expect(await setNewsSource(null, form({ source, on: "1" }))).toMatchObject({ ok: false, error: "That is not one of the news sources." });
    }
    // A stored row for a source that is not offered changes nothing either.
    await t.db.insert(schema.briefingStates).values({ userId: lydia.id, itemKey: newsSourceChoiceKey("npr-top"), state: "done", bucket: "0:x" });
    expect(chosenNewsSourceIds(await marks(lydia))).toEqual(["bbc-news", "skift", "cdc-travel-notices"]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("needs someone signed in", async () => {
    session.user = null;
    await expect(setNewsSource(null, form({ source: "skift", on: "0" }))).rejects.toThrow("REDIRECT /sign-in");
  });
});

describe("what the account holds", () => {
  it("counts her plans, the pages made to share and her clocks, and nobody else's", async () => {
    expect(await loadAccountContents(lydia.id)).toEqual({ plans: 0, pages: 0, clocks: 1 });
    await seedExamplePlan(lydia);
    await seedExamplePlan(mallory);
    const mine = await loadAccountContents(lydia.id);
    expect(mine).toEqual({ plans: 1, pages: 1, clocks: 2 });
    expect(accountLosing(mine)).toBe("your 1 plan with everyone and everything in it, the 1 page you made to share, which stops working for the people you sent it to, your 2 clocks and everything kept in your sky");
    expect(accountLosing({ plans: 0, pages: 0, clocks: 1 })).toBe("your 1 clock and everything kept in your sky");
    expect(accountLosing({ plans: 3, pages: 2, clocks: 5 })).toBe("your 3 plans with everyone and everything in them, the 2 pages you made to share, which stop working for the people you sent them to, your 5 clocks and everything kept in your sky");
  });
});

describe("exportMyData", () => {
  it("hands over everything the account holds, as JSON, under a dated file name", async () => {
    await seedExamplePlan(lydia);
    await t.db.insert(schema.briefingStates).values({ userId: lydia.id, itemKey: "deadline:car:past-recommended", state: "dismissed", bucket: "past-recommended" });

    const result = await exportMyData();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.filename).toMatch(/^etoile-export-\d{4}-\d{2}-\d{2}\.json$/);
    const data = JSON.parse(result.json);

    expect(data).toMatchObject({ format: "etoile-export", version: 1 });
    expect(Date.parse(data.exportedAt)).not.toBeNaN();
    expect(data.account).toMatchObject({ id: lydia.id, email: lydia.email, name: "Lydia Hartley", home: chicago, timeStyle: "12h_with_24h", currency: "USD" });
    expect(data.clocks.map((clock: { place: PlaceRef }) => clock.place.name).sort()).toEqual(["Chicago", "Orlando"]);
    expect(data.headsUp).toHaveLength(1);
    expect(data.plans).toHaveLength(1);

    const [plan] = data.plans;
    expect(plan.plan).toMatchObject({ title: "Hartley Family Christmas", isExample: true, ownerId: lydia.id });
    expect([plan.households.length, plan.people.length, plan.arrivals.length, plan.bookings.length, plan.schedule.length, plan.tasks.length, plan.expenses.length]).toEqual([3, 9, 6, 10, 5, 11, 5]);
    expect(plan.sharePage).toMatchObject({ slug: expect.stringMatching(/^hartley-christmas/), status: "published" });
    // Her own private details are hers to take: codes, prices, notes.
    const house = plan.bookings.find((booking: { kind: string }) => booking.kind === "lodging");
    expect(house).toMatchObject({ confirmationCode: "HA-4417K29", priceAmount: 384_000 });
    expect(house.details.accessNotes).toContain("4417");
    expect(plan.people.find((person: { name: string }) => person.name === "Ruth Hartley")).toMatchObject({ email: "ruth.hartley@example.com", rsvpStatus: "yes" });
  });

  it("leaves out everything that works as a key", async () => {
    const planId = (await seedExamplePlan(lydia)).planId!;
    const token = newToken();
    await t.db.insert(schema.sessions).values({ userId: lydia.id, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 60_000) });
    const sitePasscodeHash = await hashPassword("lake-house");
    await t.db.update(schema.sites).set({ passcodeHash: sitePasscodeHash }).where(eq(schema.sites.planId, planId));
    const [party] = await t.db.select().from(schema.parties).where(eq(schema.parties.planId, planId)).limit(1);
    const [organizer] = await t.db.select().from(schema.people).where(and(eq(schema.people.planId, planId), eq(schema.people.role, "organizer")));
    const [person] = await t.db.update(schema.people).set({ guestToken: newToken() }).where(eq(schema.people.id, organizer.id)).returning();

    const result = await exportMyData();
    if (!result.ok) throw new Error(result.error);
    for (const secret of [passwordHash, sitePasscodeHash, hashSessionToken(token), party.guestToken, person.guestToken!, "passwordHash", "passcodeHash", "guestToken", "tokenHash"]) {
      expect(result.json.includes(secret), secret.slice(0, 12)).toBe(false);
    }
  });

  it("holds nothing of anybody else's", async () => {
    await seedExamplePlan(lydia);
    session.user = mallory;
    const result = await exportMyData();
    if (!result.ok) throw new Error(result.error);
    const data = JSON.parse(result.json);
    expect(data.account.id).toBe(mallory.id);
    expect(data.plans).toEqual([]);
    expect(data.clocks).toHaveLength(1);
    expect(result.json).not.toContain(lydia.id);
    expect(result.json).not.toContain("Hartley");
    expect(await exportUserData("nobody000000")).toBeNull();
  });

  it("needs someone signed in", async () => {
    session.user = null;
    await expect(exportMyData()).rejects.toThrow("REDIRECT /sign-in");
  });
});

describe("deleteAccount", () => {
  it("deletes nothing without the right password", async () => {
    await seedExamplePlan(lydia);
    expect(await deleteAccount(null, form({ confirm: "delete" }))).toMatchObject({ ok: false, error: "Enter your password to delete your account." });
    const wrong = await deleteAccount(null, form({ confirm: "delete", password: "not the password" }));
    expect(wrong).toMatchObject({ ok: false, error: "That password is not right." });
    // The password is never sent back; the word is, so the form can keep it.
    expect(wrong?.values).toEqual({ confirm: "delete" });
    expect(await deleteAccount(null, form({ confirm: "delete", password: "x".repeat(300) }))).toMatchObject({ ok: false });
    expect(await account(lydia)).toBeDefined();
    expect(await t.db.select().from(schema.plans).where(eq(schema.plans.ownerId, lydia.id))).toHaveLength(1);
  });

  it("deletes nothing until the word is typed, even with the right password", async () => {
    for (const confirm of ["", "yes", "delete it", "remove"]) {
      const result = await deleteAccount(null, form({ confirm, password: PASSWORD }));
      expect(result).toMatchObject({ ok: false, error: "Type the word delete to go on.", fieldErrors: { confirm: ["Type the word delete to go on"] }, values: { confirm } });
    }
    expect(await account(lydia)).toBeDefined();
    // Capitals and spaces around it are a phone's doing, not a different word.
    await expect(deleteAccount(null, form({ confirm: " Delete ", password: PASSWORD }))).rejects.toThrow("REDIRECT /");
    expect(await account(lydia)).toBeUndefined();
  });

  it("deletes the account and everything in it, ends the session, and touches nobody else", async () => {
    const mine = (await seedExamplePlan(lydia)).planId!;
    const theirs = (await seedExamplePlan(mallory)).planId!;
    const token = newToken();
    await t.db.insert(schema.sessions).values({ userId: lydia.id, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + 60_000) });
    await t.db.insert(schema.briefingStates).values({ userId: lydia.id, itemKey: "k", state: "done", bucket: "b" });
    jar.set(SESSION_COOKIE, token);

    await expect(deleteAccount(null, form({ confirm: "delete", password: PASSWORD }))).rejects.toThrow("REDIRECT /");

    expect(await account(lydia)).toBeUndefined();
    expect(jar.has(SESSION_COOKIE)).toBe(false);
    for (const table of [schema.sessions, schema.clocks, schema.briefingStates] as const) {
      expect(await t.db.select().from(table).where(eq(table.userId, lydia.id))).toEqual([]);
    }
    expect(await t.db.select().from(schema.plans).where(eq(schema.plans.ownerId, lydia.id))).toEqual([]);
    for (const table of [schema.parties, schema.people, schema.arrivals, schema.bookings, schema.itineraryItems, schema.tasks, schema.expenses, schema.sites] as const) {
      expect(await t.db.select().from(table).where(eq(table.planId, mine))).toEqual([]);
    }
    // Her share page's address answers nothing any more; Mallory's whole account is intact.
    expect(await account(mallory)).toBeDefined();
    expect(await t.db.select().from(schema.people).where(eq(schema.people.planId, theirs))).toHaveLength(9);
    expect(await t.db.select().from(schema.sites).where(eq(schema.sites.planId, theirs))).toHaveLength(1);
    expect(await clocksOf(mallory)).toHaveLength(2);
  });

  it("says to try again in a moment when the server is busy checking passwords, and deletes nothing (finding S16)", async () => {
    await seedExamplePlan(lydia);
    hashing.busy = true;
    const result = await deleteAccount(null, form({ confirm: "delete", password: PASSWORD }));
    expect(result).toEqual({ ok: false, error: "We are busy right now. Wait a moment and try again.", values: { confirm: "delete" } });
    expect(await account(lydia)).toBeDefined();
    expect(await t.db.select().from(schema.plans).where(eq(schema.plans.ownerId, lydia.id))).toHaveLength(1);
    // A moment later it goes through.
    hashing.busy = false;
    await expect(deleteAccount(null, form({ confirm: "delete", password: PASSWORD }))).rejects.toThrow("REDIRECT /");
  });

  it("holds the addresses of her pages, so nobody else can take them the moment she leaves (finding S17)", async () => {
    const mine = (await seedExamplePlan(lydia)).planId!;
    const [page] = await t.db.select({ slug: schema.sites.slug }).from(schema.sites).where(eq(schema.sites.planId, mine));
    expect(await addressIsHeld(page.slug, mallory.id)).toBe(false);
    await expect(deleteAccount(null, form({ confirm: "delete", password: PASSWORD }))).rejects.toThrow("REDIRECT /");
    expect(await t.db.select().from(schema.sites).where(eq(schema.sites.slug, page.slug))).toEqual([]);
    expect(await addressIsHeld(page.slug, mallory.id)).toBe(true);
  });

  it("stops counting password tries after five in a quarter of an hour", async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      expect(await deleteAccount(null, form({ confirm: "delete", password: `wrong ${attempt}` }))).toMatchObject({ error: "That password is not right." });
    }
    const blocked = await deleteAccount(null, form({ confirm: "delete", password: PASSWORD }));
    expect(blocked?.error).toMatch(/^Too many tries\. Wait .+ and try again\.$/);
    expect(await account(lydia)).toBeDefined();
    // Somebody else's tries are their own.
    session.user = mallory;
    await expect(deleteAccount(null, form({ confirm: "delete", password: PASSWORD }))).rejects.toThrow("REDIRECT /");
  });

  it("needs someone signed in", async () => {
    session.user = null;
    await expect(deleteAccount(null, form({ confirm: "delete", password: PASSWORD }))).rejects.toThrow("REDIRECT /sign-in");
  });
});
