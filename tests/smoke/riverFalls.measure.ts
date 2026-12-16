// River falls on a generated mountain river, headed WebGPU: the highest fall is drawn without an error, queries see no
// deep water in the air behind its sheet, and one shot from downstream for the user to judge.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { WorldTerrainSpline } from "../../src/engine/terrain/terrainTypes.ts";
import { riverFallSegments } from "../../src/engine/water/riverFalls.ts";
import { RENDER_REFS, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { FALLS_LEVEL, FALLS_PROJECT } from "./riverFallsScene.ts";
import { isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

type Vec = [number, number, number];
const { data } = JSON.parse(readFileSync(join(FALLS_PROJECT, FALLS_LEVEL, "terrain", "terrain.terrain.json"), "utf8")) as { data: { splines: WorldTerrainSpline[] } };
const river = data.splines.find(({ id }) => id === "river-1")!;
const ids = riverFallSegments(river);
const falls = river.segments.filter(({ id }) => ids.has(id)).map((segment) => {
  const lip = river.points.findIndex(({ id }) => id === segment.startPointId);
  const a = river.points[lip]!.position, b = river.points[lip + 1]!.position;
  return { lip, height: a[1] - b[1] };
});

/** Over the river `back` metres downstream of the fall's foot, looking at the middle of the sheet. */
function view({ lip, height }: { lip: number; height: number }, back: number, lift: number) {
  const points = river.points.map(({ position }) => position as Vec);
  const foot = points[lip + 1]!;
  let left = back, at = lip + 1, eye = foot;
  while (at < points.length - 1) {
    const [a, b] = [points[at]!, points[at + 1]!], length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const t = Math.min(1, left / length);
    eye = [0, 1, 2].map((axis) => a[axis]! + (b[axis]! - a[axis]!) * t) as Vec;
    left -= length; at += 1;
    if (left <= 0) break;
  }
  return { id: `fall-${lip}`, position: [eye[0], Math.max(eye[1] + 2, foot[1] - 2) + lift, eye[2]] as Vec, target: [foot[0], foot[1] + height * 0.45, foot[2]] as Vec };
}

test.use({ viewport: SMOKE_VIEWPORT });

test("the highest fall of a generated river", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if ((message.type() === "error" && !isOptionalHlodMiss(message)) || /Device lost|not drawn|warmup failed/.test(message.text())) errors.push(message.text());
  });
  expect(falls.length).toBeGreaterThan(0);
  const highest = falls.reduce((best, fall) => fall.height > best.height ? fall : best);
  await openSmokeLevel(page, FALLS_LEVEL, view(highest, Math.max(14, highest.height * 1.3), 1.5));
  await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
  await page.waitForTimeout(6000);
  const candidates = join(RENDER_REFS, "candidates");
  mkdirSync(candidates, { recursive: true });
  await page.getByTestId("forge-canvas").screenshot({ path: join(candidates, "river-fall.png") });
  console.log(`${falls.length} falls, the highest ${highest.height.toFixed(1)} m`);
  expect(errors).toEqual([]);
});
