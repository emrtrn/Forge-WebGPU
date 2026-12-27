// PRE-15: npm run measure:river-ecosystem -- -g "river seasons"
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gpuMemory } from "./gpuMemory.ts";
import { evaluate, frames, settle, type Frame, type Pose } from "./lakeMeasurePage.ts";
import { RIVER_SEASON_LEVELS, type RiverSeasonLevel } from "./riverEcosystemScene.ts";
import { RIVER_CAMERA } from "./riverReference.ts";
import { riverCloseups } from "./riverSeasonsCloseups.ts";
import { plainFrameCost, recordRiverSeasons, riverDrawCounts, riverEnvironment, riverLayerGroups, riverPlacement, setRiverSeason } from "./riverSeasonsPage.ts";
import {
  changedPixelShare, CLEAR_RGB_DELTA, decodeSeasonShot, RIVER_SEASON_CANDIDATES, RIVER_SEASON_STATES,
  riverPose, riverSeasonKey, riverSeasonPoses, writeRiverCloseupShots, writeRiverSeasonGallery, type RiverSeasonState,
} from "./riverSeasonsShots.ts";

const WARM = 60, SEASON_SECONDS = 2, CYCLES = 3, COST_SAMPLES = 90;
const [SUMMER, , WINTER, SNOW] = RIVER_SEASON_STATES;
const STREAM = { profile: "VegetatedStream", seed: 37687 } as const;
const WETLAND = { profile: "WetlandRiver", seed: 37687 } as const;
const FOREST = { profile: "ForestCreek", seed: 37687 } as const;

function selection<T extends string>(name: string, all: readonly T[]): ReadonlySet<string> {
  const values = process.env[name]?.split(",").map((value) => value.trim()).filter(Boolean);
  if (!values?.length) return new Set(all);
  const unknown = values.filter((value) => !all.some((entry) => entry === value));
  if (unknown.length) throw new Error(`Unknown ${name}: ${unknown.join(", ")}. Choose from ${[...new Set(all)].join(", ")}.`);
  return new Set(values);
}

const profiles = selection("FORGE_PRE15_PROFILES", RIVER_SEASON_LEVELS.map(({ profile }) => profile));
const states = selection("FORGE_PRE15_STATES", RIVER_SEASON_STATES.map(({ id }) => id));

async function observeLook(page: Page, target: RiverSeasonState, layers: ReturnType<typeof riverLayerGroups>, closeup: boolean) {
  await setRiverSeason(page, target);
  if (closeup) {
    // Warm the image while holding wave and wind time for the pixel comparison.
    await evaluate(page, async (dev, warm) => {
      for (let i = 0; i < warm; i += 1) {
        if (!(await dev.step(0, false)).ran) throw new Error("Skipped a close-up frame");
      }
    }, WARM);
  } else {
    await frames(page, WARM, 0);
  }
  const environment = await riverEnvironment(page);
  const placement = await riverPlacement(page);
  const draws = await riverDrawCounts(page, layers);
  return { environment, placement, draws };
}

