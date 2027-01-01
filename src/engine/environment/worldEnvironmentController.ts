// Ported from Forge WebGL engine/environment/worldEnvironmentController.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
// Added here (plan phase 3 step 7): the timed hour transition (`transitionTo`,
// timeTransition.ts), which `advance` runs; Forge's methods are unchanged
// apart from `setHour` / `load` ending a running transition. The timed season
// (vegetation plan PG2) and weather (plan phase W2, weatherTransition.ts)
// changes follow the same rules. With `weatherDrivesSurface` (plan phase W5)
// the live precipitation drives the surface (surfaceCondition.ts); without it
// 5a's independent targets and rates run exactly as before. Automatic weather
// (autoWeather.ts) picks the next weather while it runs; a weather the game
// asks for turns it off until `setAutoWeather(true)`. Automatic seasons
// (autoSeason.ts) follow the same rules.
import type { LayoutWorldEnvironment } from "./worldEnvironmentSettings.ts";
import type { WorldEnvironmentState } from "./environmentResolve.ts";
import { stateFromDefaults } from "./environmentResolve.ts";
import { AUTO_SEASON_DEFAULTS, seasonAfter, seasonStaySeconds, seasonTransitionSeconds, type AutoSeasonSettings } from "./autoSeason.ts";
import {
  advanceTimeTransition,
  startTimeTransition,
  transitionDone,
  transitionHour,
  type TimeTransition,
  type TimeTransitionRequest,
} from "./timeTransition.ts";
import { WorldClock } from "./worldClock.ts";
import { livePrecipitation } from "./precipitation.ts";
import { advanceWeatherProgress, startWeatherTransition, WEATHER_SHARES, type WeatherMix, type WeatherTransitionRequest } from "./weatherTransition.ts";
import { advanceSurfaceCondition, SEASON_MELT, seasonMeltScale, SURFACE_CONDITION_RATES, type Precipitation, type SeasonMelt, type SurfaceCondition, type SurfaceConditionRates } from "./surfaceCondition.ts";
import { advanceSurface, type SurfaceAmount } from "./surfaceAccumulation.ts";
import { AUTO_WEATHER_DEFAULTS, nextAutoWeather, startAutoWeather, weatherChance, type AutoWeatherSettings, type AutoWeatherState } from "./autoWeather.ts";
import {
  normalizeWorldEnvironment,
  resolveWorldEnvironment,
  SEASONS,
  WEATHER_PRESETS,
  type Season,
  type WeatherPreset,
} from "./worldEnvironment.ts";

/** A saved mix as the live one holds it: its positive shares only (a save lists all four). */
function sharesOf(mix: WeatherMix): WeatherMix {
  const out: Partial<Record<(typeof WEATHER_SHARES)[number], number>> = {};
  for (const share of WEATHER_SHARES) {
    const value = mix[share];
    if (value !== undefined && Number.isFinite(value) && value > 0) out[share] = Math.min(1, value);
  }
  return out;
}

/** The deepest snow any level may have, metres (plan phase W, HK4). */
export const SNOW_DEPTH_LIMIT = 2;

/** A level's surface settings the controller reads (the World Environment's `surface` group). */
export type SurfaceSettings = Partial<SurfaceConditionRates> & { readonly weatherDrivesSurface?: boolean; readonly lockSurface?: boolean; readonly seasonMelt?: SeasonMelt };

/** `level` follows the level's setting, `on` / `off` is the game's own choice over it. */
export type AutoMode = "level" | "on" | "off";

/** Automatic seasons as a save keeps them. `remaining` (simulation seconds) is 0 while they do not run. */
export interface SavedAutoSeason {
  readonly mode: AutoMode;
  readonly remaining: number;
}

/** Automatic weather as a save keeps it. `remaining` 0 while it does not run. */
export interface SavedAutoWeather {
  readonly mode: AutoMode;
  readonly rng: number;
  readonly remaining: number;
  readonly next: WeatherPreset | "none";
}

const RATE_KEYS = Object.keys(SURFACE_CONDITION_RATES) as (keyof SurfaceConditionRates)[];

