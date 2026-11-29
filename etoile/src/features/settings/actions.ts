"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb, schema } from "@/db";
import { syncPlanClocks } from "@/features/clock/sync";
import { plansTakeHome } from "@/features/plans/internal";
import { fail, formText, invalid, ok, type ActionFailure, type ActionResult } from "@/lib/action";
import { requireUser, type SessionUser } from "@/lib/auth";
import { isPasswordBusy, verifyPassword } from "@/lib/auth/password";
import { destroySession } from "@/lib/auth/session";
import { BRAND } from "@/lib/brand";
import { MILITARY_STYLES, THEMES, TIME_STYLES, UNIT_SYSTEMS, airportCodeSchema, hasCoordinates, placeRefSchema, type PlaceRef } from "@/lib/domain";
import { holdAddress } from "@/lib/guest";
import { newsSourceChoiceKey, offeredNewsSources } from "@/lib/intel/sources";
import { searchPlaces } from "@/lib/places";
import { airportByIata, mainAirportNear } from "@/lib/places/airports";
import { describeWait, rateLimit, rateLimitKey } from "@/lib/rate-limit";
import { localDateOf } from "@/lib/time";
import { exportUserData } from "./queries";
import { DELETE_WORD, phoneProblem } from "./words";

// Settings save as they are made: each control sends only its own field, and only the fields
// that are sent change. Every action reads the user from the session; none takes a user id.

export type SettingsResult = ActionResult;
export type HomeResult = ActionResult<{ homeAirportIata: string | null }>;
export type ConfirmHomeResult = ActionResult<{ /** True when her home is now a place from the list. False: she has to choose it herself. */ chosen: boolean; name: string }>;
export type ExportResult = ActionResult<{ filename: string; json: string }>;
export type DeleteAccountState = ActionFailure | null;

const CURRENCIES: ReadonlySet<string> = new Set(Intl.supportedValuesOf("currency"));
const TRUE_VALUES = ["1", "true", "on", "yes"];

const settingsSchema = z.object({
  name: z.string().min(1, "Enter your name").max(80, "Use a shorter name").optional(),
  timeStyle: z.enum(TIME_STYLES).optional(),
  militaryStyle: z.enum(MILITARY_STYLES).optional(),
  units: z.enum(UNIT_SYSTEMS).optional(),
  theme: z.enum(THEMES).optional(),
  currency: z
    .string()
    .transform((value) => value.toUpperCase())
    .refine((value) => CURRENCIES.has(value), { message: "Choose a currency from the list" })
    .optional(),
  homeAirport: z.union([z.literal(""), airportCodeSchema]).optional(),
});

/**
 * Changes account and display settings. Any of these fields, each optional:
 *   name
 *   timeStyle       "12h_with_24h" | "12h" | "24h"
 *   militaryStyle   "1441" | "14:41"
 *   show24hEverywhere, clockShowsWeather     "1" for on, "0" for off
 *   units           "imperial" | "metric"
 *   theme           "system" | "light" | "dark"   (the page also keeps it in localStorage)
 *   currency        an ISO code such as "USD"
 *   homeAirport     an airport code such as "MSP"; empty for none
 *
 * Her phone number and the news sources Heads up reads have actions of their own below
 * (updatePhone, setNewsSource): neither has a column in the users table.
 */
export async function updateSettings(_prev: SettingsResult | null, formData: FormData): Promise<SettingsResult> {
  const user = await requireUser();

  const values: Record<string, string> = {};
  for (const name of ["name", "timeStyle", "militaryStyle", "show24hEverywhere", "clockShowsWeather", "units", "theme", "currency", "homeAirport"]) {
    if (formData.has(name)) values[name] = formText(formData, name);
  }
  const parsed = settingsSchema.safeParse({
    ...values,
    ...(values.homeAirport !== undefined ? { homeAirport: values.homeAirport.toUpperCase() } : {}),
  });
  if (!parsed.success) return invalid(parsed.error, values);
  const { homeAirport, ...plain } = parsed.data;

  const changes: Partial<typeof schema.users.$inferInsert> = { ...plain };
  if (values.show24hEverywhere !== undefined) changes.show24hEverywhere = TRUE_VALUES.includes(values.show24hEverywhere.toLowerCase());
  if (values.clockShowsWeather !== undefined) changes.clockShowsWeather = TRUE_VALUES.includes(values.clockShowsWeather.toLowerCase());
  if (homeAirport !== undefined) {
    if (homeAirport !== "" && !airportByIata(homeAirport)) {
      return fail("We do not know that airport code. Pick the airport from the list.", { fieldErrors: { homeAirport: ["We do not know that airport code"] }, values });
    }
    changes.homeAirportIata = homeAirport || null;
  }
  if (Object.keys(changes).length === 0) return ok();

  const db = await getDb();
  await db.update(schema.users).set(changes).where(eq(schema.users.id, user.id));
  refresh();
  return ok();
}

