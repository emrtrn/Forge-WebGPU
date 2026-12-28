// PRE-13e: which layer the river ecosystem's cost comes from at the route's stations, `npm run measure:river-ecosystem
// -- -g "river layers"`. One page, each role's batches hidden in turn between blocks with everything; nothing compiles.
// `FORGE_RIVER_LAYERS=M60,M35` picks stations. Record: render-refs/runs/<stamp>-river-layers-<profile>.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { watchGpuClock } from "./gpuClock.ts";
import { installGpuMemory } from "./gpuMemory.ts";
import { settle } from "./lakeMeasurePage.ts";
import { pick } from "./measureLength.ts";
import { RENDER_REFS } from "./renderPaths.ts";
import { RIVER_PROFILES, riverLevel } from "./riverEcosystemScene.ts";
import { STATIONS } from "./riverRoute.ts";
import { layerCosts, layerGroups, prove, watch } from "./riverScalePage.ts";
import { git, openSmokeLevel } from "./smokePage.ts";

const LAPS = pick(2, 6), WARM = pick(5, 10), FRAMES = pick(12, 40);
const wanted = process.env.FORGE_RIVER_LAYERS?.split(",") ?? ["M60", "M35"];

for (const profile of RIVER_PROFILES) test(`river layers 11 ${profile}`, async ({ page }) => {
  test.setTimeout(wanted.length * 600_000);
  const errors: string[] = [], date = new Date().toISOString(), clock = watchGpuClock();
  watch(page, profile, errors);
  await installGpuMemory(page);
  await openSmokeLevel(page, riverLevel(11, profile, "full"), STATIONS[0]!);
  await prove(page);
  const stations: Record<string, object> = {};
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  const file = join(RENDER_REFS, "runs", `${date.replace(/[:.]/g, "-")}-river-layers-${profile}.json`);
  for (const station of STATIONS.filter(({ id }) => wanted.includes(id))) {
    await settle(page, station);
    const roles = stations[station.id] = await layerCosts(page, layerGroups([profile]), LAPS, WARM, FRAMES, clock);
    console.log(`${profile} ${station.id}, ms with the layer less without it, median (range over ${LAPS} laps)`);
    const show = ({ median, min, max }: { median: number; min: number; max: number }) => `${median} (${min}..${max})`;
    console.table(roles.map(({ role, batches, gpuP50, gpuP95, submitP50, draws, equalClock }) => ({ role, batches, gpuP50: show(gpuP50), gpuP95: show(gpuP95),
      equalClock: equalClock.map(({ mhz, p50, p95 }) => `${mhz} MHz ${p50} / ${p95}`).join(", "), submitP50: show(submitP50), draws })));
    // Station by station: a run cut short keeps what it measured.
    writeFileSync(file, `${JSON.stringify({ date, commit: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain"]) !== "", profile, laps: LAPS, frames: FRAMES, stations, errors }, null, 1)}\n`);
  }
  clock.stop();
  console.log(`record: ${file}`);
  expect(errors).toEqual([]);
});