/** The level's rates over the defaults (a missing or invalid one is the default; the deepest snow at most the limit). */
function surfaceRatesOf(settings: SurfaceSettings): SurfaceConditionRates {
  const rates = { ...SURFACE_CONDITION_RATES };
  for (const key of RATE_KEYS) {
    const value = settings[key];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) rates[key] = value;
  }
  rates.snowMaxDepth = Math.min(SNOW_DEPTH_LIMIT, rates.snowMaxDepth);
  return rates;
}

/**
 * What gameplay may ask of the World Environment at runtime (WES v0.3 §5.6).
 * A game module (Layer 3) changes weather or time through this; the engine
 * changes the weather on its own only while automatic weather is on.
 */
export interface WorldEnvironmentService {
  /** The live state; null when the level has no (visible) World Environment. */
  current(): Readonly<WorldEnvironmentState> | null;
  /** The live state; throws where `current` is null. */
  getState(): Readonly<WorldEnvironmentState>;
  /** What falls now: rain and snow, 0..1 each (none without a World Environment). */
  precipitation(): Readonly<Precipitation>;
  /** Jumps to the hour at once; ends a running transition (its promise resolves false). */
  setHour(hour: number): void;
  /**
   * Runs the hour forward to `hour` over `seconds` of simulation time, eased
   * in and out, then the hour stands still again (the event-based time of
   * day, plan phase 3 decision 8). An earlier hour crosses midnight; no
   * seconds jumps at once. Resolves true when the transition reached its
   * hour, false when a new transition, `setHour` or the level ending cut it
   * short, or when the level has no World Environment.
   */
  transitionTo(request: TimeTransitionRequest): Promise<boolean>;
  /** A timed transition is running. */
  readonly transitioning: boolean;
  /** Jumps to the season at once; ends a running season change (its promise resolves false). Turns automatic seasons off. */
  setSeason(season: Season): void;
  /**
   * Moves to `season` over `seconds` of simulation time (vegetation plan
   * §6.9: plants' leaves and colours follow the progress). Resolves true when
   * reached, false when cut short. No seconds, or the same season, sets it at once.
   * Turns automatic seasons off.
   */
  transitionSeason(request: { season: Season; seconds: number }): Promise<boolean>;
  /** Automatic seasons run: each season becomes the next by itself. */
  readonly autoSeason: boolean;
  /**
   * Turns automatic seasons on or off for this run, over the level's own
   * setting (its durations are used). On: the season shown stays its full
   * time first. `setSeason` and `transitionSeason` turn them off.
   */
  setAutoSeason(on: boolean): void;
  /** Sets the weather at once; ends a running weather change (its promise resolves false). Turns automatic weather off. */
  setWeather(preset: WeatherPreset, intensity?: number): void;
  /**
   * Moves to the weather (`intensity` 0..1, default 1) over `seconds` of
   * simulation time (plan phase W2): fog, clouds, sun, wind and precipitation
   * blend from where they are, eased in and out; rain and snow both fall
   * while one turns into the other. Resolves true when reached, false when a
   * new weather change, `setWeather` or the level ending cut it short, or
   * when the level has no World Environment. No seconds, or the weather
   * already shown, sets it at once. Turns automatic weather off.
   */
  transitionWeather(request: WeatherTransitionRequest): Promise<boolean>;
  /** Automatic weather runs: the weather changes by itself, by the season's chances. */
  readonly autoWeather: boolean;
  /**
   * Turns automatic weather on or off for this run, over the level's own
   * setting (its durations and chances are used). On: it goes on from the
   * weather shown, and leaves at once one the season does not have. Off: the
   * weather shown stays. `setWeather` and `transitionWeather` turn it off, so
   * a quest asks for its weather and calls this with true when it is done.
   */
  setAutoWeather(on: boolean): void;
  /** Sets amounts at once; snow coverage and wetness become their own targets. `snowDepth` is in metres. */
  setSurface(partial: Partial<SurfaceCondition>): void;
  /** Changes the target; accumulation/melt/wetting/drying use simulation seconds. Unused while the weather drives the surface. */
  setSurfaceTarget(partial: Partial<SurfaceAmount>): void;
  getSurfaceTarget(): Readonly<SurfaceAmount>;
  onChanged(listener: (state: Readonly<WorldEnvironmentState>) => void): () => void;
}