/**
 * Stores `chosen` as her home, in one transaction with everything that follows from it:
 *  - the home clock moves with it (there is exactly one, and it is home);
 *  - every plan of hers whose starting point was never known takes it, and what follows from a
 *    starting point is worked out again: the passport to-do for a trip abroad, the starting
 *    airport, "Leave home by" (decision 12; plansTakeHome is the plans feature's own).
 * Then the clocks her plans put on Home are looked at again, since "today" is today at home.
 */
async function saveHome(user: Pick<SessionUser, "id" | "home">, chosen: PlaceRef, homeAirportIata: string | null): Promise<PlaceRef> {
  // A place from the list is a city: whatever else a browser sends with it is not part of home.
  const { phone: _phone, notes: _notes, ...place } = chosen;
  void _phone;
  void _notes;
  // The clock gets the place alone. Her phone number is kept with her home place (see
  // updatePhone), in that one spot, and moves house with her.
  const clockPlace: PlaceRef = { ...place, kind: "home" };
  const home: PlaceRef = { ...clockPlace, ...(user.home.phone ? { phone: user.home.phone } : {}) };

  const db = await getDb();
  await db.transaction(async (tx) => {
    await tx.update(schema.users).set({ home, homeAirportIata }).where(eq(schema.users.id, user.id));
    const moved = await tx
      .update(schema.clocks)
      // A label was written for the old home; it does not carry over.
      .set({ place: clockPlace, label: null })
      .where(and(eq(schema.clocks.userId, user.id), eq(schema.clocks.isHome, true)))
      .returning({ id: schema.clocks.id });
    // Every account has a home clock from sign-up; this only repairs one that lost it.
    if (moved.length === 0) await tx.insert(schema.clocks).values({ userId: user.id, place: clockPlace, isHome: true, sortOrder: 0 });
    // Plans made while her home was only a guess start from it now (it does nothing for a
    // home with no coordinates, and never touches a plan whose starting point she chose).
    await plansTakeHome(tx, user.id, home);
  });
  // "Today" for clock expiry is today at home, and a plan at the new home needs no second clock.
  await syncPlanClocks({ id: user.id, home });
  return home;
}

/**
 * Changes the home place. Fields: `place` (the JSON of the place chosen from /api/places),
 * and optionally `homeAirport` (a code; left out, the airport is suggested from the place).
 *
 * The home clock moves with it, and every plan of hers whose starting point was never known
 * takes it (see saveHome). Returns the home airport now stored, so the form can show the suggestion.
 */
export async function updateHome(_prev: HomeResult | null, formData: FormData): Promise<HomeResult> {
  const user = await requireUser();

  let chosen: PlaceRef | null = null;
  try {
    const parsed = placeRefSchema.safeParse(JSON.parse(formText(formData, "place") || "null"));
    if (parsed.success) chosen = parsed.data;
  } catch {
    chosen = null;
  }
  if (!chosen) return fail("Choose your home city from the list.", { fieldErrors: { place: ["Choose your home city from the list"] } });

  let homeAirportIata: string | null;
  if (formData.has("homeAirport")) {
    const code = formText(formData, "homeAirport").toUpperCase();
    if (code && !airportByIata(code)) {
      return fail("We do not know that airport code. Pick the airport from the list.", { fieldErrors: { homeAirport: ["We do not know that airport code"] } });
    }
    homeAirportIata = code || null;
  } else {
    homeAirportIata = mainAirportNear(chosen);
  }

  await saveHome(user, chosen, homeAirportIata);
  refresh();
  return ok({ homeAirportIata });
}

