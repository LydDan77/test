import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Stand-ins for the request: a cookie jar and request headers.
const jar = new Map<string, { value: string; options?: Record<string, unknown> }>();
const requestHeaders = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)!.value } : undefined),
    set: (name: string, value: string, options?: Record<string, unknown>) => void jar.set(name, { value, options }),
  }),
  headers: async () => ({ get: (name: string) => requestHeaders.get(name.toLowerCase()) ?? null }),
}));

import { eq } from "drizzle-orm";
import { schema } from "@/db";
import type { PlanData } from "@/lib/plan-data";
import { createTestDb, type TestDb } from "@/db/testing";
import { verifyPassword } from "@/lib/auth/password";
import { emptyBookingDetails, parseBookingDetails, type PlaceRef } from "@/lib/domain";
import { newToken } from "@/lib/ids";
import { addressIsHeld, checkSitePasscode, findGuestByToken, holdAddress, hostOf, isSiteUnlocked, pageAddress, requestOrigin, safePlaceName, setSitePasscode, sitePageAddress, toAnyonesPlace, toPublicBookingDetails, toPublicPlanData, visitorFor } from "./index";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());
beforeEach(() => {
  jar.clear();
  requestHeaders.clear();
  vi.stubEnv("TRUSTED_PROXY_COUNT", "1");
  requestHeaders.set("x-forwarded-for", "203.0.113.7");
});
afterEach(() => vi.unstubAllEnvs());

const home: PlaceRef = { kind: "home", name: "Seattle", tz: "America/Los_Angeles" };
let counter = 0;

type Made = { planId: string; siteId: string; slug: string; partyId: string; partyToken: string; personId: string; personToken: string };

async function makePage(options: { status?: "draft" | "published" | "unpublished"; access?: "link" | "passcode" } = {}): Promise<Made> {
  counter += 1;
  const [user] = await t.db.insert(schema.users).values({ email: `host-${counter}@example.com`, name: "Host", passwordHash: "x", home }).returning();
  const [plan] = await t.db.insert(schema.plans).values({ ownerId: user.id, template: "family_event", title: `Reunion ${counter}`, origin: home, tz: "America/New_York" }).returning();
  const [party] = await t.db.insert(schema.parties).values({ planId: plan.id, name: "The Hartleys" }).returning();
  const personToken = newToken();
  const [person] = await t.db.insert(schema.people).values({ planId: plan.id, partyId: party.id, name: "Theo", guestToken: personToken }).returning();
  const slug = `reunion-page-${counter}`;
  const [site] = await t.db
    .insert(schema.sites)
    .values({ planId: plan.id, slug, status: options.status ?? "published", access: options.access ?? "link", theme: "invitation", accent: "evergreen", title: `Reunion ${counter}` })
    .returning();
  return { planId: plan.id, siteId: site.id, slug, partyId: party.id, partyToken: party.guestToken, personId: person.id, personToken };
}

describe("findGuestByToken", () => {
  it("finds the household for its link and the person for their own link", async () => {
    const page = await makePage();
    const household = await findGuestByToken(page.slug, page.partyToken);
    expect(household).toMatchObject({ party: { id: page.partyId }, person: null, plan: { id: page.planId }, site: { slug: page.slug } });
    const own = await findGuestByToken(page.slug, page.personToken);
    expect(own).toMatchObject({ party: { id: page.partyId }, person: { id: page.personId, name: "Theo" } });
    // The page it returns never carries the passcode hash.
    expect(household!.site).not.toHaveProperty("passcodeHash");
  });

  it("gives null for a token of another plan: a link only opens its own page", async () => {
    const mine = await makePage();
    const theirs = await makePage();
    expect(await findGuestByToken(mine.slug, theirs.partyToken)).toBeNull();
    expect(await findGuestByToken(mine.slug, theirs.personToken)).toBeNull();
    expect(await findGuestByToken(theirs.slug, theirs.partyToken)).not.toBeNull();
  });

  it("gives null for junk, without asking the database about it", async () => {
    const page = await makePage();
    for (const token of ["", "short", "' or 1=1 --", page.partyToken.slice(0, -1), `${page.partyToken}x`, null, undefined, 42, ["x"]]) {
      expect(await findGuestByToken(page.slug, token), String(token)).toBeNull();
    }
    for (const slug of ["", "no-such-page", "Not A Slug", "plans", "../etc"]) expect(await findGuestByToken(slug, page.partyToken), slug).toBeNull();
  });

  it("gives null while the page is a draft or has been taken down", async () => {
    const draft = await makePage({ status: "draft" });
    const down = await makePage({ status: "unpublished" });
    expect(await findGuestByToken(draft.slug, draft.partyToken)).toBeNull();
    expect(await findGuestByToken(down.slug, down.partyToken)).toBeNull();
  });
});

