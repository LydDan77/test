// Money as its screens show it, read off the plan view. Pure: the totals, the balances and the
// payments that settle up all come from view.money; this lines the costs up as rows with their
// words, says each payment as a sentence, and works out what the cost form starts from.
//
//   const model = moneyModel(view);
//   model.sentence          "$4,642 so far." / "$4,280 paid, $362 still to pay. About $1,410 a household."
//   model.costs             one row per cost, newest first
//   model.offers            booked things with a price that are not in Money yet
//   model.settle            "The Seattle Hartleys owe you $1,410.47.", each with its message
//   model.work              at work: what can be claimed back, and by whom
//
//   costFormContext(view, expense?)   the answers the cost form starts from, as plain data

import type { Route } from "next";
import type { Booking, Expense, Party, Person } from "@/db/schema";
import type { PlanView } from "@/features/plans/view-types";
import { curly } from "@/features/plans/words";
import { dayWords } from "@/features/schedule/words";
import { minorUnitDigits, type BookingKind, type ExpenseCategory, type ExpenseSplit, type ExpenseStatus } from "@/lib/domain";
import { bookingCostSplit, categoryLabel, decimalAmount, everydayGroupOf, formatMoneyShort, isSpent, splitExpense, type SuggestedPayment } from "@/lib/money";
import { counts, isExpected, isSettled } from "@/lib/people/shared";
import { firstNames, listOf } from "@/lib/people/text";
import { TOOL_FOR_KIND, capitalize } from "@/lib/templates";
import { localDateOf, type LocalDate } from "@/lib/time";
import { moneyRoutes, type MoneyRoutes } from "./routes";

/** The plan view with its money: what every screen of this tool starts from. */
export type MoneyView = PlanView<"money">;

/** How many costs a plan holds. A guard, not a limit anyone should meet. */
export const MOST_COSTS = 500;

// --- words ----------------------------------------------------------------------------------------

/** A few currencies to choose from when a cost was not in the plan's own. */
export const COMMON_CURRENCIES = ["USD", "EUR", "GBP", "CAD", "MXN", "AUD", "JPY", "CHF", "NZD", "SEK", "NOK", "DKK", "INR", "BRL", "ZAR"] as const;

/** "US dollar (USD)", "Euro (EUR)": a currency by its name, with its code. */
export function currencyName(currency: string): string {
  try {
    const name = new Intl.DisplayNames("en-US", { type: "currency" }).of(currency);
    return name && name !== currency ? `${name} (${currency})` : currency;
  } catch {
    return currency;
  }
}

/** "$4,280", "$1,410.47": money inside a sentence, with cents only when there are some. */
export function money(amount: number, currency: string): string {
  return formatMoneyShort(amount, currency);
}

/** A group's name to start a sentence: "The Okafor household", "The Seattle Hartleys", "Dana and Chris". */
export function groupSubject(name: string): string {
  const shown = curly(name.trim());
  if (/^the\s/i.test(shown)) return shown[0].toUpperCase() + shown.slice(1);
  return /\b(household|family|group|team|crew)$/i.test(shown) ? `The ${shown}` : shown;
}

/** The same inside a sentence: "the Okafor household", "the Seattle Hartleys". */
export function groupObject(name: string): string {
  const subject = groupSubject(name);
  return /^The\s/.test(subject) ? `the${subject.slice(3)}` : subject;
}

/** True when a group's name already says every one of these first names ("Dana and Chris"). */
function saysAll(groupName: string, names: readonly string[]): boolean {
  const said = groupName.toLowerCase();
  return names.length > 0 && names.every((name) => said.includes(name.toLowerCase()));
}

/** "owe" for more than one ("The Seattle Hartleys", "Dana and Chris"), "owes" for one. */
export function oweVerb(subject: string): "owe" | "owes" {
  if (/^you$/i.test(subject)) return "owe";
  if (/\s(and|&)\s/i.test(subject)) return "owe";
  return /^the\s.*[^s]s$/i.test(subject) ? "owe" : "owes";
}

const WORDS_FOR: [ExpenseCategory, RegExp][] = [
  ["car_rental", /\b(rental car|car rental|rent(ed|ing)? a car|hertz|avis|alamo|enterprise|sixt|turo|minivan)\b/i],
  ["airfare", /\b(flights?|airfare|airlines?|airways|delta|united|southwest|jetblue|alaska air|baggage|plane tickets?)\b/i],
  ["lodging", /\b(hotel|motel|inn|resort|lodge|cabin|airbnb|vrbo|marriott|hilton|hyatt|house rental|rental house|cottage|hostel)\b/i],
  ["fuel", /\b(gas|fuel|petrol|shell|chevron|exxon|bp|speedway)\b/i],
  ["rideshare_taxi", /\b(uber|lyft|taxi|cab|shuttle|car service)\b/i],
  ["rail_transit", /\b(train|amtrak|metro|subway|bus|transit|ferry|tram)\b/i],
  ["parking_tolls", /\b(parking|tolls?|garage)\b/i],
  ["shipping", /\b(ups|fedex|usps|dhl|shipping|postage|post office)\b/i],
  ["conference", /\b(conference|registration|summit|expo)\b/i],
  ["tips", /\b(tips?|gratuity)\b/i],
  ["meals", /\b(dinner|lunch|breakfast|brunch|restaurant|pizza|caf[eé]|coffee|grocer(y|ies)|publix|kroger|safeway|costco|whole foods|trader joe|food|catering|doordash|takeout|bakery|bar|drinks|snacks)\b/i],
  ["activities", /\b(tickets?|museum|park|tour|zoo|aquarium|show|concert|disney|universal|golf|ski|kayak rental|boat|cruise|movie)\b/i],
  ["shopping", /\b(gifts?|presents?|souvenirs?|target|walmart|amazon|decorations?)\b/i],
  ["supplies", /\b(supplies|printing|badges|office depot|staples)\b/i],
  ["phone_internet", /\b(wi-?fi|internet|roaming|sim card)\b/i],
];

/**
 * What kind of cost something is, guessed from what it was called ("Dockside Pizza" is food).
 * It is one of the kinds this plan offers; "other" when nothing fits.
 */
