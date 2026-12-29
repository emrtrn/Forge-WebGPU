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
    { id: "shelf", position: [-382.58, 118.53, 385.82], target: [-379.42, 116.03, 377.21] },
  ],
  G2: [
    { id: "bank", position: [-61.57, 19.71, -291.86], target: [-60.1, 19.32, -289.87] },
    { id: "karst", position: [-65.8, 18.34, -287.9], target: [-63.63, 18.31, -278.67] },
    { id: "slope", position: [-68.8, 20.12, -282.43], target: [-61.83, 18.36, -277.69] },
    { id: "bar", position: [-68.01, 20.94, -302.67], target: [-63.75, 18.36, -305.18] },
    { id: "wide", position: [-78.47, 30.45, -315.6], target: [-72.96, 18.19, -291.84] },
  ],
  G3: [
    { id: "flower", position: [-93.81, 22.4, -382.68], target: [-95.42, 22.15, -380.99] },
    { id: "margin", position: [-91.05, 22.1, -386.73], target: [-95.37, 21.38, -380.39] },
    { id: "tuft", position: [-97.44, 22.94, -387.39], target: [-96.07, 21.64, -384.28] },
    { id: "water", position: [-84.87, 21.09, -382.65], target: [-88.26, 21.1, -377.6] },
    { id: "bend", position: [-84.12, 22.98, -355.63], target: [-87.22, 19.9, -351.01] },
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
