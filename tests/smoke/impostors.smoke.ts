// Plant impostors (vegetation plan PG3, §6.4): the starter pack's Broadleaf
// and Conifer as single `forge.plant` actors in L03, each drawn once with
// LOD 0 forced and once with the impostor forced (`__forgeDev.foliageLod`),
// from the same camera. Paused and stepped, wind calm, per backend and
// family:
// - silhouettes (with their shadows) agree from 90 m around the tree (four
//   directions), from 30° and 60° up and from above: intersection over union
//   of what the tree changes, in 6 px blocks (the scale the frames resolve);
// - the same in winter (the deciduous tree bare) and in autumn (part shed);
// - PG3b.3: in every comparison, and for a scaled tree leaning 10°, the
//   tight card draws the full card's image (shadow included);
// - no page or GPU error.
// WebGPU shots of the first view go to render-refs/candidates/pg3-impostor-*.png
// for the eye; the look is the user's. WebGL2 runs the CPU twin (never a
// WebGPU acceptance).

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { buildLevelFoliage } from "../../src/core/level/foliageCells.ts";
import { RENDER_REFS, SMOKE_SCENES, SMOKE_VIEWPORT } from "./renderScenes.ts";
import { isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

interface Dev {
  pause(): void;
  step(ms: number): Promise<{ ran: boolean }>;
  spawn(raw: unknown[]): string[];
  moveCamera(x: number, y: number, z: number, look?: readonly [number, number, number]): void;
  levelSettings(patch: unknown): unknown;
  setSeason(season: string): void;
  setSurface(surface: { snowCoverage?: number; wetness?: number }): void;
  foliageLod(lod: number | null): Promise<void>;
  impostorTightCard(on: boolean): Promise<void>;
  destroy(ids: string[]): void;
  gpuDriven: { check(): Promise<{ name: string; gpu: number[] }[]> };
}
const forge = <T>(page: Page, run: string, arg?: unknown): Promise<T> =>
  page.evaluate(([source, value]) => (new Function("dev", "arg", `return (${source})(dev, arg);`) as (dev: Dev, arg: unknown) => unknown)(
    (window as unknown as { __forgeDev: Dev }).__forgeDev, value), [run, arg] as const) as Promise<T>;
const steps = async (page: Page, count: number): Promise<void> => {
  for (let i = 0; i < count; i += 1) await forge(page, "(d) => d.step(1000 / 60)");
};

const FAMILIES = { broadleaf: "ast_e6beb70fb2c3ee3f49dc40b4d332462c", conifer: "ast_07a452d81c19c7908b08569cde5297e9" } as const;
const TREE: readonly [number, number] = [300, 322];
/** The impostor is the batch's last LOD (three model LODs + impostor). */
const IMPOSTOR_LOD = 3;

/**
 * Intersection over union of what `a` and `b` change against `empty` (luminance step > 10 / 255), in 6 px blocks
 * (a block counts when any of its pixels changed): the silhouette at the scale the impostor's frames resolve, not
 * single thin leaves.
 */
async function silhouetteIou(page: Page, empty: Buffer, a: Buffer, b: Buffer): Promise<{ iou: number; pixels: number }> {
  return page.evaluate(async (images) => {
    const pixels = async (base64: string) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    };
    const [e, x, y] = await Promise.all(images.map(pixels));
    const lum = (d: Uint8ClampedArray, i: number) => 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
    const width = 1920, block = 6, columns = Math.ceil(width / block);
    const blocksA = new Set<number>(), blocksB = new Set<number>();
    let inA = 0;
    for (let i = 0; i < e!.length; i += 4) {
      const pixel = i / 4, cell = Math.floor(Math.floor(pixel / width) / block) * columns + Math.floor((pixel % width) / block);
      if (Math.abs(lum(x!, i) - lum(e!, i)) > 10) { blocksA.add(cell); inA += 1; }
      if (Math.abs(lum(y!, i) - lum(e!, i)) > 10) blocksB.add(cell);
    }
    let both = 0;
    for (const cell of blocksA) if (blocksB.has(cell)) both += 1;
    const either = blocksA.size + blocksB.size - both;
    return { iou: either ? both / either : 0, pixels: inA };
  }, [empty, a, b].map((image) => image.toString("base64")));
}

