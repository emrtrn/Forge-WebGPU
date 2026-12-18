// PRE-11a / PRE-12a / PRE-13a: a river ecosystem added in Details grows a plant along the river, clears the
// land's own plants out of the water, and is the same after save, reload and in Play.
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { RIVER_ECO_LEVEL as LEVEL, RIVER_ECO_RIVER as RIVER, RIVER_ECO_WALL, writeRiverEcosystemLevel } from "../fixtures/riverEcosystemLevel.ts";
import { BACKEND, named, openEditor, patient, projectPath, smokeProject, testBudget, watchErrors, WEBGPU } from "./support.ts";

const PROFILE = "ast_c11df84fcf5c4e99a40a8c8f5f90209a";
const READY = patient(60_000);
type Instances = Record<string, { count: number; digest: number }>;

test.beforeAll(() => writeRiverEcosystemLevel(smokeProject()));

const savedEcosystem = (): Record<string, unknown> | undefined => {
  const { actors } = JSON.parse(readFileSync(projectPath(`${LEVEL}/level.json`), "utf8")) as { actors: { id: string; components: Record<string, Record<string, unknown>> }[] };
  return actors.find(({ id }) => id === RIVER)?.components.riverEcosystem;
};

/** Plays the saved level and reads what grew once nothing is pending and two looks agree. */
async function play(page: Page): Promise<Instances> {
  const popup = page.context().waitForEvent("page", { timeout: READY });
  await page.getByTestId("editor-play").click();
  const game = await popup;
  const errors = watchErrors(game, [/^404 GET \/__forge\/read\?path=[^&]*%2Fcells\.json&play=/]);
  await expect(game.locator(`canvas[data-forge-backend="${BACKEND}"]`)).toBeVisible({ timeout: READY });
  const look = () => game.evaluate(async (river) => {
    const dev = (window as unknown as { __forgeDev?: {
      waterResult(id: string): Promise<string | undefined>;
      gpuDriven: { level(): Promise<{ pending: number; instances: number } | null>; levelInstances(): Promise<Instances> };
    } }).__forgeDev;
    const ring = await dev?.gpuDriven.level();
    if (!dev || !ring || ring.pending > 0 || ring.instances === 0 || await dev.waterResult(river) !== "Hazır.") return null;
    return dev.gpuDriven.levelInstances();
  }, RIVER);
  let last: Instances | null = null;
  await expect.poll(async () => {
    const previous = JSON.stringify(last);
    last = await look();
    return last !== null && JSON.stringify(last) === previous;
  }, { timeout: READY, intervals: [1500] }).toBe(true);
  expect(errors).toEqual([]);
  await game.close();
  return last!;
}

const total = (instances: Instances): number => Object.values(instances).reduce((sum, { count }) => sum + count, 0);