export function guessCategory(what: string, offered: readonly { key: ExpenseCategory }[]): ExpenseCategory {
  const guess = WORDS_FOR.find(([, words]) => words.test(what))?.[0] ?? "other";
  if (offered.some((category) => category.key === guess)) return guess;
  // The short list a family or a trip sees (one kind per everyday group): the kind that stands
  // for the same thing there. The full list a work plan sees has no such stand-ins.
  const groups = offered.map((category) => everydayGroupOf(category.key));
  if (new Set(groups).size !== groups.length) return "other";
  const group = everydayGroupOf(guess);
  return offered.find((category) => everydayGroupOf(category.key) === group)?.key ?? "other";
}

// --- who ------------------------------------------------------------------------------------------

type Who = {
  /** The person who is making the plan: "you" in every sentence. */
  you: Person | null;
  /** A person's name inside a sentence: "you", "Tom". Null for someone no longer on the list. */
  person: (personId: string | null | undefined) => string | null;
  /** The same to start a sentence: "You", "Tom". */
  personFirst: (personId: string | null | undefined) => string | null;
  /** First names for a list of people, "you" first. */
  list: (personIds: readonly string[]) => string[];
  byId: Map<string, Person>;
  party: Map<string, Party>;
  membersOf: (partyId: string) => Person[];
};

function whoOf(view: Pick<MoneyView, "data">): Who {
  const { people, parties } = view.data;
  const you = people.find((person) => person.role === "organizer") ?? null;
  const shown = firstNames(people);
  const names = new Map(people.map((person, index) => [person.id, curly(shown[index])]));
  const byId = new Map(people.map((person) => [person.id, person]));
  const person = (personId: string | null | undefined) => (personId ? (personId === you?.id ? "you" : (names.get(personId) ?? null)) : null);
  return {
    you,
    person,
    personFirst: (personId) => {
      const name = person(personId);
      return name === "you" ? "You" : name;
    },
    list: (personIds) => {
      const known = personIds.filter((id) => byId.has(id));
      return [...known.filter((id) => id === you?.id).map(() => "you"), ...known.filter((id) => id !== you?.id).map((id) => names.get(id)!)];
    },
    byId,
    party: new Map(parties.map((party) => [party.id, party])),
    membersOf: (partyId) => people.filter((member) => member.partyId === partyId),
  };
}

/** True when this plan shares costs between households (a family get-together), not between people. */
function sharesByParty(view: Pick<MoneyView, "template">): boolean {
  return view.template.money.split === "by_party";
}

// --- a cost ---------------------------------------------------------------------------------------

export type CostModel = {
  id: string;
  href: Route;
  /** What it was: "Dockside Pizza Co." */
  what: string;
  /** A line about it, when there is one and it says more than the name. */
  note: string | null;
  /** "$141.40", in the cost's own currency. */
  amount: string;
  currency: string;
  category: ExpenseCategory;
  /** "Sat Dec 5". */
  day: string;
  /** "You paid", "Tom paid", "The company paid", "You’ll pay". */
  paid: string;
  /** "split by household", "split between you and Tom", "not shared". Null at work when the company covers it: the claim says the rest. */
  shared: string | null;
  /** Booked or expected, and not paid yet. */
  planned: boolean;
  /** At work, where a claim stands: "To claim back", "Submitted", "Paid back". Null when there is nothing to claim. */
  claim: { label: string; done: boolean } | null;
  /** Something about it that needs a look: nobody is down as paying, or its split no longer adds up. */
  flag: string | null;
};

const CLAIM_LABELS: Record<Exclude<ExpenseStatus, "planned">, string> = { paid: "To claim back", submitted: "Submitted", reimbursed: "Paid back" };

function paidWords(expense: Expense, who: Who, work: boolean): string {
  const name = who.personFirst(expense.paidByPersonId);
  const planned = !isSpent(expense);
  if (name) return planned ? (name === "You" ? "You’ll pay" : `${name} will pay`) : `${name} paid`;
  if (work || expense.paymentMethod === "company_card") return planned ? "The company will pay" : "The company paid";
  return "Nobody down as paying yet";
}

/** How a cost is shared, in a few words that finish "You paid · …". */
export function sharedWords(expense: Pick<Expense, "split" | "reimbursable" | "paymentMethod">, view: Pick<MoneyView, "data" | "template" | "words">, who: Who = whoOf(view)): string {
  const { split } = expense;
  const work = view.template.money.mode === "expense_report";
  const parts = split.parts.filter((part) => who.byId.has(part.personId));
  if (split.method === "none" || parts.length === 0) {
    if (!work) return "not shared";
    return expense.reimbursable ? "to claim back" : "nothing to claim";
  }
  const everyone = view.data.people.filter(isExpected);
  const all = everyone.length > 0 && everyone.every((person) => parts.some((part) => part.personId === person.id));
  switch (split.method) {
    case "by_party": {
      const partyIds = [...new Set(parts.map((part) => who.byId.get(part.personId)!.partyId))];
      if (all || partyIds.length === view.data.parties.length) return `split by ${view.words.party}`;
      // Her own first, as "your household": the sentence is read by her.
      const mine = who.you?.partyId;
      const ordered = [...partyIds.filter((id) => id === mine), ...partyIds.filter((id) => id !== mine)];
      const names = ordered.map((id) => (id === mine ? `your ${view.words.party}` : groupObject(who.party.get(id)?.name ?? `one ${view.words.party}`)));
      if (partyIds.length === 1) return `all for ${names[0]}`;
      return partyIds.length <= 3 ? `split between ${listOf(names)}` : `split between ${partyIds.length} ${view.words.parties}`;
    }
    case "equal": {
      if (all || parts.length === view.data.people.length) return sharesByParty(view) ? "split evenly by person" : "split evenly";
      const names = who.list(parts.map((part) => part.personId));
      if (names.length === 1) return `all for ${names[0]}`;
      return names.length <= 3 ? `split between ${listOf(names)}` : `split between ${names.length} people`;
    }
    case "shares":
      return "split by shares";
    case "exact":
      return "split by exact amounts";
  }
}

