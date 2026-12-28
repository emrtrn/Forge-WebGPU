// PB3b (buildings plan §6.6): the trial facade photographed in its four states, and what each costs the GPU when it
// fills the picture. One page: the states stand side by side, so only the camera moves between them.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { requireCityGpu } from "./cityPage.ts";
import { equalClockCost, watchGpuClock } from "./gpuClock.ts";
import { evaluate, frames, settle, type Frame, type Pose } from "./lakeMeasurePage.ts";
import { pick } from "./measureLength.ts";
import { RENDER_REFS, SMOKE_QUALITY, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

const LEVEL = "content/levels/PB3b", STATES = ["today", "bevel", "light", "heavy"] as const;
/** tools/pb3b/level.ts: the first facade's middle, their spacing, their row. */
const FIRST = 8, SPACING = 7, ROW = 8;
type Vec3 = readonly [number, number, number];
const view = (id: string, x: number, from: Vec3, to: Vec3): Pose => ({ id, position: [x + from[0], from[1], ROW + from[2]], target: [x + to[0], to[1], ROW + to[2]] } as Pose);
const VIEWS: readonly (readonly [string, Vec3, Vec3])[] = [
  ["front", [2.2, 1.7, 5.6], [0, 1.5, 0]], ["window", [-0.3, 1.6, 2.9], [-1.1, 1.35, 1]], ["corner", [2.9, 1.3, 2.7], [1.9, 1.0, 1]], ["far", [9, 2, 32], [0, 1.6, 0]],
];
const round = (value: number) => Math.round(value * 100) / 100;
const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1]!;

async function open(page: Page, errors: string[], pose: Pose): Promise<void> {
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text().slice(0, 600)); });
  await page.bringToFront();
  await openSmokeLevel(page, LEVEL, pose, "", SMOKE_QUALITY);
  await requireCityGpu(page, SMOKE_QUALITY);
}
const at = (state: number, [id, from, to]: (typeof VIEWS)[number]) => view(id, FIRST + state * SPACING, from, to);

test("pictures", async ({ page }) => {
  const errors: string[] = [], out = join(RENDER_REFS, "candidates", "pb3b");
  mkdirSync(out, { recursive: true });
  const row = view("row", FIRST + SPACING * 1.5, [0, 2.4, 21], [0, 1.6, 0]);
  await open(page, errors, row);
  for (const [name, pose] of [["row", row] as const, ...VIEWS.flatMap((entry) => STATES.map((state, i) => [`${entry[0]}-${state}`, at(i, entry)] as const))]) {
    await settle(page, pose);
    await frames(page, 20, 1);
    await page.getByTestId("forge-canvas").screenshot({ path: join(out, `${name}.png`) });
  }
  expect(errors).toEqual([]);
});

test("cost", async ({ page }) => {
  const errors: string[] = [], clock = watchGpuClock(), results = [];
  try {
    await open(page, errors, at(0, VIEWS[0]!));
    await evaluate(page, (dev) => dev.pause(), null);
    for (const entry of VIEWS.slice(0, 2)) {
      const blocks: Frame[][] = STATES.map(() => []);
      for (let lap = 0; lap < pick(8, 16); lap += 1) for (let k = 0; k < STATES.length; k += 1) {
        const i = lap % 2 ? STATES.length - 1 - k : k;
        await settle(page, at(i, entry));
        blocks[i]!.push(...await frames(page, 10, 25));
      }
      await page.waitForTimeout(400);
      const states = STATES.map((state, i) => ({ state, gpuMs: round(middle(blocks[i]!.map(({ gpuMs }) => gpuMs))), submitMs: round(middle(blocks[i]!.map(({ submitMs }) => submitMs))), overToday: i ? equalClockCost(blocks[0]!, blocks[i]!, clock) : null }));
      for (const state of states) console.log(`${entry[0]}: ${JSON.stringify(state)}`);
      results.push({ view: entry[0], states });
    }
  } finally { clock.stop(); }
  const date = new Date().toISOString();
  writeFileSync(join(RENDER_REFS, "runs", `${date.replace(/[:.]/g, "-")}-building-wear.json`), `${JSON.stringify({ date, commit: git(["rev-parse", "HEAD"]), viewport: SMOKE_VIEWPORT, quality: SMOKE_QUALITY, results, errors }, null, 1)}\n`);
  expect(errors).toEqual([]);
});