test("a river ecosystem survives Undo, Save, reload and Play with the same plants", async ({ page }) => {
  testBudget(1_200_000);
  await page.addInitScript((level) => {
    const half = Math.atan2(14, 18) / 2;
    localStorage.setItem(`forge.editor.cameraPose.${encodeURIComponent(`Starter/${level}`)}`, JSON.stringify({
      position: [20, 30, 58], quaternion: [-Math.sin(half), 0, 0, Math.cos(half)], up: [0, 1, 0],
    }));
    localStorage.setItem("forge.editor.showFlags", JSON.stringify({ riverHabitat: true }));
  }, LEVEL);
  const errors = await openEditor(page, { level: LEVEL, drawn: true });
  await named(page, "Test River").click();
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: READY });
  const before = WEBGPU ? await play(page) : null;

  await page.getByTestId("detail-add-component").click();
  await page.locator('[data-testid="component-picker-item"][data-id="forge.riverEcosystem"]').click();
  const profile = page.getByTestId("detail-riverEcosystem-profile");
  await profile.locator("xpath=..").getByRole("button", { name: "Select asset" }).click();
  await page.locator(`[data-testid="asset-picker-item"][data-id="${PROFILE}"]`).click();
  await expect(profile).toHaveAttribute("title", PROFILE);
  const seed = page.getByTestId("detail-riverEcosystem-seed");
  await seed.fill("42");
  await seed.press("Tab");
  await page.getByTestId("editor-undo").click();
  await expect(seed).toHaveValue("1");
  await page.getByTestId("editor-redo").click();
  await expect(seed).toHaveValue("42");
  await page.getByTestId("editor-save").click();
  await expect.poll(savedEcosystem).toMatchObject({ type: "forge.riverEcosystem@1", profile: PROFILE, seed: 42 });
  const grown = WEBGPU ? await play(page) : null;

  const reloadErrors = await openEditor(page, { level: LEVEL, drawn: true });
  await named(page, "Test River").click();
  await expect(seed).toHaveValue("42");
  await expect(profile).toHaveAttribute("title", PROFILE);
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: READY });
  if (before && grown) {
    expect(await play(page)).toEqual(grown);
    const added = Object.keys(grown).filter((name) => !(name in before));
    expect(added).toHaveLength(1);
    expect(grown[added[0]!]!.count).toBeGreaterThan(10);
    // The grass that stood in the water is gone, the rest of it is still there.
    const [grass] = Object.keys(before);
    expect(grown[grass!]!.count).toBeLessThan(before[grass!]!.count);
    expect(grown[grass!]!.count).toBeGreaterThan(before[grass!]!.count * 0.8);
    await page.screenshot({ path: test.info().outputPath("river-ecosystem.png") });
  }

  // Another seed is another planting; switched off, the land is as it was.
  await seed.fill("7");
  await seed.press("Tab");
  await page.getByTestId("editor-save").click();
  await expect.poll(savedEcosystem).toMatchObject({ seed: 7 });
  if (grown) expect(await play(page)).not.toEqual(grown);
  await page.getByTestId("detail-riverEcosystem-enabled").uncheck();
  await page.getByTestId("editor-save").click();
  await expect.poll(savedEcosystem).toMatchObject({ enabled: false });
  if (before) {
    const off = await play(page);
    expect(off).toEqual(before);
    expect(total(off)).toBeGreaterThan(0);
  }

  // A river without water grows nothing, and the level does not wait for it.
  await page.getByTestId("detail-riverEcosystem-enabled").check();
  await page.getByTestId("detail-water-enabled").uncheck();
  await page.getByTestId("editor-save").click();
  await expect.poll(savedEcosystem).toMatchObject({ enabled: true });
  errors.push(...await openEditor(page, { level: LEVEL, drawn: true }));
  expect(errors).toEqual([]);
  expect(reloadErrors).toEqual([]);
});

test("the plants leave room for what stands by the river, and take it back when it moves away (PRE K3)", async ({ page }) => {
  test.skip(!WEBGPU, "counts what the GPU draws");
  testBudget(600_000);
  const level = `${LEVEL}-wall`;
  writeRiverEcosystemLevel(smokeProject(), level, PROFILE);
  const errors = await openEditor(page, { level, drawn: true });
  await named(page, "Wall").click();
  const beside = await play(page);
  const x = page.getByTestId("detail-transform.p[0]");
  await x.fill("400");
  await x.press("Tab");
  await page.getByTestId("editor-save").click();
  await expect.poll(() => (JSON.parse(readFileSync(projectPath(`${level}/level.json`), "utf8")) as { actors: { id: string; transform: { p: number[] } }[] })
    .actors.find(({ id }) => id === RIVER_ECO_WALL)?.transform.p[0]).toBe(400);
  const clear = await play(page);
  expect(Object.keys(clear)).toEqual(Object.keys(beside));
  const changed = Object.keys(clear).filter((name) => clear[name]!.digest !== beside[name]!.digest);
  // The sedge comes back; the land's own grass never minded the wall.
  expect(changed).toHaveLength(1);
  expect(clear[changed[0]!]!.count).toBeGreaterThan(beside[changed[0]!]!.count);
  expect(errors).toEqual([]);
});