/**
 * The live World Environment of one level: the clock plus the season, weather
 * and surface state, started from the level defaults. Three-free and
 * shell-agnostic: the Play capability drives it with simulation time, and node
 * tests drive it directly. `revision` changes with every change of state, so a
 * renderer can skip unchanged frames.
 */
export class WorldEnvironmentController implements WorldEnvironmentService {
  private surfaceTarget: SurfaceAmount = { snowCoverage: 0, wetness: 0 };
  private surfaceRates: SurfaceConditionRates = { ...SURFACE_CONDITION_RATES };
  private seasonMelt: SeasonMelt = SEASON_MELT;
  private drivenByWeather = false;
  private locked = false;
  private clock: WorldClock | null = null;
  private state: WorldEnvironmentState | null = null;
  private readonly listeners = new Set<(state: Readonly<WorldEnvironmentState>) => void>();
  private stateRevision = 0;
  private transition: TimeTransition | null = null;
  private settle: ((reached: boolean) => void) | null = null;
  private settleSeason: ((reached: boolean) => void) | null = null;
  private settleWeather: ((reached: boolean) => void) | null = null;
  private autoSettings: AutoWeatherSettings = AUTO_WEATHER_DEFAULTS;
  private autoMode: AutoMode = "level";
  /** Null while automatic weather does not run. */
  private auto: AutoWeatherState | null = null;
  private autoRng = 0;
  private seasonSettings: AutoSeasonSettings = AUTO_SEASON_DEFAULTS;
  private seasonMode: AutoMode = "level";
  /** Simulation seconds until the next season; null while automatic seasons do not run. */
  private seasonLeft: number | null = null;
  private readonly random: () => number;

  /** `random` starts the automatic weather of a level without a seed of its own. */
  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** Starts from a level's actor; null (no actor, or a hidden one) leaves no state. */
  load(actor: LayoutWorldEnvironment | null | undefined, surface: SurfaceSettings = SURFACE_CONDITION_RATES, auto: AutoWeatherSettings = AUTO_WEATHER_DEFAULTS, seasons: AutoSeasonSettings = AUTO_SEASON_DEFAULTS): void {
    this.endTransition(false);
    this.endSeason(false);
    this.endWeather(false);
    this.clock = null;
    this.state = null;
    this.locked = false;
    this.auto = null;
    this.autoMode = "level";
    this.autoSettings = auto;
    this.seasonMode = "level";
    this.seasonSettings = seasons;
    this.seasonLeft = null;
    this.autoRng = auto.seed > 0 ? auto.seed >>> 0 : Math.floor(this.random() * 4294967296) >>> 0;
    this.stateRevision += 1;
    if (!actor) return;
    const env = resolveWorldEnvironment(normalizeWorldEnvironment(actor).environment);
    if (env.hidden) return;
    this.clock = new WorldClock(env.time.hour, env.time.dayLengthMinutes);
    this.state = stateFromDefaults(env);
    this.surfaceTarget = { snowCoverage: this.state.surface.snowCoverage, wetness: this.state.surface.wetness };
    this.surfaceRates = surfaceRatesOf(surface);
    this.seasonMelt = surface.seasonMelt ?? SEASON_MELT;
    this.drivenByWeather = surface.weatherDrivesSurface === true;
    this.locked = surface.lockSurface === true;
    if (auto.enabled) this.startAuto();
    if (seasons.enabled) this.seasonLeft = seasonStaySeconds(seasons);
    this.emit();
  }

  clear(): void {
    this.load(null);
  }

  /** Whether the level has an active World Environment. */
  get active(): boolean {
    return this.state !== null;
  }

  /** The clock is running (an active World Environment with a day length). */
  get running(): boolean {
    return this.clock !== null && this.clock.dayLength > 0;
  }

  get transitioning(): boolean {
    return this.transition !== null;
  }

  /** The level lets the weather drive the surface (`surface.weatherDrivesSurface`, plan phase W5). */
  get weatherDrivesSurface(): boolean {
    return this.state !== null && this.drivenByWeather;
  }

