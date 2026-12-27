// PRE-11a / PRE-12a / PRE-13a: a river ecosystem added in Details grows a plant along the river, clears the
// land's own plants out of the water, and is the same after save, reload and in Play.
import { expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { RIVER_ECO_LEVEL as LEVEL, RIVER_ECO_RIVER as RIVER, RIVER_ECO_WALL, writeRiverEcosystemLevel } from "../fixtures/riverEcosystemLevel.ts";
import { BACKEND, named, openEditor, patient, projectPath, smokeProject, testBudget, watchErrors, WEBGPU, test } from "./support.ts";

const PROFILE = "ast_c11df84fcf5c4e99a40a8c8f5f90209a";
const READY = patient(60_000);
type Instances = Record<string, { count: number; digest: number }>;

test.beforeAll(() => writeRiverEcosystemLevel(smokeProject()));

const savedEcosystem = (level = LEVEL): Record<string, unknown> | undefined => {
  const { actors } = JSON.parse(readFileSync(projectPath(`${level}/level.json`), "utf8")) as { actors: { id: string; components: Record<string, Record<string, unknown>> }[] };
  return actors.find(({ id }) => id === RIVER)?.components.riverEcosystem;
};

/** Plays the saved level and reads what grew once nothing is pending and two looks agree. */
async function play(page: Page): Promise<Instances> {
  const popup = page.context().waitForEvent("page", { timeout: READY });
  await page.getByTestId("editor-play").click();
  const game = await popup;
  const errors = watchErrors(game, [/^404 GET \/__forge\/read\?path=[^&]*%2Fcells\.json&play=/]);
  const canvas = game.locator(`canvas[data-forge-backend="${BACKEND}"]`);
  await expect(canvas).toBeVisible({ timeout: READY });
  // Pending counts only existing rings. The terrain can settle before the river has a ring.
  await expect(canvas).toHaveAttribute("data-forge-ready", "1", { timeout: READY });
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
  }, { timeout: READY, intervals: [500] }).toBe(true);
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
  const select = page.getByTestId("river-layer-select"), add = page.getByTestId("river-layer-add");
  const reeds = page.getByTestId("detail-riverEcosystem-density.reeds");
  const multiplier = page.getByTestId("detail-riverEcosystem-layerDensity[0].multiplier");
  const sedge = select.locator('optgroup[label="Reeds"] option[value="sedge"]');
  await expect(sedge).toHaveText("sedge");
  await select.selectOption("sedge");
  await add.click();
  await expect(multiplier).toHaveValue("1");
  await expect(sedge).toBeDisabled();
  await expect(add).toBeDisabled();
  await page.getByTestId("editor-undo").click();
  await expect(multiplier).toHaveCount(0);
  await expect(sedge).toBeEnabled();
  await page.getByTestId("editor-redo").click();
  await multiplier.fill("0.8");
  await multiplier.press("Tab");
  const settings = { type: "forge.riverEcosystem@1", profile: PROFILE, seed: 42, layerDensity: [{ layer: "sedge", multiplier: 0.8 }] };
  await page.getByTestId("editor-save").click();
  await expect.poll(savedEcosystem).toMatchObject(settings);
  const grown = WEBGPU ? await play(page) : null;

  await reeds.fill("0.5");
  await reeds.press("Tab");
  await page.getByTestId("editor-undo").click();
  await expect(reeds).toHaveValue("1");
  await page.getByTestId("editor-redo").click();
  await expect(reeds).toHaveValue("0.5");
  await page.getByTestId("editor-save").click();
  await expect.poll(savedEcosystem).toMatchObject({ ...settings, density: { reeds: 0.5 } });
  const thinned = WEBGPU ? await play(page) : null;
  const checkSettings = async () => {
    await expect(seed).toHaveValue("42");
    await expect(profile).toHaveAttribute("title", PROFILE);
    await expect(reeds).toHaveValue("0.5");
    await expect(page.getByTestId("detail-riverEcosystem-layerDensity[0].layer")).toHaveValue("sedge");
    await expect(multiplier).toHaveValue("0.8");
    await expect(sedge).toBeDisabled();
  };
  const reloadErrors = await openEditor(page, { level: LEVEL, drawn: true });
  await named(page, "Test River").click();
  await checkSettings();
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: READY });
  if (before && grown && thinned) {
    expect(await play(page)).toEqual(thinned);
    const added = Object.keys(grown).filter((name) => !(name in before));
    expect(added).toHaveLength(1);
    expect(grown[added[0]!]!.count).toBeGreaterThan(10);
    expect(thinned[added[0]!]!.count).toBeGreaterThan(0);
    expect(thinned[added[0]!]!.count).toBeLessThan(grown[added[0]!]!.count);
    // The grass that stood in the water is gone, the rest of it is still there.
    const [grass] = Object.keys(before);
    expect(grown[grass!]!.count).toBeLessThan(before[grass!]!.count);
    expect(grown[grass!]!.count).toBeGreaterThan(before[grass!]!.count * 0.8);
    await page.screenshot({ path: test.info().outputPath("river-ecosystem.png") });
  }

  await page.locator("body").press("Control+KeyD");
  await expect(named(page, "Test River 2")).toHaveClass(/active/);
  await checkSettings();
  await page.getByTestId("editor-undo").click();
  await expect(named(page, "Test River 2")).toHaveCount(0);
  await named(page, "Test River").click();
  await page.locator("body").press("Delete");
  await expect(named(page, "Test River")).toHaveCount(0);
  await page.getByTestId("editor-undo").click();
  await named(page, "Test River").click();
  await checkSettings();

  // Another seed is another planting; switched off, the land is as it was.
  await seed.fill("7");
  await seed.press("Tab");
  await page.getByTestId("editor-save").click();
  await expect.poll(savedEcosystem).toMatchObject({ seed: 7 });
  if (thinned) expect(await play(page)).not.toEqual(thinned);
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