/**
 * "Yes" to "Is Chicago home?" (decision 12, finding D9). A new account's home is only a guess
 * from her phone's clock: a city's name and a zone. When she says the guess is right, that
 * city is looked up with the same search the home field uses, and the one in her own time
 * zone that carries exactly that name is saved as her home, as if she had chosen it from the
 * list: it has coordinates and a country, so her clock has weather and her trips know where
 * they start.
 *
 * When the search finds no such place (or cannot be asked), nothing is stored and `chosen`
 * is false: the screen then takes her to "Where's home?", with the guess typed in, to choose
 * it herself. Fields: none.
 */
export async function confirmHomeGuess(_prev?: ConfirmHomeResult | null, _formData?: FormData): Promise<ConfirmHomeResult> {
  void _prev;
  void _formData;
  const user = await requireUser();
  // Already chosen (a second tab, a double press): there is nothing to confirm.
  if (hasCoordinates(user.home)) return ok({ chosen: true, name: user.home.name });

  const limit = await rateLimit(rateLimitKey("confirm-home", user.id), { limit: 20, windowMs: 10 * 60_000 });
  if (!limit.ok) return fail(`Too many tries. Wait ${describeWait(limit.retryAfterMs)} and try again.`);

  const guess = user.home.name.trim();
  let match: PlaceRef | null = null;
  try {
    const found = await searchPlaces(guess);
    match = found.places.find((place) => place.kind !== "airport" && place.tz === user.home.tz && place.name.trim().toLowerCase() === guess.toLowerCase() && hasCoordinates(place)) ?? null;
  } catch (error) {
    console.error("[you] the guessed home could not be looked up:", error instanceof Error ? error.message : error);
  }
  if (!match) return ok({ chosen: false, name: guess });

  await saveHome(user, match, mainAirportNear(match));
  refresh();
  return ok({ chosen: true, name: match.name });
}

/**
 * Changes, or removes, her phone number. Field: `phone` (empty removes it).
 *
 * The users table has no column for it, so it is kept on her home place (`users.home.phone`):
 * a place's own optional phone, which a share page never shows (toPublicPlanData() drops it).
 * Read it with userPhone() from ./words.
 */
export async function updatePhone(_prev: SettingsResult | null, formData: FormData): Promise<SettingsResult> {
  const user = await requireUser();
  const values = { phone: formText(formData, "phone").replace(/\s+/g, " ") };
  const problem = values.phone ? phoneProblem(values.phone) : null;
  if (problem) return fail(problem, { fieldErrors: { phone: [problem] }, values });

  const db = await getDb();
  const { phone: _old, ...home } = user.home;
  void _old;
  await db
    .update(schema.users)
    .set({ home: values.phone ? { ...home, phone: values.phone } : home })
    .where(eq(schema.users.id, user.id));
  refresh();
  return ok();
}

/**
 * A row that says "do not read this news source" is a setting, not a mark on a passing item:
 * Heads up forgets marks nobody has touched in half a year (writeHeadsUpState), and this must
 * not be forgotten with them. So it is dated where that sweep never reaches.
 */
const KEPT_FOR_GOOD = new Date("9999-12-31T00:00:00Z");

/**
 * Turns one of the news sources Heads up reads off or on. Fields: `source` (an id from
 * offeredNewsSources()), `on` ("1" for on, "0" for off).
 *
 * There is no column for this either: the choice is stored with her other Heads up marks
 * (briefing_states) under newsSourceChoiceKey(id), where the Heads up loaders already read it
 * (chosenNewsSourceIds in src/lib/intel/sources.ts). On is the default, so on is "no row".
 */
export async function setNewsSource(_prev: SettingsResult | null, formData: FormData): Promise<SettingsResult> {
  const user = await requireUser();
  const id = formText(formData, "source");
  const source = offeredNewsSources().find((candidate) => candidate.id === id);
  if (!source) return fail("That is not one of the news sources.", { fieldErrors: { source: ["That is not one of the news sources"] } });
  const on = TRUE_VALUES.includes(formText(formData, "on").toLowerCase());

  const db = await getDb();
  const itemKey = newsSourceChoiceKey(source.id);
  if (on) {
    await db.delete(schema.briefingStates).where(and(eq(schema.briefingStates.userId, user.id), eq(schema.briefingStates.itemKey, itemKey)));
  } else {
    await db
      .insert(schema.briefingStates)
      .values({ userId: user.id, itemKey, planId: null, state: "dismissed", bucket: "0:news source off", updatedAt: KEPT_FOR_GOOD })
      .onConflictDoUpdate({
        target: [schema.briefingStates.userId, schema.briefingStates.itemKey],
        set: { state: "dismissed", bucket: "0:news source off", updatedAt: KEPT_FOR_GOOD },
      });
  }
  refresh();
  return ok();
}

