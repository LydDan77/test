import { describe, expect, it } from "vitest";
import { forecastWords, packingList, typicalWords } from "./weather-words";

const day = (date: string, high: number, low: number, sky = "clear", chance: number | null = 10, snowfall: number | null = 0) => ({ date, high, low, precipitationChance: chance, snowfall, condition: { code: 0, label: sky, sky: sky as never } });

describe("packingList", () => {
  it("goes from sunscreen to the warmest coat as it gets colder", () => {
    expect(packingList({ high: 86, low: 70, rain: false, snow: false })).toEqual(["light clothes, sunscreen and a hat"]);
    expect(packingList({ high: 74, low: 55, rain: false, snow: false })).toEqual(["short sleeves for the day", "a layer for the evenings"]);
    expect(packingList({ high: 60, low: 45, rain: true, snow: false })).toEqual(["long sleeves and a light jacket", "a rain jacket or an umbrella"]);
    expect(packingList({ high: 30, low: 18, rain: false, snow: true })).toEqual(["a winter coat, a hat and gloves", "waterproof boots"]);
    expect(packingList({ high: 10, low: -5, rain: false, snow: true })).toEqual(["your warmest coat, a hat, gloves and boots"]);
  });
});

describe("forecastWords", () => {
  it("says the usual high and low, names a rainy day, and packs for it", () => {
    const words = forecastWords([day("2026-12-19", 74, 55), day("2026-12-20", 76, 57), day("2026-12-21", 71, 52, "rain", 80)], "imperial");
    expect(words).toEqual({
      line: "Highs around 74°, lows around 55°. Rain is likely on Mon Dec 21.",
      pack: "Pack short sleeves for the day, a layer for the evenings and a rain jacket or an umbrella.",
    });
  });

  it("counts the days when rain is likely on many of them, and says when it only covers the start", () => {
    const days = [day("2026-12-19", 60, 50, "rain", 70), day("2026-12-20", 61, 50, "rain", 70), day("2026-12-21", 62, 51, "drizzle", 60), day("2026-12-22", 63, 50)];
    expect(forecastWords(days, "imperial", { partial: true })?.line).toBe("Highs around 62°, lows around 50°. Rain is likely on 3 of the 4 days. That covers the first 4 days; we’ll know the rest closer to the time.");
  });

  it("packs by the real temperature when the numbers are in Celsius", () => {
    const words = forecastWords([day("2026-07-01", 31, 22), day("2026-07-02", 30, 21)], "metric");
    expect(words?.line).toBe("Highs around 31°, lows around 22°. No rain in the forecast.");
    expect(words?.pack).toBe("Pack light clothes, sunscreen and a hat.");
  });

  it("says snow when it is going to snow, and nothing when the days have no numbers", () => {
    expect(forecastWords([day("2026-01-10", 28, 15, "snow", 80, 3)], "imperial")?.line).toContain("Snow is likely on Sat Jan 10.");
    expect(forecastWords([{ ...day("2026-01-10", 0, 0), high: null, low: null }], "imperial")).toBeNull();
    expect(forecastWords([], "imperial")).toBeNull();
  });
});

describe("typicalWords", () => {
  it("says “usually”, never “will”", () => {
    const words = typicalWords({ high: 72.6, low: 51.8, typicalWetDays: 2, days: 9, coldestLow: 40, units: "imperial" }, "Orlando");
    expect(words.line).toBe("Orlando is usually about 73° by day and 52° at night on these dates. It usually rains on about 2 days in 9.");
    expect(words.pack).toBe("Pack short sleeves for the day and a layer for the evenings.");
    expect(typicalWords({ high: 95, low: 80, typicalWetDays: 0, days: 5, coldestLow: 75, units: "imperial" }, "Phoenix").line).toContain("It rarely rains then.");
  });

  it("says snow when it is too cold to rain (finding F41)", () => {
    // Duluth at Christmas: below freezing all day. What falls is snow, and the suitcase says so.
    const frozen = typicalWords({ high: 22, low: 6, typicalWetDays: 1, days: 6, coldestLow: -4, units: "imperial" }, "Duluth");
    expect(frozen.line).toBe("Duluth is usually about 22° by day and 6° at night on these dates. It usually snows on about 1 day in 6.");
    expect(frozen.pack).toBe("Pack your warmest coat, a hat, gloves and boots.");
    expect(frozen.pack).not.toContain("umbrella");
    // Around freezing it can be either.
    expect(typicalWords({ high: 41, low: 29, typicalWetDays: 3, days: 6, coldestLow: 20, units: "imperial" }, "Denver").line).toContain("It usually rains or snows on about 3 days in 6.");
    // The same in Celsius: the rule is about the weather, not the unit.
    expect(typicalWords({ high: -5, low: -14, typicalWetDays: 0, days: 6, coldestLow: -20, units: "metric" }, "Duluth").line).toContain("It rarely snows then.");
  });
});
