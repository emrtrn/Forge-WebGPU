import { expect, test } from "@playwright/test";
import { WATER_LEVEL } from "../fixtures/waterLevel.ts";

const BASE = "/forge-base/";

test("the production package draws persisted water with WebGPU", async ({ page }) => {
  const errors: string[] = [];
  const assets: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if ((message.type() === "error" || message.text().includes("GPUValidationError")) && !message.text().startsWith("Failed to load resource")) errors.push(message.text());
  });
  page.on("response", (response) => { if (response.ok()) assets.push(new URL(response.url()).pathname); });
  await page.goto(`${BASE}?level=${encodeURIComponent(WATER_LEVEL)}`);
  const ready = page.locator("canvas[data-forge-ready='1']");
  await expect(ready).toBeVisible({ timeout: 90_000 });
  await expect(ready).toHaveAttribute("data-forge-backend", "webgpu");
  await expect(ready).toHaveAttribute("data-forge-resource-errors", "0");
  await expect.poll(() => assets.some((path) => path.startsWith(BASE) && /\/water-foam-[\w-]+\.png$/.test(path))).toBe(true);
  expect(assets.some((path) => path.endsWith(`/${WATER_LEVEL}/level.json`))).toBe(true);
  expect(assets.filter((path) => path.includes("/__forge/"))).toEqual([]);
  expect(errors).toEqual([]);
});