/**
 * PG3b.3: share of the pixels either shot changes against `empty` where the tight and the full card differ
 * (any channel > 8 / 255). The tight card is conservative: the same image, its shadow included.
 */
async function cardDiff(page: Page, empty: Buffer, tight: Buffer, full: Buffer): Promise<number> {
  return page.evaluate(async (images) => {
    const pixels = async (base64: string) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    };
    const [e, a, b] = await Promise.all(images.map(pixels));
    const lum = (d: Uint8ClampedArray, i: number) => 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
    let either = 0, differ = 0;
    for (let i = 0; i < e!.length; i += 4) {
      if (Math.abs(lum(a!, i) - lum(e!, i)) <= 10 && Math.abs(lum(b!, i) - lum(e!, i)) <= 10) continue;
      either += 1;
      if (Math.abs(a![i]! - b![i]!) > 8 || Math.abs(a![i + 1]! - b![i + 1]!) > 8 || Math.abs(a![i + 2]! - b![i + 2]!) > 8) differ += 1;
    }
    return either ? differ / either : 0;
  }, [empty, tight, full].map((image) => image.toString("base64")));
}

test.use({ viewport: SMOKE_VIEWPORT });

for (const atlasAvailable of [true, false]) {
  const label = atlasAvailable ? "a saved painted cell draws the family's impostor" : "a missing atlas keeps the last mesh LOD in a painted cell";
  test(`impostors (webgpu): ${label}`, async ({ page }) => {
    const scene = SMOKE_SCENES.find((entry) => entry.id === "l03")!;
    const [x, z] = TREE;
    const type = "ast_424d01f7324122c5f5a0a325141a1be9";
    const { index, cells } = buildLevelFoliage({
      level: "lvl_21174ebe1d5d2065897aad2153826865", cellSize: 128,
      groups: [{ type, instances: [{ position: [x, 0, z], rotation: [0, 0, 0, 1], scale: 1, seed: 7 }] }],
    });
    await page.route((url) => url.pathname === "/__forge/read"
      && (url.searchParams.get("path") ?? "").startsWith(`${scene.level}/foliage`), async (route) => {
      const path = new URL(route.request().url()).searchParams.get("path")!;
      if (path === `${scene.level}/foliage.json`) {
        await route.fulfill({ json: index, headers: { "X-Forge-Revision": "smoke-painted-index" } });
        return;
      }
      const cell = cells.get(path.slice(`${scene.level}/foliage/`.length, -".bin".length));
      if (cell) await route.fulfill({ body: Buffer.from(cell), contentType: "application/octet-stream" });
      else await route.fallback();
    });
    let misses = 0;
    const missingAtlas = (url: URL) => url.pathname === "/__forge/read"
      && (url.searchParams.get("path") ?? "").endsWith("/Broadleaf_1_impostor_albedo.ktx2");
    if (!atlasAvailable) await page.route(missingAtlas, async (route) => {
      misses += 1;
      await route.fulfill({ status: 404 });
    });

    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() !== "error" || isOptionalHlodMiss(message)) return;
      const source = message.location().url;
      if (!atlasAvailable && source && missingAtlas(new URL(source)) && message.text().includes("404")) return;
      errors.push(message.text());
    });
    await openSmokeLevel(page, scene.level, { id: "painted-tree", position: [x, 5, z + 90], target: [x, 6, z] });
    await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
    await forge(page, "(d) => d.pause()");
    for (const lod of [2, IMPOSTOR_LOD]) {
      await forge(page, "(d, a) => d.foliageLod(a)", lod);
      await steps(page, 24);
      const counts = await forge<number[] | null>(page, "(d, a) => d.gpuDriven.check().then((rows) => rows.find((row) => row.name.includes(a))?.gpu ?? null)", type);
      const expected = !atlasAvailable ? [0, 0, 1] : lod === 2 ? [0, 0, 1, 0] : [0, 0, 0, 1];
      expect(counts, `painted tree when LOD ${lod} is requested`).toEqual(expected);
    }
    if (!atlasAvailable) expect(misses, "the selected prototype requested the missing atlas").toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });
}