function costOf(expense: Expense, view: MoneyView, who: Who, routes: MoneyRoutes, flags: Map<string, string>): CostModel {
  const work = view.template.money.mode === "expense_report";
  const what = curly(expense.merchant);
  const note = expense.description && expense.description.trim().toLowerCase() !== expense.merchant.trim().toLowerCase() ? curly(expense.description) : null;
  const claims = work && expense.reimbursable && expense.status !== "planned";
  return {
    id: expense.id,
    href: routes.cost(expense.id),
    what,
    note,
    amount: money(expense.amount, expense.currency),
    currency: expense.currency,
    category: expense.category,
    day: dayWords(expense.date),
    paid: paidWords(expense, who, work),
    // At work an unshared cost says where its claim stands instead ("To claim back").
    shared: work && expense.split.method === "none" ? null : sharedWords(expense, view, who),
    planned: !isSpent(expense),
    claim: claims ? { label: CLAIM_LABELS[expense.status as Exclude<ExpenseStatus, "planned">], done: expense.status === "reimbursed" } : null,
    flag: flags.get(expense.id) ?? null,
  };
}

// --- booked things that are not in Money yet ------------------------------------------------------

export type BookingOffer = {
  bookingId: string;
  /** "Alamo", "Lakeside house": whose price it is. */
  title: string;
  /** "Stay · booked". */
  sub: string;
  /**
   * How it will be shared if she adds it as it stands, said before anything is saved: "Split
   * between your household and the Kowalski household: the people staying there." Money never
   * decides quietly that someone owes for something they are not part of.
   */
  sharing: string;
  amount: string;
  kind: BookingKind;
  /** The cost form with this booking's answers filled in, opened at "Who's sharing it?", to share it another way. */
  changeHref: Route;
};

/** True for a booking whose price could be added to Money: it counts, it has a price, and no cost is tied to it. */
export function isOfferable(booking: Booking, expenses: readonly Pick<Expense, "id" | "bookingId">[]): boolean {
  if (!counts(booking) || booking.status === "needed") return false;
  if (booking.priceAmount === null || booking.priceAmount <= 0 || !booking.priceCurrency) return false;
  if (booking.expenseId && expenses.some((expense) => expense.id === booking.expenseId)) return false;
  return !expenses.some((expense) => expense.bookingId === booking.id);
}

/** Who paid for something booked, as far as anyone can tell: whoever the booking says, else the person making the plan. */
export function bookingPayer(booking: Pick<Booking, "paidByPersonId">, people: readonly Person[]): string | null {
  if (booking.paidByPersonId && people.some((person) => person.id === booking.paidByPersonId)) return booking.paidByPersonId;
  return people.find((person) => person.role === "organizer")?.id ?? null;
}

/** The people a kind of booking is for, to finish "…: the people …". */
const FOR_WHOM: Record<BookingKind, string> = { lodging: "the people staying there", flight: "the people flying", car: "the people it’s for", ride: "the people riding", meal: "the people eating", shipment: "the people it’s for" };

/** How a booked thing's cost would be shared as it stands, in one sentence for its card. */
function offerSharing(booking: Booking, view: MoneyView, who: Who): string {
  const split = bookingCostSplit(view.data, booking, view.now, bookingPayer(booking, view.data.people));
  const work = view.template.money.mode === "expense_report";
  if (work) return "The company covers it unless you say otherwise.";
  if (split.method === "none") {
    const alone = view.data.people.length < 2;
    return alone ? "Nobody else is on the list, so it isn’t shared." : booking.kind === "lodging" ? `Not shared: only your ${sharesByParty(view) ? view.words.party : "own share"} is staying there.` : "Not shared.";
  }
  const words = capitalize(sharedWords({ split, reimbursable: false, paymentMethod: "personal_card" }, view, who));
  const everyone = /^Split (by|evenly)/.test(words);
  return everyone ? `${words}, between everyone coming.` : `${words}: ${FOR_WHOM[booking.kind]}.`;
}

function offersOf(view: MoneyView, who: Who, routes: MoneyRoutes): BookingOffer[] {
  return view.data.bookings
    .filter((booking) => isOfferable(booking, view.data.expenses))
    .map((booking) => {
      const amount = money(booking.priceAmount!, booking.priceCurrency!);
      const tool = view.words.tools[TOOL_FOR_KIND[booking.kind]];
      return {
        bookingId: booking.id,
        title: curly(booking.vendorName ?? booking.title),
        sub: `${tool} · ${isSettled(booking) ? "booked" : "not paid yet"}`,
        sharing: offerSharing(booking, view, who),
        amount,
        kind: booking.kind,
        changeHref: routes.addBooking(booking.id),
      };
    });
}

// --- settling up ----------------------------------------------------------------------------------

export type OweLine = {
  key: string;
  /** "The Seattle Hartleys owe you $1,410.47." */
  sentence: string;
  /** Who is in a household that is named, when that helps: "Ruth and Walt". */
  who: string | null;
  /** What the amount is made of, so it can be checked: "Their share of Vrbo, Dockside Pizza Co. and 1 more." Null when it cannot be said simply. */
  what: string | null;
  /** Said in its place once she marks it: "Paid: $1,410.47 from the Seattle Hartleys." */
  paidWords: string;
  /** The words to send: "Hi Ruth and Walt. Settling up for …: you owe me $1,410.47. …" */
  message: string;
  /** Who the message is for, for a screen reader: "the Seattle Hartleys". */
  messageFor: string;
  /** What the action is told: which side owes which, in which currency. Ids of households or of people. */
  fromId: string;
  toId: string;
  currency: string;
  /** True when she is one of the two. */
  yours: boolean;
};

export type PaidLine = {
  id: string;
  /** "The Seattle Hartleys paid you $1,410.47." */
  sentence: string;
  /** "Sat Nov 28". */
  day: string;
};

export type SettleModel = {
  /** One group per currency that has something to pay, the plan's own first. */
  groups: { currency: string; label: string | null; lines: OweLine[] }[];
  /** Nobody owes anybody anything, in any currency. */
  settled: boolean;
  /** How many payments are left, over every currency. */
  left: number;
  /** The payments already marked as paid, newest first. */
  paid: PaidLine[];
};

