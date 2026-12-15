import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { WATER_LAKE as LAKE, WATER_LEVEL as LEVEL, WATER_OCEAN as OCEAN, WATER_RIVER as RIVER, WATER_TERRAIN as TERRAIN, writeWaterLevel } from "../fixtures/waterLevel.ts";
import { named, openEditor, patient, projectPath, smokeProject, testBudget, WEBGPU } from "./support.ts";

const WATER_READY_TIMEOUT = patient(30_000);

test.beforeAll(() => writeWaterLevel(smokeProject()));

test("Lake is prepared in the editor, persisted and rendered in Play", async ({ page }) => {
  testBudget(1_200_000);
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
  }, [LAKE, RIVER, OCEAN]), { timeout: WATER_READY_TIMEOUT })
    .toEqual(["Hazır.", "Hazır.", "Hazır."]);
  expect(errors).toEqual([]);
  await play.close();
});

test("Ocean keeps wave seed, swash and wheel ripple settings across Undo, Save and Play", async ({ page }) => {
  testBudget(1_200_000);
  const errors = await openEditor(page, { level: LEVEL, drawn: true });
  await named(page, "Test Ocean").click();
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: WATER_READY_TIMEOUT });
  const seed = page.getByTestId("detail-water-waves.seed");
  await expect(seed).toHaveValue("1337");
  await expect(page.getByTestId("detail-water-wheelRipples.enabled")).toBeChecked();
  const set = async (field: string, value: string) => {
    const input = page.getByTestId(`detail-water-${field}`);
    await input.fill(value);
    await input.press("Tab");
  };
  await set("waves.seed", "49393");
  await page.getByTestId("editor-undo").click();
  await expect(seed).toHaveValue("1337");
  await page.getByTestId("editor-redo").click();
  await expect(seed).toHaveValue("49393");
  await set("waves.windSpeed", "6.5");
  await set("waves.swellStrength", "0.55");
  await set("shoreWaves.runup", "0.9");
  await set("wheelRipples.strength", "2.5");
  await page.getByTestId("editor-save").click();
  await expect(page.getByTestId("editor-status")).toHaveText(/^Saved \d+ files?$/, { timeout: WATER_READY_TIMEOUT });

  const expected = {
    waves: { seed: 49393, windSpeed: 6.5, swellStrength: 0.55 },
    shoreWaves: { runup: 0.9 },
    wheelRipples: { enabled: true, strength: 2.5 },
  };
  const saved = JSON.parse(readFileSync(projectPath(`${LEVEL}/level.json`), "utf8")) as { actors: { id: string }[] };
  expect(saved.actors.find(actor => actor.id === OCEAN)).toMatchObject({ components: { water: expected } });
  await openEditor(page, { level: LEVEL, drawn: true });
  await named(page, "Test Ocean").click();
  await expect(seed).toHaveValue("49393");
  await expect(page.getByTestId("detail-water-shoreWaves.runup")).toHaveValue("0.9");
  await expect(page.getByTestId("detail-water-wheelRipples.strength")).toHaveValue("2.5");
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: WATER_READY_TIMEOUT });

  const levelRead = page.context().waitForEvent("response", { predicate: response => {
    const url = new URL(response.url());
    return url.pathname === "/__forge/read" && url.searchParams.has("play") && url.searchParams.get("path") === `${LEVEL}/level.json`;
  } });
  const popup = page.waitForEvent("popup");
  await page.getByTestId("editor-play").click();
  const play = await popup;
  await expect(play.locator(`canvas[data-forge-backend="${WEBGPU ? "webgpu" : "webgl2"}"]`)).toBeVisible();
  const response = await levelRead;
  expect(response.ok()).toBe(true);
  const played = await response.json() as { actors: { id: string }[] };
  expect(played.actors.find(actor => actor.id === OCEAN)).toMatchObject({ components: { water: expected } });
  await expect.poll(() => play.evaluate(async (id) => {
    const dev = (window as unknown as { __forgeDev?: { waterResult(actor: string): Promise<string | undefined> } }).__forgeDev;
    return dev?.waterResult(id);
  }, OCEAN), { timeout: WATER_READY_TIMEOUT }).toBe("Hazır.");
  await play.close();

  await page.getByTestId("detail-water-enabled").uncheck();
  await expect(page.getByTestId("water-status")).toHaveText("Kapalı.");
  await page.getByTestId("add-actor-button").hover();
  await page.getByTestId("add-actor-search").fill("Ocean");
  await page.getByTestId("add-actor-search").press("Enter");
  await named(page, "Ocean").click();
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: WATER_READY_TIMEOUT });
  await expect(page.getByTestId("detail-water-waves.seed")).toHaveValue("1337");
  expect(errors).toEqual([]);
});
