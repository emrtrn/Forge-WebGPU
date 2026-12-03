import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { EXPECTED_MISSES, openEditor, projectPath, WEBGL_QUERY, WEBGPU, watchErrors } from "./support.ts";

const LEVEL = "content/levels/vehicle-pilot";
const ASSET = "content/vehicles/pilot-car.vehicle.json";
const CAR = "act_a46f0a47f04a4856848ec4a6acd28204";
const PAWN = "act_a46f0a47f04a4856848ec4a6acd28203";

async function driveView(page: Page) {
  return page.evaluate(({ car, pawn }) => {
    interface Visual {
      readonly children: readonly Visual[];
      readonly position: { y: number };
      readonly quaternion: { x: number; y: number; z: number; w: number };
      readonly visible: boolean;
    }
    const { __forgeDev: dev, engineLoops } = window as unknown as {
      __forgeDev?: {
        actor(id: string): { transform: { p: [number, number, number] } } | null;
        host(): { world: { scene: { getObjectByName(name: string): Visual | undefined } }; camera: { position: { z: number } } } | null;
      };
      engineLoops: AudioBufferSourceNode[];
    };
    const host = dev?.host();
    const scene = host?.world.scene;
    const wheels = scene?.getObjectByName("Pilot Car/vehicle visual")?.children ?? [];
    const loop = engineLoops[0];
    return {
      car: dev?.actor(car)?.transform.p ?? [0, 0, -14],
      pawn: dev?.actor(pawn)?.transform.p ?? [0, 0, -14],
      cameraZ: host?.camera.position.z ?? 0,
      walking: scene?.getObjectByName("TPS Character/body")?.visible,
      steer: Math.abs(wheels[0]?.quaternion.y ?? 0),
      spin: wheels[2]?.quaternion.x ?? 0,
      suspension: wheels.map(({ position }) => position.y),
      // Tyre loops on the track's snow layer (phase 8e) are other buffers; only the engine's own count.
      loops: engineLoops.filter((source) => source.buffer === loop?.buffer).length,
      audioRunning: loop?.context.state === "running",
      pitch: loop?.playbackRate.value ?? 0,
      audible: loop?.buffer?.getChannelData(0).some((value) => Math.abs(value) > 0.01) ?? false,
    };
  }, { car: CAR, pawn: PAWN });
}