/**
 * All of the person's data as one JSON document, for "export everything as a file". The form
 * that calls it turns `json` into a download named `filename`.
 */
export async function exportMyData(_prev?: ExportResult | null, _formData?: FormData): Promise<ExportResult> {
  void _prev;
  void _formData;
  const user = await requireUser();
  const limit = await rateLimit(rateLimitKey("export", user.id), { limit: 10, windowMs: 10 * 60_000 });
  if (!limit.ok) return fail(`Too many tries. Wait ${describeWait(limit.retryAfterMs)} and try again.`);

  const now = new Date();
  const data = await exportUserData(user.id, now);
  if (!data) return fail("We could not find your account. Sign in again and try once more.");
  return ok({
    filename: `${BRAND.ascii}-export-${localDateOf(now, user.home.tz)}.json`,
    json: JSON.stringify(data, null, 2),
  });
}

/**
 * Deletes the account and everything in it: plans, people, replies, bookings, share pages,
 * clocks. Fields: `confirm` (the word "delete", typed out: nobody does that by accident) and
 * `password` (the person's current password; nothing is deleted without it).
 * On success the session ends and the person lands on the front page. There is no undo.
 */
export async function deleteAccount(_prev: DeleteAccountState, formData: FormData): Promise<DeleteAccountState> {
  const user = await requireUser();
  const values = { confirm: formText(formData, "confirm") };
  if (values.confirm.toLowerCase() !== DELETE_WORD) {
    const say = `Type the word ${DELETE_WORD} to go on`;
    return fail(`${say}.`, { fieldErrors: { confirm: [say] }, values });
  }
  const raw = formData.get("password");
  const password = typeof raw === "string" ? raw : "";
  if (!password) return fail("Enter your password to delete your account.", { fieldErrors: { password: ["Enter your password"] }, values });
  if (password.length > 256) return fail("That password is not right.", { fieldErrors: { password: ["That password is not right"] }, values });

  // Each try costs a password hash, and this is the one action that cannot be undone.
  const limit = await rateLimit(rateLimitKey("delete-account", user.id), { limit: 5, windowMs: 15 * 60_000 });
  if (!limit.ok) return fail(`Too many tries. Wait ${describeWait(limit.retryAfterMs)} and try again.`, { values });

  const db = await getDb();
  const [account] = await db
    .select({ passwordHash: schema.users.passwordHash })
    .from(schema.users)
    .where(eq(schema.users.id, user.id))
    .limit(1);
  if (!account) redirect("/");
  let right: boolean;
  try {
    right = (await verifyPassword(password, account.passwordHash)).ok;
  } catch (error) {
    // Too many password checks are waiting: say so, as the other password forms do (finding
    // S16). Nothing was checked and nothing is deleted.
    if (isPasswordBusy(error)) return fail("We are busy right now. Wait a moment and try again.", { values });
    throw error;
  }
  if (!right) return fail("That password is not right.", { fieldErrors: { password: ["That password is not right"] }, values });

  // The addresses of her pages are not free the moment she leaves: each is held for a while,
  // so nobody can put a page of their own where her family's links still point (finding S17).
  const pages = await db
    .select({ slug: schema.sites.slug })
    .from(schema.sites)
    .innerJoin(schema.plans, eq(schema.plans.id, schema.sites.planId))
    .where(eq(schema.plans.ownerId, user.id));
  for (const page of pages) await holdAddress(page.slug, user.id);

  // Plans, sessions, clocks and heads-up states all hang off the user row (ON DELETE CASCADE),
  // and everything in a plan, its share page included, hangs off the plan.
  await db.delete(schema.users).where(eq(schema.users.id, user.id));
  await destroySession();
  redirect("/"); // throws; must stay outside try/catch
}
