// PRE-14a. npm run measure:river-ecosystem -- -g "braided islands"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { RenderHost } from "../../src/render/host/renderHost.ts";
import { evaluate, settle, type Pose } from "./lakeMeasurePage.ts";
import { REPO_ROOT, RENDER_REFS } from "./renderPaths.ts";
import { braidedLevel, riverLevel, RIVER_SEEDS } from "./riverEcosystemScene.ts";
import { RIVER_CAMERA } from "./riverReference.ts";
import { isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

interface Hooks { host(): RenderHost; cameraFov(fov: number): void }
const views: Record<number, Pose[]> = {
  37687: [
    { id: "air", position: [60, 66, 76], target: [48, 8, 108] },
    { id: "fork", position: [45, 28, 81], target: [48, 8, 104] },
    { id: "head", position: [46, 13, 88], target: [47, 8, 98] },
    { id: "water", position: [44, 8.9, 89], target: [48, 8, 98] },
    { id: "bank", position: [55, 10.3, 101], target: [51, 8, 105] },
  ],
  11: [
    { id: "ridge", position: [293, 147, -325], target: [307, 79, -357] },
    { id: "arms", position: [285, 105, -346], target: [311, 78, -359] },
    { id: "gravel", position: [298, 85, -351], target: [307, 79, -357] },
    { id: "stream", position: [301, 80.5, -355], target: [311, 78, -358] },
  ],
};

for (const profile of ["BraidedRiver", "Off"] as const) {
  const { layers } = JSON.parse(readFileSync(join(REPO_ROOT, "content/packs/starter/ecosystems",
    "BraidedRiver.riverecosystem.json"), "utf8")) as { layers: { id: string; foliageType: string }[] };
  for (const seed of [...RIVER_SEEDS].reverse()) test(`braided islands ${profile} ${seed}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => {
      if (m.type() === "error" && !isOptionalHlodMiss(m) || /device lost|not drawn|validation error|not a placed One per Cluster/i.test(m.text())) errors.push(m.text());
    });
    const output = join(RENDER_REFS, "candidates", "pre14a", profile);
    mkdirSync(output, { recursive: true });
    const poses = views[seed]!;
    const level = profile === "Off" ? riverLevel(seed, "ForestCreek", "off") : braidedLevel(seed);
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
    const state = await settle(page, poses[0]!);
    for (const pose of poses) {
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
    mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
    writeFileSync(join(RENDER_REFS, "runs", `pre14a-${profile}-${seed}.json`),
      JSON.stringify({ level, proof, camera: RIVER_CAMERA, shots, errors }, null, 2));
    expect(errors).toEqual([]);
    if (profile === "BraidedRiver") {
      for (const prefix of ["isle-cobble", "isle-gravel"]) {
        expect(shots.some(s => Object.entries(s.counts).some(([id, n]) => id.startsWith(prefix) && n > 0)), prefix).toBe(true);
      }
    }
  });
}