  get surfaceLocked(): boolean { return this.locked; }

  /** Freeze only time-driven surface changes. Manual edits and the weather clock stay live. */
  setSurfaceLocked(locked: boolean): void {
    if (!this.state || this.locked === locked) return;
    this.locked = locked;
    this.emit();
  }

  /** Turns the weather link on or off for this run (measurement, tests); the level's setting is read again on load. */
  setWeatherDrivesSurface(on: boolean): void {
    if (!this.state || this.drivenByWeather === on) return;
    this.drivenByWeather = on;
    this.emit();
  }

  get revision(): number {
    return this.stateRevision;
  }

  /** The live state, or null without an active World Environment. */
  current(): Readonly<WorldEnvironmentState> | null {
    return this.state;
  }

  /**
   * Advances by simulation seconds (already paused/scaled by `TimeControl`).
   * A running transition moves the hour; the clock's own day length waits
   * until it is done. Automatic weather and seasons split the step where they
   * change, so a long one (the editor's Simulate) runs the same weather.
   */
  advance(simulationSeconds: number): void {
    if (!Number.isFinite(simulationSeconds) || simulationSeconds <= 0) return;
    let left = simulationSeconds;
    for (;;) {
      const due = Math.min(this.auto?.remaining ?? Infinity, this.seasonLeft ?? Infinity);
      if (left < due) break;
      left -= due;
      this.countDown(due);
      if (due > 0) this.step(due);
      // The season first: the next weather is drawn from it.
      this.changeAutoSeason();
      this.changeAutoWeather();
    }
    if (!(left > 0)) return;
    this.countDown(left);
    this.step(left);
  }

  private countDown(seconds: number): void {
    if (this.auto) this.auto.remaining -= seconds;
    if (this.seasonLeft !== null) this.seasonLeft -= seconds;
  }

  private step(simulationSeconds: number): void {
    // What fell at the start of the step: with the end's, the surface sees the step's mean (a weather change moves it).
    const fellBefore = !this.locked && this.drivenByWeather ? livePrecipitation(this.state) : null;
    if (this.state && this.state.seasonProgress !== undefined && this.state.seasonProgress < 1) {
      const seconds = this.state.seasonSeconds ?? 0;
      const progress = seconds > 0 ? Math.min(1, this.state.seasonProgress + simulationSeconds / seconds) : 1;
      this.state = progress >= 1 ? this.arrived(this.state) : { ...this.state, seasonProgress: progress };
      this.emit();
      if (progress >= 1) this.endSeason(true);
    }
    if (this.state && this.state.weatherProgress !== undefined && this.state.weatherProgress < 1) {
      const progress = advanceWeatherProgress(this.state.weatherProgress, this.state.weatherSeconds ?? 0, simulationSeconds);
      this.state = progress >= 1 ? this.weatherArrived(this.state) : { ...this.state, weatherProgress: progress };
      this.emit();
      if (progress >= 1) this.endWeather(true);
    }
    if (this.state && fellBefore) {
      const fellAfter = livePrecipitation(this.state);
      const fell = { rain: (fellBefore.rain + fellAfter.rain) / 2, snow: (fellBefore.snow + fellAfter.snow) / 2 };
      const surface = advanceSurfaceCondition(this.state.surface, fell, this.surfaceRates, simulationSeconds, seasonMeltScale(this.seasonMelt, this.state));
      if (surface !== this.state.surface) {
        this.state = { ...this.state, surface };
        this.emit();
      }
    } else if (this.state && !this.locked) {
      const surface = advanceSurface(this.state.surface, this.surfaceTarget, this.surfaceRates, simulationSeconds);
      if (surface.snowCoverage !== this.state.surface.snowCoverage || surface.wetness !== this.state.surface.wetness) {
        const next = { ...this.state.surface, ...surface };
        if (!next.snowCoverage) next.freshSnow = next.snowThaw = next.snowAge = 0;
        this.state = { ...this.state, surface: next };
        this.emit();
      }
    }
    if (this.transition && this.clock && this.state) {
      this.transition = advanceTimeTransition(this.transition, simulationSeconds);
      const hour = transitionHour(this.transition);
      const done = transitionDone(this.transition);
      if (hour !== this.state.hour) {
        this.clock.setHour(hour);
        this.state = { ...this.state, hour: this.clock.hour };
        this.emit();
      }
      if (done) this.endTransition(true);
      return;
    }
    if (!this.clock || !this.state || !(this.clock.dayLength > 0)) return;
    const before = this.clock.hour;
    this.clock.advance(simulationSeconds);
    const hour = this.clock.hour;
    if (hour === before) return;
    this.state = { ...this.state, hour };
    this.emit();
  }

