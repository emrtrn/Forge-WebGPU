// PRE-08. npm run measure:river-ecosystem -- -g "river shoot motion"
// Optional FORGE_PRE08_MOVIE=1 keeps a 24 fps JPEG sequence for a visual review.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { evaluate, settle } from "./lakeMeasurePage.ts";
import { RENDER_REFS, REPO_ROOT } from "./renderPaths.ts";
import { RIVER_PROJECT, riverLevel } from "./riverEcosystemScene.ts";
import { RIVER_POSES } from "./riverReference.ts";
import { assets, type Probe } from "./riverVisibility.ts";
import { openSmokeLevel, isOptionalHlodMiss } from "./smokePage.ts";

interface Piece {
  id: string; kind: "stem" | "stream" | "leaf"; x: number; z: number; yaw: number; scale: number;
  type: string; waterline?: number;
}
interface Hook {
  host(): {
    proof: { backend: string; adapter?: Record<string, string> }; renderer: unknown;
    gpuDriven: { lastViews: { role: string; layer: number }[];
      lastBatches: { name: string; viewLayers: number[]; readCounts(r: unknown, view: number): Promise<number[]>;
        cullBatch: { cullEnd: number }; fadeSpread: number;
        instances: { count: number; matrices(): Float32Array; fadeRank(i: number): number } }[] };
  };
  cameraFov(n: number): void;
  riverPieces: {
    install(input: { river: string; pieces: Piece[]; current: number; windX: number }): Promise<{ flowX: number; flowZ: number; level: number }[]>;
    remove(): void;
    probe(p: { id: string; size: number; pixels: number; bed: boolean; motion: boolean }): Promise<Probe & {
      movement: { x: number; z: number; max: number; count: number } | null;
    }>;
  };
}
const asset = (name: string, seed: number) => JSON.parse(readFileSync(join(REPO_ROOT, "content/packs/starter/procgen/grass",
  name, name + "_" + seed + ".foliagetype.json"), "utf8")).id as string;
const project = riverLevel(37687, "ForestCreek", "off");
const shots = join(RENDER_REFS, "candidates", "pre08");

