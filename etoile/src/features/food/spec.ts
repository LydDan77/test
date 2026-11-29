// Food: what the shared booking flow (src/features/booking) needs to know about an order that
// is delivered (a meal, groceries, catering).
//
//   the search    where it goes (the stay's address), when it arrives (after everyone lands),
//                 how many it feeds and what they can't eat, what to look for     rows + Change sheets
//   the record    the order number, where it is from, the day and the window, the cost
//   on record     the same things as plain rows
//
// Food's first step is a screen of its own (the nights of the trip: ./screens.tsx), and three
// of the ways to feed a night need no seller at all (a table, cooking, a guest bringing it:
// ./meals.ts). Those are made by Food's own actions; once on record they are changed through
// the shared save step like any booking, which is why this spec knows their forms too.

import type { Booking } from "@/db/schema";
import { bookedPrice, codeFields, costHint, dayText, datesNeedACheck, fieldsByKey, formatMoney, localParts, peopleChoices, priceValues, readCode, readDate, readPeople, readPrice, upperFirst } from "@/features/booking/kinds/shared";
import type { FlowContext, FlowTarget, FormSpec, FormValues, KindSpec, Moment, RowSpec } from "@/features/booking/types";
import { hasAddress, oneLine, placeAt } from "@/features/stay/address";
import { providerName, type FoodQuery } from "@/lib/booking";
import { addressText } from "@/lib/booking/wording";
import type { MealType } from "@/lib/domain";
import { compareDates, formatDate, zonedToUtc } from "@/lib/time";
import { foodZone, homeDraft, homeFormFor, isDelivery, isSettled, mealDetails, mealTitle, nightWords, sortOf, MEAL_TYPE_OF, type DeliverySort } from "./meals";

