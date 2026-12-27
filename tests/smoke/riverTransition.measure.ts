// PRE-06c / PRE-11e. npm run measure:river-ecosystem -- -g "river transition"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { RenderHost } from "../../src/render/host/renderHost.ts";
import { evaluate, settle, type Pose } from "./lakeMeasurePage.ts";
import { RENDER_REFS, REPO_ROOT } from "./renderPaths.ts";
import { aquaticLevel, mediterraneanLevel, riverLevel, TRANSITIONS, transitionLevel } from "./riverEcosystemScene.ts";
import { RIVER_CAMERA, RIVER_POSES } from "./riverReference.ts";
import { isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

interface Hooks {
  host(): RenderHost;
  cameraFov(fov: number): void;
}
const views: Pose[] = [
  RIVER_POSES.find(p => p.id === "G2")!,
  { id: "wide", position: [44, 21, 41], target: [38, 9, 65] },
  { id: "air", position: [38, 72, 54], target: [38, 9, 60] },
  { id: "bank", position: [32, 11.02, 73], target: [24, 9.28, 75.5] },
  { id: "water", position: [35, 9.48, 58], target: [31, 9.05, 66] },
  { id: "reverse", position: [39, 12, 79], target: [37, 9, 57] },
  { id: "riffle", position: [34, 11.6, 54], target: [29.8, 9, 51.5] },
  { id: "pool", position: [52, 18, 123], target: [55, 7.5, 136] },
  { id: "run", position: [57, 11, 144], target: [60, 7, 156] },
  { id: "gravel", position: [61, 15, 161], target: [64, 6.5, 174] },
  { id: "pocket", position: [65, 10, 178], target: [66, 6.2, 188] },
];

function route(i: number, sign: number): Pose {
  const z = 32 + i / 2;
  const x = (v: number) => 38 + 0.005 * (v - 60) ** 2;
  const y = (v: number) => 8.9 - (v - 60) * 0.02;
  const look = z + 12 * sign;
  return { id: String(i), position: [x(z), y(z) + 4, z], target: [x(look), y(look), look] };
}

function types(profile: string) {
  const file = join(REPO_ROOT, "content/packs/starter/ecosystems", profile + ".riverecosystem.json");
  const { layers } = JSON.parse(readFileSync(file, "utf8")) as { layers: { foliageType: string }[] };
  return new Set(layers.map(layer => layer.foliageType));
}

async function draw(page: Page, pose: Pose, steps: number) {
  await evaluate(page, async (dev, { pose, steps, hour }) => {
    dev.moveCamera(...pose.position, pose.target);
    dev.setHour(hour);
    for (let i = 0; i < steps; i++) await dev.step(0, false);
  }, { pose, steps, hour: RIVER_CAMERA.hour });
}

async function cross(page: Page, output: string, sign: number) {
  const folder = join(output, sign > 0 ? "down" : "up");
  mkdirSync(folder, { recursive: true });
  const samples = [];
  for (let i = 0; i <= 112; i++) {
    const pose = route(sign > 0 ? i : 112 - i, sign);
    const station = i % 56 === 0;
    if (station) await settle(page, pose);
    await draw(page, pose, station ? 12 : 2);
    if (station) {
      // The far edge of the ring retains cells and density bands according to
      // approach direction. Compare actual transforms around the same station.
      const instances = await evaluate(page, (dev, [x, , z]) => {
        const batches = (dev as unknown as Hooks).host().gpuDriven.lastBatches;
        const local: Record<string, { bandEdge: boolean; hashes: number[] }> = {};
        for (const { name, instances, cullBatch } of batches) {
          if (!name.startsWith("foliage/")) continue;
          const m = instances.matrices();
          for (let i = 0; i < instances.count * 16; i += 16) {
            if ((m[i + 12]! - x) ** 2 + (m[i + 14]! - z) ** 2 > 16 ** 2) continue;
            const words = new Uint32Array(m.buffer, m.byteOffset + i * 4, 16);
            let hash = 0x811c9dc5;
            for (const word of words) hash = Math.imul(hash ^ word, 0x01000193);
            // In this 16 m disc only short-range 32 m cells can touch
            // a thinning band. planFoliageRing retains a quarter cell.
            const cx = Math.floor(m[i + 12]! / 32) * 32, cz = Math.floor(m[i + 14]! / 32) * 32;
            const distance = Math.hypot(Math.max(cx - x, x - cx - 32, 0), Math.max(cz - z, z - cz - 32, 0));
            const bandEdge = cullBatch.cullEnd > 0 && distance + 8 >= cullBatch.cullEnd / 3;
            (local[name + "/" + cx + "_" + cz] ??= { bandEdge, hashes: [] }).hashes.push(hash);
          }
        }
        for (const group of Object.values(local)) group.hashes.sort((a, b) => a - b);
        return local;
      }, pose.position);
      samples.push({ pose, instances });
    }
    await page.screenshot({ path: join(folder, String(i).padStart(3, "0") + ".jpg"), quality: 89 });
  }
  return samples;
}

for (const [from, to] of TRANSITIONS) {
  const cases = [
    [from + "-" + to, transitionLevel(from)],
    [from, from === "MediterraneanRiver" ? mediterraneanLevel(37687) : riverLevel(37687, from, "full")],
    [to, to === "WetlandRiver" ? aquaticLevel(to) : riverLevel(37687, to, "full")],
  ] as const;
  for (const [name, level] of cases) test("river transition " + name, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => {
      if (m.type() === "error" && !isOptionalHlodMiss(m) || /device lost|not drawn|validation error|not a placed One per Cluster/i.test(m.text())) errors.push(m.text());
    });
    const output = join(RENDER_REFS, "candidates", "pre11e", name);
    mkdirSync(output, { recursive: true });
    await openSmokeLevel(page, level, views[0]!);
    const proof = await evaluate(page, (dev, camera) => {
      dev.setHour(camera.hour);
      const hooks = dev as unknown as Hooks;
      hooks.cameraFov(camera.fov);
      return hooks.host().proof;
    }, RIVER_CAMERA);
    expect(proof.backend).toBe("webgpu");
    expect(Object.values(proof.adapter ?? {}).join(" ")).not.toMatch(/swiftshader|software|fallback|llvmpipe|warp/i);
    for (const pose of views) {
      if (["G2", "pool", "gravel"].includes(pose.id)) await settle(page, pose);
      await draw(page, pose, 16);
      await page.getByTestId("forge-canvas").screenshot({ path: join(output, pose.id + ".png") });
    }
    const down = level === transitionLevel(from) ? await cross(page, output, 1) : [];
    const up = down.length ? await cross(page, output, -1) : [];
    mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
    writeFileSync(join(RENDER_REFS, "runs", "pre11e-" + name + ".json"),
      JSON.stringify({ level, proof, camera: RIVER_CAMERA, views, down, up, errors }, null, 2));
    expect(errors).toEqual([]);
    if (down.length) {
      const middle = Object.keys(down[1]!.instances).map(name => name.split("/")[1]!.split("#")[0]!);
      const a = types(from), b = types(to);
      expect(middle.some(id => a.has(id) && !b.has(id)), from).toBe(true);
      expect(middle.some(id => b.has(id) && !a.has(id)), to).toBe(true);
    }
    for (const [i, sample] of down.entries()) {
      expect(Object.keys(sample.instances).length).toBeGreaterThan(0);
      const a = sample.instances, b = up[down.length - 1 - i]!.instances;
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const left = a[key]?.hashes ?? [], right = b[key]?.hashes ?? [];
        const label = sample.pose.id + " " + key;
        if (!(a[key] ?? b[key])!.bandEdge) expect(left, label).toEqual(right);
        else {
          // Distance thinning may remove slots but must never move or replace them.
          const [few, many] = left.length <= right.length ? [left, right] : [right, left];
          let next = 0;
          for (const hash of many) if (hash === few[next]) next++;
          expect(next, label).toBe(few.length);
        }
      }
    }
  });
}