function settleOf(view: MoneyView, who: Who): SettleModel | null {
  const { data, plan } = view;
  const shared = data.expenses.some((expense) => isSpent(expense) && expense.split.method !== "none");
  if (!shared && data.settlements.length === 0) return null;

  const byParty = sharesByParty(view);
  const youId = byParty ? who.you?.partyId : who.you?.id;
  /** Who a side is, to start a sentence and inside one, and who to greet. */
  const side = (id: string) => {
    if (id === youId) return { first: "You", inside: "you", greet: "", members: null as string | null };
    if (!byParty) {
      const name = who.person(id) ?? "Someone";
      return { first: name, inside: name, greet: name, members: null };
    }
    const party = who.party.get(id);
    const members = who.membersOf(id);
    const adults = members.filter((member) => member.ageGroup === "adult");
    const names = who.list((adults.length > 0 ? adults : members).map((member) => member.id));
    const first = groupSubject(party?.name ?? "One household");
    const listed = listOf(names);
    // "Dana and Chris" needs no second line saying "Chris and Dana".
    return { first, inside: groupObject(party?.name ?? "one household"), greet: listed || first, members: listed && !saysAll(first, names) ? listed : null };
  };

  /** The shared costs a side has a part of, largest part first: what its debt is made of. */
  const whatFor = (unitId: string, currency: string, whose: string): string | null => {
    const parts: { name: string; amount: number }[] = [];
    for (const expense of data.expenses) {
      if (expense.currency !== currency || !isSpent(expense) || expense.split.method === "none" || !expense.paidByPersonId || !who.byId.has(expense.paidByPersonId)) continue;
      const amount = splitExpense(expense, data.people)
        .shares.filter((share) => (byParty ? who.byId.get(share.personId)?.partyId : share.personId) === unitId)
        .reduce((sum, share) => sum + share.amount, 0);
      if (amount > 0) parts.push({ name: curly(expense.merchant), amount });
    }
    if (parts.length === 0) return null;
    parts.sort((a, b) => b.amount - a.amount);
    const names = [...new Set(parts.map((part) => part.name))];
    const shown = names.slice(0, 2);
    const more = names.length - shown.length;
    return `${whose} share of ${listOf(more > 0 ? [...shown, `${more} more`] : shown)}.`;
  };

  const lineOf = (payment: SuggestedPayment): OweLine => {
    const from = side(payment.fromId);
    const to = side(payment.toId);
    const amount = money(payment.amount, payment.currency);
    const title = curly(plan.title);
    const fromYou = payment.fromId === youId;
    const toYou = payment.toId === youId;
    return {
      key: `${payment.currency}:${payment.fromId}:${payment.toId}`,
      sentence: `${from.first} ${oweVerb(from.first)} ${to.inside} ${amount}.`,
      who: fromYou ? to.members : from.members,
      what: whatFor(payment.fromId, payment.currency, fromYou ? "Your" : oweVerb(from.first) === "owe" ? "Their" : "Its"),
      paidWords: fromYou ? `Paid: ${amount} to ${to.inside}.` : `Paid: ${amount} from ${from.inside}.`,
      message: fromYou
        ? `Hi ${to.greet}. Settling up for ${title}: I owe you ${amount}. I’m sending it now.`
        : toYou
          ? `Hi ${from.greet}. Settling up for ${title}: you owe me ${amount}. Send it however is easiest. Thank you.`
          : `Hi ${from.greet}. Settling up for ${title}: you owe ${to.inside} ${amount}. Thank you.`,
      messageFor: fromYou ? to.inside : from.inside,
      fromId: payment.fromId,
      toId: payment.toId,
      currency: payment.currency,
      yours: fromYou || toYou,
    };
  };

  const several = view.money.settleUps.filter((group) => group.payments.length > 0).length > 1 || view.money.settleUps.some((group) => group.payments.length > 0 && group.currency !== plan.currency);
  const groups = view.money.settleUps
    .filter((group) => group.payments.length > 0)
    .map((group) => ({
      currency: group.currency,
      label: several ? currencyName(group.currency) : null,
      // Hers first, then the largest; the same order every time the screen is opened.
      lines: [...group.payments]
        .sort((a, b) => b.amount - a.amount)
        .map(lineOf)
        .sort((a, b) => Number(b.yours) - Number(a.yours)),
    }));

  // A payment on record is between two people; on a family plan it is said between their households.
  const paidSide = (personId: string) => {
    const person = who.byId.get(personId);
    if (!person) return { first: "Someone", inside: "someone" };
    const whole = side(byParty ? person.partyId : person.id);
    return { first: whole.first, inside: whole.inside };
  };
  const paid = [...data.settlements]
    .sort((a, b) => b.settledAt.getTime() - a.settledAt.getTime() || b.id.localeCompare(a.id))
    .map((settlement): PaidLine => {
      const from = paidSide(settlement.fromPersonId);
      const to = paidSide(settlement.toPersonId);
      return { id: settlement.id, sentence: `${from.first} paid ${to.inside} ${money(settlement.amount, settlement.currency)}.`, day: dayWords(localDateOf(settlement.settledAt, plan.tz)) };
    });

  const left = groups.reduce((total, group) => total + group.lines.length, 0);
  return { groups, settled: left === 0, left, paid };
}

// --- at work --------------------------------------------------------------------------------------

export type ClaimRow = {
  personId: string;
  /** "You", "Priya". */
  name: string;
  /** The full name, for the initial. */
  fullName: string;
  /** "$420 to claim back", "$420 submitted", "All paid back". */
  line: string;
  /** "3 costs · $1,240 paid". */
  sub: string;
  /** What they paid in all, in each currency: "$1,240". */
  amount: string;
};

export type WorkModel = {
  /** "$1,240 to claim back.", or "Nothing to claim back right now." */
  claimLine: string;
  /** Minor units still to claim, per currency (the plan's own first). */
  toClaim: { currency: string; amount: number }[];
  /** Claims handed in and not paid back yet. */
  submitted: { currency: string; amount: number }[];
  /** One row per person who paid for something, the largest first; "you" before anyone else. */
  rows: ClaimRow[];
  /** "The company paid $16,000 directly." Null when it paid nothing. */
  company: string | null;
  /** The plan's project code, as it goes on every expense and into the file. Null while there is none. */
  projectCode: string | null;
};

type Sums = Map<string, number>;
const add = (sums: Sums, currency: string, amount: number) => sums.set(currency, (sums.get(currency) ?? 0) + amount);

/** "$1,240 and €80": one amount per currency, the plan's own first. Empty when there is nothing. */
function amounts(sums: Sums, planCurrency: string): string {
  const order = [...sums.keys()].sort((a, b) => (a === planCurrency ? -1 : b === planCurrency ? 1 : a.localeCompare(b)));
  return listOf(order.filter((currency) => sums.get(currency) !== 0).map((currency) => money(sums.get(currency)!, currency)));
}

