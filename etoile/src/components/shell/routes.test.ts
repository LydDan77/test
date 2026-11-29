import { describe, expect, it } from "vitest";
import { standsAlone, tabFor, TABS } from "./routes";

describe("the five tabs", () => {
  it("are Home, Trips, New, Heads up, You, in that order", () => {
    expect(TABS.map((tab) => tab.label)).toEqual(["Home", "Trips", "New", "Heads up", "You"]);
    expect(TABS.map((tab) => tab.href)).toEqual(["/", "/plans", "/plans/new", "/heads-up", "/you"]);
    expect(TABS.find((tab) => tab.key === "new")?.longLabel).toBe("Plan something new");
  });
});

describe("tabFor", () => {
  it.each([
    ["/", "home"],
    ["/?from=next", "home"],
    ["/plans", "trips"],
    ["/plans/abc123", "trips"],
    ["/plans/abc123/car", "trips"],
    ["/plans/new", "new"],
    ["/plans/new?template=trip", "new"],
    ["/heads-up", "heads-up"],
    ["/you", "you"],
    ["/you/sky", "you"],
  ] as const)("%s belongs to %s", (pathname, tab) => {
    expect(tabFor(pathname)).toBe(tab);
  });

  it("a page outside the app belongs to no tab", () => {
    expect(tabFor("/sign-in")).toBeNull();
    expect(tabFor("/hartley-christmas")).toBeNull();
    expect(tabFor("/dev/kit")).toBeNull();
  });
});

describe("standsAlone", () => {
  it("a tool inside a trip has no tabs", () => {
    expect(standsAlone("/plans/abc123/car")).toBe(true);
    expect(standsAlone("/plans/abc123/car?step=2")).toBe(true);
    expect(standsAlone("/plans/abc123/people/new")).toBe(true);
    expect(standsAlone("/plans/abc123/settings")).toBe(true);
  });

  it("a tab and a trip keep them", () => {
    for (const pathname of ["/", "/plans", "/plans/abc123", "/plans/new", "/plans/new/details", "/heads-up", "/you", "/you/sky"]) {
      expect(standsAlone(pathname), pathname).toBe(false);
    }
  });
});
