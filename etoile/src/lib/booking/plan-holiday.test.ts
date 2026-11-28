import { describe, expect, it } from "vitest";
import { actByFor } from "./act-by";
import { hartley, LAKESIDE_HOUSE, makeBooking, makePlan, NOW, ORLANDO, planData, SEATTLE } from "./fixtures/plan";
import { holidayPeriodTouching, planHolidayPeriod } from "./holiday-periods";

// planHolidayPeriod() is the one answer to "do this plan's dates touch a holiday". The book-by
// dates ask it; "things left" and the Heads up rules are handed the same answer.

const LISBON = { kind: "city" as const, name: "Lisbon", countryCode: "PT", tz: "Europe/Lisbon" };
const PORTO = { kind: "home" as const, name: "Porto", countryCode: "PT", tz: "Europe/Lisbon" };

describe("planHolidayPeriod", () => {
  it("is Christmas for the Hartleys, and nothing for an ordinary week", () => {
    expect(planHolidayPeriod(hartley())).toMatchObject({ id: "christmas-new-year", name: "Christmas", tag: "holiday week", anchor: "2026-12-25" });
    expect(planHolidayPeriod(planData({ plan: makePlan({ startDate: "2027-03-09", endDate: "2027-03-12" }) }))).toBeNull();
  });

  it("touches nothing while the plan has no dates, and reads one day when it has no last day", () => {
    expect(planHolidayPeriod(planData({ plan: makePlan({ startDate: null, endDate: null }) }))).toBeNull();
    expect(planHolidayPeriod(planData({ plan: makePlan({ startDate: "2026-11-26", endDate: null }) }))?.id).toBe("thanksgiving");
  });

  it("counts the US holidays when either end is in the United States, or says no country at all", () => {
    const thanksgiving = { startDate: "2026-11-25", endDate: "2026-11-29" };
    const there = (origin: typeof SEATTLE | typeof PORTO, destination: typeof ORLANDO | typeof LISBON | null) => planHolidayPeriod(planData({ plan: makePlan({ ...thanksgiving, origin, destination }) }))?.id ?? null;
    expect(there(SEATTLE, ORLANDO)).toBe("thanksgiving");
    expect(there(SEATTLE, LISBON)).toBe("thanksgiving");
    expect(there(PORTO, ORLANDO)).toBe("thanksgiving");
    // Lisbon to Porto over the last week of November is an ordinary week.
    expect(there(PORTO, LISBON)).toBeNull();
    // A place with no country on record is taken as the United States.
    expect(there({ ...PORTO, countryCode: undefined }, LISBON)).toBe("thanksgiving");
    expect(there(PORTO, null)).toBe("thanksgiving");
    // Christmas is busy everywhere.
    expect(planHolidayPeriod(planData({ plan: makePlan({ startDate: "2026-12-22", endDate: "2026-12-27", origin: PORTO, destination: LISBON }) }))?.id).toBe("christmas-new-year");
  });

  it("is what the book-by dates go by, unless they are handed another answer", () => {
    const data = hartley();
    const holiday = planHolidayPeriod(data);
    expect(actByFor("car", data, null, NOW).holiday).toEqual(holiday);
    expect(actByFor("flight", data, null, NOW).holiday).toEqual(holiday);
    // Handed the same answer, nothing changes; handed "no holiday", the ordinary dates come back.
    expect(actByFor("car", data, null, NOW, { holidayPeriod: () => holiday })).toEqual(actByFor("car", data, null, NOW));
    expect(actByFor("car", data, null, NOW, { holidayPeriod: () => null })).toMatchObject({ recommended: "2026-11-19", hard: "2026-12-12", holiday: null, line: "Book by Dec 12" });
    // And it is the plain window lookup, with the plan's own places deciding which holidays count.
    expect(holiday).toEqual(holidayPeriodTouching(data.plan.startDate!, data.plan.endDate, { unitedStates: true }));
  });
});

