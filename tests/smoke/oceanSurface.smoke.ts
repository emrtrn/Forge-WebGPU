import { expect, test } from "@playwright/test";
import { SMOKE_SCENES } from "./renderScenes.ts";
import { difference, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

interface WaterDev {
  pause(): void;
  step(ms: number): Promise<unknown>;
  spawn(actors: unknown[]): string[];
  destroy(ids: string[]): void;
  waterResult(actor: string): Promise<string | undefined>;
  waterPreview(enabled: boolean): Promise<void>;
  moveCamera(x: number, y: number, z: number, look: readonly [number, number, number]): void;
  terrainHeights(points: readonly (readonly [number, number])[]): Promise<(number | null)[]>;
  planarCaptures(): number;
}

test("island draws the native ocean and updates its waves", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if ((message.type() === "error" || /GPUValidationError|Error while (?:parsing|validating)|Pipeline.*invalid/.test(message.text()))
      && !isOptionalHlodMiss(message)) errors.push(message.text());
  });
  const island = SMOKE_SCENES.find((scene) => scene.id === "island")!;
  await openSmokeLevel(page, island.level, island.poses[1]!);
  await page.evaluate(() => (window as unknown as { __forgeDev: WaterDev }).__forgeDev.pause());
  const dry = await page.screenshot();
  const id = "act_ffffffffffffffffffffffffffffff77";
  await page.evaluate((actor) => (window as unknown as { __forgeDev: WaterDev }).__forgeDev.spawn([{
    id: actor, name: "Ocean acceptance", class: null, parent: null, spatiallyLoaded: false,
    transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { water: { type: "forge.ocean@1", offshorePolicy: "all", waves: { seed: 39863 } } },
  }]), id);
  await expect.poll(() => page.evaluate((actor) => (window as unknown as { __forgeDev: WaterDev }).__forgeDev.waterResult(actor), id), { timeout: 40_000 }).toBe("Hazır.");
  await page.evaluate(() => (window as unknown as { __forgeDev: WaterDev }).__forgeDev.step(1000 / 60));
  const wet = await page.screenshot();
  await page.evaluate(async () => {
    const dev = (window as unknown as { __forgeDev: WaterDev }).__forgeDev;
    for (let i = 0; i < 15; i++) await dev.step(1000 / 60);
  });
  const abovePath = info.outputPath("island-ocean.png");
  const moved = await page.screenshot({ path: abovePath });
  await info.attach("island-ocean", { path: abovePath, contentType: "image/png" });
  expect(errors).toEqual([]);
  expect(await difference(page, dry, wet)).toBeGreaterThan(0.2);
  expect(await difference(page, wet, moved)).toBeGreaterThan(0.005);
  const shore = island.poses[2]!;
  await page.evaluate(async ({ position, target }) => {
    const dev = (window as unknown as { __forgeDev: WaterDev }).__forgeDev;
    dev.moveCamera(position[0], position[1], position[2], target);
    await dev.step(1000 / 60);
  }, { position: shore.position!, target: shore.target! });
  const shorePath = info.outputPath("island-shore.png");
  await page.screenshot({ path: shorePath });
  await info.attach("island-shore", { path: shorePath, contentType: "image/png" });
  // This Island pose looks back up the shallow shelf, with the bed under the camera.
  await page.evaluate(() => (window as unknown as { __forgeDev: WaterDev }).__forgeDev.moveCamera(850, -0.5, -262, [828, 0, -255]));
  await expect.poll(() => page.evaluate(async () => {
    const dev = (window as unknown as { __forgeDev: WaterDev }).__forgeDev;
    await dev.step(1000 / 60);
    return (await dev.terrainHeights([[850, -262]]))[0] ?? Infinity;
  }), { timeout: 12_000 }).toBeLessThan(-1.5);
  const underPath = info.outputPath("island-underwater.png");
  const underwater = await page.screenshot({ path: underPath });
  await page.evaluate(async () => {
    const dev = (window as unknown as { __forgeDev: WaterDev }).__forgeDev;
    await dev.waterPreview(false);
    await dev.step(1000 / 60);
  });
  const empty = await page.screenshot();
  await info.attach("island-underwater", { path: underPath, contentType: "image/png" });
  expect(await difference(page, underwater, empty)).toBeGreaterThan(2);
  expect(errors).toEqual([]);
  await page.evaluate((actor) => (window as unknown as { __forgeDev: WaterDev }).__forgeDev.destroy([actor]), id);
});

test("a vertical mirror and reflective surface share a stable planar capture", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if ((message.type() === "error" || message.text().includes("GPUValidationError")) && !isOptionalHlodMiss(message)) errors.push(message.text());
  });
  const room = SMOKE_SCENES.find((scene) => scene.id === "l03")!;
  await openSmokeLevel(page, room.level, room.poses[0]!);
  await page.evaluate(() => (window as unknown as { __forgeDev: WaterDev }).__forgeDev.pause());
  const baseline = await page.screenshot();
  await page.evaluate(() => {
    const dev = (window as unknown as { __forgeDev: WaterDev }).__forgeDev;
    for (const [index, type] of ["forge.mirrorPlane@1", "forge.reflectiveSurface@1"].entries()) {
      dev.spawn([{ id: `act_${"f".repeat(31)}${index}`, name: type, spatiallyLoaded: false,
        transform: { p: [2 + index * 1.5, 1.2, 2], r: [0, 0, 0, 1], s: [1.5, 2, 1] },
        components: { reflection: { type } } }]);
    }
  });
  await page.evaluate(async () => {
    const dev = (window as unknown as { __forgeDev: WaterDev }).__forgeDev;
    for (let i = 0; i < 5; i++) await dev.step(1000 / 60);
  });
  expect(await difference(page, baseline, await page.screenshot())).toBeGreaterThan(0.2);
  expect(await page.evaluate(() => (window as unknown as { __forgeDev: WaterDev }).__forgeDev.planarCaptures())).toBe(1);
  expect(errors).toEqual([]);
});