for (const fixture of RIVER_SEASON_LEVELS.filter(({ profile }) => profiles.has(profile))) {
  const { profile, seed } = fixture;
  test(`river seasons looks ${profile} ${seed}`, async ({ page }) => {
    const views = riverSeasonPoses(fixture);
    const reference = views.at(-1)!;
    const key = riverSeasonKey(fixture);
    const layers = riverLayerGroups(profile);
    type Observation = Awaited<ReturnType<typeof observeLook>>;
    type Shot = Observation & { state: string; shot: string; changedPixelShare?: number };
    const poses: { pose: Pose; closeup: boolean; summer: Observation; shots: Shot[] }[] = [];
    const closeups: Awaited<ReturnType<typeof riverCloseups>> = [];
    try {
      await recordRiverSeasons(`looks-${key}`, {
        profile, seed, layers, poses, closeups, reference, warmFrames: WARM, clearRgbDelta: CLEAR_RGB_DELTA,
      }, async (open) => {
        await open(page, fixture, reference);
        await setRiverSeason(page, SUMMER);
        await settle(page, reference);
        closeups.push(...await riverCloseups(page, fixture, reference, layers));
        const targets = [
          ...views.map((pose) => ({ pose, closeup: false })),
          ...closeups.flatMap((entry) => entry.status === "found" ? [{ pose: entry.pose, closeup: true }] : []),
        ];
        const canvas = page.getByTestId("forge-canvas");
        for (const { pose, closeup } of targets) {
          await setRiverSeason(page, SUMMER);
          await settle(page, pose);
          const summer = await observeLook(page, SUMMER, layers, closeup);
          const entry = { pose, closeup, summer, shots: [] as Shot[] };
          poses.push(entry);
          let summerPixels = closeup && !states.has("summer") ? decodeSeasonShot(await canvas.screenshot()) : undefined;
          expect.soft(summer.placement.ring.instances, `${pose.id} foliage instances`).toBeGreaterThan(0);
          for (const target of RIVER_SEASON_STATES.filter(({ id }) => states.has(id))) {
            const look = target.id === "summer" ? summer : await observeLook(page, target, layers, closeup);
            const label = `${pose.id} ${target.id}`;
            expect.soft(look.placement.ring, `PV-WES-01 ${label}`).toEqual(summer.placement.ring);
            expect.soft(look.placement.transforms, `PV-WES-01 ${label} root transforms`).toEqual(summer.placement.transforms);
            expect.soft(look.draws.fixed, `${label} fixed layer draws`).toEqual(summer.draws.fixed);
            expect.soft(look.environment, label).toMatchObject({
              hour: RIVER_CAMERA.hour, season: target.season, weather: { preset: "clear" },
              surface: { snowCoverage: target.snowCoverage, wetness: 0 },
            });
            const name = `${pose.id}-${target.id}.png`;
            const bytes = await canvas.screenshot({ path: join(RIVER_SEASON_CANDIDATES, key, name) });
            const shot: Shot = { ...look, state: target.id, shot: `candidates/pre15/${key}/${name}` };
            if (closeup) {
              if (target.id === "summer") summerPixels = decodeSeasonShot(bytes);
              if (!summerPixels) throw new Error(`No summer baseline for ${pose.id}`);
              shot.changedPixelShare = target.id === "summer" ? 0 : changedPixelShare(summerPixels, bytes);
            }
            entry.shots.push(shot);
          }
        }
        expect(poses.some(({ closeup, shots }) => closeup && shots.length > 0), `${key} has at least one plant close-up`).toBe(true);
        expect.soft(poses.some(({ summer }) => Object.values(summer.draws.fixed).some((count) => count > 0)),
          "at least one fixed layer is drawn in the summer reference").toBe(true);
      });
    } finally {
      writeRiverCloseupShots(fixture, Object.fromEntries(poses.filter(({ closeup }) => closeup)
        .map(({ pose, shots }) => [pose.id, shots.map(({ state }) => state)])));
      writeRiverSeasonGallery();
    }
  });
}

test("river seasons transitions", async ({ page }) => {
  const pose = riverPose("G3");
  const details = { fixture: STREAM, pose, warmFrames: WARM, seasonSeconds: SEASON_SECONDS,
    changes: [] as object[], pipelinesCreated: 0, shaderModulesCreated: 0 };
  await recordRiverSeasons("transitions", details, async (open) => {
    await open(page, STREAM, pose);
    await setRiverSeason(page, SUMMER);
    await settle(page, pose);
    await frames(page, WARM, 0);
    const before = await gpuMemory(page);
    let from: RiverSeasonState["season"] = "summer";
    for (const season of ["autumn", "winter", "spring", "summer"] as const) {
      await evaluate(page, (dev, request) => dev.transitionSeason(request), { season, seconds: SEASON_SECONDS });
      const start = await riverEnvironment(page);
      expect.soft(start, `${from} to ${season} started`).toMatchObject({ seasonFrom: from, season });
      // Two extra steps allow for floating-point rounding of the two seconds.
      const samples = await frames(page, 0, SEASON_SECONDS * RIVER_CAMERA.hz + 2);
      const end = await riverEnvironment(page);
      expect.soft(end?.season, `${season} reached`).toBe(season);
      expect.soft(end?.seasonFrom, `${season} transition ended`).toBeUndefined();
      details.changes.push({ from, season, frames: samples.length, captureFrames: samples.filter(({ capture }) => capture).length,
        longestMs: Math.max(...samples.map(({ cpuMs }) => cpuMs)), gpuMaxMs: Math.max(...samples.map(({ gpuMs }) => gpuMs)) });
      from = season;
    }
    const after = await gpuMemory(page);
    details.pipelinesCreated = after.pipelines - before.pipelines;
    details.shaderModulesCreated = after.shaderModules - before.shaderModules;
    expect.soft(details.pipelinesCreated, "PV-WES-08 pipelines").toBe(0);
    expect.soft(details.shaderModulesCreated, "PV-WES-08 shader modules").toBe(0);
  });
});