describe("a food order's own window", () => {
  const delivery = { at: "2026-12-19T23:00:00Z", tz: "America/New_York" };
  const groceries = (orderOpensOn?: string) =>
    makeBooking("meal", {
      id: "b-groceries",
      status: "planned",
      title: "Groceries",
      details: { mealType: "groceries", deliverToPlace: LAKESIDE_HOUSE, windowStart: delivery, list: [], ...(orderOpensOn ? { orderOpensOn } : {}) },
    });

  it("is the provider's usual one when the order records none", () => {
    const usual = actByFor("meal", hartley(), groceries(), NOW);
    expect(usual).toMatchObject({ opensOn: "2026-12-14", recommended: "2026-12-14", hard: "2026-12-18", line: "Order window opens Dec 14" });
    expect(usual.reason).toBe("Instacart takes orders 5 days ahead, so the window opens Dec 14. Order by Dec 18, the day before.");
  });

  it("is the day the order itself records when it has one, in the dates and in the words", () => {
    const own = actByFor("meal", hartley(), groceries("2026-12-12"), NOW);
    expect(own).toMatchObject({ opensOn: "2026-12-12", recommended: "2026-12-12", hard: "2026-12-18", line: "Order window opens Dec 12" });
    expect(own.reason).toBe("The order window opens Dec 12. Order by Dec 18, the day before.");
    // Once that day has come, it says when to order by.
    expect(actByFor("meal", hartley(), groceries("2026-12-12"), new Date("2026-12-13T18:00:00Z")).line).toBe("Order by Dec 18");
    // The same day as the usual one reads as the usual one.
    expect(actByFor("meal", hartley(), groceries("2026-12-14"), NOW).reason).toContain("Instacart takes orders 5 days ahead");
  });
});

describe("a plan is a holiday plan only when its dates take in the holiday", () => {
  const CHICAGO = { kind: "city" as const, name: "Chicago", countryCode: "US", tz: "America/Chicago" };
  const trip = (startDate: string, endDate: string) => planData({ plan: makePlan({ template: "work", workMode: "travel", destination: CHICAGO, origin: SEATTLE, startDate, endDate }) });
  const asked = new Date("2026-11-28T18:00:00Z");

  it("a Tuesday to Thursday trip that ends four days before Martin Luther King Jr. Day is an ordinary trip", () => {
    // MLK Day is Mon, Jan 18, 2027. The trip touches only the Thursday before the long weekend.
    const data = trip("2027-01-12", "2027-01-14");
    expect(planHolidayPeriod(data)).toBeNull();
    const flights = actByFor("flight", data, null, asked);
    expect(flights).toMatchObject({ recommended: "2026-11-28", hard: "2026-12-29", holiday: null, line: "Book by Nov 28" });
    expect(flights.reason).toBe("Book flights by Nov 28, about 6 weeks before you leave. After Dec 29 there is little left to choose from.");
  });

  it("a trip over the long weekend itself is a holiday plan, and says so truthfully", () => {
    const data = trip("2027-01-15", "2027-01-18");
    expect(planHolidayPeriod(data)).toMatchObject({ id: "mlk-day", includesHoliday: true });
    expect(actByFor("flight", data, null, asked).reason).toContain("Your dates include the Martin Luther King Jr. Day weekend, when everything goes early.");
    // Saturday alone is the weekend too; the Friday before it is not.
    expect(planHolidayPeriod(trip("2027-01-16", "2027-01-16"))?.id).toBe("mlk-day");
    expect(planHolidayPeriod(trip("2027-01-13", "2027-01-15"))).toBeNull();
  });

  it("the days around Thanksgiving and Christmas still count, in words that are true", () => {
    // Thu, Dec 17 to Sat, Dec 19, 2026: the rush before Christmas, without Christmas itself.
    const before = trip("2026-12-17", "2026-12-19");
    expect(planHolidayPeriod(before)).toMatchObject({ id: "christmas-new-year", includesHoliday: false });
    const dates = actByFor("flight", before, null, new Date("2026-10-01T18:00:00Z"));
    expect(dates.line).toBe("Book by Oct 18 (holiday week)");
    expect(dates.reason).toBe("Your dates are in the busy days around Christmas, when everything goes early. Book flights by Oct 18; after Nov 26 there is little left to choose from.");
    expect(planHolidayPeriod(hartley())).toMatchObject({ id: "christmas-new-year", includesHoliday: true });
    expect(planHolidayPeriod(trip("2026-11-23", "2026-11-24"))).toMatchObject({ id: "thanksgiving", includesHoliday: false });
    expect(planHolidayPeriod(trip("2026-11-25", "2026-11-27"))).toMatchObject({ id: "thanksgiving", includesHoliday: true });
  });
});
