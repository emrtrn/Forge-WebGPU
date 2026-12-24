// The culling view (F8, `render/viewer/debug/cullingView.ts`) on real WebGPU
// and the WebGL2 test backend: while it is on, the frame is culled with the
// camera F8 was pressed at. The main view of the GPU cull does not move with the
// free camera; from above the scene is still under the frustum's lines; turned
// round where it stands, it sees another image than the same look culled for
// itself; and F8 gives the game its camera back. Shots for the eye go to render-refs/candidates/.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { RenderHost } from "../../src/render/host/renderHost.ts";
import { RENDER_REFS } from "./renderPaths.ts";
import { SMOKE_SCENES, SMOKE_VIEWPORT } from "./renderScenes.ts";
import { difference, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

interface Dev {
  host(): RenderHost | null;
  moveCamera(x: number, y: number, z: number, look?: readonly [number, number, number]): void;
}
interface View { frozen: boolean; eye: number[]; planes: number[] | null }

test.use({ viewport: SMOKE_VIEWPORT });

/** The view a second after the last change: tiles, foliage cells and warmups have caught up. */
async function view(page: Page): Promise<View> {
  await page.waitForTimeout(1000);
  return page.evaluate(() => {
    const host = (window as unknown as { __forgeDev: Dev }).__forgeDev.host()!;
    return {
      frozen: host.frozenCamera !== null, eye: host.camera.position.toArray(),
      planes: host.gpuDriven.lastView ? [...Array.from(host.gpuDriven.lastView.planes), ...host.gpuDriven.lastView.origin] : null,
    };
  });
}
const move = (page: Page, eye: readonly number[], look: readonly number[]): Promise<void> => page.evaluate(([from, to]) =>
  (window as unknown as { __forgeDev: Dev }).__forgeDev.moveCamera(from![0]!, from![1]!, from![2]!, to as unknown as [number, number, number]), [eye, look] as const);

for (const backend of ["webgpu", "webgl"] as const) test(`culling view (${backend}): F8 freezes what is drawn and gives the camera back`, async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text()); });
  const scene = SMOKE_SCENES.find((entry) => entry.id === "derekavak")!;
  await openSmokeLevel(page, scene.level, scene.poses[1]!, backend === "webgl" ? "&forceWebGL" : "");
  const shot = async (name: string): Promise<Buffer> => {
    mkdirSync(join(RENDER_REFS, "candidates"), { recursive: true });
    return page.screenshot({ path: join(RENDER_REFS, "candidates", `culling-view-${backend}-${name}.png`) });
  };
  const before = await view(page);
  await shot("game");
  const forward = await page.evaluate(() => {
    const { elements } = (window as unknown as { __forgeDev: Dev }).__forgeDev.host()!.camera.matrixWorld;
    return [-elements[8]!, -elements[9]!, -elements[10]!];
  });
  const along = (metres: number, up: number): number[] => [before.eye[0]! + forward[0]! * metres, before.eye[1]! + up, before.eye[2]! + forward[2]! * metres];

  await page.keyboard.press("F8");
  await expect(page.getByTestId("culling-view")).toBeVisible();
  // The keys fly it.
  await page.keyboard.down("KeyE");
  await page.waitForTimeout(500);
  await page.keyboard.up("KeyE");
  expect((await view(page)).eye[1]!).toBeGreaterThan(before.eye[1]! + 2);
  // Above and behind the frozen camera, looking down its view.
  await move(page, along(-60, 90), along(80, 0));
  const above = await view(page);
  const aboveShot = await shot("above");
  expect(above.frozen).toBe(true);
  expect(above.planes).toEqual(before.planes);
  await move(page, before.eye, along(-100, 0));
  await view(page);
  const turnedShot = await shot("turned");

  await page.keyboard.press("F8");
  await expect(page.getByTestId("culling-view")).toHaveCount(0);
  const back = await view(page);
  expect(back.frozen).toBe(false);
  back.eye.forEach((value, i) => expect(value).toBeCloseTo(before.eye[i]!, 3));
  back.planes?.forEach((value, i) => expect(value).toBeCloseTo(before.planes![i]!, 2));
  // The same look back, now culled for itself.
  await move(page, before.eye, along(-100, 0));
  const live = await view(page);
  const liveShot = await shot("turned-live");
  const [moved, missing] = [await difference(page, aboveShot, turnedShot), await difference(page, turnedShot, liveShot)];
  console.log(`culling view (${backend}): luminance difference above / turned ${moved.toFixed(1)}, turned frozen / live ${missing.toFixed(1)}`);
  // A layer that wiped the frame would leave the lines alone: one image from everywhere.
  expect(moved).toBeGreaterThan(5);
  expect(missing).toBeGreaterThan(5);
  expect(live.planes).not.toEqual(before.planes);
  expect(errors).toEqual([]);
});
