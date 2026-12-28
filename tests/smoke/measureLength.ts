// How long a river measurement may run. Its headed Chrome and the GPU take the whole computer, so a run is short by
// default and cut at ten minutes; `FORGE_MEASURE_FULL=1` asks for every lap, stage and view (up to an hour a test).
// Three laps of 15 frames gave most of the PRE-13 route's costs within 0.2 ms of six laps of 40; read a cost whose
// laps disagree at an equal clock (gpuClock.ts).
export const FULL = process.env.FORGE_MEASURE_FULL === "1";
export const pick = <T>(short: T, full: T): T => (FULL ? full : short);
/** Playwright's `globalTimeout`: 0 is none. */
export const RUN_LIMIT_MS = pick(600_000, 0);