test("river shoot motion, contact, current reversal and camera transitions", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", m => {
    if (m.type() === "error" && !isOptionalHlodMiss(m) || /device lost|not drawn|validation error/i.test(m.text())) errors.push(m.text());
  });
  const actors = JSON.parse(readFileSync(join(RIVER_PROJECT, project, "level.json"), "utf8")).actors as
    { id: string; components: { water?: { spline: string } } }[];
  const river = actors.find(a => a.components.water?.spline === "river-1")!.id;
  const g3 = RIVER_POSES.find(p => p.id === "G3")!;
  await openSmokeLevel(page, project, g3);
  const proof = await evaluate(page, dev => { dev.setHour(12); return (dev as unknown as Hook).host().proof; }, null);
  expect(proof.backend).toBe("webgpu");
  expect(Object.values(proof.adapter ?? {}).join(" ")).not.toMatch(/swiftshader|software|fallback|llvmpipe|warp/i);
  await settle(page, g3);
  const flower: Piece = { id: "flower", kind: "stream", type: asset("RiverCrowfoot", 7),
    x: -85.78, z: -381.64, yaw: -1.69, scale: 1, waterline: 0.32 };
  const pieces: Piece[] = [flower, { ...flower, id: "nearby", x: -85.4, z: -381.84 },
    { id: "stem", x: -84.78, z: -381.24, yaw: 0, type: assets.stem.type, kind: "stem", scale: 1 },
    { id: "pad", x: -85.78, z: -379.64, yaw: 0, type: assets.leaf.type, kind: "leaf", scale: 1 },
    { id: "moss", x: -86.13, z: -381.64, yaw: -1.69, type: asset("RiverWaterMoss", 13), kind: "stream", scale: 1 }];
  const install = (current: number, windX: number) => evaluate(page, async (dev, input) => {
    const hooks = dev as unknown as Hook;
    const result = await hooks.riverPieces.install(input);
    hooks.cameraFov(43);
    dev.moveCamera(-84.95, result[0]!.level + 0.31, -380.28, [-85.68, result[0]!.level - 0.03, -381.07]);
    for (let i = 0; i < 10; i++) await dev.step(0, false);
    return result;
  }, { river, pieces, current, windX });
  const read = (ids: string[]) => evaluate(page, async (dev, ids) => {
    const result: Record<string, { x: number; z: number; max: number; slip: number; clearance: number | null }> = {};
    for (const id of ids) {
      const pad = id === "pad", size = id === "moss" ? 0.4 : pad ? 1.2 : 2.4;
      const p = await (dev as unknown as Hook).riverPieces.probe({ id, pixels: 224, size, bed: false, motion: !pad });
      let clearance = Infinity;
      for (let j = 0; j < p.water.length; j++) {
        const wet = p.water[j], y = p.piece[j];
        if (wet != null && y != null) clearance = Math.min(clearance, y - wet);
      }
      if (!pad && (!p.movement || !p.root)) throw new Error(id + ": missing root or tip");
      result[id] = { x: p.movement?.x ?? 0, z: p.movement?.z ?? 0, max: p.movement?.max ?? 0, slip: p.root?.slip ?? 0,
        clearance: Number.isFinite(clearance) ? clearance : null };
    }
    return result;
  }, ids);
  const ids = pieces.map(p => p.id);
  const [axis] = await install(0, 0);
  const still = await read(ids);
  await install(-1, 0);
  const reverse = await read(ids);
  await install(0, 1);
  const wind = await read(ids);
  await install(1, 0);
  const forward = await read(ids);
  const frames = [];
  for (let i = 0; i < 20; i++) {
    await evaluate(page, dev => dev.step(175, false), null);
    frames.push(await read(ids));
  }
  const dot = (p: { x: number; z: number }) => p.x * axis!.flowX + p.z * axis!.flowZ;
  const cross = (p: { x: number; z: number }) => p.x * axis!.flowZ - p.z * axis!.flowX;
  const rms = (data: number[]) => Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length);
  const difference = rms(frames.map(f => cross(f.flower!) - cross(f.nearby!)));
  const slip = Math.max(...frames.flatMap(f => Object.values(f).map(p => p.slip)));
  const pad = Math.min(...frames.map(f => f.pad!.clearance ?? -1));
  mkdirSync(shots, { recursive: true });
  if (process.env.FORGE_PRE08_MOVIE === "1") {
    const movie = join(shots, "frames");
    mkdirSync(movie, { recursive: true });
    for (let i = 0; i < 120; i++) {
      await evaluate(page, dev => dev.step(1000 / 24, false), null);
      await page.screenshot({ path: join(movie, String(i).padStart(3, "0") + ".jpg"), quality: 93 });
    }
  }
  const route = [];
  for (const distance of [1, 5, 12, 25, 30, 40, 50, 55, 70, 40, 25, 5, 1]) {
    const { counts, limits } = await evaluate(page, async (dev, { d, y, type }) => {
      dev.moveCamera(-85.78, y + 0.54 * d, -381.09 + 0.84 * d, [-85.78, y, -381.09]);
      for (let i = 0; i < 6; i++) await dev.step(50, false);
      const { gpuDriven: gpu, renderer } = (dev as unknown as Hook).host();
      const batch = gpu.lastBatches.find(b => b.name === "foliage/" + type)!;
      const view = batch.viewLayers.indexOf(gpu.lastViews.find(v => v.role === "main")!.layer);
      const matrices = batch.instances.matrices();
      const limits = Array.from({ length: batch.instances.count }, (_, i) => ({
        distance: Math.hypot(matrices[i * 16 + 12]! + 85.78, matrices[i * 16 + 13]! - (y + 0.54 * d),
          matrices[i * 16 + 14]! - (-381.09 + 0.84 * d)),
        end: batch.cullBatch.cullEnd - batch.instances.fadeRank(i) * batch.fadeSpread,
      }));
      return { counts: await batch.readCounts(renderer, view), limits };
    }, { d: distance, y: axis!.level, type: flower.type });
    const current = await read(["flower", "pad"]);
    route.push({ distance, counts, limits, current });
    if ([1, 12, 40].includes(distance)) await page.screenshot({ path: join(shots, "range-" + distance + ".png") });
  }
  // Sweep the flower through the outer 8% of the screen where SSR fades to the sky.
  for (let i = 0; i <= 24; i++) {
    await evaluate(page, async (dev, { y, t }) => {
      dev.moveCamera(-85.78, y + 0.32, -379.64, [-85.78 + t, y, -380.99]);
      await dev.step(50, false);
    }, { y: axis!.level, t: i * 0.056 });
    if (i % 8 === 0) await page.screenshot({ path: join(shots, "edge-" + i + ".png") });
  }
  await evaluate(page, dev => (dev as unknown as Hook).riverPieces.remove(), null);
  const report = { proof, axis, forward, still, reverse, wind, frames, route, difference, slip, pad, errors };
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  writeFileSync(join(RENDER_REFS, "runs/pre08.json"), JSON.stringify(report, null, 2));
  console.log({ difference, slip, pad, forward, reverse, wind, lod: route.map(r => r.counts), errors });
  for (const id of ["flower", "stem", "nearby", "moss"]) {
    expect(still[id]!.max, id).toBeLessThan(0.0001);
    expect(dot(forward[id]!), id).toBeGreaterThan(0);
    expect(dot(reverse[id]!), id).toBeLessThan(0);
  }
  expect(wind.flower!.x).toBeGreaterThan(0);
  expect(wind.stem!.max).toBeLessThan(0.0001);
  expect(slip).toBeLessThan(0.002);
  expect(difference).toBeGreaterThan(0.001);
  expect(pad).toBeGreaterThan(-0.003);
  expect(Math.max(...frames.map(f => f.moss!.max))).toBeLessThan(0.004);
  expect(route.some(r => r.counts[0]! > 0)).toBe(true);
  expect(route.some(r => r.counts[1]! > 0)).toBe(true);
  for (const r of route) {
    expect(r.limits).toHaveLength(2);
    expect(r.counts.reduce((a, b) => a + b, 0), r.distance + " m").toBe(r.limits.filter(l => l.distance < l.end).length);
    expect(r.current.pad!.clearance ?? -1).toBeGreaterThan(-0.003);
  }
  expect(errors).toEqual([]);
});
