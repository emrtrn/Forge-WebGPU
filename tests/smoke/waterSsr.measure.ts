// What screen space reflection costs a lake beside environment and planar light, with one shot of each.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { LAKE_LEVELS, LAKE_PROJECT } from "./lakeEcosystemScene.ts";
import { frames, settle, type Pose } from "./lakeMeasurePage.ts";
import { RENDER_REFS, SMOKE_QUALITY, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

type Vec = [number, number, number];
interface LevelActor { id: string; name: string; parent: string | null; transform: { p: Vec } }
const { actors } = JSON.parse(readFileSync(join(LAKE_PROJECT, LAKE_LEVELS.on, "level.json"), "utf8")) as { actors: LevelActor[] };
const lake = actors.find(({ name }) => name === "Lake lake-2")!;
const ground = actors.find(({ id }) => id === lake.parent)!.transform.p;
const [x, y, z] = lake.transform.p.map((value, axis) => value + ground[axis]!) as Vec;
/** Over the middle of the lake, towards its far bank: at eye height, and from above. */
const EYE: Pose = { id: "eye", position: [x, y + 2, z], target: [x + 40, y - 1, z] };
const HIGH: Pose = { id: "high", position: [x, y + 12, z], target: [x + 40, y, z] };
/** `FORGE_WATER_SSR_MODES=ssr` measures part of them. */
const MODES = (process.env.FORGE_WATER_SSR_MODES ?? "environment,ssr,planar").split(",");
const median = (values: number[]): number | null => values.length ? values.sort((a, b) => a - b)[values.length >> 1]! : null;

test.use({ viewport: SMOKE_VIEWPORT });

test("a lake reflects the screen", async ({ browser }) => {
  const errors: string[] = [], modes: Record<string, unknown> = {};
  const candidates = join(RENDER_REFS, "candidates"), runs = join(RENDER_REFS, "runs");
  mkdirSync(candidates, { recursive: true });
  mkdirSync(runs, { recursive: true });
  for (const mode of MODES) {
    const page = await browser.newPage({ viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if ((message.type() === "error" && !isOptionalHlodMiss(message)) || /Device lost|not drawn/.test(message.text())) errors.push(message.text());
    });
    await openSmokeLevel(page, `${LAKE_LEVELS.on}-${mode}`, EYE);
    await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
    const poses: Record<string, unknown> = {};
    for (const pose of [EYE, HIGH]) {
      await settle(page, pose);
      const sampled = await frames(page, 60, 180);
      const part = (capture: boolean) => sampled.filter((frame) => frame.capture === capture).map(({ gpuMs }) => gpuMs);
      poses[pose.id] = { gpuMs: median(part(false)), captureFrames: part(true).length, captureGpuMs: median(part(true)) };
      if (pose === EYE) await page.getByTestId("forge-canvas").screenshot({ path: join(candidates, `water-${mode}.png`) });
    }
    modes[mode] = poses;
    await page.close();
  }
  const date = new Date().toISOString();
  writeFileSync(join(runs, `${date.replace(/[:.]/g, "-")}-water-ssr.json`), `${JSON.stringify({ schema: 1, date, commit: git(["rev-parse", "HEAD"]),
    dirty: git(["status", "--porcelain"]) !== "", viewport: SMOKE_VIEWPORT, quality: SMOKE_QUALITY, modes, errors }, null, 2)}\n`);
  console.log(JSON.stringify(modes));
  expect(errors).toEqual([]);
});
