// PB3b (buildings plan §6.6): the anatolian-town buildings clean, half and most worn, photographed, and what the wear
// costs the GPU when a house fills the picture. `off` is the same clean house with the material's wear switched off (a
// second page): what every building pays for the rounded edges and the branch.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { requireCityGpu } from "./cityPage.ts";
import { equalClockCost, watchGpuClock } from "./gpuClock.ts";
import { evaluate, frames, settle, type Frame, type Pose } from "./lakeMeasurePage.ts";
import { pick } from "./measureLength.ts";
import { RENDER_REFS, SMOKE_QUALITY, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

const LEVEL = "content/levels/PB3b";
/** M_RenderWall, M_TimberWall, M_BuildingTrim. */
const MATERIALS = ["ast_4908a2aba054849055eb2f34a06bde57", "ast_8d2a16841189110b129f31128fb73e00", "ast_6c6e7cf2493c2989e35ffe5c1ea3bc26"];
/** `Games/ForgeEditor/tools/pb3b/level.ts`: the houses' middles on the row whose fronts stand at z 24. */
const HOUSES = { render: [12.1, 23.5, 34.9], timber: [46.1, 57.1, 68.1] } as const, FRONT = 24;
const STATES = ["clean", "half", "most"] as const;
type Vec3 = readonly [number, number, number];
const VIEWS: readonly (readonly [string, Vec3, Vec3])[] = [
  ["front", [2.5, 1.7, 8.5], [0, 1.9, 0]], ["near", [-0.6, 1.6, 3.4], [-1.6, 1.5, 0]], ["corner", [6.6, 1.7, 3.6], [3.6, 1.4, -1.2]],
];
const at = (x: number, [id, from, to]: (typeof VIEWS)[number]): Pose => ({ id, position: [x + from[0], from[1], FRONT + from[2]], target: [x + to[0], to[1], FRONT + to[2]] });
const round = (value: number) => Math.round(value * 100) / 100;
const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1]!;

async function open(page: Page, errors: string[], pose: Pose, off = false): Promise<void> {
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text().slice(0, 600)); });
  if (off) await page.route((url) => MATERIALS.some((id) => url.href.includes(id)), async (route) => {
    const response = await route.fetch(), doc = await response.json() as { wear?: { enabled: boolean } };
    if (!doc.wear) throw new Error(`no wear in ${route.request().url()}`);
    doc.wear.enabled = false;
    await route.fulfill({ response, json: doc });
  });
  await page.bringToFront();
  await openSmokeLevel(page, LEVEL, pose, "", SMOKE_QUALITY);
  await requireCityGpu(page, SMOKE_QUALITY);
}

test("pictures", async ({ page }) => {
  const errors: string[] = [], out = join(RENDER_REFS, "candidates", "pb3b");
  mkdirSync(out, { recursive: true });
  const poses: Pose[] = [
    { id: "row-render", position: [23.5, 3.2, 36.5], target: [23.5, 2.2, 24] }, { id: "row-timber", position: [57.1, 3.2, 36.5], target: [57.1, 2.6, 24] },
    { id: "street", position: [6, 2.2, 28], target: [44, 3, 40] }, { id: "street-far", position: [40, 16, -60], target: [40, 2, 40] },
    // Over 5,000 triangles: the GPU-driven path, whose placement colour and wear come another way.
    { id: "flats", position: [61, 2, 26.5], target: [57.5, 4, 38] },
    ...Object.entries(HOUSES).flatMap(([kind, xs]) => VIEWS.flatMap((entry) => xs.map((x, i) => ({ ...at(x, entry), id: `${kind}-${entry[0]}-${STATES[i]}` })))),
  ];
  await open(page, errors, poses[0]!);
  for (const pose of poses) {
    await settle(page, pose);
    await frames(page, 20, 1);
    await page.getByTestId("forge-canvas").screenshot({ path: join(out, `${pose.id}.png`) });
  }
  for (const [name, snowCoverage, wetness] of [["wet", 0, 1], ["snow", 1, 0]] as const) {
    await page.evaluate((state) => (window as unknown as { __forgeDev: { setSurface(state: object): void } }).__forgeDev.setSurface(state), { snowCoverage, wetness });
    for (const kind of ["render", "timber"] as const) {
      await settle(page, at(HOUSES[kind][2], VIEWS[0]!));
      await frames(page, 20, 1);
      await page.getByTestId("forge-canvas").screenshot({ path: join(out, `${kind}-front-most-${name}.png`) });
    }
  }
  expect(errors).toEqual([]);
});