async function cycleSnapshot(page: Page, pose: Pose) {
  const { three } = await settle(page, pose);
  const { buffers, textures, liveBytes, bufferBytes, textureBytes } = await gpuMemory(page);
  const season = (await riverEnvironment(page))?.season;
  return { placement: await riverPlacement(page), three, buffers, textures, liveBytes, bufferBytes, textureBytes, season };
}

test("river seasons streaming", async ({ page }) => {
  const home = riverPose("G2");
  const [x, y, z] = home.position;
  const away: Pose = { id: "away", position: [x + 6000, y, z], target: [x + 6050, y - 5, z] };
  type Snapshot = Awaited<ReturnType<typeof cycleSnapshot>>;
  const cycles: { away: Snapshot; back: Snapshot }[] = [];
  await recordRiverSeasons("streaming", { fixture: WETLAND, home, away, cycles }, async (open) => {
    await open(page, WETLAND, home);
    await setRiverSeason(page, WINTER);
    const initial = await cycleSnapshot(page, home);
    expect(initial.placement.ring.instances, "the home ring has foliage").toBeGreaterThan(0);
    for (let lap = 1; lap <= CYCLES; lap += 1) {
      const distant = await cycleSnapshot(page, away);
      const back = await cycleSnapshot(page, home);
      cycles.push({ away: distant, back });
      const label = `PV-WES-05 lap ${lap}`;
      expect.soft(distant.placement.ring.cells, `${label} drained cells`).toBeLessThan(initial.placement.ring.cells);
      expect.soft(distant.season, `${label} away season`).toBe("winter");
      expect.soft(back.season, `${label} return season`).toBe("winter");
      expect.soft(back.placement, `${label} return placement`).toEqual(initial.placement);
      const first = cycles[0]!.back;
      expect.soft(back.three, `${label} return renderer resources`).toEqual(first.three);
      expect.soft(back.textures, `${label} return textures`).toBe(first.textures);
      // The passes can briefly hold a scratch buffer or two.
      expect.soft(Math.abs(back.buffers - first.buffers), `${label} return buffers`).toBeLessThanOrEqual(2);
      expect.soft(Math.abs(back.liveBytes - first.liveBytes), `${label} return bytes`).toBeLessThan(65536);
    }
  });
});

test("river seasons cost", async ({ context }) => {
  const results: object[] = [];
  const order = [SUMMER, WINTER, SNOW, SNOW, WINTER, SUMMER] as const;
  await recordRiverSeasons("cost", { results, order: order.map(({ id }) => id), warmFrames: WARM, samplesPerBlock: COST_SAMPLES }, async (open) => {
    for (const [fixture, poseId] of [[STREAM, "G3"], [FOREST, "G2"]] satisfies [RiverSeasonLevel, "G2" | "G3"][]) {
      const page = await context.newPage();
      const pose = riverPose(poseId);
      try {
        await open(page, fixture, pose);
        await settle(page, pose);
        const samples: Record<(typeof order)[number]["id"], Frame[]> = { summer: [], winter: [], "winter-snow": [] };
        const blocks = [];
        for (const target of order) {
          await setRiverSeason(page, target);
          const block = await frames(page, WARM, COST_SAMPLES);
          samples[target.id].push(...block);
          blocks.push({ state: target.id, ...plainFrameCost(block) });
        }
        results.push({ fixture, pose, blocks, summer: plainFrameCost(samples.summer), winter: plainFrameCost(samples.winter), snow: plainFrameCost(samples["winter-snow"]) });
      } finally {
        await page.close();
      }
    }
  });
});
