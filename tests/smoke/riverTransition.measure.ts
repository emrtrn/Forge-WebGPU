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
  { id: "wide", position: [-78.47, 30.45, -315.6], target: [-72.96, 18.19, -291.84] },
  { id: "air", position: [-72.01, 81.34, -302.81], target: [-72.4, 18.26, -296.81] },
  { id: "bank", position: [-68.8, 20.12, -282.43], target: [-61.83, 18.36, -277.69] },
  { id: "water", position: [-69.25, 18.77, -298.58], target: [-66.21, 18.23, -289.75] },
  { id: "reverse", position: [-77.47, 21.03, -278.5], target: [-71.18, 18.3, -299.74] },
  { id: "riffle", position: [-68.01, 20.94, -302.67], target: [-63.75, 18.36, -305.18] },
  { id: "pool", position: [-104.09, 27.01, -240.67], target: [-101.92, 16.24, -227.21] },
  { id: "run", position: [-98.86, 19.63, -219.57], target: [-92.87, 15.84, -208.88] },
  { id: "gravel", position: [-89.37, 24.01, -205.18], target: [-80.58, 15.83, -195.14] },
  { id: "pocket", position: [-78.22, 19.4, -191.75], target: [-71.4, 15.76, -184.27] },
];

function route(i: number, sign: number): Pose {
  const z = -325 + i / 2;
  const x = (v: number) => -72.4 - 0.012 * (v + 300) ** 2;
  const y = (v: number) => 18.16 - (v + 297) * 0.035;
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
