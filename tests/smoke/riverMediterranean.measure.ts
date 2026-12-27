// PRE-11d. npm run measure:river-ecosystem -- -g "Mediterranean banks"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { RenderHost } from "../../src/render/host/renderHost.ts";
import { evaluate, settle, type Pose } from "./lakeMeasurePage.ts";
import { REPO_ROOT, RENDER_REFS } from "./renderPaths.ts";
import { mediterraneanLevel, riverLevel, RIVER_SEEDS } from "./riverEcosystemScene.ts";
import { RIVER_CAMERA, RIVER_POSES } from "./riverReference.ts";
import { isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

interface Hooks { host(): RenderHost; cameraFov(fov: number): void }
const near: Record<string, Pose[]> = {
  G1: [
    { id: "shelf", position: [182, 100.5, -271], target: [189, 98, -265] },
  ],
  G2: [
    { id: "bank", position: [26.7, 10.49, 63.55], target: [25, 10.13, 65.1] },
    { id: "karst", position: [30.3, 9.18, 67.6], target: [26, 9.23, 75] },
    { id: "slope", position: [32, 11.02, 73], target: [24, 9.28, 75.5] },
    { id: "bar", position: [34, 11.6, 54], target: [29.8, 9, 51.5] },
    { id: "wide", position: [44, 21, 41], target: [38, 9, 65] },
  ],
  G3: [
    { id: "flower", position: [53.97, 7.05, 222.97], target: [52.36, 6.82, 224.6] },
    { id: "margin", position: [56.7, 6.72, 219], target: [52.4, 6.05, 225.2] },
    { id: "tuft", position: [50.3, 7.56, 218.4], target: [51.7, 6.28, 221.4] },
    { id: "water", position: [62.9, 5.73, 223], target: [59.5, 5.8, 228] },
    { id: "bend", position: [64, 8, 250], target: [60.5, 5, 254] },
  ],
};

for (const profile of ["MediterraneanRiver", "MountainRiver"] as const) {
  const { layers } = JSON.parse(readFileSync(join(REPO_ROOT, "content/packs/starter/ecosystems",
    profile + ".riverecosystem.json"), "utf8")) as { layers: { id: string; foliageType: string }[] };
  for (const seed of [...RIVER_SEEDS].reverse()) test(`Mediterranean banks ${profile} ${seed}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => {
      if (m.type() === "error" && !isOptionalHlodMiss(m) || /device lost|not drawn|validation error|not a placed One per Cluster/i.test(m.text())) errors.push(m.text());
    });
    const output = join(RENDER_REFS, "candidates", "pre11d", profile);
    mkdirSync(output, { recursive: true });
    const poses = RIVER_POSES.filter(p => p.seed === seed);
    const level = profile === "MountainRiver" ? riverLevel(seed, profile, "full") : mediterraneanLevel(seed);
    await openSmokeLevel(page, level, poses[0]!);
    const proof = await evaluate(page, (dev, camera) => {
      dev.setHour(camera.hour);
      const hooks = dev as unknown as Hooks;
      hooks.cameraFov(camera.fov);
      return hooks.host().proof;
    }, RIVER_CAMERA);
    expect(proof.backend).toBe("webgpu");
    expect(Object.values(proof.adapter ?? {}).join(" ")).not.toMatch(/swiftshader|software|fallback|llvmpipe|warp/i);
    const shots = [];
    for (const ref of poses) {
      const state = await settle(page, ref);
      for (const pose of [ref, ...(near[ref.id] ?? [])]) {
        const counts = await evaluate(page, async (dev, { pose, layers, hour }) => {
          dev.moveCamera(...pose.position, pose.target);
          dev.setHour(hour);
          for (let i = 0; i < 16; i++) await dev.step(0, false);
          const { gpuDriven: gpu, renderer } = (dev as unknown as Hooks).host();
          const main = gpu.lastViews.find(v => v.role === "main")!.layer;
          const counts: Record<string, number> = {};
          for (const batch of gpu.lastBatches) {
            const type = batch.name.split("/")[1]?.split("#")[0];
            const shared = layers.filter(l => l.foliageType === type).map(l => l.id).join("+");
            if (!shared || !batch.name.startsWith("foliage/")) continue;
            const lods = await batch.readCounts(renderer, batch.viewLayers.indexOf(main));
            counts[shared] = lods.reduce((a, b) => a + b, counts[shared] ?? 0);
          }
          return counts;
        }, { pose, layers, hour: RIVER_CAMERA.hour });
        await page.getByTestId("forge-canvas").screenshot({ path: join(output, pose.id + ".png") });
        shots.push({ pose, state, counts });
        console.log(profile, pose.id);
      }
    }
    mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
    writeFileSync(join(RENDER_REFS, "runs", `pre11d-${profile}-${seed}.json`),
      JSON.stringify({ level, proof, camera: RIVER_CAMERA, shots, errors }, null, 2));
    expect(errors).toEqual([]);
    if (profile === "MediterraneanRiver") {
      for (const prefix of ["oleander", "boulder", "dry-tuft", "bar-gravel"]) {
        expect(shots.some(s => Object.entries(s.counts).some(([id, n]) => id.startsWith(prefix) && n > 0)), prefix).toBe(true);
      }
    }
  });
}
