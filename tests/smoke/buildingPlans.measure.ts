// PB5 (buildings plan §6.2): the L, T and U plans, shop fronts and porches of `Games/ForgeEditor` `content/levels/PB5`,
// photographed from the street and from above. `FORGE_PB5_POSES=shop,hall-t` takes some of them.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { requireCityGpu } from "./cityPage.ts";
import { frames, settle, type Pose } from "./lakeMeasurePage.ts";
import { RENDER_REFS, SMOKE_QUALITY } from "./renderPaths.ts";
import { isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

const LEVEL = "content/levels/PB5";
const POSES: readonly Pose[] = [
  { id: "timber-l", position: [12, 2, 34.5], target: [4.5, 3, 19] },
  { id: "timber-l-roof", position: [-6, 12, 33], target: [5.5, 4.5, 19] },
  { id: "timber-l-porch", position: [5.2, 1.7, 30], target: [5, 1.7, 20] },
  { id: "lower-wing", position: [33, 2.2, 35.5], target: [24, 2.8, 19.5] },
  { id: "lower-wing-roof", position: [37, 8.5, 29], target: [26, 4, 19] },
  { id: "lower-wing-back", position: [35, 5, 4], target: [25, 3, 17] },
  { id: "shop-flats", position: [47, 1.9, 40], target: [41.9, 4.6, 20] },
  { id: "shop-flats-front", position: [45, 1.6, 31], target: [39.5, 1.7, 24] },
  { id: "shop", position: [65, 1.8, 34], target: [60, 2.8, 20] },
  { id: "timber-shop", position: [71, 1.8, 35], target: [75.5, 3.1, 20] },
  { id: "timber-shop-front", position: [72.5, 1.6, 28.5], target: [75, 1.7, 24] },
  { id: "flats-l", position: [9, 2, 24.5], target: [-0.7, 5, 50] },
  { id: "flats-l-roof", position: [16, 17, 30], target: [-1, 8, 52] },
  { id: "school-u", position: [38, 3, 27], target: [26, 3.6, 52] },
  { id: "school-u-roof", position: [26, 20, 28], target: [26, 5, 53] },
  { id: "hall-t", position: [62, 2.4, 29], target: [52, 3.8, 51] },
  { id: "hall-t-roof", position: [38, 13, 33], target: [51.8, 6, 52] },
  { id: "side-porch", position: [79, 1.9, 37], target: [70.7, 1.6, 48.5] },
  { id: "side-porch-under", position: [62.5, 1.6, 42.5], target: [66.5, 1.7, 49] },
  { id: "tiles", position: [71.5, 2.6, 41.5], target: [71, 2.75, 46.5] },
  { id: "awning", position: [73.2, 1.7, 27.6], target: [75, 2.2, 24] },
  { id: "awning-under", position: [43.2, 1.5, 26.2], target: [45, 2.5, 24] },
  { id: "front-porch", position: [92, 1.9, 37], target: [85.4, 2.8, 49] },
  { id: "street", position: [-22, 2.4, 35], target: [40, 3.5, 35] },
  { id: "overview", position: [-18, 34, -12], target: [40, 0, 36] },
];

test("pictures", async ({ page }) => {
  const errors: string[] = [], out = join(RENDER_REFS, "candidates", "pb5");
  mkdirSync(out, { recursive: true });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text().slice(0, 600)); });
  await page.bringToFront();
  await openSmokeLevel(page, LEVEL, POSES[0]!, "", SMOKE_QUALITY);
  await requireCityGpu(page, SMOKE_QUALITY);
  const chosen = process.env.FORGE_PB5_POSES?.split(",");
  for (const pose of POSES.filter(({ id }) => !chosen || chosen.includes(id))) {
    await settle(page, pose);
    await frames(page, 20, 1);
    await page.getByTestId("forge-canvas").screenshot({ path: join(out, `${pose.id}.png`) });
  }
  expect(errors).toEqual([]);
});

// Two pictures a quarter of a second of simulation apart, on both paths of a static model: the hem moves, the wall behind it does not.
for (const path of ["instanced", "gpu"]) test(`awnings move in the wind, ${path}`, async ({ page }) => {
  const pose = POSES.find(({ id }) => id === "awning-under")!;
  await page.bringToFront();
  await openSmokeLevel(page, LEVEL, pose, `&staticPath=${path}`, SMOKE_QUALITY);
  await settle(page, pose);
  const shot = async (): Promise<string> => { await frames(page, 15, 1); return (await page.getByTestId("forge-canvas").screenshot()).toString("base64"); };
  const pair = [await shot(), await shot()];
  const changed = await page.evaluate(async (pictures) => {
    const pixels = await Promise.all(pictures.map(async (data) => {
      const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode();
      const canvas = document.createElement("canvas"); [canvas.width, canvas.height] = [image.width, image.height];
      const context = canvas.getContext("2d")!; context.drawImage(image, 0, 0);
      return { at: (x: number, y: number, w: number, h: number) => context.getImageData(x * image.width, y * image.height, w * image.width, h * image.height).data };
    }));
    const share = (x: number, y: number, w: number, h: number): number => {
      const [a, b] = pixels.map(({ at }) => at(x, y, w, h)) as [Uint8ClampedArray, Uint8ClampedArray];
      let moved = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) > 24) moved += 1;
      return moved / (a.length / 4);
    };
    return { hem: share(0.25, 0.2, 0.35, 0.3), balcony: share(0.68, 0.15, 0.2, 0.2) };
  }, pair);
  console.log(`${path}: changed pixels, hem ${(changed.hem * 100).toFixed(1)} %, balcony ${(changed.balcony * 100).toFixed(1)} %`);
  expect(changed.hem).toBeGreaterThan(0.03);
  expect(changed.balcony).toBeLessThan(0.01);
});
