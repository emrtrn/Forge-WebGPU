import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { WATER_LAKE as LAKE, WATER_LEVEL as LEVEL, WATER_TERRAIN as TERRAIN, writeWaterLevel } from "../fixtures/waterLevel.ts";
import { named, openEditor, projectPath, smokeProject, WEBGPU } from "./support.ts";

test.beforeAll(() => writeWaterLevel(smokeProject()));

test("Lake is prepared in the editor, persisted and rendered in Play", async ({ page }) => {
  const errors = await openEditor(page, { level: LEVEL, drawn: true });
  await named(page, "Test River").click();
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: 30_000 });
  await expect(page.getByTestId("river-terrain-spline")).toHaveValue("river-channel");
  await named(page, "Test Ocean").click();
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: 30_000 });
  await named(page, "Test Lake").click();
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: 30_000 });
  await expect(page.getByTestId("lake-bed-bake")).toBeVisible();
  const form = page.getByTestId("detail-water-foamStrength");
  await form.fill("0.5");
  await form.press("Tab");
  await page.getByTestId("editor-save").click();
  await expect(page.getByTestId("editor-status")).toHaveText(/^Saved \d+ files?$/);
  const saved = JSON.parse(readFileSync(projectPath(`${LEVEL}/level.json`), "utf8")) as { actors: { name: string; parent: string; components: { water: { foamStrength: number } } }[] };
  expect(saved.actors.find((actor) => actor.name === "Test Lake")).toMatchObject({ parent: TERRAIN, components: { water: { foamStrength: 0.5 } } });
  await openEditor(page, { level: LEVEL, drawn: true });
  await named(page, "Test Lake").click();
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: 30_000 });
  const popup = page.waitForEvent("popup");
  await page.getByTestId("editor-play").click();
  const play = await popup;
  await expect(play.locator(`canvas[data-forge-backend="${WEBGPU ? "webgpu" : "webgl2"}"]`)).toBeVisible();
  await expect.poll(() => play.evaluate(async (actor) => {
    const dev = (window as unknown as { __forgeDev?: { waterResult(actor: string): Promise<string | undefined> } }).__forgeDev;
    return dev?.waterResult(actor);
  }, LAKE)).toBe("Hazır.");
  expect(errors).toEqual([]);
  await play.close();
});
