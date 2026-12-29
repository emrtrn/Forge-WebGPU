// PRE-07c. npm run measure:river-ecosystem -- -g "stream flowers"
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { RiverData } from "../../src/features/water/schema.ts";
import type { RenderHost } from "../../src/render/host/renderHost.ts";
import { evaluate, settle, type Pose } from "./lakeMeasurePage.ts";
import { REPO_ROOT, RENDER_REFS } from "./renderPaths.ts";
import { RIVER_PROJECT, riverLevel, STREAM_LEVEL } from "./riverEcosystemScene.ts";
import { RIVER_POSES, RIVER_WORLDS } from "./riverReference.ts";
import { riverSurface } from "./riverSurvey.ts";
import type { Installed, Probe } from "./riverVisibility.ts";
import { openSmokeLevel, isOptionalHlodMiss } from "./smokePage.ts";

const level = riverLevel(37687, "ForestCreek", "off");
const folder = join(RENDER_REFS, "candidates", "pre07c");
const asset = (name: string, seed: number) => JSON.parse(readFileSync(join(REPO_ROOT,
  "content/packs/starter/procgen/grass", name, name + "_" + seed + ".foliagetype.json"), "utf8")).id as string;
interface Piece { id: string; kind: "stream" | "stone"; type: string; x: number; z: number; yaw: number; scale: number; waterline?: number; rock?: string }
interface Hooks {
  host(): RenderHost;
  cameraFov(fov: number): void;
  riverPieces: {
    install(input: { river: string; pieces: Piece[] }): Promise<Installed[]>;
    probe(request: { id: string; size: number; pixels: number; bed: boolean }): Promise<Probe>;
    remove(): void;
  };
}

test("stream flowers on the G3 shelf", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => {
    if (m.type() === "error" && !isOptionalHlodMiss(m) || /device lost|not drawn|validation error/i.test(m.text())) errors.push(m.text());
  });
  const actors = JSON.parse(readFileSync(join(RIVER_PROJECT, level, "level.json"), "utf8")).actors as
    { id: string; components: { water?: RiverData } }[];
  const actor = actors.find(a => a.components.water?.spline === "river-1")!;
  const { query } = riverSurface(RIVER_PROJECT, RIVER_WORLDS.find(w => w.seed === 37687)!.level, actor.components.water!);
  const pose = RIVER_POSES.find(p => p.id === "G3")!;
  await openSmokeLevel(page, level, pose);
  const proof = await evaluate(page, dev => { dev.setHour(12); return (dev as unknown as Hooks).host().proof; }, null);
  expect(proof.backend).toBe("webgpu");
  expect(Object.values(proof.adapter ?? {}).join(" ")).not.toMatch(/swiftshader|software|fallback|llvmpipe|warp/i);
  await settle(page, pose);
  const install = (pieces: Piece[]) => evaluate(page, (dev, input) => (dev as unknown as Hooks).riverPieces.install(input), { river: actor.id, pieces });
  const shot = async (name: string, position: Pose["position"], target: Pose["target"], fov = 48) => {
    await evaluate(page, async (dev, camera) => {
      (dev as unknown as Hooks).cameraFov(camera.fov);
      dev.moveCamera(...camera.position, camera.target);
      for (let j = 0; j < 16; j++) await dev.step(0, false);
    }, { position, target, fov });
    await page.getByTestId("forge-canvas").screenshot({ path: join(folder, name + ".png") });
  };
  const x = -85.78, z = -381.64, at = query.sampleAt(x, z)!;
  const single: Piece = { id: "crowfoot", kind: "stream", type: asset("RiverCrowfoot", 7), x, z,
    yaw: Math.atan2(-at.flowZ, at.flowX), scale: 1, waterline: 0.32 };
  const [plant] = await install([single]);
  const y = plant!.level;
  await shot("single", [x + 0.57, y + 0.33, z + 1.12], [x - 0.07, y - 0.025, z + 0.63], 40);
  await shot("above", [x - 0.05, y + 1.2, z + 0.46], [x - 0.06, y, z + 0.47], 55);
  const series = await evaluate(page, async dev => {
    const frames = [];
    for (let i = 0; i < 40; i++) {
      await dev.step(125, false);
      const p = await (dev as unknown as Hooks).riverPieces.probe({ id: "crowfoot", size: 2.4, pixels: 384, bed: false });
      let tip = Infinity, peak = -Infinity, count = 0;
      for (let j = 0; j < p.piece.length; j++) {
        const h = p.piece[j], rest = p.liveRest![j], water = p.water[j], flat = p.waterMean[j];
        if (h == null || rest == null || water == null || flat == null || rest < flat + 0.017) continue;
        tip = Math.min(tip, h - water);
        peak = Math.max(peak, h - water);
        count++;
      }
      frames.push({ tip, peak, count, root: p.root });
    }
    return frames;
  }, null);
  const worstGap = Math.max(...series.map(f => Math.abs(f.root!.y - plant!.terrainHeight)));
  const tip = Math.min(...series.map(f => f.tip));
  const rock = { ...single, id: "stone", kind: "stone" as const, type: "ast_be19e66095795eae9adbdcfbe0f940d8", scale: 0.22 };
  const moss = await install([rock, ...Array.from({ length: 7 }, (_, i): Piece => ({
    id: "moss-" + i, type: asset("RiverWaterMoss", 13), kind: "stream", rock: "stone",
    x: x + Math.cos(i * 2.4) * 0.04 * Math.sqrt(i), z: z + Math.sin(i * 2.4) * 0.04 * Math.sqrt(i),
    yaw: single.yaw + i * 0.09, scale: 0.74 + 0.08 * i,
  }))]);
  await shot("moss", [x + 0.51, y + 0.35, z + 0.3], [x, moss[1]!.y, z], 43);
  await evaluate(page, dev => (dev as unknown as Hooks).riverPieces.remove(), null);
  await openSmokeLevel(page, STREAM_LEVEL, pose);
  await evaluate(page, dev => dev.setHour(12), null);
  const ring = await settle(page, pose);
  await shot("current", [-84.56, y + 0.37, -384.67], [-85.78, y + 0.02, -380.63], 55);
  await shot("shelf", [-85.26, y + 5, -384.67], [-85.28, y, -380.63], 60);
  const batches = await evaluate(page, dev => dev.host().gpuDriven.lastBatches.map(b => b.name).filter(n => n.includes("#stream/")), null);
  const quiet = RIVER_POSES.find(p => p.id === "G2")!;
  await settle(page, quiet);
  await shot("pocket", [-75.22, 19.39, -299.22], [-75.42, 18.26, -296.73], 54);
  const result = { proof, plant, worstGap, tip, frames: series, moss, ring, batches, errors };
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  writeFileSync(join(RENDER_REFS, "runs", "pre07c.json"), JSON.stringify(result, null, 2));
  console.log({ plant, worstGap, tip, batches, errors });
  expect(batches.length).toBeGreaterThan(0);
  expect(moss.slice(1).every(m => m.y > m.terrainHeight)).toBe(true);
  expect(worstGap).toBeLessThan(0.01);
  expect(series.every(f => f.count > 4 && f.root!.slip < 0.002)).toBe(true);
  expect(tip).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
