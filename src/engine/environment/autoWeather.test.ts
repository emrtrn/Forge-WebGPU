import { describe, expect, test } from "vitest";
import { AUTO_WEATHER_DEFAULTS, nextAutoWeather, startAutoWeather, type AutoWeatherSettings } from "./autoWeather.ts";
import { WorldEnvironmentController } from "./worldEnvironmentController.ts";
import { SEASONS, type Season, type WeatherPreset } from "./worldEnvironment.ts";

const settings: AutoWeatherSettings = { ...AUTO_WEATHER_DEFAULTS, enabled: true, seed: 7 };

/** The weathers of a long run: preset, the seconds it stayed once reached, its intensity. */
function run(season: Season, count: number, over: Partial<AutoWeatherSettings> = {}) {
  const s = { ...settings, ...over };
  const state = startAutoWeather(s, 7, season, "clear");
  let current: WeatherPreset = "clear";
  const out: { preset: WeatherPreset; stay: number; intensity: number; bridge: boolean }[] = [];
  for (let i = 0; i < count; i += 1) {
    const change = nextAutoWeather(s, state, season, current);
    if (!change.weather) continue;
    current = change.weather.preset;
    out.push({ preset: current, stay: state.remaining - change.seconds, intensity: change.weather.intensity, bridge: state.next !== null });
  }
  return out;
}

describe("automatic weather", () => {
  test("each season: only its weathers, never twice in a row, within the durations, rain and snow between clouds", () => {
    for (const season of SEASONS) {
      const weathers = run(season, 2000);
      const seen = new Set(weathers.map(({ preset }) => preset));
      for (const preset of ["clear", "cloudy", "rain", "snow", "fog"] as const) expect(seen.has(preset), `${season} ${preset}`).toBe(settings[season][preset] > 0);
      weathers.forEach(({ preset, stay, intensity, bridge }, i) => {
        const before = weathers[i - 1]?.preset ?? "clear";
        expect(preset).not.toBe(before);
        const wet = (p: WeatherPreset) => p === "rain" || p === "snow";
        if (wet(preset) !== wet(before)) expect([preset, before]).toContain("cloudy");
        if (bridge) expect(stay).toBeCloseTo(45, 6);
        else {
          expect(stay).toBeGreaterThanOrEqual(180 - 1e-6);
          expect(stay).toBeLessThanOrEqual(480 + 1e-6);
        }
        expect(intensity).toBeGreaterThanOrEqual(0.4);
        expect(intensity).toBeLessThanOrEqual(1);
      });
    }
  });

  test("the season decides: summer is mostly clear, winter snows far more than it rains", () => {
    const share = (season: Season, preset: WeatherPreset) => {
      const weathers = run(season, 4000);
      const total = weathers.reduce((sum, w) => sum + w.stay, 0);
      return weathers.filter((w) => w.preset === preset).reduce((sum, w) => sum + w.stay, 0) / total;
    };
    expect(share("summer", "clear")).toBeGreaterThan(0.45);
    expect(share("summer", "rain")).toBeLessThan(share("autumn", "rain"));
    expect(share("winter", "snow")).toBeGreaterThan(3 * share("winter", "rain"));
  });

  test("a season with one weather, or none, stays as it is", () => {
    const none = { clear: 0, cloudy: 0, rain: 0, snow: 0, fog: 0 };
    expect(run("summer", 5, { summer: none })).toEqual([]);
    expect(run("summer", 5, { summer: { ...none, clear: 10 } })).toEqual([]);
    // Without cloudy weather rain follows a clear sky directly.
    expect(new Set(run("summer", 50, { summer: { ...none, clear: 1, rain: 1 } }).map(({ preset }) => preset))).toEqual(new Set(["clear", "rain"]));
  });
});

describe("automatic weather in the controller", () => {
  const create = (over: Partial<AutoWeatherSettings> = {}, season: Season = "autumn") => {
    const c = new WorldEnvironmentController();
    c.load({ season }, undefined, { ...settings, ...over });
    return c;
  };
  const log = (c: WorldEnvironmentController, seconds: number, dt: number) => {
    const out: string[] = [];
    let last = c.getState().weather;
    c.onChanged((state) => {
      if (state.weather === last) return;
      last = state.weather;
      out.push(`${last.preset}:${last.intensity.toFixed(6)}`);
    });
    for (let i = 0; i < Math.round(seconds / dt); i += 1) c.advance(dt);
    return out;
  };

  test("off: the weather stays; on: it changes over the transition time, the same at any step", () => {
    expect(log(create({ enabled: false }), 7200, 1)).toEqual([]);
    const fine = log(create(), 7200, 0.25);
    expect(fine.length).toBeGreaterThan(8);
    expect(log(create(), 7200, 60)).toEqual(fine);
    const c = create();
    c.advance(c.getAutoWeather().remaining);
    expect(c.getState()).toMatchObject({ weatherProgress: 0, weatherSeconds: 45, hour: 12, season: "autumn" });
  });

  test("the game's weather holds it, setAutoWeather(true) goes on; a weather the new season lacks leaves at once", () => {
    const c = create({}, "winter");
    expect(c.autoWeather).toBe(true);
    c.setWeather("snow", 0.8);
    expect(c.autoWeather).toBe(false);
    c.advance(5000);
    expect(c.getState().weather).toEqual({ preset: "snow", intensity: 0.8 });
    c.setAutoWeather(true);
    c.advance(1);
    expect(c.getState().weather.preset).toBe("snow");
    c.setSeason("summer");
    c.advance(1);
    expect(c.getState().weather.preset).not.toBe("snow");
    expect(c.getState().weatherProgress).toBeGreaterThan(0);
    void c.transitionWeather({ preset: "fog", seconds: 5 });
    expect(c.autoWeather).toBe(false);
  });

  test("a save goes on with the same weathers; one held by the game stays held", () => {
    const c = create();
    c.advance(1000);
    const saved = () => structuredClone({ ...c.getState(), surfaceTarget: c.getSurfaceTarget(), autoWeather: c.getAutoWeather() });
    const resumed = create({ seed: 99 });
    resumed.restore(saved());
    expect(resumed.getAutoWeather()).toEqual(c.getAutoWeather());
    expect(log(resumed, 5000, 1)).toEqual(log(c, 5000, 1));
    c.setWeather("rain");
    resumed.restore(saved());
    expect(resumed.autoWeather).toBe(false);
  });
});
