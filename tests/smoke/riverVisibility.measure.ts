// PRE-07a / PRE-09b: npm run measure:river-ecosystem -- -g visibility
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PerspectiveCamera, Vector3 } from "three";
import type { RiverData } from "../../src/features/water/schema.ts";
import type { RenderHost } from "../../src/render/host/renderHost.ts";
import { evaluate, settle, type Pose } from "./lakeMeasurePage.ts";
import { RENDER_REFS, REPO_ROOT, SMOKE_QUALITY, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { RIVER_PROJECT, riverLevel } from "./riverEcosystemScene.ts";
import { RIVER_CAMERA, RIVER_POSES, RIVER_WORLDS } from "./riverReference.ts";
import { riverSurface } from "./riverSurvey.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";
import {
  assets, closeViews, clump, clumpAt, contact, difference, distanceViews, kinds, piecesAt, rayPoints, thresholds, verdicts, views, visibility, visibilityRun, waveAccumulator,
  type Contact, type Installed, type Kind, type Mode, type Probe, type Surface, type XZ,
} from "./riverVisibility.ts";

const seed = 37687, level = riverLevel(seed, "ForestCreek", "off");
const stepMs = 100, waveFrames = 120, traa = 12, phases = 9, sequenceFrames = 80;
const grids = {
  leaf: { size: 2, pixels: 128 }, stem: { size: 1, pixels: 512 }, stone: { size: 1, pixels: 256 },
  // The tallest plants, pressed under the surface, lean out half a metre.
  clump: { size: 1.6, pixels: 400 },
};
interface Hooks {
  host(): RenderHost;
  cameraFov(n: number): void;
  waterResult(id: string): Promise<string>;
  terrainHeights(points: XZ[]): Promise<(number | null)[]>;
  riverPieces: {
    install(input: { river: string; pieces: (ReturnType<typeof piecesAt>[number] | ReturnType<typeof clumpAt>[number])[] }): Promise<Installed[]>;
    probe(input: { id: string; size: number; pixels: number; bed?: boolean; root?: boolean }): Promise<Probe>;
    mode(mode: "ride" | "crest"): void;
    show(id: string, visible: boolean): void;
    remove(): void;
  };
}

function sceneData() {
  const saved = JSON.parse(readFileSync(join(RIVER_PROJECT, level, "level.json"), "utf8")) as {
    actors: { id: string; components: { water?: RiverData } }[];
  };
  const actor = saved.actors.find(a => a.components.water?.spline === "river-1");
  if (!actor?.components.water) throw new Error("Missing river-1");
  const settings = actor.components.water;
  // The off level references the terrain saved under its source level.
  const { bed, query } = riverSurface(RIVER_PROJECT, RIVER_WORLDS.find(w => w.seed === seed)!.level, settings);
  return { river: actor.id, settings, bed, water: (x: number, z: number) => query.sampleAt(x, z)?.level ?? null };
}

function cull(id: Kind) {
  const { name, folder, type } = assets[id];
  const file = join(REPO_ROOT, "content/packs/starter", folder, name + ".foliagetype.json");
  const data = JSON.parse(readFileSync(file, "utf8"));
  if (data.id !== type || !Number.isFinite(data.cullStart + data.cullEnd)) throw new Error("Missing cull settings for " + name);
  return { cullStart: data.cullStart as number, cullEnd: data.cullEnd as number };
}

async function open(page: Page, shot: Pose, river: string) {
  await openSmokeLevel(page, level, shot);
  const device = await evaluate(page, (dev, camera) => {
    const hooks = dev as unknown as Hooks;
    const { proof, quality, renderer } = hooks.host();
    const backend = renderer.backend as unknown as { device?: { adapterInfo?: { isFallbackAdapter?: boolean } } };
    hooks.cameraFov(camera.fov);
    dev.setHour(camera.hour);
    return { proof, quality, ratio: renderer.getPixelRatio(), device: !!backend.device, fallback: backend.device?.adapterInfo?.isFallbackAdapter };
  }, RIVER_CAMERA);
  expect(device.proof.backend).toBe("webgpu");
  expect(device.device).toBe(true);
  expect(device.fallback).not.toBe(true);
  const adapter = Object.values(device.proof.adapter ?? {}).join(" ").trim();
  expect(adapter).not.toBe("");
  expect(adapter).not.toMatch(/swiftshader|llvmpipe|lavapipe|software|fallback|\bwarp\b/i);
  expect(device.ratio).toBe(1);
  expect(device.quality.level).toBe(SMOKE_QUALITY);
  expect(page.viewportSize()).toEqual(SMOKE_VIEWPORT);
  await settle(page, shot);
  const status = await evaluate(page, (dev, id) => (dev as unknown as Hooks).waterResult(id), river);
  expect(status).toMatch(/^Hazır\./);
  return device;
}

// Only the explicit 100 ms steps advance time. Camera, visibility and mode changes get a full held TRAA history.
interface Change { camera?: Pose; mode?: Mode; only?: Kind | "all" | "none"; toggle?: [Kind, boolean] }
function held(page: Page, change: Change = {}) {
  return evaluate(page, async (dev, { change, kinds, traa }) => {
    const trial = (dev as unknown as Hooks).riverPieces;
    if (change.camera) dev.moveCamera(...change.camera.position, change.camera.target);
    if (change.mode && change.mode !== "still") trial.mode(change.mode);
    if (change.only) for (const id of kinds) trial.show(id, change.only === "all" || change.only === id);
    if (change.toggle) trial.show(...change.toggle);
    for (let i = 0; i < traa; i++) {
      if (!(await dev.step(0, false)).ran) throw new Error("Skipped held frame");
    }
  }, { change, kinds, traa });
}

function advance(page: Page, frames: number) {
  return evaluate(page, async (dev, { frames, stepMs }) => {
    for (let i = 0; i < frames; i++) if (!(await dev.step(stepMs, false)).ran) throw new Error("Skipped time step");
  }, { frames, stepMs });
}

function contacts(page: Page, installed: Installed[]) {
  return evaluate(page, async (dev, { installed, grids, source }) => {
    const measure = new Function("return (" + source + ")")() as typeof contact;
    const trial = (dev as unknown as Hooks).riverPieces;
    const results = {} as Record<Kind, Contact>;
    for (const p of installed) results[p.id] = measure(p, await trial.probe({ id: p.id, ...grids[p.id], root: true }));
    return results;
  }, { installed, grids, source: contact.toString() });
}

function waves(page: Page, level: number) {
  return evaluate(page, async (dev, { grids, source, stepMs, waveFrames, level, thresholds }) => {
    const create = new Function("return (" + source + ")")() as typeof waveAccumulator;
    const series = create(stepMs, level, thresholds), trial = (dev as unknown as Hooks).riverPieces;
    const leaf = { id: "leaf", ...grids.leaf, bed: false, root: false } as const;
    for (let i = 0; i < waveFrames; i++) {
      trial.mode("ride");
      if (!(await dev.step(stepMs, false)).ran) throw new Error("Skipped wave frame " + i);
      series.ride.add(await trial.probe(leaf));
      trial.mode("crest");
      series.crest.add(await trial.probe(leaf));
      series.stem(await trial.probe({ id: "stem", ...grids.stem, bed: false, root: true }));
    }
    trial.mode("ride");
    return series.finish();
  }, { grids, source: waveAccumulator.toString(), stepMs, waveFrames, level, thresholds });
}

async function photographs(page: Page, shot: Pose, folder: string, cameras: Partial<Record<Kind, ReturnType<typeof closeViews>>>) {
  const paths: string[] = [];
  const capture = async (name: string, change: Change) => {
    await held(page, change);
    const path = join(folder, name + ".png");
    await page.getByTestId("forge-canvas").screenshot({ path });
    paths.push(path);
  };
  for (const only of ["all", "none"] as const) {
    await capture(shot.id + "-pose-" + only, { only, camera: shot, mode: "ride" });
  }
  for (let phase = 0; phase < phases; phase++) {
    if (phase) await advance(page, 1000 / stepMs);
    for (const id of kinds) {
      const close = cameras[id];
      if (!close) continue;
      for (const view of views) {
        const modes: Mode[] = id === "leaf" ? ["ride", "crest"] : ["still"];
        for (const mode of modes) {
          await capture([shot.id, id, view, mode, phase].join("-"), { only: id, camera: close[view], mode });
        }
      }
    }
  }
  const leaf = cameras.leaf;
  for (let frame = 0; leaf && frame < sequenceFrames; frame++) {
    if (frame) await advance(page, 1);
    for (const mode of ["ride", "crest"] as const) {
      await capture(["seq", shot.id, "leaf", "waterline", mode, String(frame).padStart(3, "0")].join("-"),
        { only: "leaf", camera: leaf.waterline, mode });
    }
  }
  return paths;
}

// Project the eight corners of the measured LOD 0 bounds, then pad and clip to the viewport.
function projectedBox(pose: Pose, { min, max }: Contact["box"]) {
  const { width, height } = SMOKE_VIEWPORT, pad = thresholds.visibility.padding;
  const camera = new PerspectiveCamera(RIVER_CAMERA.fov, width / height);
  camera.position.set(...pose.position);
  camera.lookAt(...pose.target);
  camera.updateMatrixWorld();
  const xs: number[] = [], ys: number[] = [];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) {
    const v = new Vector3(x, y, z).project(camera);
    xs.push((1 + v.x) * width / 2); ys.push((1 - v.y) * height / 2);
  }
  const x = Math.max(0, Math.floor(Math.min(...xs)) - pad), y = Math.max(0, Math.floor(Math.min(...ys)) - pad);
  return { x, y, width: Math.min(width, Math.ceil(Math.max(...xs)) + pad) - x,
    height: Math.min(height, Math.ceil(Math.max(...ys)) + pad) - y };
}