const listed = (sums: Sums, planCurrency: string) =>
  [...sums.entries()]
    .filter(([, amount]) => amount !== 0)
    .sort(([a], [b]) => (a === planCurrency ? -1 : b === planCurrency ? 1 : a.localeCompare(b)))
    .map(([currency, amount]) => ({ currency, amount }));

function workOf(view: MoneyView, who: Who): WorkModel | null {
  if (view.template.money.mode !== "expense_report") return null;
  const { data, plan } = view;
  const toClaim: Sums = new Map();
  const submitted: Sums = new Map();
  const company: Sums = new Map();
  type Row = { paid: Sums; toClaim: Sums; submitted: Sums; back: Sums; costs: number };
  const rows = new Map<string, Row>();

  for (const expense of data.expenses) {
    // The same rule the totals use: a planned amount is not spent yet.
    if (!isSpent(expense)) continue;
    const payer = expense.paidByPersonId && who.byId.has(expense.paidByPersonId) ? expense.paidByPersonId : null;
    if (expense.reimbursable && expense.status === "paid") add(toClaim, expense.currency, expense.amount);
    if (expense.reimbursable && expense.status === "submitted") add(submitted, expense.currency, expense.amount);
    if (!payer) {
      add(company, expense.currency, expense.amount);
      continue;
    }
    const row = rows.get(payer) ?? { paid: new Map(), toClaim: new Map(), submitted: new Map(), back: new Map(), costs: 0 };
    row.costs += 1;
    add(row.paid, expense.currency, expense.amount);
    if (expense.reimbursable) add(expense.status === "paid" ? row.toClaim : expense.status === "submitted" ? row.submitted : row.back, expense.currency, expense.amount);
    rows.set(payer, row);
  }

  const total = (sums: Sums) => [...sums.values()].reduce((sum, amount) => sum + amount, 0);
  const claimRows = [...rows.entries()]
    .sort(([a, rowA], [b, rowB]) => (a === who.you?.id ? -1 : b === who.you?.id ? 1 : total(rowB.paid) - total(rowA.paid) || a.localeCompare(b)))
    .map(([personId, row]): ClaimRow => {
      const owed = amounts(row.toClaim, plan.currency);
      const sent = amounts(row.submitted, plan.currency);
      const back = amounts(row.back, plan.currency);
      const line = owed ? `${owed} to claim back` : sent ? `${sent} submitted` : back ? "All paid back" : "Nothing to claim";
      return {
        personId,
        name: who.personFirst(personId) ?? "Someone",
        fullName: who.byId.get(personId)?.name ?? "Someone",
        line,
        sub: `${row.costs} ${row.costs === 1 ? "cost" : "costs"}`,
        amount: amounts(row.paid, plan.currency),
      };
    });

  const owed = amounts(toClaim, plan.currency);
  const sent = amounts(submitted, plan.currency);
  const paidByCompany = amounts(company, plan.currency);
  return {
    claimLine: owed ? `${owed} to claim back.` : sent ? `${sent} submitted, not paid back yet.` : "Nothing to claim back right now.",
    toClaim: listed(toClaim, plan.currency),
    submitted: listed(submitted, plan.currency),
    rows: claimRows,
    company: paidByCompany ? `The company paid ${paidByCompany} directly.` : null,
    projectCode: data.plan.projectCode?.trim() || null,
  };
}

// --- the screen -----------------------------------------------------------------------------------

export type MoneyModel = {
  routes: MoneyRoutes;
  /** "shared": costs are split and settled up. "expense_report": costs are claimed back (work). */
  mode: "shared" | "expense_report";
  /** Where things stand, in one sentence, and one more under it. */
  sentence: { title: string; lead: string | null };
  /** Nothing has been added yet. */
  empty: boolean;
  /** Every cost, newest first. */
  costs: CostModel[];
  offers: BookingOffer[];
  /** Who owes whom. Null while nothing is shared. */
  settle: SettleModel | null;
  work: WorkModel | null;
  /** The budget line, when the plan has a budget: "$1,858 left of $6,500". */
  budget: { line: string; note: string | null; over: boolean } | null;
  /** True for a plan that can have a budget and has none yet. */
  budgetOffered: boolean;
  /** The plan is over: settling up comes first. */
  wrapUp: boolean;
};

/**
 * What each one sharing comes to, when that is one figure: "About $1,410 a household.", "About
 * $719 each." It is read off the balances (each one's real part of the shared costs that are
 * paid), never the total divided by a head count: when the parts differ, nothing is said, and
 * when only some share, it says how many.
 */
function shareLine(view: MoneyView): string | null {
  const balances = view.money.balances.find((one) => one.currency === view.money.summary.currency);
  if (!balances) return null;
  const { currency } = balances;
  const byParty = sharesByParty(view);
  const expected = view.data.people.filter(isExpected);
  const units = byParty
    ? balances.parties.map((party) => ({ share: party.share, counts: expected.some((person) => person.partyId === party.partyId) }))
    : balances.people.map((row) => ({ share: row.share, counts: expected.some((person) => person.id === row.personId) }));
  const sharing = units.filter((unit) => unit.share > 0);
  if (sharing.length < 2) return null;
  const amounts = sharing.map((unit) => unit.share);
  // The same but for the odd cents left over each time a cost is divided.
  const sharedCosts = view.data.expenses.filter((expense) => expense.currency === currency && isSpent(expense) && expense.split.method !== "none").length;
  if (Math.max(...amounts) - Math.min(...amounts) > sharedCosts) return null;
  const unit = 10 ** minorUnitDigits(currency);
  const about = money(Math.round(Math.max(...amounts) / unit) * unit, currency);
  const everyone = units.filter((one) => one.counts).length;
  if (sharing.length >= everyone) return byParty ? `About ${about} a ${view.words.party}.` : `About ${about} each.`;
  return byParty ? `About ${about} for each of the ${sharing.length} ${view.words.parties} sharing.` : `About ${about} for each of the ${sharing.length} people sharing.`;
}

