import { expect, test, type Page } from "@playwright/test";
import type { InstancedMesh } from "three";
import { requireCityGpu } from "../cityPage.ts";
import { evaluate, frames } from "../lakeMeasurePage.ts";
import { difference, isOptionalHlodMiss, openSmokeLevel } from "../smokePage.ts";

const level = "content/levels/Windows";
function failures(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if ((message.type() === "error" && !isOptionalHlodMiss(message)) || /validation error|invalid shader|device lost/i.test(message.text()))
      errors.push(message.text().slice(0, 600));
  });
  return errors;
}

test("room preview can change the hour and return to daylight", async ({ page }, info) => {
  const errors = failures(page);
  await page.setViewportSize({ width: 1600, height: 960 });
  await page.goto("/?editor&level=" + level);
  await expect(page.getByTestId("forge-editor")).toHaveAttribute("data-editor-ready", "1", { timeout: 60000 });
  await expect(page.getByTestId("forge-canvas")).toHaveAttribute("data-forge-backend", "webgpu", { timeout: 30000 });
  await page.locator("[data-content-toggle]").click();
  const folder = page.locator('button.folder-row[title="content"]');
  if (await folder.count()) await folder.first().click();
  await page.locator('[data-asset-path="content/Rooms.buildingrecipe.json"]').dblclick();
  const preview = page.getByTestId("asset-editor-preview"), hour = page.getByTestId("building-preview-hour");
  await expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 35000 });
  await expect(hour).toBeInViewport();
  const snap = async (value: string, name: string) => {
    await hour.selectOption(value);
    await page.waitForTimeout(800);
    return preview.screenshot({ path: info.outputPath(name + ".png") });
  };
  const day = await snap("12", "noon"), evening = await snap("20", "evening");
  const late = await snap("2", "late"), again = await snap("12", "noon-return");
  expect(await difference(page, day, evening)).toBeGreaterThan(3);
  expect(await difference(page, evening, late)).toBeGreaterThan(0.3);
  expect(await difference(page, day, again)).toBeLessThan(0.5);
  expect(errors).toEqual([]);
});

test("published rooms on hardware WebGPU across view, time, distance and cell reload", async ({ page }, info) => {
  const errors = failures(page);
  await openSmokeLevel(page, level, { id: "windows", position: [26, 3, 40], target: [26, 3, 36] });
  await requireCityGpu(page, "high");
  await page.waitForTimeout(1200);
  await evaluate(page, dev => dev.pause(), null);
  const shot = async (name: string, x: number, y: number, z: number, tx: number, ty: number, hour = 10) => {
    await evaluate(page, (dev, p) => {
      dev.setHour(p.hour);
      dev.moveCamera(p.x, p.y, p.z, [p.tx, p.ty, 35.87]);
    }, { x, y, z, tx, ty, hour });
    await frames(page, 16, 2);
    expect(errors.slice(0, 3)).toEqual([]);
    return page.getByTestId("forge-canvas").screenshot({ path: info.outputPath(name + ".png") });
  };
  await shot("left", 23.55, 3, 38, 25.1, 3);
  await shot("front", 25.1, 3, 38.45, 25.1, 3);
  await shot("right", 26.65, 3, 38, 25.1, 3);
  await shot("below", 25.5, 1.65, 39.2, 25.1, 5.85);
  await shot("above", 25, 4.5, 38.6, 25, 3);
  await shot("curtain", 27.5, 3, 38.45, 27.5, 3);
  await shot("worn", 39, 3, 38.3, 39.1, 3);
  await shot("pair", 26.3, 3, 40.3, 26.3, 3, 20);
  const open = await shot("shop", 53.9, 2.5, 41.3, 54.4, 2.8, 19.8);
  const closed = await shot("after-hours", 53.9, 2.5, 41.3, 54.4, 2.8, 23.8);
  expect(await difference(page, open, closed)).toBeGreaterThan(2);
  const street = (hour: number, name: string) => shot(name, 34, 5, 50, 34, 5, hour);
  for (const hour of [5, 6, 9, 12, 18]) await street(hour, "hour-" + hour);
  const evening = await street(20, "evening");
  const before = await street(23.99, "before-midnight"), midnight = await street(0, "midnight");
  expect(await difference(page, before, midnight)).toBeLessThan(1);
  const late = await street(2, "late");
  expect(await difference(page, evening, late)).toBeGreaterThan(1);
  await evaluate(page, async dev => {
    dev.setHour(20);
    for (let i = 0; i <= 90; i++) {
      dev.moveCamera(22 + i * 0.08, 3, 38, [26, 3, 35.87]);
      await dev.step(16.67, false);
    }
    for (let i = 0; i <= 280; i++) {
      dev.moveCamera(34, 5, 42 + Math.min(i, 280 - i), [34, 5, 35.87]);
      await dev.step(16.67, false);
    }
  }, null);
  const again = await street(20, "return");
  expect(await difference(page, evening, again)).toBeLessThan(1);
  // A cell can already be active while its proxy is on screen, even before
  // the cache starts a request. Wait for the actual trim instances to return.
  const residency = () => page.evaluate(() => {
    const dev = window.__forgeDev, seeds: number[] = [];
    dev.host()?.world?.scene.traverseVisible(object => {
      const mesh = object as InstancedMesh;
      if (!mesh.isInstancedMesh || !mesh.geometry.hasAttribute("_room") || !mesh.instanceColor) return;
      for (let i = 0; i < mesh.count; i++) seeds.push(mesh.instanceColor.getY(i));
    });
    return { active: dev.streaming().cells?.active, seeds: seeds.sort() };
  });
  const loaded = await residency();
  expect(loaded.active).toBe(1);
  expect(new Set(loaded.seeds).size).toBe(3);
  for (const away of [true, false]) {
    await evaluate(page, (dev, x) => {
      dev.moveCamera(x, 5, 50, [x, 5, 35.87]);
      dev.resume();
    }, away ? 2000 : 34);
    await expect.poll(residency, { timeout: 20000 }).toEqual(away ? { active: 0, seeds: [] } : loaded);
  }
  await evaluate(page, dev => dev.pause(), null);
  const reloaded = await street(20, "reloaded");
  expect(errors.slice(0, 3)).toEqual([]);
  expect(await difference(page, evening, reloaded)).toBeLessThan(1);
});