const NOT_SET = "Not set yet";
const isTime = (text: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
const peopleText = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

function foodQuery(target: FlowTarget | null): FoodQuery | null {
  return target?.search.kind === "meal" ? target.search.query : null;
}

const SORT_OF_TYPE: Record<MealType, DeliverySort> = { restaurant_delivery: "delivered", groceries: "groceries", catering: "catering" };

/** "dinner", "groceries", "catering": what is being ordered, inside a sentence. */
function thing(type: MealType | undefined): { word: string; plural: boolean } {
  if (type === "groceries") return { word: "groceries", plural: true };
  if (type === "catering") return { word: "catering", plural: false };
  return { word: "dinner", plural: false };
}

function plusHour(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const total = Math.min(23 * 60 + 59, h * 60 + m + 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function rows(target: FlowTarget, ctx: FlowContext): RowSpec[] {
  const query = target.search.query as FoodQuery;
  const line = fieldsByKey(target.search);
  const place = query.deliverToPlace;
  const groceries = query.mealType === "groceries";
  // An order planned for the very time the plan worked out keeps the plan's reason for it.
  const planned = ctx.view.booking.meal.proposals.find((proposal) => proposal.query.mealType === query.mealType)?.fields.find((field) => field.key === "when");
  const whenBecause = line.when?.because ?? (planned?.because && planned.value !== null && planned.value === line.when?.value ? planned.because : undefined);
  const fromLanding = /land|flight/.test(whenBecause ?? "");
  const city = place?.locality ?? ctx.view.plan.destination?.locality ?? ctx.view.plan.destination?.name ?? null;

  const out: RowSpec[] = [
    {
      key: "deliverTo",
      icon: "home",
      label: "Deliver to",
      value: place ? place.name : NOT_SET,
      sub: place ? (hasAddress(place) ? addressText(place) : "No street address yet") : "Add where you’re staying and it fills in",
      because: place && line.deliverTo?.because ? upperFirst(line.deliverTo.because) : undefined,
      becauseIcon: "bed",
      change: {
        title: "Where should it go?",
        sub: place ? "We use where you’re staying. A change here is for this order only." : undefined,
        fields: [{ type: "text", name: "address", label: "Address", placeholder: "4120 Lake Butler Blvd, Windermere, FL 34786", hint: "The street, the city and the postcode." }],
        values: { address: hasAddress(place) ? addressText(place) : "" },
      },
    },
    {
      key: "when",
      icon: "clock",
      label: "Arrives",
      value: line.when?.value ? line.when.display : NOT_SET,
      because: whenBecause ? upperFirst(whenBecause) : undefined,
      becauseIcon: fromLanding ? "plane-landing" : "clock",
      change: {
        title: "When should it arrive?",
        fields: [
          { type: "date", name: "date", label: "Day", half: true },
          { type: "time", name: "start", label: "From", half: true, hint: city ? `${city} time. We ask for an hour’s window.` : "We ask for an hour’s window." },
        ],
        values: { date: query.date ?? "", start: query.windowStart ?? "" },
      },
    },
    {
      key: "for",
      icon: "users",
      label: "For",
      value: query.headcount > 0 ? peopleText(query.headcount) : NOT_SET,
      sub: query.dietarySummary ? `Can’t eat everything: ${query.dietarySummary}` : undefined,
      because: line.headcount?.because ? upperFirst(line.headcount.because) : undefined,
      becauseIcon: "users",
      change: {
        title: "How many are eating?",
        fields: [{ type: "stepper", name: "headcount", label: "People", min: 1, max: 200, unit: ["person", "people"] }],
        values: { headcount: String(Math.max(1, query.headcount)) },
      },
    },
    {
      key: "what",
      icon: groceries ? "shopping" : "utensils",
      label: groceries ? "Store" : "What to look for",
      value: query.searchText ?? (groceries ? "Any store" : "Anything good"),
      sub: query.searchText ? undefined : groceries ? "Name a store and the search opens on it" : "Name a restaurant or a kind of food and the search opens on it",
      change: {
        title: groceries ? "Which store?" : "What sounds good?",
        fields: [
          {
            type: "text",
            name: "search",
            label: groceries ? "Store" : "Restaurant or kind of food",
            optional: true,
            placeholder: groceries ? "Publix" : "Pizza",
            hint: "The seller’s search opens on this. Leave it empty to browse.",
          },
        ],
        values: { search: query.searchText ?? "" },
      },
    },
  ];
  if (query.deliveryNote) {
    out.push({
      key: "note",
      icon: "note",
      label: "Note for the driver",
      value: query.deliveryNote,
      because: line.note?.because ? upperFirst(line.note.because) : undefined,
      becauseIcon: "building",
      change: {
        title: "What should the driver know?",
        fields: [{ type: "textarea", name: "note", label: "Note for the driver", optional: true, placeholder: "Side door by the garage." }],
        values: { note: query.deliveryNote },
      },
    });
  }
  return out;
}

function deliveryForm(target: FlowTarget | null, booking: Booking | null, ctx: FlowContext): FormSpec {
  const { view } = ctx;
  const query = foodQuery(target);
  const details = mealDetails(booking ?? target?.booking);
  const settled = booking && isSettled(booking) ? booking : null;
  const type: MealType = details?.mealType ?? query?.mealType ?? "restaurant_delivery";
  const start = details?.windowStart ? localParts(details.windowStart.at, details.windowStart.tz) : { date: query?.date ?? "", time: query?.windowStart ?? "" };
  const end = details?.windowEnd ? localParts(details.windowEnd.at, details.windowEnd.tz).time : (query?.windowEnd ?? "");
  const city = (details?.deliverToPlace ?? query?.deliverToPlace)?.locality ?? view.plan.destination?.locality ?? view.plan.destination?.name ?? null;
  return {
    fields: [
      ...codeFields("Order number", "7F3A91C2"),
      { type: "text", name: "vendor", label: type === "groceries" ? "Store" : type === "catering" ? "Caterer" : "Restaurant", optional: true, placeholder: type === "groceries" ? "Publix" : type === "catering" ? "Blue Door Sandwich Co." : "Luigi’s Trattoria" },
      { type: "date", name: "date", label: "Delivery day", half: true },
      { type: "time", name: "start", label: "Arrives from", half: true, hint: city ? `${city} time` : undefined },
      {
        type: "money",
        name: "price",
        label: "What did it come to?",
        optional: true,
        currency: view.plan.currency,
        // Who shares it, said before it is saved: the people the order feeds (the rule the save uses).
        hint: costHint(view, { id: settled?.id, kind: "meal", personIds: (booking ?? target?.booking)?.personIds.length ? (booking ?? target?.booking)!.personIds : (target?.search.personIds ?? view.data.people.map((person) => person.id)) }),
      },
    ],
    values: {
      code: settled?.confirmationCode ?? details?.orderNumber ?? "",
      noCode: settled && !settled.confirmationCode ? "on" : "",
      // While it is only planned, the name on the booking is what to search for, not where it was ordered.
      vendor: settled ? (details?.vendorName ?? settled.vendorName ?? "") : "",
      date: start.date,
      start: start.time,
      end,
      ...priceValues(bookedPrice(settled)),
      mealType: type,
      site: "",
    },
  };
}

export const foodSpec: KindSpec<"meal"> = {
  kind: "meal",
  toolName: "Food",
  firstStep: "Night",
  searchStep: "From where",
  star: "the food’s star",

  noun: ({ search, booking }) => thing(mealDetails(booking)?.mealType ?? (search?.kind === "meal" ? search.query.mealType : undefined)),

  ready: (target) => Boolean((target.search.query as FoodQuery).date),

  question: (target, ctx) => {
    const query = target.search.query as FoodQuery;
    const what = thing(query.mealType).word;
    if (!query.date) return { title: `When do you want ${what}?`, lead: target.search.missing[0] ?? "Pick the day and we’ll fill in the rest." };
    const place = query.deliverToPlace;
    const timed = ctx.view.booking.meal.proposals.some((proposal) => proposal.query.date === query.date && proposal.fields.some((field) => field.key === "when" && /land|flight/.test(field.because ?? "")));
    // Nobody takes the order yet: the screen says it is planned, never "Ready to order" over
    // "Ordering opens Sat Dec 12" (finding F34).
    const opensOn = target.actBy.opensOn;
    if (opensOn && compareDates(opensOn, ctx.view.today) > 0) {
      return {
        title: `${upperFirst(what)} for ${nightWords(query.date, ctx.view)} ${thing(query.mealType).plural ? "are" : "is"} planned.`,
        lead: place ? `It goes to ${place.name}${timed ? ", timed for after you land" : ""}. Nothing to order until the window opens.` : "Add where you’re staying and the address fills in. Nothing to order until the window opens.",
      };
    }
    return {
      title: `Ready to order ${what} for ${nightWords(query.date, ctx.view)}.`,
      lead: place
        ? `It goes to ${place.name}${timed ? ", timed for after you land" : ""}. Change anything that looks off.`
        : "Add where you’re staying and the address fills in. Everything else is ready.",
    };
  },

  rows,

  // Each seller says its own ordering window under its name: once is enough.
  notes: (target) => [...target.search.missing, ...target.search.notes].filter((note) => !/takes orders/.test(note)),

  bookBy: (target, ctx) => {
    const { actBy } = target;
    if (actBy.passed || !actBy.line) return null;
    // Nobody takes the order yet: it waits as planned, and Heads up says when the window opens.
    if (actBy.opensOn && compareDates(actBy.opensOn, ctx.view.today) > 0) return `Ordering opens ${formatDate(actBy.opensOn, { weekday: true })}. Heads up will say when.`;
    return `${actBy.line}.`;
  },

  sellersLine: (target) => {
    const query = target.search.query as FoodQuery;
    const opens = query.searchText ? `The search opens on ${query.searchText}. ` : "";
    return `${opens}No delivery site takes an address or a time in a link, so copy them from below once you’re there.`;
  },

  asked: { title: "Did you order it?", yes: "Yes, I ordered it", yesSub: "Next: paste the confirmation" },

  pasteOut: () => ({ title: "Already ordered it?", text: "Paste the order confirmation and we’ll fill in the rest.", label: "Paste confirmation" }),

  onRecord: (booking) => {
    const sort = sortOf(booking);
    if (sort === "cooking" || sort === "bringing") return { said: "Dinner is sorted.", status: "Sorted", noCode: true };
    if (sort === "table") return { said: "Your table is booked.", status: "Booked", noCode: !booking.confirmationCode };
    const what = thing(MEAL_TYPE_OF[sort]);
    return { said: `Your ${what.word} ${what.plural ? "are" : "is"} ordered.`, status: `Ordered${booking.provider ? ` with ${providerName(booking.provider)}` : ""}` };
  },

  change: (rowKey, values, target, ctx) => {
    const query = target.search.query as FoodQuery;
    const tz = query.deliverToPlace?.tz ?? foodZone(ctx.view);
    // A row of this search always says which kind of order it is: the booking then reads right everywhere.
    const always = { mealType: query.mealType };

    if (rowKey === "deliverTo") {
      const address = oneLine(values.address ?? "");
      if (!address) return { ok: false, fieldErrors: { address: "Add the address it should go to." } };
      if (address.length > 300) return { ok: false, fieldErrors: { address: "That’s too long for an address. Keep the street, the city and the postcode." } };
      const near = query.deliverToPlace ?? ctx.view.plan.destination ?? { tz };
      const place = placeAt("address", query.deliverToPlace?.name ?? "", address, { tz: near.tz, countryCode: "countryCode" in near ? near.countryCode : undefined });
      return { ok: true, patch: { details: { ...always, deliverToPlace: place } } };
    }

    if (rowKey === "when") {
      const errors: Record<string, string> = {};
      const date = readDate(values, "date", errors, "Choose the day it should arrive.");
      const start = (values.start ?? "").trim();
      if (!isTime(start)) errors.start = "Add the time it should arrive, like 6:30 PM.";
      if (Object.keys(errors).length > 0 || !date) return { ok: false, fieldErrors: errors };
      try {
        const from = zonedToUtc(`${date}T${start}`, tz);
        const to = zonedToUtc(`${date}T${plusHour(start)}`, tz);
        // A new day has its own ordering window: the one worked out for the old day goes.
        return { ok: true, patch: { details: { ...always, windowStart: { at: from.toISOString(), tz }, windowEnd: { at: to.toISOString(), tz }, ...(date !== query.date ? { orderOpensOn: null } : {}) } } };
      } catch {
        return { ok: false, fieldErrors: { start: "Add the time it should arrive, like 6:30 PM." } };
      }
    }

    if (rowKey === "for") {
      const headcount = Number(values.headcount);
      if (!Number.isInteger(headcount) || headcount < 1 || headcount > 200) return { ok: false, fieldErrors: { headcount: "Choose between 1 and 200 people." } };
      return { ok: true, patch: { details: { ...always, headcount } } };
    }

    if (rowKey === "what") {
      const search = (values.search ?? "").replace(/\s+/g, " ").trim();
      if (search.length > 80) return { ok: false, fieldErrors: { search: "Keep it short, like Pizza or a restaurant’s name." } };
      return { ok: true, patch: { details: { ...always, vendorName: search || null } } };
    }

    if (rowKey === "note") {
      const note = (values.note ?? "").trim();
      if (note.length > 1000) return { ok: false, fieldErrors: { note: "Keep the note short: the driver reads it at the door." } };
      return { ok: true, patch: { details: { ...always, deliveryNote: note || null } } };
    }

    return { ok: false, fieldErrors: { [rowKey]: "That can’t be changed here." } };
  },

  choose: () => ({ title: "Which order are you placing?", lead: "Each one opens with its details already filled in." }),

  record: {
    pasteLead: "The email or text from the delivery site. We’ll pull out the order number, the time and the total.",

    form: (target, booking, ctx) => (booking ? homeFormFor(booking, ctx) : null) ?? deliveryForm(target, booking, ctx),

    fromParsed: (parsed, spec) => {
      const values: FormValues = { ...spec.values };
      const unsure: string[] = [];
      if (parsed.kind !== "meal") return { values, unsure, notes: parsed.warnings };
      const found = parsed.fields;
      if (found.orderNumber) values.code = found.orderNumber;
      if (found.vendorName) values.vendor = found.vendorName;
      if (found.deliveryDate) values.date = found.deliveryDate;
      else if (values.date) unsure.push("date");
      if (found.windowStart) {
        values.start = found.windowStart;
        values.end = found.windowEnd ?? "";
      } else if (values.start) unsure.push("start");
      if (found.total) Object.assign(values, priceValues(found.total));
      if (found.mealType) values.mealType = found.mealType;
      if (found.provider) values.site = found.provider;
      if (datesNeedACheck(parsed.warnings) && values.date && !unsure.includes("date")) unsure.push("date");
      return { values, unsure, notes: parsed.warnings };
    },

    toDraft: (values, target, booking, ctx) => {
      const { view } = ctx;
      // A table, a cook's night or something a guest brings, being changed: its own short form.
      if (booking && !isDelivery(sortOf(booking))) {
        const sort = sortOf(booking);
        const start = mealDetails(booking)?.windowStart;
        const night = start ? localParts(start.at, start.tz).date : (view.plan.startDate ?? view.today);
        return homeDraft(sort as Exclude<typeof sort, DeliverySort>, values, view, { night, booking });
      }

      const errors: Record<string, string> = {};
      const query = foodQuery(target);
      const existing = mealDetails(booking ?? target?.booking);
      const type: MealType = (["restaurant_delivery", "groceries", "catering"] as const).find((value) => value === values.mealType) ?? existing?.mealType ?? query?.mealType ?? "restaurant_delivery";
      const place = query?.deliverToPlace ?? existing?.deliverToPlace;
      const tz = place?.tz ?? existing?.windowStart?.tz ?? foodZone(view);

      const code = readCode(values, errors, "order number");
      const vendor = (values.vendor ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
      const date = readDate(values, "date", errors, "Choose the day it arrives.");
      const start = (values.start ?? "").trim();
      if (!isTime(start)) errors.start = "Add the time it arrives, like 6:30 PM.";
      const price = readPrice(values, view.plan.currency, errors);
      if (Object.keys(errors).length > 0 || !date) return { ok: false, fieldErrors: errors };

      const typedEnd = (values.end ?? "").trim();
      const end = isTime(typedEnd) && typedEnd > start ? typedEnd : plusHour(start);
      let from: Date;
      let to: Date;
      try {
        from = zonedToUtc(`${date}T${start}`, tz);
        to = zonedToUtc(`${date}T${end}`, tz);
      } catch {
        return { ok: false, fieldErrors: { start: "Add the time it arrives, like 6:30 PM." } };
      }
      const everyone = peopleChoices(view).map((person) => person.id);
      const who = booking?.personIds.length ? booking.personIds : target?.booking?.personIds.length ? target.booking.personIds : (target?.search.personIds ?? everyone);
      return {
        ok: true,
        draft: {
          title: mealTitle(SORT_OF_TYPE[type], vendor),
          vendorName: vendor || null,
          provider: (values.site ?? "").trim().slice(0, 60) || undefined,
          confirmationCode: code,
          personIds: readPeople(who.join(","), view.data.people),
          price,
          startsAt: from,
          startTz: tz,
          endsAt: to,
          endTz: tz,
          details: {
            kind: "meal",
            mealType: type,
            vendorName: vendor || undefined,
            deliverToPlace: place,
            windowStart: { at: from.toISOString(), tz },
            windowEnd: { at: to.toISOString(), tz },
            headcount: query?.headcount ?? existing?.headcount,
            dietarySummary: query?.dietarySummary ?? existing?.dietarySummary,
            list: existing?.list ?? [],
            deliveryNote: query?.deliveryNote ?? existing?.deliveryNote,
            orderOpensOn: existing?.orderOpensOn,
            orderNumber: code ?? undefined,
            total: price ?? undefined,
            tip: existing?.tip,
          },
        },
      };
    },
  },

  bookedRows: (booking, ctx) => {
    const details = mealDetails(booking);
    if (!details) return [];
    const sort = sortOf(booking);
    const out: RowSpec[] = [];
    const start = details.windowStart;
    const when = start ? `${dayText(localParts(start.at, start.tz).date)}, ${ctx.clock(start.at, start.tz)}${details.windowEnd && isDelivery(sort) ? ` to ${ctx.clock(details.windowEnd.at, details.windowEnd.tz)}` : ""}` : null;
    const vendor = details.vendorName ?? booking.vendorName;

    if (sort === "table") out.push({ key: "from", icon: "utensils", label: "Table at", value: vendor ?? booking.title });
    else if (sort === "cooking") out.push({ key: "from", icon: "chef", label: "Dinner", value: "We’re cooking", sub: "Nothing to order" });
    else if (sort === "bringing") out.push({ key: "from", icon: "gift", label: "Bringing it", value: vendor ?? "Someone", sub: details.list[0]?.name });
    else out.push({ key: "from", icon: sort === "groceries" ? "shopping" : "utensils", label: sort === "groceries" ? "Groceries from" : sort === "catering" ? "Catering from" : "Dinner from", value: vendor ?? "Not said" });

    if (when) out.push({ key: "when", icon: "clock", label: isDelivery(sort) ? "Arrives" : sort === "table" ? "Table for" : "Dinner at", value: when, moment: true });
    const place = details.deliverToPlace;
    if (isDelivery(sort) && place) out.push({ key: "deliverTo", icon: "home", label: "Deliver to", value: place.name, sub: hasAddress(place) ? addressText(place) : undefined });
    if (details.headcount) out.push({ key: "who", icon: "users", label: "For", value: peopleText(details.headcount), sub: details.dietarySummary ? `Can’t eat everything: ${details.dietarySummary}` : undefined });
    if (booking.priceAmount != null && booking.priceCurrency) out.push({ key: "price", icon: "wallet", label: "Cost", value: formatMoney({ amount: booking.priceAmount, currency: booking.priceCurrency }) });
    return out;
  },

  moments: (booking) => {
    const details = mealDetails(booking);
    const start = details?.windowStart;
    if (!start) return [];
    const sort = sortOf(booking);
    const where = isDelivery(sort) ? details.deliverToPlace?.name : sort === "table" ? (details.vendorName ?? null) : null;
    const moment: Moment = {
      key: "when",
      at: start.at,
      tz: start.tz,
      title: isDelivery(sort) ? (sort === "groceries" ? "Groceries arrive" : sort === "catering" ? "Catering arrives" : "Dinner arrives") : sort === "table" ? "Your table" : "Dinner",
      sub: [dayText(localParts(start.at, start.tz).date), where].filter(Boolean).join(" · "),
    };
    return [moment];
  },

  place: (booking) => {
    const details = mealDetails(booking);
    const place = details?.deliverToPlace;
    return isDelivery(sortOf(booking)) && hasAddress(place) ? { label: "where it’s delivered", place } : null;
  },

  bookedLine: (booking, ctx) => {
    const start = mealDetails(booking)?.windowStart;
    return start ? `${dayText(localParts(start.at, start.tz).date)}, ${ctx.clock(start.at, start.tz)}` : "No time yet";
  },
};
