// Automatic weather (user request 2026-12-16): the weather changes by itself,
// drawn from the season's chances. A pure, three-free module, not a Forge port.
// It only decides *which* weather comes next, how strong and when; the change
// itself is the timed weather transition (weatherTransition.ts), run by the
// WorldEnvironmentController on simulation time. The season and the hour
// never move by themselves.
//
// - A weather never follows itself, and stays between the shortest and the
//   longest duration; the likelier it is in the season, the longer it tends
//   to stay.
// - Rain and snow do not start from, or end in, a clear sky: the sky clouds
//   over for a while first (unless the season has no cloudy weather).
// - The random state is one uint32 in the live state, so a save goes on with
//   the same sequence, and a level with a fixed seed always plays the same.

import type { Season, WeatherPreset } from "./worldEnvironment.ts";
import type { WeatherSetting } from "./weatherTransition.ts";

/** Relative chance of each weather; only their ratio matters, 0 never comes. */
export type WeatherChances = Readonly<Record<WeatherPreset, number>>;

export interface AutoWeatherSettings {
  readonly enabled: boolean;
  /** How long a weather stays once reached, simulation minutes. */
  readonly minMinutes: number;
  readonly maxMinutes: number;
  /** Simulation seconds one weather takes to become the next. */
  readonly transitionSeconds: number;
  /** Weakest weather drawn, 0..1 (the strongest is 1). */
  readonly minIntensity: number;
  /** 0: another sequence every run. */
  readonly seed: number;
  readonly spring: WeatherChances;
  readonly summer: WeatherChances;
  readonly autumn: WeatherChances;
  readonly winter: WeatherChances;
}

/** The schema's defaults repeat these (a schema imports only core; a test keeps them equal). */
export const AUTO_WEATHER_DEFAULTS: AutoWeatherSettings = {
  enabled: false,
  minMinutes: 3,
  maxMinutes: 8,
  transitionSeconds: 45,
  minIntensity: 0.4,
  seed: 0,
  spring: { clear: 40, cloudy: 30, rain: 25, snow: 0, fog: 5 },
  summer: { clear: 65, cloudy: 23, rain: 10, snow: 0, fog: 2 },
  autumn: { clear: 25, cloudy: 33, rain: 30, snow: 0, fog: 12 },
  winter: { clear: 25, cloudy: 30, rain: 5, snow: 32, fog: 8 },
};

/** The live part: what a save keeps. */
export interface AutoWeatherState {
  /** uint32. */
  rng: number;
  /** Simulation seconds until the next change. */
  remaining: number;
  /** The weather the clouds are gathering for (or clearing to); null: drawn at the change. */
  next: WeatherPreset | null;
}

export interface AutoWeatherChange {
  /** The weather to move to; null: the season offers no other. */
  readonly weather: WeatherSetting | null;
  readonly seconds: number;
}

/** The clouds before and after rain or snow stay this share of the shortest duration. */
const CLOUD_BRIDGE_SHARE = 0.25;
/** A weather stays at least this long whatever the settings, seconds. */
const MIN_STAY_SECONDS = 1;
const PRESETS: readonly WeatherPreset[] = ["clear", "cloudy", "rain", "snow", "fog"];

const positive = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);
const falls = (preset: WeatherPreset): boolean => preset === "rain" || preset === "snow";

/** One mulberry32 draw, 0..1; moves the state on. */
function draw(state: AutoWeatherState): number {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** The weather's part of the season's chances, 0..1. */
export function weatherChance(settings: AutoWeatherSettings, season: Season, preset: WeatherPreset): number {
  const total = PRESETS.reduce((sum, key) => sum + positive(settings[season][key]), 0);
  return total > 0 ? positive(settings[season][preset]) / total : 0;
}

function staySeconds(settings: AutoWeatherSettings, state: AutoWeatherState, season: Season, preset: WeatherPreset): number {
  const min = positive(settings.minMinutes) * 60;
  const max = Math.max(min, positive(settings.maxMinutes) * 60);
  // u^(1/m - 1) has the mean m: rare weathers lean to the shortest stay, common ones to the longest.
  const mean = 0.2 + 0.6 * weatherChance(settings, season, preset);
  return Math.max(MIN_STAY_SECONDS, min + (max - min) * draw(state) ** (1 / mean - 1));
}

function drawWeather(settings: AutoWeatherSettings, state: AutoWeatherState, season: Season, current: WeatherPreset): WeatherPreset | null {
  const options = PRESETS.filter((preset) => preset !== current && positive(settings[season][preset]) > 0);
  if (options.length === 0) return null;
  let at = draw(state) * options.reduce((sum, preset) => sum + settings[season][preset], 0);
  for (const preset of options) {
    at -= settings[season][preset];
    if (at < 0) return preset;
  }
  return options.at(-1)!;
}

/** Starts from the weather shown: it stays its time first, unless the season does not have it. */
export function startAutoWeather(settings: AutoWeatherSettings, rng: number, season: Season, current: WeatherPreset): AutoWeatherState {
  const state: AutoWeatherState = { rng: rng >>> 0, remaining: 0, next: null };
  if (weatherChance(settings, season, current) > 0) state.remaining = staySeconds(settings, state, season, current);
  return state;
}

/** The change due now; moves `state` on to the following one (`remaining` is always > 0 after it). */
export function nextAutoWeather(settings: AutoWeatherSettings, state: AutoWeatherState, season: Season, current: WeatherPreset): AutoWeatherChange {
  const seconds = positive(settings.transitionSeconds);
  // The weather the clouds gathered for, unless the season changed meanwhile and does not have it.
  const gathered = state.next !== null && state.next !== current && weatherChance(settings, season, state.next) > 0 ? state.next : null;
  state.next = null;
  const target = gathered ?? drawWeather(settings, state, season, current);
  if (target === null) {
    state.remaining = staySeconds(settings, state, season, current);
    return { weather: null, seconds: 0 };
  }
  const bridged = current !== "cloudy" && target !== "cloudy" && falls(current) !== falls(target) && weatherChance(settings, season, "cloudy") > 0;
  const preset = bridged ? "cloudy" : target;
  const floor = Math.min(1, positive(settings.minIntensity));
  const intensity = preset === "clear" ? 1 : floor + (1 - floor) * draw(state);
  if (bridged) state.next = target;
  state.remaining = seconds + (bridged
    ? Math.max(MIN_STAY_SECONDS, positive(settings.minMinutes) * 60 * CLOUD_BRIDGE_SHARE)
    : staySeconds(settings, state, season, preset));
  return { weather: { preset, intensity }, seconds };
}
