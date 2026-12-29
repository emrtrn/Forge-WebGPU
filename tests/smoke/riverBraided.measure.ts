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
    { id: "air", position: [-82.49, 73.92, -235.43], target: [-91.94, 16.09, -210.33] },
    { id: "fork", position: [-98.07, 35.93, -234.47], target: [-93.33, 16.04, -213.86] },
    { id: "head", position: [-97.55, 20.97, -228.2], target: [-95.65, 16, -219.07] },
    { id: "water", position: [-99.54, 16.97, -227.19], target: [-94.69, 16.1, -219.31] },
    { id: "bank", position: [-87.55, 18.33, -218.8], target: [-90.25, 16.06, -214.13] },
  ],
  11: [
    { id: "ridge", position: [-410.73, 177.64, 389.31], target: [-428.67, 109.93, 364.83] },
    { id: "arms", position: [-403.64, 135.64, 368.07], target: [-433.46, 109.04, 365.54] },
    { id: "gravel", position: [-417.63, 115.69, 366.72], target: [-428.67, 109.93, 364.83] },
    { id: "stream", position: [-421.95, 111.26, 364.02], target: [-432.85, 109.04, 366.33] },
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