async function compare(page: Page, clip: ReturnType<typeof projectedBox>, id: Kind) {
  const shot = async () => (await page.screenshot({ clip })).toString("base64");
  const on = await shot();
  await held(page, { toggle: [id, false] });
  const off = await shot();
  await held(page);
  const repeat = await shot();
  return page.evaluate(async ({ images, source, limits }) => {
    const decode = async (data: string) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    };
    const diff = new Function("return (" + source + ")")() as typeof difference;
    const [a, b, c] = await Promise.all(images.map(decode));
    return diff(a!, b!, c!, limits);
  }, { images: [on, off, repeat], source: difference.toString(), limits: thresholds.visibility });
}

async function sweep(page: Page, p: Contact, shot: Pose, water: Surface, heights: (number | null)[]) {
  const results = [];
  for (const kind of views) {
    const { shots, ...bearing } = distanceViews(p, shot, kind, heights, water);
    const samples = [];
    for (const sample of shots) {
      await held(page, { camera: sample.camera, only: p.id, mode: "ride" });
      const clip = projectedBox(sample.camera, p.box);
      samples.push({ ...sample, clip, ...await compare(page, clip, p.id) });
    }
    results.push({ kind, ...bearing, ...visibility(samples), samples });
  }
  return results;
}

for (const id of ["G2", "G3"] as const) test("river visibility " + id, async ({ page }) => {
  // 270 full frames and 621 crops per pose. Leave room for slower adapters.
  test.setTimeout(3_600_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if ((message.type() === "error" && !isOptionalHlodMiss(message)) || /device lost|not drawn|warmup failed/i.test(message.text())) {
      errors.push(message.text());
    }
  });
  const date = new Date().toISOString(), stamp = date.replace(/[:.]/g, "-");
  const folder = join(REPO_ROOT, ".forge-cache", "river-visibility", stamp), runs = join(RENDER_REFS, "runs");
  mkdirSync(folder, { recursive: true });
  mkdirSync(runs, { recursive: true });
  const commit = git(["rev-parse", "HEAD"]), dirty = !!git(["--no-optional-locks", "status", "--porcelain"]);
  const shot = RIVER_POSES.find(p => p.id === id)!;
  const { river, settings, water, bed } = sceneData();
  const device = await open(page, shot, river);
  const pieces = piecesAt(id);
  try {
    const installed = await evaluate(page, (dev, input) => (dev as unknown as Hooks).riverPieces.install(input), { river, pieces });
    await held(page, { camera: shot, mode: "ride" });
    const environment = await evaluate(page, dev => dev.environmentState(), null);
    const measured = await contacts(page, installed);
    const cameras = {} as Record<Kind, ReturnType<typeof closeViews>>;
    // Read all 16 rays while the original pose's terrain tiles are still resident.
    const heights = {} as Record<Kind, number[]>;
    for (const kind of kinds) {
      cameras[kind] = closeViews(measured[kind], shot, bed, water);
      const samples = await evaluate(page, (dev, points) => (dev as unknown as Hooks).terrainHeights(points), rayPoints(measured[kind]).flat());
      if (!samples.every((h): h is number => h !== null && Number.isFinite(h))) throw new Error(kind + ": missing sightline terrain");
      heights[kind] = samples;
    }
    const series = await waves(page, measured.leaf.level);
    const checks = verdicts(series, measured.stem, measured.stone);
    const paths = await photographs(page, shot, folder, cameras);
    await held(page, { camera: shot, only: "all", mode: "ride" });
    // The sweep holds one phase throughout. Re-read the bounds at that phase.
    const sweepPieces = await contacts(page, installed);
    const sweeps = [];
    for (const kind of kinds) {
      await held(page, { camera: shot, only: kind });
      const distances = await sweep(page, sweepPieces[kind], shot, water, heights[kind]);
      sweeps.push({ id: kind, asset: assets[kind].name, ...cull(kind), contact: measured[kind], checks: checks[kind],
        cameras: cameras[kind], sweepBox: sweepPieces[kind].box, distances });
    }
    const cullScale = device.quality.settings.foliageCullDistanceScale, pose = sweeps;
    const results = pose.map(piece => ({
      ...piece, distances: piece.distances.map(view => ({
        ...view, ...visibilityRun(view.samples, piece.cullEnd, cullScale, pose),
      })),
    }));
    const file = join(runs, stamp + "-river-visibility-" + id + ".json");
    const record = {
      schema: 1, date, commit, dirty, level, seed, device, viewport: SMOKE_VIEWPORT,
      camera: { ...shot, fov: RIVER_CAMERA.fov, hour: RIVER_CAMERA.hour }, environment, river: { actor: river, settings },
      thresholds, sampling: { stepMs, waveFrames, phases, phaseStepMs: 1000, sequenceFrames, traa, grids },
      pieces, results, series, paths, errors,
    };
    writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
    console.table(results.map(r => ({ pose: id, piece: r.id, pass: r.checks.pass,
      gapMm: r.id === "leaf" ? null : +(r.contact.gap * 1000).toFixed(2),
      ...(r.id === "leaf" && {
        rideSeatMedianMm: +(series.ride.seat.median * 1000).toFixed(2), rideSeatMaxMm: +(series.ride.seat.max * 1000).toFixed(2),
        crestSeatMedianMm: +(series.crest.seat.median * 1000).toFixed(2), crestSeatMaxMm: +(series.crest.seat.max * 1000).toFixed(2),
      }),
      ...Object.fromEntries(r.distances.map(s => [s.kind, s.seenTo])), cullEnd: r.cullEnd })));
    console.log(file);
  } finally {
    await evaluate(page, dev => (dev as unknown as Hooks).riverPieces.remove(), null);
  }
  expect(errors).toEqual([]);
});