  getState(): Readonly<WorldEnvironmentState> {
    if (!this.state) throw new Error("world environment: the level has no active World Environment");
    return this.state;
  }

  precipitation(): Readonly<Precipitation> {
    return livePrecipitation(this.state);
  }

  setHour(hour: number): void {
    if (!this.clock || !this.state || !Number.isFinite(hour)) return;
    this.endTransition(false);
    this.clock.setHour(hour);
    this.state = { ...this.state, hour: this.clock.hour };
    this.emit();
  }

  transitionTo(request: TimeTransitionRequest): Promise<boolean> {
    if (!this.clock || !this.state || !Number.isFinite(request.hour)) return Promise.resolve(false);
    const next = startTimeTransition(this.state.hour, request);
    if (!next) {
      // No time or no distance: the hour is set at once, and that is reaching it.
      this.setHour(request.hour);
      return Promise.resolve(true);
    }
    this.endTransition(false);
    this.transition = next;
    return new Promise((resolve) => {
      this.settle = resolve;
    });
  }

  get autoSeason(): boolean {
    return this.seasonLeft !== null;
  }

  setAutoSeason(on: boolean): void {
    if (!this.state || on === this.autoSeason) return;
    this.seasonMode = on === this.seasonSettings.enabled ? "level" : on ? "on" : "off";
    this.seasonLeft = on ? seasonStaySeconds(this.seasonSettings) : null;
    this.emit();
  }

  /** Automatic seasons for a save, and the editor's read-out. */
  getAutoSeason(): SavedAutoSeason {
    return { mode: this.seasonMode, remaining: this.seasonLeft ?? 0 };
  }

  /** The game (or the editor's preview) chose a season itself. */
  private holdAutoSeason(): void {
    if (this.seasonLeft === null) return;
    this.seasonLeft = null;
    this.seasonMode = this.seasonSettings.enabled ? "off" : "level";
  }

  private changeAutoSeason(): void {
    if (this.seasonLeft === null || this.seasonLeft > 0 || !this.state) return;
    const seconds = seasonTransitionSeconds(this.seasonSettings);
    this.seasonLeft = seconds + seasonStaySeconds(this.seasonSettings);
    void this.moveSeason(seasonAfter(this.state.season), seconds);
  }

  setSeason(season: Season): void {
    if (!this.state || !SEASONS.includes(season)) return;
    this.holdAutoSeason();
    this.applySeason(season);
  }

  private applySeason(season: Season): void {
    if (!this.state) return;
    this.endSeason(false);
    this.state = this.arrived({ ...this.state, season });
    this.autoSeasonChanged();
    this.emit();
  }

  transitionSeason(request: { season: Season; seconds: number }): Promise<boolean> {
    if (!this.state || !SEASONS.includes(request.season)) return Promise.resolve(false);
    this.holdAutoSeason();
    return this.moveSeason(request.season, request.seconds);
  }

  private moveSeason(season: Season, seconds: number): Promise<boolean> {
    if (!this.state) return Promise.resolve(false);
    if (!(Number.isFinite(seconds) && seconds > 0) || (season === this.state.season && this.state.seasonProgress === undefined)) {
      this.applySeason(season);
      return Promise.resolve(true);
    }
    this.endSeason(false);
    this.state = { ...this.state, seasonFrom: this.state.season, season, seasonProgress: 0, seasonSeconds: seconds };
    this.autoSeasonChanged();
    this.emit();
    return new Promise((resolve) => {
      this.settleSeason = resolve;
    });
  }