describe("the page's passcode", () => {
  it("is stored as a light hash, never as typed, and turns the page to passcode access", async () => {
    const page = await makePage();
    expect(await setSitePasscode(page.planId, "  lake-house  ")).toEqual({ ok: true });
    const [site] = await t.db.select().from(schema.sites).where(eq(schema.sites.id, page.siteId));
    expect(site.access).toBe("passcode");
    // 16 MiB, not the 128 MiB of an account password: a guess at a public page must be cheap for the server.
    expect(site.passcodeHash).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(site.passcodeHash).not.toContain("lake-house");
    expect((await verifyPassword("lake-house", site.passcodeHash!)).ok).toBe(true);

    expect(await setSitePasscode(page.planId, "abc")).toEqual({ ok: false, reason: "too_short" });
    // Four characters fall to plain counting, and so do six digits (S3).
    expect(await setSitePasscode(page.planId, "1234")).toEqual({ ok: false, reason: "too_short" });
    expect(await setSitePasscode(page.planId, "lake5")).toEqual({ ok: false, reason: "too_short" });
    expect(await setSitePasscode(page.planId, "123456")).toEqual({ ok: false, reason: "digits_only" });
    expect(await setSitePasscode(page.planId, "0615194")).toEqual({ ok: false, reason: "digits_only" });
    // The refusals changed nothing.
    expect((await verifyPassword("lake-house", (await t.db.select().from(schema.sites).where(eq(schema.sites.id, page.siteId)))[0].passcodeHash!)).ok).toBe(true);
    expect(await setSitePasscode(page.planId, "06151946")).toEqual({ ok: true });
    expect(await setSitePasscode(page.planId, "lake12")).toEqual({ ok: true });
    expect(await setSitePasscode(page.planId, "x".repeat(65))).toEqual({ ok: false, reason: "too_long" });
    expect(await setSitePasscode("no-such-plan", "lake-house")).toEqual({ ok: false, reason: "no_page" });

    expect(await setSitePasscode(page.planId, null)).toEqual({ ok: true });
    const [cleared] = await t.db.select().from(schema.sites).where(eq(schema.sites.id, page.siteId));
    expect(cleared).toMatchObject({ access: "link", passcodeHash: null });
  });

  it("lets a visitor in with the right passcode and remembers the browser for 30 days", async () => {
    const page = await makePage();
    await setSitePasscode(page.planId, "lake-house");
    const site = async () => (await t.db.select().from(schema.sites).where(eq(schema.sites.id, page.siteId)))[0];

    expect(await visitorFor(page.slug)).toEqual({ state: "locked", title: expect.stringMatching(/^Reunion/) });
    expect(await checkSitePasscode(page.slug, "not it")).toEqual({ ok: false, reason: "wrong" });
    expect(jar.size).toBe(0);
    expect(await isSiteUnlocked(await site())).toBe(false);

    expect(await checkSitePasscode(page.slug, " lake-house ")).toEqual({ ok: true });
    expect(await isSiteUnlocked(await site())).toBe(true);
    expect(await visitorFor(page.slug)).toMatchObject({ state: "open", viewer: "guest", party: null, person: null });

    // The cookie: HttpOnly, a 30-day life, and nothing in it but a time and a proof.
    const [[name, cookie]] = [...jar.entries()];
    expect(name).toBe(`etoile_page_${page.siteId}`);
    expect(cookie.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", secure: false });
    const expires = cookie.options!.expires as Date;
    expect(Math.abs(expires.getTime() - (Date.now() + 30 * 24 * 60 * 60 * 1000))).toBeLessThan(5000);
    expect(cookie.value).toMatch(/^\d{10}\.[A-Za-z0-9_-]{43}$/);
    expect(cookie.value).not.toContain("lake-house");
    expect((await site()).passcodeHash).not.toContain(cookie.value.split(".")[1]);
  });

  it("stops remembering when the passcode changes, when the 30 days are over, and for a forged cookie", async () => {
    const page = await makePage();
    await setSitePasscode(page.planId, "lake-house");
    const site = async () => (await t.db.select().from(schema.sites).where(eq(schema.sites.id, page.siteId)))[0];
    await checkSitePasscode(page.slug, "lake-house");
    const name = `etoile_page_${page.siteId}`;
    const good = jar.get(name)!.value;
    expect(await isSiteUnlocked(await site())).toBe(true);

    // 31 days later.
    expect(await isSiteUnlocked(await site(), new Date(Date.now() + 31 * 24 * 60 * 60 * 1000))).toBe(false);
    // A later expiry written into the cookie by hand does not verify.
    const [seconds, proof] = good.split(".");
    jar.set(name, { value: `${Number(seconds) + 86_400}.${proof}` });
    expect(await isSiteUnlocked(await site())).toBe(false);
    for (const forged of ["unlocked", "1", `${seconds}.`, `${seconds}.${"a".repeat(43)}`, `9999999999.${proof}`, `${seconds}.${proof}.extra`, ""]) {
      jar.set(name, { value: forged });
      expect(await isSiteUnlocked(await site()), forged).toBe(false);
    }
    // Another page's cookie is no use here.
    const other = await makePage();
    await setSitePasscode(other.planId, "lake-house");
    await checkSitePasscode(other.slug, "lake-house");
    jar.set(name, jar.get(`etoile_page_${other.siteId}`)!);
    expect(await isSiteUnlocked(await site())).toBe(false);

    // The organizer changes the passcode: everyone who had the old one is asked again.
    jar.set(name, { value: good });
    expect(await isSiteUnlocked(await site())).toBe(true);
    await setSitePasscode(page.planId, "new-passcode");
    expect(await isSiteUnlocked(await site())).toBe(false);
    expect(await visitorFor(page.slug)).toMatchObject({ state: "locked" });
  });

  it("limits tries per page and address, before any hashing", async () => {
    const page = await makePage();
    await setSitePasscode(page.planId, "lake-house");
    const answers: string[] = [];
    for (let i = 0; i < 12; i++) {
      const result = await checkSitePasscode(page.slug, `guess-${i}`);
      answers.push(result.ok ? "ok" : result.reason);
    }
    expect(answers).toEqual([...Array(10).fill("wrong"), "too_many_tries", "too_many_tries"]);
    // Even the right passcode has to wait now …
    const blocked = await checkSitePasscode(page.slug, "lake-house");
    expect(blocked).toMatchObject({ ok: false, reason: "too_many_tries" });
    if (!blocked.ok && blocked.reason === "too_many_tries") expect(blocked.retryAfterMs).toBeGreaterThan(9 * 60_000);
    // … but only from that address.
    requestHeaders.set("x-forwarded-for", "198.51.100.9");
    expect(await checkSitePasscode(page.slug, "lake-house")).toEqual({ ok: true });
  });

  it("limits tries per page from everywhere together, so many addresses cannot guess a short word", async () => {
    const page = await makePage();
    await setSitePasscode(page.planId, "lake-house");
    let wrong = 0;
    let refused = 0;
    // 80 tries, each from an address never seen before.
    for (let i = 0; i < 80; i++) {
      requestHeaders.set("x-forwarded-for", `192.0.2.${i + 1}`);
      const result = await checkSitePasscode(page.slug, `guess-${i}`);
      if (!result.ok && result.reason === "wrong") wrong++;
      if (!result.ok && result.reason === "too_many_tries") refused++;
    }
    expect([wrong, refused]).toEqual([60, 20]);
    // The same holds when no address is known at all.
    const second = await makePage();
    await setSitePasscode(second.planId, "lake-house");
    vi.stubEnv("TRUSTED_PROXY_COUNT", "");
    const results: boolean[] = [];
    for (let i = 0; i < 62; i++) results.push((await checkSitePasscode(second.slug, `guess-${i}`)).ok === false);
    expect(await checkSitePasscode(second.slug, "lake-house")).toMatchObject({ ok: false, reason: "too_many_tries" });
    expect(results.every(Boolean)).toBe(true);
  });

  it("rests for the day after 150 tries at one page, for the right passcode too, and takes it again the next day (S3)", async () => {
    const page = await makePage();
    await setSitePasscode(page.planId, "lake-house");
    const start = new Date("2026-12-01T09:00:00Z");
    const answers: string[] = [];
    // 150 wrong tries, from as many addresses, 50 to each quarter of an hour: under every ten-minute limit.
    for (let i = 0; i < 150; i++) {
      requestHeaders.set("x-forwarded-for", `198.18.${Math.floor(i / 200)}.${(i % 200) + 1}`);
      const now = new Date(start.getTime() + Math.floor(i / 50) * 15 * 60_000);
      const result = await checkSitePasscode(page.slug, `guess-${i}`, { now });
      answers.push(result.ok ? "ok" : result.reason);
    }
    expect(new Set(answers)).toEqual(new Set(["wrong"]));
    requestHeaders.set("x-forwarded-for", "198.18.9.9");
    const laterThatDay = new Date(start.getTime() + 6 * 60 * 60_000);
    const locked = await checkSitePasscode(page.slug, "lake-house", { now: laterThatDay });
    expect(locked).toMatchObject({ ok: false, reason: "locked_today" });
    if (!locked.ok && locked.reason === "locked_today") expect(locked.retryAfterMs).toBeGreaterThan(17 * 60 * 60_000);
    expect(jar.size).toBe(0);
    // A household's own link never asks for the passcode, so it is not affected.
    expect(await visitorFor(page.slug, page.partyToken)).toMatchObject({ state: "open", viewer: "guest" });
    // The next day the right passcode opens the page.
    expect(await checkSitePasscode(page.slug, "lake-house", { now: new Date(start.getTime() + 25 * 60 * 60_000) })).toEqual({ ok: true });
  });

  it("still takes a short passcode that was set before the minimum was raised", async () => {
    const page = await makePage({ access: "passcode" });
    const { hashPasscode } = await import("@/lib/auth/password");
    await t.db.update(schema.sites).set({ passcodeHash: await hashPasscode("moon") }).where(eq(schema.sites.id, page.siteId));
    expect(await checkSitePasscode(page.slug, "moon")).toEqual({ ok: true });
  });

  it("counts and stores nothing for an address that is not a page with a passcode (S9)", async () => {
    const open = await makePage();
    const count = async () => (await t.db.select({ key: schema.rateLimits.key }).from(schema.rateLimits)).length;
    const before = await count();
    for (let i = 0; i < 100; i++) {
      requestHeaders.set("x-forwarded-for", `192.0.2.${i + 1}`);
      expect(await checkSitePasscode(`made-up-${i}`, "lake-house")).toEqual({ ok: false, reason: "wrong" });
    }
    expect(await checkSitePasscode(open.slug, "lake-house")).toEqual({ ok: false, reason: "wrong" });
    expect(await checkSitePasscode("Not A Slug!", "lake-house")).toEqual({ ok: false, reason: "wrong" });
    expect(await count()).toBe(before);
  });

  it("answers 'wrong' for a page that does not exist, is not published, or has no passcode", async () => {
    const open = await makePage();
    const draft = await makePage({ status: "draft" });
    await setSitePasscode(draft.planId, "lake-house");
    expect(await checkSitePasscode("no-such-page", "lake-house")).toEqual({ ok: false, reason: "wrong" });
    expect(await checkSitePasscode(open.slug, "lake-house")).toEqual({ ok: false, reason: "wrong" });
    expect(await checkSitePasscode(draft.slug, "lake-house")).toEqual({ ok: false, reason: "wrong" });
    expect(await checkSitePasscode("Not A Slug!", "lake-house")).toEqual({ ok: false, reason: "wrong" });
    expect(jar.size).toBe(0);
  });
});

describe("visitorFor", () => {
  it("opens an unlisted page to anyone with the address, as 'everyone', and to a personal link as a guest", async () => {
    const page = await makePage();
    expect(await visitorFor(page.slug)).toMatchObject({ state: "open", viewer: "everyone", party: null, person: null, site: { slug: page.slug } });
    expect(await visitorFor(page.slug, page.partyToken)).toMatchObject({ state: "open", viewer: "guest", party: { id: page.partyId }, person: null });
    expect(await visitorFor(page.slug, page.personToken)).toMatchObject({ state: "open", viewer: "guest", person: { id: page.personId } });
    const visitor = await visitorFor(page.slug);
    if (visitor.state === "open") expect(visitor.site).not.toHaveProperty("passcodeHash");
  });

  it("answers not found for a wrong token, a draft, and a page that does not exist", async () => {
    const page = await makePage();
    const draft = await makePage({ status: "draft" });
    expect(await visitorFor(page.slug, newToken())).toEqual({ state: "not_found" });
    expect(await visitorFor(page.slug, "junk")).toEqual({ state: "not_found" });
    expect(await visitorFor(draft.slug)).toEqual({ state: "not_found" });
    expect(await visitorFor(draft.slug, draft.partyToken)).toEqual({ state: "not_found" });
    expect(await visitorFor("no-such-page")).toEqual({ state: "not_found" });
  });

  it("keeps a passcode page shut until the passcode is entered; a personal link opens it anyway", async () => {
    const page = await makePage({ access: "passcode" });
    // Set to "passcode" with none stored yet: nobody can have entered it.
    expect(await visitorFor(page.slug)).toMatchObject({ state: "locked" });
    await setSitePasscode(page.planId, "lake-house");
    expect(await visitorFor(page.slug)).toMatchObject({ state: "locked" });
    // The locked answer carries the title and nothing else.
    expect(Object.keys(await visitorFor(page.slug)).sort()).toEqual(["state", "title"]);
    expect(await visitorFor(page.slug, page.partyToken)).toMatchObject({ state: "open", viewer: "guest" });
  });
});

describe("a page's take-down day", () => {
  it("closes the page to everyone from that day on, whatever its stored status says", async () => {
    const page = await makePage();
    const before = new Date("2027-01-25T17:00:00Z");
    const onTheDay = new Date("2027-01-26T17:00:00Z");
    await t.db.update(schema.sites).set({ unpublishOn: "2027-01-26" }).where(eq(schema.sites.id, page.siteId));

    expect((await visitorFor(page.slug, undefined, { now: before })).state).toBe("open");
    expect(await findGuestByToken(page.slug, page.partyToken, { now: before })).not.toBeNull();

    expect(await visitorFor(page.slug, undefined, { now: onTheDay })).toEqual({ state: "not_found" });
    expect(await visitorFor(page.slug, page.partyToken, { now: onTheDay })).toEqual({ state: "not_found" });
    expect(await findGuestByToken(page.slug, page.partyToken, { now: onTheDay })).toBeNull();
    expect(await findGuestByToken(page.slug, page.personToken, { now: onTheDay })).toBeNull();
    // "Today" is today at the plan's place (New York): 11 PM on Jan 25 there is already Jan 26 in UTC.
    expect((await visitorFor(page.slug, undefined, { now: new Date("2027-01-26T04:00:00Z") })).state).toBe("open");
    expect((await visitorFor(page.slug, undefined, { now: new Date("2027-01-26T05:00:00Z") })).state).toBe("not_found");

    // A page whose day is long gone is shut today too, with the clock left alone.
    await t.db.update(schema.sites).set({ unpublishOn: "2025-11-01" }).where(eq(schema.sites.id, page.siteId));
    expect(await visitorFor(page.slug)).toEqual({ state: "not_found" });
    expect(await findGuestByToken(page.slug, page.partyToken)).toBeNull();
    // "Keep it up" is no day at all.
    await t.db.update(schema.sites).set({ unpublishOn: null }).where(eq(schema.sites.id, page.siteId));
    expect((await visitorFor(page.slug)).state).toBe("open");
  });

  it("stops taking the passcode too", async () => {
    const page = await makePage();
    await setSitePasscode(page.planId, "lake-house");
    await t.db.update(schema.sites).set({ unpublishOn: "2025-11-01" }).where(eq(schema.sites.id, page.siteId));
    expect(await checkSitePasscode(page.slug, "lake-house")).toEqual({ ok: false, reason: "wrong" });
    expect(jar.size).toBe(0);
    expect(await visitorFor(page.slug)).toEqual({ state: "not_found" });
  });
});

describe("what a share page holds about its visitor", () => {
  it("is the short public lists, never the rows: no tokens, notes, contact details, budget or view count", async () => {
    const page = await makePage();
    const SECRET = "SECRET";
    await t.db.update(schema.plans).set({ budgetTotal: 650000, projectCode: `${SECRET}-project`, purpose: `${SECRET}-purpose` }).where(eq(schema.plans.id, page.planId));
    await t.db.update(schema.parties).set({ notes: `${SECRET}-party-notes` }).where(eq(schema.parties.id, page.partyId));
    await t.db
      .update(schema.people)
      .set({ email: `${SECRET}-theo@example.com`, phone: `${SECRET}-612-555-0167`, privateNotes: `${SECRET}-offered to do the airport run`, rsvpStatus: "yes", dietaryTags: ["vegetarian"], dietaryNote: "No mushrooms", messageToHost: "See you there", rsvpAnswers: { q1: "Yes please" } })
      .where(eq(schema.people.id, page.personId));
    await t.db
      .update(schema.sites)
      .set({ viewCount: 31, passcodeHash: `${SECRET}-hash`, sections: [
        { type: "cover", enabled: true, visibility: "everyone", content: {} },
        { type: "contact", enabled: true, visibility: "everyone", content: { people: [{ name: "Lydia", role: "Host", phone: `${SECRET}-host-phone` }] } },
        { type: "who", enabled: true, visibility: "guests", content: {} },
      ] })
      .where(eq(schema.sites.id, page.siteId));
    const [owner] = await t.db.select({ ownerId: schema.plans.ownerId }).from(schema.plans).where(eq(schema.plans.id, page.planId));

    const own = await visitorFor(page.slug, page.personToken);
    const household = await visitorFor(page.slug, page.partyToken);
    const anyone = await visitorFor(page.slug);
    for (const visitor of [own, household, anyone]) {
      if (visitor.state !== "open") throw new Error("expected an open page");
      const held = JSON.stringify(visitor);
      expect(held).not.toContain(page.partyToken);
      expect(held).not.toContain(page.personToken);
      expect(held).not.toContain(owner.ownerId);
      // The page's own sections are checked below: a host may put a phone number there on purpose.
      const rows = JSON.stringify({ ...visitor, site: { ...visitor.site, sections: [] } });
      for (const field of ["guestToken", "passcodeHash", "privateNotes", "email", "phone", "notes", "budgetTotal", "ownerId", "projectCode", "purpose", "origin", "viewCount", "expectedPeople", "kindsInUse"]) {
        expect(rows, field).not.toContain(`"${field}"`);
      }
      expect(held).not.toMatch(/SECRET-(party|project|purpose|hash|theo|612|offered)/);
      // What the page needs is there.
      expect(visitor.plan).toMatchObject({ id: page.planId, title: expect.stringMatching(/^Reunion/), tz: "America/New_York" });
      expect(visitor.site).toMatchObject({ slug: page.slug, status: "published", theme: "invitation" });
      // Server code can still load the plan: the owner's id is readable, and is not part of what gets sent on.
      expect(visitor.plan.ownerId).toBe(owner.ownerId);
      expect(Object.keys(visitor.plan)).not.toContain("ownerId");
    }
    if (own.state !== "open" || household.state !== "open" || anyone.state !== "open") return;
    // A guest's own link: the household, and what that person told the host themselves.
    expect(own.party).toEqual({ id: page.partyId, name: "The Hartleys", sortOrder: 0 });
    expect(own.person).toMatchObject({ id: page.personId, name: "Theo", rsvpStatus: "yes", dietaryTags: ["vegetarian"], dietaryNote: "No mushrooms", messageToHost: "See you there", rsvpAnswers: { q1: "Yes please" } });
    expect(household.person).toBeNull();
    // Sections follow who is looking: a guest sees the guests-only ones and the host's phone number; anyone else neither.
    expect(own.site.sections.map((section) => section.type)).toEqual(["cover", "contact", "who"]);
    expect(JSON.stringify(own.site.sections)).toContain("host-phone");
    expect(anyone.site.sections.map((section) => section.type)).toEqual(["cover", "contact"]);
    expect(JSON.stringify(anyone.site.sections)).not.toContain("host-phone");

    const guest = await findGuestByToken(page.slug, page.personToken);
    expect(JSON.stringify(guest)).not.toMatch(/SECRET-(party|project|purpose|hash|theo|612|offered)/);
    expect(guest).toMatchObject({ party: { id: page.partyId }, person: { id: page.personId }, plan: { id: page.planId }, site: { slug: page.slug } });
    expect(guest!.plan.ownerId).toBe(owner.ownerId);
  });
});

describe("toPublicPlanData", () => {
  const SECRET = "SECRET";
  const house: PlaceRef = {
    kind: "lodging", name: "Lake Butler house", addressLines: ["8800 Lake Butler Blvd"], locality: "Windermere", region: "FL", countryCode: "US",
    tz: "America/New_York", phone: `${SECRET}-place-phone`, notes: `${SECRET}-place-notes`,
  };
  const airport: PlaceRef = { kind: "airport", name: "Orlando International", iata: "MCO", tz: "America/New_York", notes: "Terminal C for international arrivals." };

  async function fullPlan(): Promise<{ data: PlanData; made: Made }> {
    const made = await makePage();
    const p = made.planId;
    await t.db.update(schema.plans).set({ budgetTotal: 650000, projectCode: `${SECRET}-project`, purpose: `${SECRET}-purpose`, destination: house, startDate: "2026-12-19", endDate: "2026-12-27" }).where(eq(schema.plans.id, p));
    await t.db.update(schema.parties).set({ notes: `${SECRET}-party-notes`, origin: { ...home, notes: `${SECRET}-origin` } }).where(eq(schema.parties.id, made.partyId));
    await t.db
      .update(schema.people)
      .set({
        email: `${SECRET}-theo@example.com`, phone: `${SECRET}-phone`, privateNotes: `${SECRET}-private`, dietaryNote: `${SECRET}-diet`, accessNote: `${SECRET}-access`,
        messageToHost: `${SECRET}-message`, rsvpAnswers: { q1: `${SECRET}-answer` }, rsvpStatus: "yes", room: "Bunk room",
      })
      .where(eq(schema.people.id, made.personId));
    await t.db.insert(schema.people).values({ planId: p, partyId: made.partyId, name: "Mark", rsvpStatus: "maybe", email: `${SECRET}-mark@example.com` });

    const lodging = parseBookingDetails("lodging", {
      lodgingType: "rental", propertyName: "Lake Butler house", place: house, checkInDate: "2026-12-19", checkOutDate: "2026-12-27",
      accessNotes: `${SECRET}-door-code 4471`, contactName: `${SECRET}-contact`, contactPhone: `${SECRET}-contact-phone`,
      rooms: [{ label: "Bunk room", personIds: [made.personId] }], packagePolicy: { accepts: true, contact: `${SECRET}-package-contact` },
      roomBlock: { code: "HARTLEY26", bookBy: "2026-12-01" },
    });
    const flight = parseBookingDetails("flight", {
      search: { originIata: "SEA", destinationIata: "MCO", adults: 2 },
      segments: [{
        airlineIata: "AS", flightNumber: "1054", originIata: "SEA", destinationIata: "MCO", departsAt: "2026-12-19T16:10:00Z", originTz: "America/Los_Angeles",
        arrivesAt: "2026-12-19T21:35:00Z", destinationTz: "America/New_York", seats: { [made.personId]: `${SECRET}-14C`.slice(0, 8) },
      }],
    });
    const meal = parseBookingDetails("meal", { mealType: "groceries", vendorName: "Publix", orderNumber: `${SECRET}-order`, total: { amount: 18450, currency: "USD" }, deliveryNote: `${SECRET}-gate`, list: [{ name: `${SECRET}-item` }], headcount: 11 });
    const shipment = parseBookingDetails("shipment", { recipientName: `${SECRET}-recipient`, labelLines: [`${SECRET}-label`] });
    if (!lodging.ok || !flight.ok || !meal.ok || !shipment.ok) throw new Error("fixtures must parse");
    const [flightBooking] = await t.db
      .insert(schema.bookings)
      .values([
        { planId: p, kind: "flight", status: "booked", title: "AS 1054 SEA to MCO", personIds: [made.personId], provider: `${SECRET}-provider`, confirmationCode: `${SECRET}-KQ7RTX`, priceAmount: 124800, priceCurrency: "USD", notes: `${SECRET}-booking-notes`, details: flight.details },
        { planId: p, kind: "lodging", status: "booked", title: "Lake Butler house", confirmationCode: `${SECRET}-HM123`, details: lodging.details },
        { planId: p, kind: "meal", status: "planned", title: "Groceries", details: meal.details },
        { planId: p, kind: "shipment", status: "looking", title: `${SECRET}-box of gifts`, details: shipment.details },
        { planId: p, kind: "car", status: "cancelled", title: `${SECRET}-cancelled car`, details: emptyBookingDetails("car") },
      ])
      .returning();
    await t.db.insert(schema.handoffs).values({ planId: p, bookingId: flightBooking.id, provider: "google_flights", url: `https://example.com/${SECRET}`, linkGrade: "observed" });
    await t.db.insert(schema.arrivals).values({ planId: p, partyId: made.partyId, personIds: [made.personId], direction: "arrival", mode: "flight", toPlace: airport, statusBy: `${SECRET}-status-by`, bags: 4 });
    await t.db.insert(schema.itineraryItems).values([
      { planId: p, type: "event", title: "Christmas Eve dinner", startTz: "America/New_York", localDate: "2026-12-24", place: house, visibility: "public" },
      { planId: p, type: "event", title: "Cousins' breakfast", startTz: "America/New_York", localDate: "2026-12-23", visibility: "guests" },
      { planId: p, type: "note", title: `${SECRET}-surprise party`, startTz: "America/New_York", localDate: "2026-12-22", visibility: "private" },
    ]);
    await t.db.insert(schema.tasks).values([
      { planId: p, kind: "bring", title: "Pies", quantity: 2, claimedByName: "Aunt Carol", notes: `${SECRET}-task-notes` },
      { planId: p, kind: "todo", title: `${SECRET}-hold the mail` },
    ]);
    await t.db.insert(schema.expenses).values({ planId: p, date: "2026-12-20", merchant: `${SECRET}-merchant`, category: "meals", amount: 18450, currency: "USD" });
    await t.db
      .update(schema.sites)
      .set({
        passcodeHash: `${SECRET}-passcode-hash`, viewCount: 12,
        sections: [
          { type: "cover", enabled: true, visibility: "everyone", content: {} },
          { type: "who", enabled: true, visibility: "guests", content: {} },
          { type: "arrivals", enabled: true, visibility: "everyone", content: {} }, // stored wrongly on purpose
          { type: "faq", enabled: false, visibility: "everyone", content: {} },
        ],
      })
      .where(eq(schema.sites.id, made.siteId));

    const one = async <T,>(rows: Promise<T[]>) => (await rows)[0];
    const data: PlanData = {
      plan: await one(t.db.select().from(schema.plans).where(eq(schema.plans.id, p))),
      parties: await t.db.select().from(schema.parties).where(eq(schema.parties.planId, p)),
      people: await t.db.select().from(schema.people).where(eq(schema.people.planId, p)),
      arrivals: await t.db.select().from(schema.arrivals).where(eq(schema.arrivals.planId, p)),
      bookings: await t.db.select().from(schema.bookings).where(eq(schema.bookings.planId, p)),
      handoffs: await t.db.select().from(schema.handoffs).where(eq(schema.handoffs.planId, p)),
      items: await t.db.select().from(schema.itineraryItems).where(eq(schema.itineraryItems.planId, p)),
      tasks: await t.db.select().from(schema.tasks).where(eq(schema.tasks.planId, p)),
      expenses: await t.db.select().from(schema.expenses).where(eq(schema.expenses.planId, p)),
      settlements: await t.db.select().from(schema.settlements).where(eq(schema.settlements.planId, p)),
      site: await one(t.db.select().from(schema.sites).where(eq(schema.sites.id, made.siteId))),
    };
    return { data, made };
  }

  it("lets none of the private fields through, for a guest or for anyone", async () => {
    const { data, made } = await fullPlan();
    // The fixture really is full of secrets, tokens included.
    const everything = JSON.stringify(data);
    expect(everything.match(/SECRET/g)!.length).toBeGreaterThan(30);
    expect(everything).toContain(made.partyToken);

    for (const viewer of ["guest", "everyone"] as const) {
      const text = JSON.stringify(toPublicPlanData(data, viewer));
      expect(text, viewer).not.toContain(SECRET);
      expect(text, viewer).not.toContain(made.partyToken);
      expect(text, viewer).not.toContain(made.personToken);
      for (const field of ["guestToken", "passcodeHash", "passwordHash", "confirmationCode", "priceAmount", "privateNotes", "accessNotes", "email", "phone", "budgetTotal", "ownerId", "expenses", "settlements", "handoffs", "orderNumber", "seats", "viewCount"]) {
        expect(text, `${viewer} ${field}`).not.toContain(`"${field}"`);
      }
    }
  });

  it("gives a guest the people, the arrivals and the guests' schedule; anyone else only counts and what is public", async () => {
    const { data, made } = await fullPlan();
    const guest = toPublicPlanData(data, "guest");
    const anyone = toPublicPlanData(data, "everyone");

    expect(guest.people.map((person) => person.name).sort()).toEqual(["Mark", "Theo"]);
    expect(guest.people.find((person) => person.id === made.personId)).toEqual({ id: made.personId, partyId: made.partyId, name: "Theo", role: "guest", ageGroup: "adult", team: null, jobTitle: null, room: "Bunk room", lodgingBookingId: null, rsvpStatus: "yes" });
    expect(guest.parties).toEqual([{ id: made.partyId, name: "The Hartleys", sortOrder: 0 }]);
    expect(guest.arrivals).toHaveLength(1);
    expect(guest.arrivals[0].toPlace).toMatchObject({ iata: "MCO", notes: "Terminal C for international arrivals." }); // an airport's notes are public
    expect(guest.items.map((item) => item.title).sort()).toEqual(["Christmas Eve dinner", "Cousins' breakfast"]);
    expect(guest.site.sections.map((section) => section.type)).toEqual(["cover", "who", "arrivals"]);

    expect(anyone.people).toEqual([]);
    expect(anyone.parties).toEqual([]);
    expect(anyone.arrivals).toEqual([]);
    expect(anyone.counts).toEqual({ people: 2, yes: 1, maybe: 1, no: 0 });
    expect(anyone.items.map((item) => item.title)).toEqual(["Christmas Eve dinner"]);
    // The arrivals section was stored as "everyone"; it is guests-only all the same. A switched-off section goes to nobody.
    expect(anyone.site.sections.map((section) => section.type)).toEqual(["cover"]);

    for (const view of [guest, anyone]) {
      expect(view.plan).toMatchObject({ title: expect.stringMatching(/^Reunion/), startDate: "2026-12-19", endDate: "2026-12-27", tz: "America/New_York" });
      expect(view.site).toMatchObject({ slug: made.slug, status: "published", theme: "invitation" });
    }
    // What to bring, and who said they would, is for guests. This page has no Bring section for everyone.
    expect(guest.tasks).toEqual([{ id: expect.any(String), kind: "bring", title: "Pies", quantity: 2, claimedByPersonId: null, claimedByName: "Aunt Carol", claimed: true, done: false, sortOrder: 0 }]);
    expect(anyone.tasks).toEqual([]);

    // A guest holds the bookings a page can show: the flight, the stay with its address, the food.
    expect(guest.plan.destination).toEqual({ kind: "lodging", name: "Lake Butler house", addressLines: ["8800 Lake Butler Blvd"], locality: "Windermere", region: "FL", countryCode: "US", tz: "America/New_York" });
    expect(guest.bookings.map((booking) => booking.kind).sort()).toEqual(["flight", "lodging", "meal"]); // no shipment, no cancelled car
    const flight = guest.bookings.find((booking) => booking.kind === "flight")!;
    expect(flight).toMatchObject({ title: "AS 1054 SEA to MCO", status: "booked" });
    expect(flight.details).toEqual({
      kind: "flight",
      segments: [{ airlineIata: "AS", flightNumber: "1054", originIata: "SEA", destinationIata: "MCO", departsAt: "2026-12-19T16:10:00Z", originTz: "America/Los_Angeles", arrivesAt: "2026-12-19T21:35:00Z", destinationTz: "America/New_York" }],
    });
    const stay = guest.bookings.find((booking) => booking.kind === "lodging")!;
    expect(stay.details).toMatchObject({ kind: "lodging", propertyName: "Lake Butler house", checkInDate: "2026-12-19", checkInTime: "16:00", roomBlock: { code: "HARTLEY26", bookBy: "2026-12-01" } });

    // Anyone with only the address holds no booking at all here (this page has no Stay section
    // for everyone), and the house is a name and a town, never a street.
    expect(anyone.bookings).toEqual([]);
    expect(anyone.plan.destination).toEqual({ kind: "lodging", name: "Lake Butler house", locality: "Windermere", region: "FL", countryCode: "US", tz: "America/New_York" });
    expect(anyone.items.map((item) => item.place)).toEqual([{ kind: "lodging", name: "Lake Butler house", locality: "Windermere", region: "FL", countryCode: "US", tz: "America/New_York" }]);
  });

  it("gives anyone with only the address nothing that sits behind a guests-only section: no street, no flights, no rides, no names", async () => {
    const { data, made } = await fullPlan();
    const withCoordinates = { ...house, postalCode: "34786", lat: 28.4955, lon: -81.5348 };
    const ride = parseBookingDetails("ride", { rideType: "personal_pickup", pickupAt: { at: "2026-12-19T22:15:00Z", tz: "America/New_York" }, fromPlace: airport, toPlace: withCoordinates, passengerIds: [made.personId] });
    const delivery = parseBookingDetails("meal", { mealType: "groceries", vendorName: "Publix", deliverToPlace: withCoordinates, windowStart: { at: "2026-12-19T23:00:00Z", tz: "America/New_York" } });
    const lodging = parseBookingDetails("lodging", { lodgingType: "rental", propertyName: "Lake Butler house", place: withCoordinates, checkInDate: "2026-12-19", checkOutDate: "2026-12-27", rooms: [{ label: "Bunk room", personIds: [made.personId] }] });
    const car = parseBookingDetails("car", { company: "Hertz", pickupPlace: airport, pickupAt: { at: "2026-12-19T22:00:00Z", tz: "America/New_York" }, driverPersonIds: [made.personId] });
    if (!ride.ok || !delivery.ok || !lodging.ok || !car.ok) throw new Error("fixtures must parse");
    const base = { planId: made.planId, provider: null, vendorName: null, confirmationCode: null, priceAmount: null, priceCurrency: null, paidByPersonId: null, expenseId: null, startsAt: null, startTz: null, endsAt: null, endTz: null, actBy: {}, cancelBy: null, guestProvided: false, notes: null, createdAt: new Date(), updatedAt: new Date() };
    const extra = [
      { ...base, id: "ride-1", kind: "ride" as const, status: "planned" as const, title: "Airport pickup for Theo and Mark", personIds: [made.personId], details: ride.details },
      { ...base, id: "meal-1", kind: "meal" as const, status: "planned" as const, title: "Groceries for the first days", personIds: [], details: delivery.details },
      { ...base, id: "stay-1", kind: "lodging" as const, status: "booked" as const, title: "The lake house (Theo's pick)", personIds: [made.personId], details: lodging.details },
      { ...base, id: "car-1", kind: "car" as const, status: "booked" as const, title: "Minivan", personIds: [made.personId], details: car.details },
    ];
    const guestsOnly = {
      ...data,
      plan: { ...data.plan, destination: withCoordinates },
      bookings: [...data.bookings.filter((booking) => booking.kind === "flight"), ...extra],
      site: { ...data.site!, sections: [
        { type: "cover" as const, enabled: true, visibility: "everyone" as const, content: {} },
        { type: "stay" as const, enabled: true, visibility: "guests" as const, content: {} },
        { type: "who" as const, enabled: true, visibility: "guests" as const, content: {} },
        { type: "arrivals" as const, enabled: true, visibility: "guests" as const, content: {} },
      ] },
    };
    const anyone = toPublicPlanData(guestsOnly, "everyone");
    const text = JSON.stringify(anyone);
    for (const hidden of ["8800 Lake Butler Blvd", "34786", "28.4955", "-81.5348", '"flightNumber"', "1054", "Airport pickup", "Theo", "Mark", "Minivan", "Bunk room", "2026-12-19T22:15", "Aunt Carol", "Pies"]) {
      expect(text, hidden).not.toContain(hidden);
    }
    expect(anyone.bookings).toEqual([]);
    expect(anyone.plan.destination).toEqual({ kind: "lodging", name: "Lake Butler house", locality: "Windermere", region: "FL", countryCode: "US", tz: "America/New_York" });

    // A guest still holds all of it.
    const guest = JSON.stringify(toPublicPlanData(guestsOnly, "guest"));
    for (const shown of ["8800 Lake Butler Blvd", '"flightNumber"', "Airport pickup for Theo and Mark", "Bunk room"]) expect(guest, shown).toContain(shown);

    // Once the organizer shows the Stay section to everyone (a hotel, say), anyone holds the stay:
    // its name, its town and its days. Still no street, postal code or coordinates (S10), and no
    // flight, ride, car, delivery, room list or name.
    const stayForAll = { ...guestsOnly, site: { ...guestsOnly.site, sections: guestsOnly.site.sections.map((section) => (section.type === "stay" ? { ...section, visibility: "everyone" as const } : section)) } };
    const open = toPublicPlanData(stayForAll, "everyone");
    expect(open.bookings.map((booking) => [booking.kind, booking.title, booking.personIds])).toEqual([["lodging", "Lake Butler house", []]]);
    expect(open.bookings[0].details).toMatchObject({ kind: "lodging", propertyName: "Lake Butler house", checkInDate: "2026-12-19", checkOutDate: "2026-12-27", rooms: [], place: { name: "Lake Butler house", locality: "Windermere" } });
    const stayPlace = (open.bookings[0].details as { place?: Record<string, unknown> }).place ?? {};
    for (const field of ["addressLines", "postalCode", "lat", "lon", "url", "phone", "notes"]) expect(stayPlace, field).not.toHaveProperty(field);
    const openText = JSON.stringify(open);
    for (const hidden of ["8800 Lake Butler Blvd", "34786", "28.4955", "-81.5348", '"flightNumber"', "Airport pickup", "Theo", "Mark", "Minivan", "Bunk room", "Publix", "Aunt Carol"]) expect(openText, hidden).not.toContain(hidden);

    // The same for what to bring: with the Bring section shown to everyone, anyone holds the list
    // and whether a thing is taken, and never who took it.
    const bringForAll = { ...guestsOnly, site: { ...guestsOnly.site, sections: [...guestsOnly.site.sections, { type: "bring" as const, enabled: true, visibility: "everyone" as const, content: {} }] } };
    const list = toPublicPlanData(bringForAll, "everyone");
    expect(list.tasks).toEqual([{ id: expect.any(String), kind: "bring", title: "Pies", quantity: 2, claimedByPersonId: null, claimedByName: null, claimed: true, done: false, sortOrder: 0 }]);
    expect(JSON.stringify(list)).not.toContain("Aunt Carol");
    expect(toPublicPlanData(bringForAll, "guest").tasks[0]).toMatchObject({ claimedByName: "Aunt Carol", claimed: true });

    // Taken by someone on the list who has since said they can't make it: open again for
    // everybody else (finding F4), while a guest's copy still says whose it was.
    const [someone] = bringForAll.people;
    const byPerson = { ...bringForAll, tasks: bringForAll.tasks.map((task) => ({ ...task, claimedByName: null, claimedByPersonId: someone.id })) };
    expect(toPublicPlanData(byPerson, "guest").tasks[0]).toMatchObject({ claimedByPersonId: someone.id, claimed: true });
    const declined = { ...byPerson, people: byPerson.people.map((person) => (person.id === someone.id ? { ...person, rsvpStatus: "no" as const } : person)) };
    expect(toPublicPlanData(declined, "guest").tasks[0]).toMatchObject({ claimedByPersonId: someone.id, claimed: false });
    expect(toPublicPlanData(declined, "everyone").tasks[0]).toMatchObject({ claimedByPersonId: null, claimed: false });
  });

  it("never hands anyone with only the address the street of a place that was typed by hand (S2)", async () => {
    const { data } = await fullPlan();
    const typed: PlaceRef = { kind: "venue", name: "Grandma's house, 12 Elm Street, Springfield", tz: "America/Chicago" };
    const withTyped = {
      ...data,
      plan: { ...data.plan, destination: typed, stops: [{ place: { kind: "address" as const, name: "418 Lakeshore Loop", locality: "Windermere", tz: "America/New_York" }, arriveOn: "2026-12-20", leaveOn: "2026-12-21" }] },
      items: data.items.map((item) => (item.visibility === "public" ? { ...item, place: { kind: "venue" as const, name: "Aunt Carol's, 9 Birch Rd, Apt 4", tz: "America/Chicago" } } : item)),
    };
    const anyone = toPublicPlanData(withTyped, "everyone");
    expect(anyone.plan.destination).toEqual({ kind: "venue", name: "Grandma's house, Springfield", tz: "America/Chicago" });
    expect(anyone.plan.stops[0].place).toMatchObject({ name: "Windermere" });
    expect(anyone.items.map((item) => item.place?.name)).toEqual(["Aunt Carol's"]);
    const text = JSON.stringify(anyone);
    for (const hidden of ["12 Elm", "Elm Street", "418", "Lakeshore", "Birch", "Apt 4"]) expect(text, hidden).not.toContain(hidden);
    // A guest reads the whole line, as she typed it.
    expect(toPublicPlanData(withTyped, "guest").plan.destination?.name).toBe("Grandma's house, 12 Elm Street, Springfield");
  });

  it("refuses a plan with no share page, and a shipment never has public details", async () => {
    const { data } = await fullPlan();
    expect(() => toPublicPlanData({ ...data, site: null }, "guest")).toThrow(/no share page/);
    expect(toPublicBookingDetails(emptyBookingDetails("shipment"))).toBeNull();
  });
});

describe("a place, as anyone may know it", () => {
  it("keeps what a place is called and drops its street, its number and its postal code", () => {
    expect(safePlaceName("Grandma Ruth's house, 12 Elm Street, Springfield")).toBe("Grandma Ruth's house, Springfield");
    expect(safePlaceName("412 N 21st Ave E, Duluth, MN 55812")).toBe("Duluth");
    expect(safePlaceName("Lakeside house")).toBe("Lakeside house");
    expect(safePlaceName("St. Mary's hall, Elm Street")).toBe("St. Mary's hall");
    expect(safePlaceName("The cabin; Lakeshore Dr.; Ely")).toBe("The cabin, Ely");
    expect(safePlaceName("12 Elm Street")).toBe("");
    expect(safePlaceName("Flat 3\n22 Acacia Avenue")).toBe("");
  });

  it("leaves a city, an airport and a venue chosen from the list as they are", () => {
    const city: PlaceRef = { kind: "city", name: "Orlando", lat: 28.5, lon: -81.4, tz: "America/New_York" };
    const venue: PlaceRef = { kind: "venue", name: "Pier 39", lat: 37.8, lon: -122.4, tz: "America/Los_Angeles" };
    expect(toAnyonesPlace(city)).toBe(city);
    expect(toAnyonesPlace(venue)).toBe(venue);
    // The same name typed by hand has no coordinates: it could as well be a house.
    expect(toAnyonesPlace({ kind: "venue", name: "Pier 39", tz: "America/Los_Angeles" })).toEqual({ kind: "venue", name: "", tz: "America/Los_Angeles" });
    expect(toAnyonesPlace({ kind: "home", name: "22 Acacia Avenue", locality: "Leeds", lat: 53.8, lon: -1.5, tz: "Europe/London" })).toEqual({ kind: "home", name: "Leeds", locality: "Leeds", tz: "Europe/London" });
  });
});

describe("a page's address (decision 14)", () => {
  it("is written from where the app is really served, never from a fixed name", async () => {
    expect(pageAddress("http://localhost:3000", "hartley-christmas")).toEqual({ url: "http://localhost:3000/hartley-christmas", shown: "localhost:3000/hartley-christmas" });
    expect(pageAddress("https://plans.example.org/", "/reunion")).toEqual({ url: "https://plans.example.org/reunion", shown: "plans.example.org/reunion" });
    expect(hostOf("https://etoile.app")).toBe("etoile.app");

    requestHeaders.set("host", "localhost:3000");
    expect(await requestOrigin()).toBe("http://localhost:3000");
    expect(await sitePageAddress("hartley-christmas")).toEqual({ url: "http://localhost:3000/hartley-christmas", shown: "localhost:3000/hartley-christmas" });
    requestHeaders.set("x-forwarded-host", "Plans.Example.org");
    requestHeaders.set("x-forwarded-proto", "https");
    expect((await sitePageAddress("reunion")).shown).toBe("plans.example.org/reunion");
    // A host header that is not a host never reaches a link.
    requestHeaders.set("x-forwarded-host", "evil.example/\"><script>");
    expect(await requestOrigin()).toBe("https://etoile.app");
  });
});

describe("an address a page has given up (S17)", () => {
  it("is out of every other account's reach for 90 days, and free for the one that had it", async () => {
    const now = new Date("2026-12-01T12:00:00Z");
    expect(await addressIsHeld("hartley-reunion-2026", "account-b", now)).toBe(false);
    await holdAddress("hartley-reunion-2026", "account-a", now);
    expect(await addressIsHeld("hartley-reunion-2026", "account-b", now)).toBe(true);
    expect(await addressIsHeld("hartley-reunion-2026", "account-a", now)).toBe(false);
    expect(await addressIsHeld("hartley-reunion-2026", "account-b", new Date("2027-02-27T12:00:00Z"))).toBe(true);
    expect(await addressIsHeld("hartley-reunion-2026", "account-b", new Date("2027-03-02T12:00:00Z"))).toBe(false);
    // Junk is neither held nor stored.
    await holdAddress("Not A Slug!", "account-a", now);
    expect(await addressIsHeld("Not A Slug!", "account-b", now)).toBe(false);
  });
});