test("the Vehicle Pilot boards, drives on terrain with wheel motion and engine sound, and exits", async ({ page }, info) => {
  await page.addInitScript(() => {
    const engineLoops: AudioBufferSourceNode[] = [];
    const gamepad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 8 }, () => ({ value: 0, pressed: false })) };
    Object.assign(window, { engineLoops, pilotGamepad: gamepad });
    Object.defineProperty(navigator, "getGamepads", { value: () => [gamepad] });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      start.apply(this, args);
      if (this.loop && this.buffer) engineLoops.push(this);
    };
  });
  const errors = watchErrors(page, EXPECTED_MISSES);
  const requests: string[] = [];
  page.on("response", (response) => {
    if (response.url().includes("VE_Sedan_Idle_Loop.wav") && response.ok()) requests.push(response.url());
  });
  await page.goto(`/?level=${encodeURIComponent(LEVEL)}${WEBGL_QUERY}`);
  const canvas = page.getByTestId("forge-canvas");
  await expect(canvas).toHaveAttribute("data-forge-ready", "1", { timeout: 60_000 });
  await expect(canvas).toHaveAttribute("data-forge-resource-errors", "0");
  if (WEBGPU) await expect(canvas).toHaveAttribute("data-forge-backend", "webgpu");
  await expect.poll(async () => (await driveView(page)).suspension.length).toBe(4);
  await canvas.click();
  await expect.poll(async () => {
    const { loops, audioRunning, audible } = await driveView(page);
    return { loops, audioRunning, audible };
  }).toEqual({ loops: 1, audioRunning: true, audible: true });
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await driveView(page)).walking).toBe(false);
  const idle = await driveView(page);
  await page.keyboard.down("KeyD");
  try {
    await expect.poll(async () => (await driveView(page)).steer).toBeGreaterThan(0.12);
  } finally {
    await page.keyboard.up("KeyD");
  }
  await expect.poll(async () => (await driveView(page)).steer).toBeLessThan(0.02);
  await page.evaluate(() => { (window as unknown as { pilotGamepad: { axes: number[] } }).pilotGamepad.axes[0] = 0.42; });
  await expect.poll(async () => (await driveView(page)).steer).toBeGreaterThan(0.06);
  expect((await driveView(page)).steer).toBeLessThan(0.14);
  await page.evaluate(() => { (window as unknown as { pilotGamepad: { axes: number[] } }).pilotGamepad.axes[0] = 0; });
  await expect.poll(async () => (await driveView(page)).steer).toBeLessThan(0.02);
  const photo = info.outputPath("vehicle-pilot.png");
  await canvas.screenshot({ path: photo });
  await info.attach("Vehicle Pilot at rest", { path: photo, contentType: "image/png" });
  await page.keyboard.down("KeyW");
  try {
    await expect.poll(async () => (await driveView(page)).car[2]).toBeGreaterThan(-8);
    await expect.poll(async () => Math.abs((await driveView(page)).spin)).toBeGreaterThan(0.1);
    await expect.poll(async () => (await driveView(page)).pitch).toBeGreaterThan(idle.pitch + 0.05);
    await expect.poll(async () => {
      const active = await driveView(page);
      return Math.max(...active.suspension.map((height, i) => Math.abs(height - idle.suspension[i]!)));
    }, { intervals: [30, 50, 75] }).toBeGreaterThan(0.015);
    await expect.poll(async () => (await driveView(page)).car[2]).toBeGreaterThan(5);
    expect((await driveView(page)).cameraZ).toBeGreaterThan(idle.cameraZ + 12);
  } finally {
    await page.keyboard.up("KeyW");
  }
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await driveView(page)).walking, { timeout: 15_000 }).toBe(true);
  const after = await driveView(page);
  expect(after.pawn[2]).toBeGreaterThan(4);
  expect(Math.hypot(after.car[0] - after.pawn[0], after.car[2] - after.pawn[2])).toBeGreaterThan(1.3);
  expect(after.loops).toBe(1);
  expect(requests).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("the Vehicle asset editor duplicates and mirrors the selected wheel with undo and save", async ({ page }) => {
  const errors = await openEditor(page);
  await page.locator("[data-content-toggle]").click();
  await page.locator('button.folder-row[title="content/vehicles"]').click();
  await page.locator(`[data-asset-path="${ASSET}"]`).dblclick();
  const editor = page.getByTestId("asset-editor");
  await expect(editor).toHaveAttribute("data-asset-ready", "1");
  const selection = editor.getByRole("combobox", { name: "Tekerlek seç" });
  const options = selection.locator("option");
  await expect(options).toHaveCount(4);
  await selection.selectOption({ index: 0 });
  await editor.getByRole("button", { name: "Duplicate Wheel" }).click();
  await expect(options).toHaveCount(5);
  await editor.getByTestId("asset-editor-undo").click();
  await expect(options).toHaveCount(4);
  await selection.selectOption({ index: 0 });
  await editor.getByRole("button", { name: "Mirror Wheel" }).click();
  await expect(options).toHaveCount(5);
  await editor.getByTestId("asset-editor-save").click();
  await expect(editor.getByTestId("asset-editor-status")).toHaveText(/^Saved /);
  const { wheels } = JSON.parse(readFileSync(projectPath(ASSET), "utf8")) as { wheels: { position: number[] }[] };
  expect(wheels[4]?.position).toEqual([-wheels[0]!.position[0]!, ...wheels[0]!.position.slice(1)]);
  expect(errors).toEqual([]);
});
