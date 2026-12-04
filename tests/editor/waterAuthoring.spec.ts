import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { WATER_LAKE as LAKE, WATER_LEVEL as LEVEL, WATER_OCEAN as OCEAN, WATER_RIVER as RIVER, WATER_TERRAIN as TERRAIN, writeWaterLevel } from "../fixtures/waterLevel.ts";
import { named, openEditor, projectPath, smokeProject, WEBGPU } from "./support.ts";

const WATER_READY_TIMEOUT = 30_000;

test.beforeAll(() => writeWaterLevel(smokeProject()));

test("Lake is prepared in the editor, persisted and rendered in Play", async ({ page }) => {
  const errors = await openEditor(page, { level: LEVEL, drawn: true });
  await named(page, "Test River").click();
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: WATER_READY_TIMEOUT });
  await expect(page.getByTestId("river-terrain-spline")).toHaveValue("river-channel");
  await named(page, "Test Ocean").click();
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: WATER_READY_TIMEOUT });
  await named(page, "Test Lake").click();
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: WATER_READY_TIMEOUT });
  await expect(page.getByTestId("lake-bed-bake")).toBeVisible();
  const appearance = { foamStrength: 0.5, opacity: 0.4, bedVisibility: 0.8, normalScale: 2, wavePeriod: 7 };
  for (const [field, value] of Object.entries(appearance)) {
    const form = page.getByTestId(`detail-water-${field}`);
    await form.fill(String(value));
    await form.press("Tab");
  }
  await page.getByTestId("editor-save").click();
  await expect(page.getByTestId("editor-status")).toHaveText(/^Saved \d+ files?$/);
  const saved = JSON.parse(readFileSync(projectPath(`${LEVEL}/level.json`), "utf8")) as { actors: { name: string }[] };
  expect(saved.actors.find((actor) => actor.name === "Test Lake")).toMatchObject({ parent: TERRAIN, components: { water: appearance } });
  await openEditor(page, { level: LEVEL, drawn: true });
  await named(page, "Test Lake").click();
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: WATER_READY_TIMEOUT });
  for (const [field, value] of Object.entries(appearance)) await expect(page.getByTestId(`detail-water-${field}`)).toHaveValue(String(value));
  const popup = page.waitForEvent("popup");
  await page.getByTestId("editor-play").click();
  const play = await popup;
  await expect(play.locator(`canvas[data-forge-backend="${WEBGPU ? "webgpu" : "webgl2"}"]`)).toBeVisible();
  await expect.poll(() => play.evaluate(async (actors) => {
    const dev = (window as unknown as { __forgeDev?: { waterResult(actor: string): Promise<string | undefined> } }).__forgeDev;
    return Promise.all(actors.map((actor) => dev?.waterResult(actor)));
  }, [LAKE, RIVER, OCEAN]), process.env.CI ? undefined : { timeout: WATER_READY_TIMEOUT })
    .toEqual(["Hazır.", "Hazır.", "Hazır."]);
  expect(errors).toEqual([]);
  await play.close();
});