test("river reach and brush edits survive Undo, Save, reload and Play", async ({ page }) => {
  testBudget(600_000);
  const level = `${LEVEL}-reach`;
  writeRiverEcosystemLevel(smokeProject(), level, PROFILE);
  await page.addInitScript(level => {
    const half = Math.atan2(40, 4) / 2;
    localStorage.setItem(`forge.editor.cameraPose.${encodeURIComponent(`Starter/${level}`)}`, JSON.stringify({
      position: [22, 55, 44], quaternion: [-Math.sin(half), 0, 0, Math.cos(half)], up: [0, 1, 0],
    }));
  }, level);
  const errors = await openEditor(page, { level, drawn: true });
  const id = (key: string) => page.getByTestId(key);
  await named(page, "Test River").click();
  await expect(id("water-status")).toHaveText("Hazır.", { timeout: READY });
  const box = (await id("forge-canvas").boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2, dx = box.height * 0.3;
  await id("river-reach-add").click();
  await page.mouse.click(x - dx, y);
  await page.mouse.click(x + dx, y);
  const density = id("detail-riverEcosystem-reaches[0].density.reeds");
  await expect(density).toHaveValue("1");
  const reach = await id("river-reach-picker").inputValue();
  await id("editor-undo").click();
  await expect(density).toHaveCount(0);
  await id("editor-redo").click();
  await expect(id("river-reach-picker")).toHaveValue(reach);
  const save = async (expected: Record<string, unknown>) => {
    await id("editor-save").click();
    await expect.poll(() => savedEcosystem(level)).toMatchObject(expected);
  };
  await save({ reaches: [{ id: reach }] });
  const full = WEBGPU ? await play(page) : null;
  await density.fill("0");
  await density.press("Tab");
  await save({ reaches: [{ density: { reeds: 0 } }] });
  if (full) {
    const thin = await play(page);
    const changed = Object.keys(full).filter(key => thin[key]?.count !== full[key]!.count);
    expect(changed).toHaveLength(1);
    expect(thin[changed[0]!]!.count).toBeGreaterThan(0);
    expect(thin[changed[0]!]!.count).toBeLessThan(full[changed[0]!]!.count);
  }
  // The fixture has only one category. Restore it so the new variation is visible.
  await density.fill("1");
  await density.press("Tab");
  await id("river-reach-regenerate").click();
  await save({ reaches: [{ id: reach, variation: 1, density: { reeds: 1 } }] });
  const varied = WEBGPU ? await play(page) : null;
  if (varied) expect(varied).not.toEqual(full);
  await id("river-brush-mode").selectOption("erase");
  await id("river-brush-layer").selectOption("sedge");
  await id("river-brush-radius").fill("12");
  await id("river-brush-toggle").click();
  await page.mouse.move(x - dx / 2, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y, { steps: 4 });
  await page.mouse.up();
  await expect(id("detail-riverEcosystem-brushMask[0].erase")).toHaveValue(/-?\d+,-?\d+/);
  await id("river-brush-toggle").click();
  await save({ brushMask: [{ layer: "sedge", erase: expect.stringMatching(/\d/) }] });
  const erased = WEBGPU ? await play(page) : null;
  if (varied && erased) expect(total(erased)).toBeLessThan(total(varied));
  errors.push(...await openEditor(page, { level, drawn: true }));
  await named(page, "Test River").click();
  await expect(id("river-reach-picker")).toHaveValue(reach);
  if (erased) expect(await play(page)).toEqual(erased);
  expect(errors).toEqual([]);
});

test("Placement Counts separates the full river, its ring and the main view and compares edits and Undo", async ({ page }) => {
  testBudget(180_000);
  const level = LEVEL + "-counts";
  writeRiverEcosystemLevel(smokeProject(), level, PROFILE);
  await page.addInitScript(level => {
    // Above the middle of the channel: every sedge cell is in the full-density third of the 104 m ring.
    const half = Math.atan2(10, 1) / 2;
    localStorage.setItem(`forge.editor.cameraPose.${encodeURIComponent(`Starter/${level}`)}`, JSON.stringify({
      position: [22, 75, 46], quaternion: [-Math.sin(half), 0, 0, Math.cos(half)], up: [0, 1, 0],
    }));
  }, level);
  const errors = await openEditor(page, { level, drawn: true });
  const id = (name: string) => page.getByTestId(name);
  await id("quality-button").hover();
  await page.locator('[data-quality-choice="ultra"]').click();
  await named(page, "Test River").click();
  const estimate = id("river-count-estimated"), generated = id("river-count-generated"), drawn = id("river-count-drawn");
  const count = async () => {
    await expect(id("forge-canvas")).toHaveAttribute("data-forge-pending", "0", { timeout: READY });
    await id("river-count").click();
    await expect(id("river-count")).toHaveText("Count", { timeout: READY });
    await expect(id("river-count-stale")).toHaveCount(0);
    for (const [number, label] of [[estimate, "Estimated total"], [generated, "Generated now"], [drawn, "Drawn this frame"]] as const) {
      await expect(number).toBeVisible();
      await expect(number.locator("..")).toContainText(label);
      await expect(number).toHaveText(/^\d+$/);
    }
    const total = Number(await estimate.textContent());
    expect(Number(await generated.textContent())).toBe(total);
    return total;
  };
  await expect(estimate).toHaveCount(0);
  const first = await count();
  expect(first).toBeGreaterThan(0);
  expect(Number(await drawn.textContent())).toBeGreaterThan(0);
  await named(page, "Wall").click();
  await named(page, "Test River").click();
  await expect(estimate).toHaveText(String(first));
  const reeds = id("detail-riverEcosystem-density.reeds");
  await reeds.fill("0");
  await reeds.press("Tab");
  await expect(id("river-count-stale")).toHaveText("Düzenlemeden önceki sayım");
  await expect(estimate).toHaveText(String(first));
  const second = await count();
  expect(second).toBeLessThan(first);
  await expect(id("river-count-since")).toHaveText("Since last count");
  await expect(id("river-count-change")).toContainText(`Placed ${first} → ${second}`);
  await expect(id("river-count-layers")).toContainText("sedge");
  await id("editor-undo").click();
  await expect(id("river-count-stale")).toBeVisible();
  expect(await count()).toBe(first);
  await expect(id("river-count-change")).toContainText(`Placed ${second} → ${first}`);
  expect(errors).toEqual([]);
});

test("a clicked river lock survives Undo, zero density, Save, reload and Play", async ({ page }) => {
  testBudget(300_000);
  const level = LEVEL + "-lock";
  writeRiverEcosystemLevel(smokeProject(), level, PROFILE);
  await page.addInitScript(level => {
    // Look down at the seed 42 sedge clump on the unobstructed bank.
    const half = Math.atan2(10, 1) / 2;
    localStorage.setItem(`forge.editor.cameraPose.${encodeURIComponent(`Starter/${level}`)}`, JSON.stringify({
      position: [19.54, 25.8, 46.37], quaternion: [-Math.sin(half), 0, 0, Math.cos(half)], up: [0, 1, 0],
    }));
  }, level);
  const errors = await openEditor(page, { level, drawn: true });
  await named(page, "Test River").click();
  const picker = page.getByTestId("river-lock-picker");
  await page.getByTestId("river-lock-toggle").click();
  await page.getByTestId("forge-canvas").click();
  await expect(picker).toContainText("sedge");
  const id = await picker.inputValue();
  await page.getByTestId("editor-undo").click();
  await expect(picker).toHaveCount(0);
  await page.getByTestId("editor-redo").click();
  await expect(picker).toHaveValue(id);
  const reeds = page.getByTestId("detail-riverEcosystem-density.reeds");
  await reeds.fill("0");
  await reeds.press("Tab");
  await page.getByTestId("editor-save").click();
  await expect.poll(() => savedEcosystem(level)).toMatchObject({ locks: [{ id, layer: "sedge" }], density: { reeds: 0 } });
  const locked = WEBGPU ? await play(page) : null;
  if (locked) {
    const [lock] = savedEcosystem(level)!.locks as { foliageType: string }[];
    expect(locked["foliage/" + lock!.foliageType]?.count).toBe(1);
  }
  errors.push(...await openEditor(page, { level, drawn: true }));
  await named(page, "Test River").click();
  await expect(picker).toHaveValue(id);
  if (locked) expect(await play(page)).toEqual(locked);
  expect(errors).toEqual([]);
});

test("river masks are view only and a profile round trip preserves local edits", async ({ page }) => {
  testBudget(360_000);
  const level = LEVEL + "-masks", forest = "ast_c7f0e2b8593d4a1c8d6b41f7905a2e33";
  writeRiverEcosystemLevel(smokeProject(), level, PROFILE);
  const path = projectPath(level + "/level.json"), file = () => readFileSync(path, "utf8");
  const fixture = JSON.parse(file());
  fixture.id = "lvl_00000000000000000000000000007b05";
  // ForestCreek's sedge-a uses the same type. Leave only the lock to draw it there.
  fixture.actors.find((a: { id: string }) => a.id === RIVER).components.riverEcosystem.layerDensity = [{ layer: "sedge-a", multiplier: 0 }];
  writeFileSync(path, JSON.stringify(fixture));
  await page.addInitScript(level => {
    const half = Math.atan2(10, 1) / 2;
    localStorage.setItem(`forge.editor.cameraPose.${encodeURIComponent(`Starter/${level}`)}`, JSON.stringify({
      position: [19.54, 45.8, 48.37], quaternion: [-Math.sin(half), 0, 0, Math.cos(half)], up: [0, 1, 0],
    }));
  }, level);
  const errors = await openEditor(page, { level, drawn: true });
  const id = (key: string) => page.getByTestId(key);
  await named(page, "Test River").click();
  const canvas = id("forge-canvas"), box = (await canvas.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2, dx = box.height * 0.35;
  await id("river-lock-toggle").click();
  await canvas.click();
  await expect(id("river-lock-picker")).toContainText("sedge");
  await id("river-lock-toggle").click();
  await id("river-reach-add").click();
  await page.mouse.click(x - dx, y);
  await page.mouse.click(x + dx, y);
  await expect(id("river-reach-picker")).toBeVisible();
  await id("river-brush-mode").selectOption("erase");
  await id("river-brush-radius").fill("2");
  await id("river-brush-toggle").click();
  await page.mouse.click(x + dx, y);
  await id("river-brush-toggle").click();
  const stroke = id("detail-riverEcosystem-brushMask[0].erase");
  await expect(stroke).toHaveValue(/\d/);
  const save = async (profile: string) => {
    await id("editor-save").click();
    await expect.poll(() => savedEcosystem(level)).toMatchObject({
      profile, locks: [{ layer: "sedge" }], reaches: [{ enabled: true }], brushMask: [{ layer: "sedge" }],
    });
  };
  await save(PROFILE);
  const saved = file(), before = WEBGPU ? await play(page) : null;
  const preview = id("river-mask-preview");
  for (const mode of ["depth", "flow", "curvature", "shelter", "reaches", "brush", "off"]) {
    await preview.selectOption(mode);
    await expect(preview).toHaveAttribute("aria-busy", "false", { timeout: READY });
    await page.screenshot({ path: test.info().outputPath(`river-mask-${mode}.png`) });
    expect(file()).toBe(saved);
  }
  if (before) expect(await play(page)).toEqual(before);
  for (const control of [stroke, id("river-reach-picker"), id("river-lock-picker")]) {
    await id("editor-undo").click();
    await expect(control).toHaveCount(0);
  }
  for (let i = 0; i < 3; i++) await id("editor-redo").click();
  const profile = id("detail-riverEcosystem-profile");
  for (const next of [forest, PROFILE]) {
    await profile.locator("xpath=..").getByRole("button", { name: "Select asset" }).click();
    await page.locator(`[data-testid="asset-picker-item"][data-id="${next}"]`).click();
    await id("editor-undo").click();
    await expect(profile).toHaveAttribute("title", next === forest ? PROFILE : forest);
    await id("editor-redo").click();
    await save(next);
    if (before && next === forest) {
      const [lock] = savedEcosystem(level)!.locks as { foliageType: string }[];
      expect((await play(page))["foliage/" + lock!.foliageType]?.count).toBe(1);
    }
  }
  expect(file()).toBe(saved);
  if (before) expect(await play(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test("a missing river profile leaves settings from forge edit intact", async ({ page }) => {
  const level = `${LEVEL}-missing`, missing = "ast_00000000000000000000000000007b99";
  writeRiverEcosystemLevel(smokeProject(), level, missing);
  execFileSync(process.execPath, ["tools/forge.ts", "edit", "--project", smokeProject(), "--level", level, "set", RIVER,
    "riverEcosystem.density.reeds=0.5", 'riverEcosystem.layerDensity=[{"layer":"sedge","multiplier":0.8}]',
    "riverEcosystem.bendInfluence=0.25", "riverEcosystem.shelterInfluence=0"]);
  const errors = await openEditor(page, { level, drawn: true });
  await named(page, "Test River").click();
  await expect(page.getByTestId("river-profile-problem")).toBeVisible();
  await expect(page.getByTestId("detail-riverEcosystem-density.reeds")).toHaveValue("0.5");
  await expect(page.getByTestId("detail-riverEcosystem-layerDensity[0].layer")).toHaveValue("sedge");
  await expect(page.getByTestId("detail-riverEcosystem-layerDensity[0].multiplier")).toHaveValue("0.8");
  await expect(page.getByTestId("detail-riverEcosystem-bendInfluence")).toHaveValue("0.25");
  await expect(page.getByTestId("detail-riverEcosystem-shelterInfluence")).toHaveValue("0");
  // Replace the file under the open inspector, including a change of identity.
  const file = projectPath("content/river-recovery.riverecosystem.json");
  const replace = (id: string, layer: string) => writeFileSync(file, JSON.stringify({
    schema: "forge.riverEcosystemProfile/1", id, layers: [{ id: layer, category: "bankPlants" }],
  }));
  const choices = page.getByTestId("river-layer-select").locator("option");
  replace(missing, "fern");
  await expect(choices).toHaveText(["fern"], { timeout: READY });
  replace(missing, "mint");
  await expect(choices).toHaveText(["mint"], { timeout: READY });
  replace("ast_00000000000000000000000000007b98", "mint");
  await expect(page.getByTestId("river-profile-problem")).toBeVisible({ timeout: READY });
  await expect(page.getByTestId("detail-riverEcosystem-layerDensity[0].multiplier")).toHaveValue("0.8");
  expect(errors).toEqual([]);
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

test("a river's water follows its ecosystem profile until it is customized", async ({ page }) => {
  testBudget(600_000);
  const level = `${LEVEL}-water`;
  writeRiverEcosystemLevel(smokeProject(), level, "ast_c7f0e2b8593d4a1c8d6b41f7905a2e33");
  const errors = await openEditor(page, { level, drawn: true });
  const id = (key: string) => page.getByTestId(key);
  await named(page, "Test River").click();
  await expect(id("water-status")).toHaveText("Hazır.", { timeout: READY });
  await expect(id("detail-water-waterPreset")).toHaveValue("auto");
  await expect(id("river-water-preset")).toHaveText("Su görünümü: Forest Water", { timeout: READY });
  await expect(id("detail-water-absorptionDistance")).toHaveCount(0);

  await id("detail-riverEcosystem-profile").locator("xpath=..").getByRole("button", { name: "Select asset" }).click();
  await page.locator('[data-testid="asset-picker-item"][data-id="ast_e983b65f42ff4f22bb2195ec3ae365ae"]').click();
  await expect(id("river-water-preset")).toHaveText("Su görünümü: Sediment River", { timeout: READY });
  await id("detail-water-waterPreset").selectOption("clearMountain");
  await expect(id("river-water-preset")).toHaveText("Su görünümü: Clear Mountain", { timeout: READY });

  await id("river-water-customize").click();
  await expect(id("detail-water-waterPreset")).toHaveValue("custom");
  await expect(id("detail-water-absorptionDistance")).toHaveValue("1.9");
  await expect(id("river-water-customize")).toBeHidden();
  await id("editor-undo").click();
  await expect(id("detail-water-waterPreset")).toHaveValue("clearMountain");
  await id("editor-redo").click();
  await id("editor-save").click();
  await expect(id("editor-status")).toHaveText(/^Saved \d+ files?$/);
  const { actors } = JSON.parse(readFileSync(projectPath(`${level}/level.json`), "utf8")) as { actors: { id: string; components: Record<string, Record<string, unknown>> }[] };
  expect(actors.find((actor) => actor.id === RIVER)!.components.water).toMatchObject({
    type: "forge.river@3", waterPreset: "custom", shallowColor: "#829e83", deepColor: "#2c534b", absorptionDistance: 1.9, bedVisibility: 0.87, opacity: 0.36, reflectionStrength: 0.38,
  });
  expect(errors).toEqual([]);
});