function sentenceOf(view: MoneyView, work: WorkModel | null, offers: number): MoneyModel["sentence"] {
  const { summary } = view.money;
  const { currency } = summary;
  if (summary.entries === 0) {
    const ready = offers > 0 ? (offers === 1 ? " One thing you booked is ready to add." : ` ${offers} things you booked are ready to add.`) : "";
    return work
      ? { title: "Nothing spent yet.", lead: `Add what you spend as you go, and what can be claimed back adds up by itself. A booking’s price arrives here when you record it.${ready}` }
      : { title: "Nothing spent yet.", lead: `Add what things cost and who’s sharing them. We’ll work out who owes whom. A booking’s price arrives here when you record it.${ready}` };
  }

  const others = summary.otherCurrencies.filter((other) => other.spent > 0);
  const spentWords = listOf([...(summary.spent > 0 || others.length === 0 ? [money(summary.spent, currency)] : []), ...others.map((other) => money(other.spent, other.currency))]);
  const stillToCome = listOf([...(summary.planned > 0 ? [money(summary.planned, currency)] : []), ...summary.otherCurrencies.filter((other) => other.planned > 0).map((other) => money(other.planned, other.currency))]);
  const nothingPaid = summary.spent === 0 && others.length === 0;

  const lead: string[] = [];
  let title: string;
  if (nothingPaid) {
    title = "Nothing paid yet.";
    if (stillToCome) lead.push(`${stillToCome} is still to come.`);
  } else if (work && summary.budget !== null) {
    title = `${money(summary.spent, currency)} of ${money(summary.budget, currency)}.`;
  } else if (work) {
    title = `${spentWords} so far.`;
  } else {
    // Everything it has cost so far, paid or booked and still to pay: the amount the budget
    // counts, so the two add up. The next sentence says the two halves.
    const all = [{ currency, amount: summary.total }, ...summary.otherCurrencies.map((other) => ({ currency: other.currency, amount: other.spent + other.planned }))].filter((one) => one.amount > 0);
    title = `${listOf(all.map((one) => money(one.amount, one.currency)))} so far.`;
    if (stillToCome) lead.push(`${spentWords} paid, ${stillToCome} still to pay.`);
  }

  if (work) {
    if (summary.overBudget && summary.budgetLine) lead.push(`That’s ${summary.budgetLine}.`);
    if (!nothingPaid) lead.push(work.claimLine);
    if (others.length > 0 && summary.budget !== null) lead.push(`Plus ${listOf(others.map((other) => money(other.spent, other.currency)))} in other currencies.`);
  } else {
    // What each one sharing comes to: only where everything is in one currency, so one figure means something.
    const each = !nothingPaid && others.length === 0 ? shareLine(view) : null;
    if (each) lead.push(each);
    if (summary.budgetLine) lead.push(`${capitalize(summary.budgetLine)}.`);
  }
  return { title, lead: lead.length > 0 ? lead.join(" ") : null };
}

/**
 * Money for one plan, as its screens show it.
 *
 *   const model = moneyModel(view);
 */
export function moneyModel(view: MoneyView): MoneyModel {
  const routes = moneyRoutes(view.plan.id);
  const who = whoOf(view);
  const { summary } = view.money;

  // What needs a look, from the balances the view already worked out.
  const flags = new Map<string, string>();
  for (const balances of view.money.balances) {
    for (const problem of balances.problems) {
      flags.set(problem.expenseId, problem.problem === "exact_mismatch" ? "Its amounts no longer add up to the total" : "Someone it was split with is no longer on the list");
    }
    for (const loose of balances.unassigned) flags.set(loose.expenseId, "Not counted yet: say who paid");
  }

  const costs = [...view.data.expenses]
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
    .map((expense) => costOf(expense, view, who, routes, flags));
  const offers = offersOf(view, who, routes);
  const work = workOf(view, who);
  const canHaveBudget = !(view.plan.template === "work" && view.plan.workMode !== "event");

  return {
    routes,
    mode: view.template.money.mode,
    sentence: sentenceOf(view, work, offers.length),
    empty: costs.length === 0,
    costs,
    offers,
    settle: settleOf(view, who),
    work,
    budget:
      summary.budgetLine !== null
        ? {
            line: capitalize(summary.budgetLine),
            note: summary.planned > 0 ? `Counting ${money(summary.planned, summary.currency)} that isn’t paid yet.` : null,
            over: summary.overBudget,
          }
        : null,
    budgetOffered: summary.budget === null && canHaveBudget,
    wrapUp: view.plan.status === "past",
  };
}

// --- the cost form --------------------------------------------------------------------------------

/**
 * How a cost is shared, as the form asks it.
 *   all    everyone, the way this kind of plan usually shares (by household, or by person)
 *   each   on a plan that shares by household: everyone, by person instead, so a household of
 *          three pays three shares and someone on their own pays one
 *   some   only the households or people ticked
 *   exact  each household's or person's own amount
 *   none   nobody shares it (at work: the company covers it)
 *   keep   leave a split this form cannot say as it is (by shares, or by person among only some)
 */
export const SPLIT_MODES = ["all", "each", "some", "exact", "none", "keep"] as const;
export type SplitMode = (typeof SPLIT_MODES)[number];

/** A household, or a person, that can share a cost. */
export type ShareUnit = {
  /** A party's id on a plan that shares by household, a person's id otherwise. */
  id: string;
  /** "The Seattle Hartleys", "Tom", "Lydia (you)". */
  name: string;
  /** Who is in the household: "Ruth and Walt". */
  who: string | null;
  /** Still expected: part of "everyone" unless she says otherwise. */
  expected: boolean;
};

/** The answers the form starts from, all as the text a field holds. */
export type CostValues = {
  amount: string;
  currency: string;
  what: string;
  note: string;
  /** A person's id, or "company". */
  paidBy: string;
  date: string;
  /** A category key, or "" to have it guessed from what it was. */
  category: string;
  split: SplitMode;
  /** The ids of the units ticked for "some". */
  sharers: string[];
  /** Each unit's own amount for "exact", as typed. */
  exact: Record<string, string>;
  notPaid: boolean;
  /** At work: it can be claimed back. */
  claim: boolean;
  /** At work: where the claim stands. */
  status: "paid" | "submitted" | "reimbursed";
  attendees: string[];
};