test("cost", async ({ page, context }) => {
  const errors: string[] = [], clock = watchGpuClock(), results = [], views = VIEWS.slice(0, 2);
  try {
    const off = await context.newPage();
    await open(off, errors, at(HOUSES.render[0], views[0]!), true);
    await open(page, errors, at(HOUSES.render[0], views[0]!));
    for (const one of [off, page]) await evaluate(one, (dev) => dev.pause(), null);
    const subjects = [{ state: "off", on: off, x: 0 }, ...STATES.map((state, x) => ({ state, on: page, x }))];
    for (const entry of views) for (const kind of ["render", "timber"] as const) {
      const blocks: Frame[][] = subjects.map(() => []);
      for (let lap = 0; lap < pick(6, 14); lap += 1) for (let k = 0; k < subjects.length; k += 1) {
        const i = lap % 2 ? subjects.length - 1 - k : k, { on, x } = subjects[i]!;
        await on.bringToFront();
        await settle(on, at(HOUSES[kind][x]!, entry));
        blocks[i]!.push(...await frames(on, 10, 25));
      }
      await page.waitForTimeout(400);
      const states = subjects.map(({ state }, i) => ({ state, gpuMs: round(middle(blocks[i]!.map(({ gpuMs }) => gpuMs))), submitMs: round(middle(blocks[i]!.map(({ submitMs }) => submitMs))), overOff: i ? equalClockCost(blocks[0]!, blocks[i]!, clock) : null }));
      for (const state of states) console.log(`${kind} ${entry[0]}: ${JSON.stringify(state)}`);
      results.push({ kind, view: entry[0], states });
    }
  } finally { clock.stop(); }
  const date = new Date().toISOString();
  writeFileSync(join(RENDER_REFS, "runs", `${date.replace(/[:.]/g, "-")}-building-wear.json`), `${JSON.stringify({ date, commit: git(["rev-parse", "HEAD"]), viewport: SMOKE_VIEWPORT, quality: SMOKE_QUALITY, results, errors }, null, 1)}\n`);
  expect(errors).toEqual([]);
});

// Does a far edge flicker? The camera drifts by a fraction of a pixel; what each pixel changes from step to step, with
// the wear on and off.
test("shimmer", async ({ page, context }) => {
  const errors: string[] = [], result: Record<string, number> = {};
  const pose = (step: number): Pose => ({ id: "far", position: [40 + step * 0.012, 5, 95], target: [40 + step * 0.012, 3, 40] });
  const off = await context.newPage();
  await open(off, errors, pose(0), true);
  await open(page, errors, pose(0));
  for (const [name, one] of [["off", off], ["on", page]] as const) {
    await one.bringToFront();
    let before: Buffer | null = null, sum = 0, count = 0;
    for (let step = 0; step < 10; step += 1) {
      await settle(one, pose(step));
      const { data, info } = await sharp(await one.getByTestId("forge-canvas").screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      // The buildings' part of the picture.
      if (before) for (let y = Math.round(info.height * 0.35); y < info.height * 0.6; y += 1) for (let x = Math.round(info.width * 0.15) * 3; x < info.width * 0.85 * 3; x += 1) {
        const at = y * info.width * 3 + x;
        sum += Math.abs(data[at]! - before[at]!); count += 1;
      }
      before = data;
    }
    result[name] = round(sum / count);
  }
  console.log(`shimmer, mean change a step (0-255): ${JSON.stringify(result)}`);
  expect(errors).toEqual([]);
  expect(result.on!).toBeLessThan(result.off! * 1.1);
});
