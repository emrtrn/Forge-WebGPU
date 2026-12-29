// PRE-11c. npm run measure:river-ecosystem -- -g "aquatic profiles"
// FORGE_PRE11C_MOVIE=1 records both shelves at 24 fps.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { RenderHost } from "../../src/render/host/renderHost.ts";
import { evaluate, settle, type Pose } from "./lakeMeasurePage.ts";
import { REPO_ROOT, RENDER_REFS } from "./renderPaths.ts";
import { AQUATIC_PROFILES, aquaticLevel, TURBID_LEVEL } from "./riverEcosystemScene.ts";
import { RIVER_POSES } from "./riverReference.ts";
import { openSmokeLevel, isOptionalHlodMiss } from "./smokePage.ts";

const folder = join(RENDER_REFS, "candidates", "pre11c");
interface Hooks { host(): RenderHost; cameraFov(fov: number): void }
interface Layer { id: string; foliageType: string }
const views: Pose[] = [
  { id: "G2", position: [-72.92, 19.74, -299.15], target: [-76.6, 18.12, -297.01] },
  { id: "G3", position: [-84.93, 21.49, -381.85], target: [-85.77, 20.58, -379.33] },
];

for (const profile of AQUATIC_PROFILES) test("aquatic profiles " + profile, async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => {
    if (m.type() === "error" && !isOptionalHlodMiss(m) || /device lost|not drawn|validation error|not a placed One per Cluster/i.test(m.text())) errors.push(m.text());
  });
  const { layers } = JSON.parse(readFileSync(join(REPO_ROOT, "content/packs/starter/ecosystems",
    profile + ".riverecosystem.json"), "utf8")) as { layers: Layer[] };
  const g2 = RIVER_POSES.find(v => v.id === "G2")!;
  await openSmokeLevel(page, aquaticLevel(profile), g2);
  const proof = await evaluate(page, dev => {
    dev.setHour(12);
    (dev as unknown as Hooks).cameraFov(55);
    return (dev as unknown as Hooks).host().proof;
  }, null);
  expect(proof.backend).toBe("webgpu");
  expect(Object.values(proof.adapter ?? {}).join(" ")).not.toMatch(/swiftshader|software|fallback|llvmpipe|warp/i);
  const output = join(folder, profile);
  mkdirSync(output, { recursive: true });
  const shots: { name: string; pose: Pose; counts: Record<string, number>; state: Awaited<ReturnType<typeof settle>> }[] = [];
  for (const near of views) {
    const ref = RIVER_POSES.find(v => v.id === near.id)!;
    const state = await settle(page, ref);
    const capture = async (pose: Pose, name: string) => {
      const counts = await evaluate(page, async (dev, { pose, layers }) => {
        dev.moveCamera(...pose.position, pose.target);
        dev.setHour(12);
        for (let i = 0; i < 12; i++) await dev.step(0, false);
        const { gpuDriven: gpu, renderer } = (dev as unknown as Hooks).host();
        const main = gpu.lastViews.find(v => v.role === "main")!.layer;
        const results = await Promise.all(gpu.lastBatches.map(async batch => {
          const type = batch.name.split("/")[1]?.split("#")[0];
          // The ring batches by type. Different layers may share one model.
          const ids = layers.filter(l => l.foliageType === type).map(l => l.id);
          if (!ids.length || !batch.name.startsWith("foliage/")) return null;
          const lods = await batch.readCounts(renderer, batch.viewLayers.indexOf(main));
          return [ids.join("+"), lods.reduce((a, b) => a + b, 0)] as const;
        }));
        return Object.fromEntries(results.filter(r => r !== null));
      }, { pose, layers });
      await page.getByTestId("forge-canvas").screenshot({ path: join(output, name + ".png") });
      shots.push({ name, pose, counts, state });
      console.log(profile, name, Object.entries(counts).filter(([id]) => /lily|crowfoot|reed/.test(id)));
    };
    await capture(ref, near.id);
    if (near.id === "G2") {
      await capture({ id: "inlet", position: [-68.01, 20.94, -302.67], target: [-63.75, 18.36, -305.18] }, "inlet");
    } else {
      await capture({ id: "bend", position: [-84.12, 22.98, -355.63], target: [-87.22, 19.9, -351.01] }, "bend");
    }
    await capture(near, near.id + "-near");
    if (process.env.FORGE_PRE11C_MOVIE === "1") {
      const frames = join(output, near.id);
      mkdirSync(frames, { recursive: true });
      for (let i = 0; i < 96; i++) {
        await evaluate(page, dev => dev.step(1000 / 24, false), null);
        await page.screenshot({ path: join(frames, String(i).padStart(3, "0") + ".jpg"), quality: 92 });
      }
    }
  }
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  writeFileSync(join(RENDER_REFS, "runs", profile + ".json"), JSON.stringify({ proof, shots, errors }, null, 2));
  expect(errors).toEqual([]);
  const visible = (view: string, prefix: string) => shots.some(s => s.name.startsWith(view)
    && Object.entries(s.counts).some(([id, n]) => id.startsWith(prefix) && n > 0));
  if (profile === "WetlandRiver") {
    expect(visible("G2", "calm-lily")).toBe(true);
    expect(visible("G2", "reed")).toBe(true);
  } else {
    expect(visible("G3", "crowfoot")).toBe(true);
    expect(visible("G3", "pondweed")).toBe(true);
    // Same reference camera and seed. Only change the absorption distance.
    const ref = RIVER_POSES.find(p => p.id === "G3")!;
    await openSmokeLevel(page, TURBID_LEVEL, ref);
    await evaluate(page, dev => { dev.setHour(12); (dev as unknown as Hooks).cameraFov(55); }, null);
    await settle(page, ref);
    const names = await evaluate(page, dev => dev.host().gpuDriven.lastBatches.map(b => b.name), null);
    const has = (id: string) => names.some(n => n.startsWith("foliage/" + layers.find(l => l.id === id)!.foliageType + "#stream/"));
    expect(has("pondweed-13") || has("eelgrass-13")).toBe(false);
    expect([7, 19, 31].some(seed => has("crowfoot-" + seed))).toBe(true);
    await page.getByTestId("forge-canvas").screenshot({ path: join(output, "turbid.png") });
    expect(errors).toEqual([]);
  }
});
