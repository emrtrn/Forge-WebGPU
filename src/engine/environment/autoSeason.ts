// Automatic seasons (user request 2026-12-16): spring, summer, autumn and
// winter follow each other by themselves. A pure, three-free module, not a
// Forge port. The change is the timed season transition of the
// WorldEnvironmentController, on simulation time; the hour never moves.

import { SEASONS, type Season } from "./worldEnvironment.ts";

export interface AutoSeasonSettings {
  readonly enabled: boolean;
  /** How long a season stays once reached, simulation minutes. */
  readonly seasonMinutes: number;
  /** Simulation seconds one season takes to become the next. */
  readonly transitionSeconds: number;
}

/** The schema's defaults repeat these (a schema imports only core; a test keeps them equal). */
export const AUTO_SEASON_DEFAULTS: AutoSeasonSettings = { enabled: false, seasonMinutes: 30, transitionSeconds: 120 };

const positive = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);

/** Simulation seconds a reached season stays; never 0. */
export const seasonStaySeconds = (settings: AutoSeasonSettings): number => Math.max(1, positive(settings.seasonMinutes) * 60);
export const seasonTransitionSeconds = (settings: AutoSeasonSettings): number => positive(settings.transitionSeconds);
export const seasonAfter = (season: Season): Season => SEASONS[(SEASONS.indexOf(season) + 1) % SEASONS.length]!;