export type CostFormContext = {
  planId: string;
  /** Set when changing a cost; left out when adding one. */
  expenseId?: string;
  /** Adding the price of something booked: the booking it belongs to. Left out for a cost typed by hand. */
  bookingId?: string;
  /** How many people share when it is split by person: everyone still coming. */
  headCount: number;
  mode: "shared" | "expense_report";
  planCurrency: string;
  currencies: { value: string; label: string }[];
  /** Who could have paid: "You" first, then everyone else; at work, "The company" too. */
  payers: { id: string; name: string }[];
  /** The households or people who can share it. */
  units: ShareUnit[];
  /** "household" / "households", or "person" / "people". */
  unitWord: { one: string; many: string };
  /** What "all" means on this plan, and the other ways, in the order to offer them. */
  splitChoices: { value: SplitMode; title: string; sub: string }[];
  categories: { value: string; label: string }[];
  /** Everyone on the list, for "who was there" at work. */
  people: { id: string; name: string }[];
  values: CostValues;
  hrefs: { list: Route; step1: Route; step2: Route };
};

/** The units of a plan: its households when it shares by household, otherwise its people. */
export function shareUnits(view: Pick<MoneyView, "data" | "template">): (ShareUnit & { personIds: string[] })[] {
  const who = whoOf(view);
  if (sharesByParty(view)) {
    return [...view.data.parties]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((party) => {
        const members = who.membersOf(party.id);
        const firsts = firstNames(members).map(curly);
        const name = curly(party.name);
        return { id: party.id, name, who: firsts.length > 0 && !saysAll(name, firsts) ? listOf(firsts) : null, expected: members.some(isExpected), personIds: members.map((member) => member.id) };
      })
      .filter((unit) => unit.personIds.length > 0);
  }
  const people = view.data.people;
  const sorted = [...people.filter((person) => person.id === who.you?.id), ...people.filter((person) => person.id !== who.you?.id)];
  return sorted.map((person) => ({ id: person.id, name: person.id === who.you?.id ? `${curly(person.name)} (you)` : curly(person.name), who: null, expected: isExpected(person), personIds: [person.id] }));
}

/** The people "everyone" stands for: whoever is still expected, or the whole list if nobody is. */
export function everyoneSharing(people: readonly Person[]): string[] {
  const expected = people.filter(isExpected);
  return (expected.length > 0 ? expected : people).map((person) => person.id);
}

/** The kind of cost a kind of booking is. */
export const BOOKING_CATEGORY: Record<BookingKind, ExpenseCategory> = { flight: "airfare", lodging: "lodging", car: "car_rental", ride: "rideshare_taxi", meal: "meals", shipment: "shipping" };

/** The way an existing split reads in the form: its mode, who is ticked, and each unit's own amount. */
function splitValues(expense: Pick<Expense, "split" | "amount" | "currency">, view: MoneyView, units: (ShareUnit & { personIds: string[] })[]): Pick<CostValues, "split" | "sharers" | "exact"> {
  const usual = units.filter((unit) => unit.expected).map((unit) => unit.id);
  const split: ExpenseSplit = expense.split;
  const known = new Set(view.data.people.map((person) => person.id));
  const parts = split.parts.filter((part) => known.has(part.personId));
  if (split.method === "none" || parts.length === 0) return { split: "none", sharers: usual, exact: {} };

  const touched = units.filter((unit) => unit.personIds.some((id) => parts.some((part) => part.personId === id))).map((unit) => unit.id);
  if (split.method === "exact") {
    const shares = splitExpense(expense, view.data.people).shares;
    const exact: Record<string, string> = {};
    for (const unit of units) {
      const amount = shares.filter((share) => unit.personIds.includes(share.personId)).reduce((sum, share) => sum + share.amount, 0);
      if (amount !== 0) exact[unit.id] = decimalAmount(amount, expense.currency);
    }
    return { split: "exact", sharers: touched, exact };
  }
  const own = sharesByParty(view) ? "by_party" : "equal";
  // By person, on a plan that shares by household: sayable when it is everyone who is coming.
  if (split.method === "equal" && own === "by_party") {
    const sharing = new Set(parts.map((part) => part.personId));
    const coming = everyoneSharing(view.data.people);
    const all = coming.length === sharing.size && coming.every((id) => sharing.has(id));
    return { split: all ? "each" : "keep", sharers: all ? usual : touched, exact: {} };
  }
  if (split.method !== own) return { split: "keep", sharers: touched, exact: {} };
  const everyone = touched.length === units.length || (usual.length === touched.length && usual.every((id) => touched.includes(id)));
  return { split: everyone ? "all" : "some", sharers: everyone ? usual : touched, exact: {} };
}

/**
 * What the cost form starts from: a new cost with the usual answers already chosen (she paid,
 * today, shared the way this kind of plan shares), the answers of a cost that exists, or with
 * `booking` the price of something booked, shared among the people that booking is for.
 *
 * `today` is today where she is (her home's date): a cost is dated the day she paid it, not by
 * the calendar of the place she is going. Left out, it is the plan view's own today.
 */
