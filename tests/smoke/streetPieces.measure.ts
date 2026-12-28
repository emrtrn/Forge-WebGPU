// PB4 (buildings plan §6.3, §6.4): the fences, gates and street furniture of `Games/ForgeEditor` `content/levels/PB4`,
// photographed on level and on sloping ground.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { requireCityGpu } from "./cityPage.ts";
import { frames, settle, type Pose } from "./lakeMeasurePage.ts";
import { RENDER_REFS, SMOKE_QUALITY } from "./renderPaths.ts";
import { isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

const LEVEL = "content/levels/PB4";
const POSES: readonly Pose[] = [
  { id: "level-lot", position: [-6, 1.9, 29.5], target: [-13.5, 0.9, 20] },
  { id: "level-gate", position: [-14.5, 1.65, 26], target: [-13.2, 0.8, 21] },
  { id: "level-corner", position: [-1.8, 1.6, 23.6], target: [-6, 0.6, 20.8] },
  { id: "slope-lot", position: [3.5, 1.9, 29], target: [17, 2, 20.5] },
  { id: "slope-gate", position: [11, 2.6, 25.6], target: [14, 1.9, 21] },
  { id: "slope-gate-leaf", position: [15.6, 2.9, 24.4], target: [12.9, 1.8, 20.6] },
  { id: "slope-steep", position: [24, 4.4, 26.5], target: [30, 4.6, 20.5] },
  { id: "lamp", position: [-1.2, 1.6, 29.2], target: [-1, 2.1, 23.6] },
  { id: "lamp-head", position: [-2.1, 3, 25.6], target: [-1, 3.6, 23.6] },
  { id: "bench", position: [-6.2, 1.35, 24.7], target: [-7.2, 0.45, 22.3] },
  { id: "street", position: [-26, 2, 27.5], target: [10, 1.5, 23] },
  { id: "wall-lot", position: [-27, 2, 31], target: [-34, 1.1, 20] },
  { id: "wall-gate", position: [-32.6, 1.65, 26.3], target: [-31.9, 1.3, 21.4] },
  { id: "wall-corner", position: [-23.8, 2.3, 23], target: [-25.6, 1.5, 21] },
  { id: "wall-slope", position: [18, 5.6, 11.5], target: [22, 2.6, 4] },
  { id: "rails-lot", position: [-45, 1.8, 28.5], target: [-51, 0.7, 20.5] },
  { id: "rails-slope", position: [17, 5, -11.5], target: [22, 2.6, -18] },
  { id: "boards-lot", position: [-61, 1.7, 27.5], target: [-66.5, 0.7, 20.5] },
  { id: "handrail", position: [-28.8, 2, 7.2], target: [-32, 0.9, 11.3] },
  { id: "signs", position: [-37, 1.9, 29.5], target: [-41.5, 1.3, 23.4] },
  { id: "corner-pieces", position: [-24.6, 1.7, 26.8], target: [-25, 1.4, 22.2] },
  { id: "bin", position: [-4.3, 1.5, 24.6], target: [-5.6, 0.5, 22.6] },
  { id: "pole", position: [-52, 1.8, 34], target: [-57.5, 4.2, 22.4] },
  { id: "bollards", position: [-33.4, 1.2, 25.6], target: [-35.8, 0.4, 23.7] },
];

test("pictures", async ({ page }) => {
  const errors: string[] = [], out = join(RENDER_REFS, "candidates", "pb4");
  mkdirSync(out, { recursive: true });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text().slice(0, 600)); });
  await page.bringToFront();
  await openSmokeLevel(page, LEVEL, POSES[0]!, "", SMOKE_QUALITY);
  await requireCityGpu(page, SMOKE_QUALITY);
  for (const pose of POSES) {
    await settle(page, pose);
    await frames(page, 20, 1);
    await page.getByTestId("forge-canvas").screenshot({ path: join(out, `${pose.id}.png`) });
  }
  expect(errors).toEqual([]);
});