for (const backend of ["webgpu", "webgl"] as const) for (const [name, family] of Object.entries(FAMILIES)) {
  test(`impostors (${backend}, ${name}): the impostor keeps the tree's silhouette and season`, async ({ page }) => {
    test.setTimeout(400_000);
    const webgl = backend === "webgl";
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text()); });
    const scene = SMOKE_SCENES.find((entry) => entry.id === "l03")!;
    await openSmokeLevel(page, scene.level, scene.poses[0]!, webgl ? "&forceWebGL" : "");
    await expect(page.locator(`canvas[data-forge-backend='${webgl ? "webgl2" : "webgpu"}']`)).toBeVisible();
    await page.waitForTimeout(800);
    await forge(page, "(d) => d.pause()");
    await forge(page, "(d) => d.levelSettings({ wind: { directionDeg: 45, strength: 0, gust: 0 } })");
    await forge(page, "(d) => d.setSeason('summer')");
    await forge(page, "(d) => d.setSurface({ snowCoverage: 0, wetness: 0 })");
    const shot = () => page.getByTestId("forge-canvas").screenshot();
    const [x, z] = TREE;
    // A distance the impostor is meant for (the tree ~ 120 px tall), not a close-up of its 128 px frames.
    const D = 90;
    const views: { name: string; eye: [number, number, number]; look: [number, number, number] }[] = [0, 90, 180, 270].map((deg) => ({
      name: `${deg}°`, eye: [x + D * Math.sin(deg * Math.PI / 180), 5, z + D * Math.cos(deg * Math.PI / 180)], look: [x, 6, z],
    }));
    for (const elevation of [30, 60]) {
      const r = elevation * Math.PI / 180;
      views.push({ name: `${elevation}° up`, eye: [x + D * Math.cos(r) * 0.6, 6 + D * Math.sin(r), z + D * Math.cos(r) * 0.8], look: [x, 6, z] });
    }
    views.push({ name: "above", eye: [x, 95, z + 15], look: [x, 0, z] });
    const look = async (view: (typeof views)[number]) => {
      await forge(page, "(d, a) => d.moveCamera(a[0], a[1], a[2], a[3])", [...view.eye, view.look]);
      await steps(page, 24);
    };
    const empties: Buffer[] = [];
    for (const view of views) { await look(view); empties.push(await shot()); }

    await forge(page, "(d, a) => d.spawn(a)", [{
      id: "act_000000000000000000000000000d0001", name: "Impostor Tree", class: null, parent: null, spatiallyLoaded: true,
      transform: { p: [x, 0, z], r: [0, Math.sin(0.35), 0, Math.cos(0.35)], s: [1, 1, 1] },
      components: { plant: { type: "forge.plant@1", family, prototype: 0, seed: 7 } },
    }]);
    // Models, textures and programs: step until both representations draw.
    await look(views[0]!);
    for (const lod of [0, IMPOSTOR_LOD]) {
      await forge(page, "(d, a) => d.foliageLod(a)", lod);
      await steps(page, 120);
      // Textures arrive in real time, not in stepped frames (WebGL2's first LOD 0 shot came in half drawn).
      await page.waitForTimeout(1000);
      await steps(page, 24);
    }
    const save = (file: string, image: Buffer): void => {
      if (webgl) return;
      mkdirSync(join(RENDER_REFS, "candidates"), { recursive: true });
      writeFileSync(join(RENDER_REFS, "candidates", `pg3-impostor-${name}-${file}.png`), image);
    };
    const compare = async (view: (typeof views)[number], empty: Buffer, label: string) => {
      await look(view);
      await forge(page, "(d, a) => d.foliageLod(a)", 0);
      await steps(page, 24);
      const model = await shot();
      await forge(page, "(d, a) => d.foliageLod(a)", IMPOSTOR_LOD);
      await steps(page, 24);
      const impostor = await shot();
      await forge(page, "(d) => d.impostorTightCard(false)");
      await steps(page, 24);
      const full = await shot();
      await forge(page, "(d) => d.impostorTightCard(true)");
      const { iou, pixels } = await silhouetteIou(page, empty, model, impostor);
      const card = await cardDiff(page, empty, impostor, full);
      cards.push({ label: `${label} ${view.name}`, diff: card });
      console.log(`impostors (${backend}, ${name}) ${label} ${view.name}: IoU ${iou.toFixed(3)}, ${pixels} model pixels, tight / full card diff ${card.toFixed(4)}`);
      return { iou, pixels, model, impostor };
    };
    const cards: { label: string; diff: number }[] = [];

    expect(errors, "no error before the comparisons").toEqual([]);
    // Side views (with the shadow) are held to 0.75; from above a conifer's needles fall below a pixel on the
    // model at this distance while the supersampled bake keeps them, so 0.55 there.
    const summer: { iou: number; floor: number }[] = [];
    for (const [index, view] of views.entries()) {
      const result = await compare(view, empties[index]!, "summer");
      expect(result.pixels, `the tree draws (${view.name})`).toBeGreaterThan(1000);
      expect(result.pixels, `only the tree and its shadow change (${view.name})`).toBeLessThan(1920 * 1080 * 0.5);
      summer.push({ iou: result.iou, floor: view.name.endsWith("°") ? 0.75 : 0.55 });
      if (index === 0) { save("summer-model", result.model); save("summer-impostor", result.impostor); }
    }
    for (const [season, label] of [["winter", "winter"], ["autumn", "autumn"]] as const) {
      await forge(page, "(d, a) => d.setSeason(a)", season);
      const result = await compare(views[0]!, empties[0]!, label);
      summer.push({ iou: result.iou, floor: 0.75 });
      save(`${label}-model`, result.model); save(`${label}-impostor`, result.impostor);
    }
    // PG3b.3: a tree leaning 10° (yawed as before, scaled): the tight card still holds every frame it blends.
    await forge(page, "(d) => d.setSeason('summer')");
    await forge(page, "(d, a) => d.destroy(a)", ["act_000000000000000000000000000d0001"]);
    // Half angles: yaw 0.7 rad as above, lean 10°.
    const lean = 5 * Math.PI / 180, yaw = 0.35;
    await forge(page, "(d, a) => d.spawn(a)", [{
      id: "act_000000000000000000000000000d0002", name: "Impostor Tree (leaning)", class: null, parent: null, spatiallyLoaded: true,
      // yaw (about y) then lean (about x): q = q_yaw * q_lean.
      transform: { p: [x, 0, z], r: [Math.cos(yaw) * Math.sin(lean), Math.sin(yaw) * Math.cos(lean), -Math.sin(yaw) * Math.sin(lean), Math.cos(yaw) * Math.cos(lean)], s: [1.2, 1.2, 1.2] },
      components: { plant: { type: "forge.plant@1", family, prototype: 0, seed: 7 } },
    }]);
    await look(views[0]!);
    for (const lod of [0, IMPOSTOR_LOD]) {
      await forge(page, "(d, a) => d.foliageLod(a)", lod);
      await steps(page, 60);
    }
    for (const index of [0, 4, 6]) await compare(views[index]!, empties[index]!, "leaning");
    await forge(page, "(d) => d.foliageLod(null)");
    for (const { iou, floor } of summer) expect(iou, "silhouettes agree").toBeGreaterThan(floor);
    for (const { label, diff } of cards) expect(diff, `the tight card draws what the full card draws (${label})`).toBeLessThan(0.02);
    expect(errors).toEqual([]);
  });
}