  /** The state with its season reached (no change running). */
  private arrived(state: WorldEnvironmentState): WorldEnvironmentState {
    const { seasonFrom: _from, seasonProgress: _progress, seasonSeconds: _seconds, ...rest } = state;
    return rest;
  }

  private endSeason(reached: boolean): void {
    const settle = this.settleSeason;
    this.settleSeason = null;
    settle?.(reached);
  }

  get autoWeather(): boolean {
    return this.auto !== null;
  }

  setAutoWeather(on: boolean): void {
    if (!this.state || on === this.autoWeather) return;
    this.autoMode = on === this.autoSettings.enabled ? "level" : on ? "on" : "off";
    if (on) this.startAuto();
    else this.stopAuto();
    this.emit();
  }

  /** Automatic weather for a save, and the editor's read-out. */
  getAutoWeather(): SavedAutoWeather {
    return { mode: this.autoMode, rng: this.auto?.rng ?? this.autoRng, remaining: this.auto?.remaining ?? 0, next: this.auto?.next ?? "none" };
  }

  private startAuto(): void {
    if (this.state) this.auto = startAutoWeather(this.autoSettings, this.autoRng, this.state.season, this.state.weather.preset);
  }

  private stopAuto(): void {
    if (this.auto) this.autoRng = this.auto.rng;
    this.auto = null;
  }

  /** The game (or the editor's preview) chose a weather itself. */
  private holdAuto(): void {
    if (!this.auto) return;
    this.stopAuto();
    this.autoMode = this.autoSettings.enabled ? "off" : "level";
  }

  /** A weather the new season does not have leaves now, over the usual transition. */
  private autoSeasonChanged(): void {
    if (this.auto && this.state && weatherChance(this.autoSettings, this.state.season, this.state.weather.preset) === 0) this.auto.remaining = 0;
  }

  private changeAutoWeather(): void {
    if (!this.auto || !this.state) return;
    // A listener may have moved the change away while the step ran.
    if (this.auto.remaining > 0) return;
    const { weather, seconds } = nextAutoWeather(this.autoSettings, this.auto, this.state.season, this.state.weather.preset);
    if (weather) void this.moveWeather(weather, seconds);
  }

  setWeather(preset: WeatherPreset, intensity = 1): void {
    if (!this.state || !WEATHER_PRESETS.includes(preset) || !Number.isFinite(intensity)) return;
    this.holdAuto();
    this.applyWeather(preset, intensity);
  }

  private applyWeather(preset: WeatherPreset, intensity: number): void {
    if (!this.state) return;
    this.endWeather(false);
    this.state = { ...this.weatherArrived(this.state), weather: { preset, intensity: Math.min(1, Math.max(0, intensity)) } };
    this.emit();
  }

  transitionWeather(request: WeatherTransitionRequest): Promise<boolean> {
    const intensity = request.intensity ?? 1;
    if (!this.state || !WEATHER_PRESETS.includes(request.preset) || !Number.isFinite(intensity)) return Promise.resolve(false);
    this.holdAuto();
    return this.moveWeather({ preset: request.preset, intensity: Math.min(1, Math.max(0, intensity)) }, request.seconds);
  }

  private moveWeather(weather: WorldEnvironmentState["weather"], seconds: number): Promise<boolean> {
    if (!this.state) return Promise.resolve(false);
    const next = startWeatherTransition(this.state, weather, seconds);
    if (!next) {
      // No time, or already there: the weather is set at once, and that is reaching it.
      this.applyWeather(weather.preset, weather.intensity);
      return Promise.resolve(true);
    }
    this.endWeather(false);
    this.state = { ...this.state, ...next, weather };
    this.emit();
    return new Promise((resolve) => {
      this.settleWeather = resolve;
    });
  }

  /** The state with its weather reached (no change running). */
  private weatherArrived(state: WorldEnvironmentState): WorldEnvironmentState {
    const { weatherFrom: _from, weatherProgress: _progress, weatherSeconds: _seconds, ...rest } = state;
    return rest;
  }

  private endWeather(reached: boolean): void {
    const settle = this.settleWeather;
    this.settleWeather = null;
    settle?.(reached);
  }