for (const id of ["G2", "G3"] as const) test("river clump " + id, async ({ page }) => {
  test.setTimeout(3_600_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if ((message.type() === "error" && !isOptionalHlodMiss(message)) || /device lost|not drawn|warmup failed/i.test(message.text())) {
      errors.push(message.text());
    }
  });
  const date = new Date().toISOString(), stamp = date.replace(/[:.]/g, "-");
  const folder = join(REPO_ROOT, ".forge-cache", "river-visibility", stamp + "-clump"), runs = join(RENDER_REFS, "runs");
  mkdirSync(folder, { recursive: true });
  mkdirSync(runs, { recursive: true });
  const shot = RIVER_POSES.find(p => p.id === id)!;
  const { river, water, bed } = sceneData();
  const device = await open(page, shot, river);
  try {
    const pieces = [...piecesAt(id), ...clumpAt(id)];
    const installed = await evaluate(page, (dev, input) => (dev as unknown as Hooks).riverPieces.install(input), { river, pieces });
    await held(page, { camera: shot, only: "stem" });
    const plants = await evaluate(page, async (dev, { stems, source, seconds, steps, stepMs, grids }) => {
      const measure = new Function("return (" + source + ")")() as typeof contact;
      const trial = (dev as unknown as Hooks).riverPieces, result = [];
      for (const p of stems) result.push({ ...measure(p, await trial.probe({ id: p.id, ...grids.clump, root: true })), topClearance: Infinity, slip: 0 });
      for (let s = 0; s < seconds; s++) {
        for (let i = 0; i < steps; i++) if (!(await dev.step(stepMs, false)).ran) throw new Error("Skipped time step");
        for (const plant of result) {
          const { piece, water, root } = await trial.probe({ id: plant.id, ...grids.clump, bed: false, root: true });
          if (!root) throw new Error(plant.id + ": missing root");
          plant.slip = Math.max(plant.slip, root.slip);
          piece.forEach((y, i) => { const w = water[i]; if (y !== null && w != null) plant.topClearance = Math.min(plant.topClearance, w - y); });
        }
      }
      return result;
    }, { stems: installed.filter(p => p.id.startsWith("stem")), source: contact.toString(), seconds: 12, steps: 1000 / stepMs, stepMs, grids });
    const lowest = plants[0]!, bounds = (pick: "min" | "max", axis: 0 | 1 | 2) => Math[pick](...plants.map(p => p.box[pick][axis]));
    const whole: Contact = { ...lowest, box: {
      min: [bounds("min", 0), bounds("min", 1), bounds("min", 2)], max: [bounds("max", 0), bounds("max", 1), bounds("max", 2)] } };
    const cameras = closeViews(whole, shot, bed, water);
    const heights = await evaluate(page, (dev, points) => (dev as unknown as Hooks).terrainHeights(points), rayPoints(whole).flat());
    const paths = await photographs(page, shot, folder, { stem: cameras });
    await held(page, { camera: shot, only: "stem" });
    const { cullStart, cullEnd } = cull("stem"), cullScale = device.quality.settings.foliageCullDistanceScale;
    const swept = await sweep(page, whole, shot, water, heights);
    const pose = [{ cullEnd, distances: swept }];
    const distances = swept.map(view => ({ ...view, ...visibilityRun(view.samples, cullEnd, cullScale, pose) }));
    const t = thresholds.stem, gaps = plants.map(p => p.gap);
    const worst = { gapMax: Math.max(...gaps), gapMin: Math.min(...gaps), slip: Math.max(...plants.map(p => p.slip)),
      topClearance: Math.min(...plants.map(p => p.topClearance)) };
    const checks = { maxGap: worst.gapMax <= t.maxGap, maxBurial: -worst.gapMin <= t.maxBurial, slip: worst.slip <= t.slip,
      topClearanceExclusive: worst.topClearance > t.topClearanceExclusive };
    const file = join(runs, stamp + "-river-visibility-clump-" + id + ".json");
    writeFileSync(file, JSON.stringify({ schema: 1, date, commit: git(["rev-parse", "HEAD"]), level, seed, device, viewport: SMOKE_VIEWPORT,
      camera: { ...shot, fov: RIVER_CAMERA.fov, hour: RIVER_CAMERA.hour }, clump, thresholds, checks, worst, cullStart, cullEnd, plants, cameras, distances, paths, errors }, null, 2) + "\n");
    console.table([{ pose: id, plants: plants.length, pass: Object.values(checks).every(Boolean),
      ...Object.fromEntries(Object.entries(worst).map(([k, v]) => [k + "Mm", +(v * 1000).toFixed(2)])),
      ...Object.fromEntries(distances.map(s => [s.kind, s.seenTo + " / " + s.farthestSeen])) }]);
    console.log(file);
  } finally {
    await evaluate(page, dev => (dev as unknown as Hooks).riverPieces.remove(), null);
  }
  expect(errors).toEqual([]);
});
