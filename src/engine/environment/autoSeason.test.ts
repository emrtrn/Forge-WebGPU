import { describe, expect, test } from "vitest";
import { AUTO_SEASON_DEFAULTS, type AutoSeasonSettings } from "./autoSeason.ts";
import { AUTO_WEATHER_DEFAULTS } from "./autoWeather.ts";
import { WorldEnvironmentController } from "./worldEnvironmentController.ts";
import type { Season } from "./worldEnvironment.ts";

const seasons: AutoSeasonSettings = { enabled: true, seasonMinutes: 10, transitionSeconds: 60 };
const weather = { ...AUTO_WEATHER_DEFAULTS, enabled: true, seed: 7 };
const create = (over: Partial<AutoSeasonSettings> = {}, season: Season = "spring", autoWeather = AUTO_WEATHER_DEFAULTS) => {
  const c = new WorldEnvironmentController();
  c.load({ season }, undefined, autoWeather, { ...seasons, ...over });
  return c;
};

describe("automatic seasons", () => {
  test("off by default; on: the seasons follow in order, each its length after a timed change; the hour stands still", () => {
    expect(AUTO_SEASON_DEFAULTS.enabled).toBe(false);
    const still = create({ enabled: false });
    still.advance(1e5);
    expect(still.getState().season).toBe("spring");

    const c = create();
    c.advance(599);
    expect(c.getState().season).toBe("spring");
    c.advance(31);
    expect(c.getState()).toMatchObject({ seasonFrom: "spring", season: "summer", hour: 12 });
    expect(c.getState().seasonProgress).toBeCloseTo(0.5, 9);
    c.advance(30);
    expect(c.getState().seasonProgress).toBeUndefined();
    for (const season of ["autumn", "winter", "spring"] as const) {
      c.advance(660);
      expect(c.getState().season).toBe(season);
      expect(c.getState().seasonProgress).toBeUndefined();
    }
  });

  test("the game's season holds them, setAutoSeason(true) goes on; a save goes on where it was", () => {
    const c = create();
    c.advance(630);
    const saved = () => structuredClone({ ...c.getState(), surfaceTarget: c.getSurfaceTarget(), autoSeason: c.getAutoSeason() });
    const resumed = create();
    resumed.restore(saved());
    expect(resumed.getState()).toEqual(c.getState());
    expect(resumed.getAutoSeason()).toEqual(c.getAutoSeason());

    void c.transitionSeason({ season: "winter", seconds: 5 });
    expect(c.autoSeason).toBe(false);
    c.advance(5000);
    expect(c.getState().season).toBe("winter");
    resumed.restore(saved());
    expect(resumed.autoSeason).toBe(false);
    c.setAutoSeason(true);
    c.advance(600);
    expect(c.getState().season).toBe("spring");
  });

  test("with automatic weather: the same year at any step, and every weather belongs to its season", () => {
    const year = (dt: number): string[] => {
      const c = create({}, "autumn", weather);
      const out: string[] = [];
      c.onChanged((state) => {
        const entry = `${state.season} ${state.weather.preset}`;
        if (out.at(-1) !== entry) out.push(entry);
      });
      for (let t = 0; t < 4 * 660; t += dt) c.advance(dt);
      return out;
    };
    expect(year(60)).toEqual(year(0.25));
    const c = create({}, "autumn", weather);
    for (let t = 0; t < 40 * 660; t += 1) {
      c.advance(1);
      const { season, weather: shown } = c.getState();
      expect(weather[season][shown.preset], `${season} ${shown.preset}`).toBeGreaterThan(0);
    }
  });
});
