// TRAA keeps a still picture still. With the camera held and time frozen
// (`step(0)`) only the jitter changes between frames, so what still moves is
// history TRAA could not use. A wrong motion vector shows here as flicker over
// every surface it belongs to: Derekavak's terrain without its own moved 12-33 %
// of the pixels, with it 0.4 % (thin, high contrast edges). The level is
// authored with SMAA; its read is turned to TRAA for the run, nothing is
// written. The motion vectors themselves: displacedVelocity.smoke.ts.

import { expect, test } from "@playwright/test";
import { SMOKE_SCENES } from "./renderScenes.ts";
import { openSmokeLevel } from "./smokePage.ts";

const SETTLE_MS = 6_000;
const HISTORY_FRAMES = 90;
const COMPARED_FRAMES = 8;
/** A pixel flickers when its luminance (0-255) spans more than this over the compared frames. */
const FLICKER_LUMINANCE = 4;
const MAX_FLICKERING_PERCENT = 1.5;

type DevWindow = { __forgeDev?: { pause(): void; step(ms: number): Promise<{ ran: boolean }> } };

const scene = SMOKE_SCENES.find((entry) => entry.id === "derekavak")!;

for (const pose of scene.poses.slice(0, 2)) {
  test(`still camera, frozen time: TRAA holds Derekavak ${pose.id}`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    let turned = 0;
    await page.route(/\/__forge\/read\?.*level\.json/, async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(/(antialias\\?"\s*:\s*\\?")(smaa|none)/g, (_match, head: string) => { turned += 1; return `${head}traa`; });
      await route.fulfill({ response, body });
    });
    await openSmokeLevel(page, scene.level, pose);
    expect(turned).toBeGreaterThan(0);
    await page.waitForFunction(() => (window as unknown as DevWindow).__forgeDev !== undefined);
    await page.waitForTimeout(SETTLE_MS);
    await page.evaluate(() => (window as unknown as DevWindow).__forgeDev!.pause());
    await page.waitForTimeout(500);
    const step = () => page.evaluate(async () => {
      const result = await (window as unknown as DevWindow).__forgeDev!.step(0);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return result.ran;
    });
    for (let frame = 0; frame < HISTORY_FRAMES; frame += 1) expect(await step()).toBe(true);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    const shots: string[] = [];
    for (let frame = 0; frame < COMPARED_FRAMES; frame += 1) {
      await step();
      shots.push((await canvas.screenshot()).toString("base64"));
    }
    const pipeline = await canvas.evaluate((element) => (JSON.parse((element as HTMLCanvasElement).dataset.forgePerf ?? "{}") as { pipeline?: string }).pipeline);
    expect(pipeline).toContain("traa");

    const flickering = await page.evaluate(async ({ list, limit }) => {
      let low: Float32Array | null = null, high: Float32Array | null = null;
      for (const data of list) {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const surface = document.createElement("canvas");
        surface.width = image.width;
        surface.height = image.height;
        const context = surface.getContext("2d")!;
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, image.width, image.height).data;
        low ??= new Float32Array(image.width * image.height).fill(255);
        high ??= new Float32Array(image.width * image.height);
        for (let at = 0; at < low.length; at += 1) {
          const luminance = 0.2126 * pixels[at * 4]! + 0.7152 * pixels[at * 4 + 1]! + 0.0722 * pixels[at * 4 + 2]!;
          low[at] = Math.min(low[at]!, luminance);
          high[at] = Math.max(high[at]!, luminance);
        }
      }
      let over = 0;
      for (let at = 0; at < low!.length; at += 1) if (high![at]! - low![at]! > limit) over += 1;
      return (100 * over) / low!.length;
    }, { list: shots, limit: FLICKER_LUMINANCE });

    info.annotations.push({ type: "flickering pixels", description: `${flickering.toFixed(3)} %` });
    console.log(`derekavak ${pose.id}: ${flickering.toFixed(3)} % of the pixels flicker`);
    await info.attach("frame", { body: Buffer.from(shots[0]!, "base64"), contentType: "image/png" });
    expect(flickering).toBeLessThan(MAX_FLICKERING_PERCENT);
    expect(errors).toEqual([]);
  });
}