  setSurface(partial: Partial<SurfaceCondition>): void {
    if (!this.state) return;
    const surface = { ...this.state.surface };
    if (partial.meltWater === undefined && (partial.wetness !== undefined || partial.puddleFill !== undefined)) surface.meltWater = 0;
    for (const key of ["snowCoverage", "wetness", "puddleFill", "meltWater", "snowDepth", "freshSnow", "snowThaw", "snowAge"] as const) {
      const value = partial[key];
      if (value !== undefined && Number.isFinite(value)) surface[key] = Math.min(key === "snowDepth" ? SNOW_DEPTH_LIMIT : 1, Math.max(0, value));
    }
    if (!surface.snowCoverage) surface.freshSnow = surface.snowThaw = surface.snowAge = 0;
    this.state = { ...this.state, surface };
    this.surfaceTarget = { snowCoverage: surface.snowCoverage, wetness: surface.wetness };
    this.emit();
  }

  setSurfaceTarget(partial: Partial<SurfaceAmount>): void {
    if (!this.state) return;
    for (const key of ["snowCoverage", "wetness"] as const) {
      const value = partial[key];
      if (value !== undefined && Number.isFinite(value)) this.surfaceTarget[key] = Math.min(1, Math.max(0, value));
    }
    this.emit();
  }

  getSurfaceTarget(): Readonly<SurfaceAmount> { return { ...this.surfaceTarget }; }

  /** A7: restore the common WES state; no elapsed time or historical effects. */
  restore(state: Omit<WorldEnvironmentState, "surface"> & { surface: Partial<SurfaceCondition>; surfaceTarget: SurfaceAmount; autoWeather?: SavedAutoWeather; autoSeason?: SavedAutoSeason }): void {
    this.setHour(state.hour);
    this.setSeason(state.season);
    // A season change saved mid-way goes on from where it was (no history replayed).
    if (this.state && state.seasonFrom !== undefined && (state.seasonProgress ?? 1) < 1 && (state.seasonSeconds ?? 0) > 0) {
      this.state = { ...this.state, seasonFrom: state.seasonFrom, seasonProgress: state.seasonProgress!, seasonSeconds: state.seasonSeconds! };
      this.emit();
    }
    this.setWeather(state.weather.preset, state.weather.intensity);
    // So does a weather change, from the mix it started at.
    if (this.state && state.weatherFrom !== undefined && (state.weatherProgress ?? 1) < 1 && (state.weatherSeconds ?? 0) > 0) {
      this.state = { ...this.state, weatherFrom: sharesOf(state.weatherFrom), weatherProgress: state.weatherProgress!, weatherSeconds: state.weatherSeconds! };
      this.emit();
    }
    this.setSurface({ freshSnow: 0, snowThaw: 0, snowAge: 0, meltWater: 0, ...state.surface });
    this.setSurfaceTarget(state.surfaceTarget);
    const seasons = state.autoSeason;
    if (this.state && seasons) {
      this.seasonMode = seasons.mode;
      const on = seasons.mode === "on" || (seasons.mode === "level" && this.seasonSettings.enabled);
      this.seasonLeft = !on ? null : seasons.remaining > 0 ? seasons.remaining : seasonStaySeconds(this.seasonSettings);
      this.emit();
    }
    const auto = state.autoWeather;
    if (!this.state || !auto) return;
    this.auto = null;
    this.autoMode = auto.mode;
    this.autoRng = auto.rng >>> 0;
    if (auto.mode === "on" || (auto.mode === "level" && this.autoSettings.enabled)) {
      if (auto.remaining > 0) this.auto = { rng: this.autoRng, remaining: auto.remaining, next: auto.next === "none" ? null : auto.next };
      else this.startAuto();
    }
    this.emit();
  }

  onChanged(listener: (state: Readonly<WorldEnvironmentState>) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private endTransition(reached: boolean): void {
    const settle = this.settle;
    this.transition = null;
    this.settle = null;
    settle?.(reached);
  }

  private emit(): void {
    this.stateRevision += 1;
    if (!this.state) return;
    for (const listener of this.listeners) listener(this.state);
  }
}