export function costFormContext(view: MoneyView, expense?: Expense, extra: { today?: LocalDate; booking?: Booking } = {}): CostFormContext {
  const routes = moneyRoutes(view.plan.id);
  const booking = !expense && extra.booking && isOfferable(extra.booking, view.data.expenses) ? extra.booking : undefined;
  const who = whoOf(view);
  const work = view.template.money.mode === "expense_report";
  const byParty = sharesByParty(view);
  const units = shareUnits(view);
  const usual = units.filter((unit) => unit.expected).map((unit) => unit.id);
  const count = usual.length || units.length;
  const unitWord = byParty ? { one: view.words.party, many: view.words.parties } : { one: "person", many: "people" };

  const others = view.data.people.filter((person) => person.id !== who.you?.id);
  const otherNames = firstNames(view.data.people);
  const fullOrFirst = (person: Person) => curly(otherNames[view.data.people.indexOf(person)] ?? person.name);
  const payers = [...(who.you ? [{ id: who.you.id, name: "You" }] : []), ...others.map((person) => ({ id: person.id, name: fullOrFirst(person) })), ...(work ? [{ id: "company", name: "The company" }] : [])];

  const allChoice = byParty
    ? { value: "all" as const, title: `Evenly, by ${view.words.party}`, sub: count === 1 ? `There’s one ${view.words.party} so far` : `Each of the ${count} ${view.words.parties} pays the same` }
    : { value: "all" as const, title: work ? "Split it evenly" : "Evenly, by person", sub: count === 1 ? "There’s one person so far" : `Each of the ${count} of you pays the same` };
  const heads = everyoneSharing(view.data.people).length;
  const eachChoice = { value: "each" as const, title: "Evenly, by person", sub: `Each of the ${heads} people pays the same, so a bigger ${view.words.party} pays more` };
  const someChoice = { value: "some" as const, title: byParty ? `Only some ${view.words.parties}` : "Only some of us", sub: "Tick who shares it" };
  const exactChoice = { value: "exact" as const, title: "Exact amounts", sub: byParty ? `Say what each ${view.words.party} owes` : "Say what each person owes" };
  const noneChoice = work
    ? { value: "none" as const, title: "The company covers it", sub: "Nobody owes anybody. Claim it back if you paid." }
    : { value: "none" as const, title: "Don’t split it", sub: "It stays with whoever paid" };
  // The usual answer first: the company at work, everyone everywhere else. With nobody else on
  // the list yet there is nobody to pick out or to give an amount to.
  const alone = units.length < 2;
  const splitChoices: CostFormContext["splitChoices"] = work
    ? alone
      ? [noneChoice]
      : [noneChoice, allChoice, someChoice, exactChoice]
    : alone
      ? [allChoice, noneChoice]
      : byParty && heads > units.length
        ? [allChoice, eachChoice, someChoice, exactChoice, noneChoice]
        : [allChoice, someChoice, exactChoice, noneChoice];

  const style = work ? "work" : "everyday";
  const categories = view.template.money.categories.map((category) => ({ value: category.key as string, label: category.label === "Lodging" ? "Stay" : category.label === "Car rental" ? "Car" : category.label }));
  if (expense && !categories.some((category) => category.value === expense.category)) categories.push({ value: expense.category, label: categoryLabel(expense.category, style) });

  const codes = [...new Set([view.plan.currency, ...(expense ? [expense.currency] : []), ...view.data.expenses.map((row) => row.currency), ...COMMON_CURRENCIES])];
  const currencies = codes.map((code) => ({ value: code, label: currencyName(code) }));

  let values: CostValues;
  if (expense) {
    const payer = expense.paidByPersonId && who.byId.has(expense.paidByPersonId) ? expense.paidByPersonId : work ? "company" : "";
    values = {
      amount: decimalAmount(expense.amount, expense.currency),
      currency: expense.currency,
      what: expense.merchant,
      note: expense.description ?? "",
      paidBy: payer,
      date: expense.date,
      category: expense.category,
      ...splitValues(expense, view, units),
      notPaid: expense.status === "planned",
      claim: expense.reimbursable,
      status: expense.status === "submitted" || expense.status === "reimbursed" ? expense.status : "paid",
      attendees: expense.attendeeIds.filter((id) => who.byId.has(id)),
    };
    if (values.split === "keep") {
      splitChoices.unshift({ value: "keep", title: "Leave it as it is", sub: capitalize(sharedWords(expense, view, who)) });
    } else if (!splitChoices.some((choice) => choice.value === values.split)) {
      // A way of sharing that is no longer offered (everyone else has left the list) is still the answer on record.
      const missing = [allChoice, eachChoice, someChoice, exactChoice, noneChoice].find((choice) => choice.value === values.split);
      if (missing) splitChoices.unshift(missing);
    }
  } else if (booking) {
    // The price of something booked: its own answers, shared among the people it is for.
    const payer = bookingPayer(booking, view.data.people);
    const split = bookingCostSplit(view.data, booking, view.now, payer);
    const kind = BOOKING_CATEGORY[booking.kind];
    const named = booking.vendorName ?? booking.title;
    values = {
      amount: decimalAmount(booking.priceAmount!, booking.priceCurrency!),
      currency: booking.priceCurrency!,
      what: named.slice(0, 120),
      note: booking.vendorName && booking.vendorName !== booking.title ? booking.title.slice(0, 300) : "",
      paidBy: payer ?? (work ? "company" : ""),
      date: extra.today ?? view.today,
      // Left to the booking's own kind when the short list has no word for it (a rental car is "Getting around").
      category: categories.some((category) => category.value === kind) ? kind : "",
      ...splitValues({ split, amount: booking.priceAmount!, currency: booking.priceCurrency! }, view, units),
      notPaid: !isSettled(booking),
      claim: view.template.money.reimbursable && payer !== null,
      status: "paid",
      attendees: [],
    };
    if (!currencies.some((currency) => currency.value === values.currency)) currencies.push({ value: values.currency, label: currencyName(values.currency) });
    if (!splitChoices.some((choice) => choice.value === values.split)) {
      const missing = [allChoice, eachChoice, someChoice, exactChoice, noneChoice].find((choice) => choice.value === values.split);
      if (missing) splitChoices.unshift(missing);
    }
  } else {
    values = {
      amount: "",
      currency: view.plan.currency,
      what: "",
      note: "",
      paidBy: who.you?.id ?? payers[0]?.id ?? "",
      date: extra.today ?? view.today,
      category: "",
      split: work ? "none" : "all",
      sharers: usual,
      exact: {},
      notPaid: false,
      claim: view.template.money.reimbursable,
      status: "paid",
      attendees: [],
    };
  }

  return {
    planId: view.plan.id,
    expenseId: expense?.id,
    bookingId: booking?.id,
    headCount: heads,
    mode: view.template.money.mode,
    planCurrency: view.plan.currency,
    currencies,
    payers,
    units: units.map(({ id, name, who: members, expected }) => ({ id, name, who: members, expected })),
    unitWord,
    splitChoices,
    categories,
    people: view.data.people.map((person) => ({ id: person.id, name: person.id === who.you?.id ? `${curly(person.name)} (you)` : curly(person.name) })),
    values,
    hrefs: { list: routes.list, step1: routes.add(1, booking?.id), step2: routes.add(2, booking?.id) },
  };
}

/** One cost in a sentence, for the top of its own screen: "$141.40 · you paid · Sat Dec 5". */
export function costSummary(expense: Expense, view: MoneyView): { what: string; line: string; shared: string; planned: boolean } {
  const who = whoOf(view);
  const work = view.template.money.mode === "expense_report";
  return {
    what: curly(expense.merchant),
    line: `${money(expense.amount, expense.currency)} · ${paidWords(expense, who, work)} · ${dayWords(expense.date)}`,
    shared: capitalize(sharedWords(expense, view, who)),
    planned: !isSpent(expense),
  };
}
