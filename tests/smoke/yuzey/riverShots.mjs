// FORGE_SMOKE_PORT=... node tests/smoke/yuzey/riverShots.mjs <run of riverWaterPrepare.mjs> [label] [world ...]
// Headed Chrome, real WebGPU, High 1080p: one PNG per world, variant and pose, and one sheet per pose.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { SMOKE_VIEWPORT } from "../renderPaths.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { moveAndSettle, plantsSettled, requireWebGpu, setCaptureEnvironment, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";

const [directory, label = "shots", ...only] = process.argv.slice(2);
assert.ok(directory);
const run = resolve(directory), output = join(run, label);
await mkdir(output, { recursive: true });
const scenes = JSON.parse(await readFile(join(run, "generation.json"), "utf8"));
const variants = process.env.FORGE_RIVER_VARIANTS?.split(",") ?? ["before", "after"];

await withCaptureBrowser(run, async (browser, baseURL) => {
  const worlds = only.length ? only : Object.keys(scenes);
  const shots = new Map();
  for (const name of worlds) {
    for (const variant of variants) {
      const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
      const errors = watchPageErrors(page);
      try {
        await openSmokeLevel(page, scenes[name].levels[variant], scenes[name].start);
        const canvas = page.locator("canvas[data-forge-ready='1']");
        await requireWebGpu(canvas);
        await setCaptureEnvironment(page);
        for (const pose of scenes[name].poses) {
          await moveAndSettle(page, pose, true);
          await plantsSettled(page);
          const png = await canvas.screenshot({ timeout: 45000 });
          await writeFile(join(output, `${name}-${pose.id}-${variant}.png`), png);
          shots.set(`${name}/${pose.id}/${variant}`, png.toString("base64"));
        }
        assert.equal(await canvas.getAttribute("data-forge-resource-errors"), "0");
        assert.deepEqual(errors, []);
        console.log(name, variant, "ok");
      } catch (error) {
        process.exitCode = 1;
        console.error(name, variant, String(error).slice(0, 1500), errors.slice(0, 3));
      } finally {
        await page.close();
      }
    }
  }
  const page = await browser.newPage({ viewport: { width: 640 * variants.length, height: 360 } });
  for (const name of worlds) {
    const rows = scenes[name].poses.map(pose => variants.map(variant => {
      const png = shots.get(`${name}/${pose.id}/${variant}`);
      return `<figure><img src="data:image/png;base64,${png ?? ""}"><figcaption>${pose.id} · ${variant}</figcaption></figure>`;
    }).join("")).join("");
    await page.setContent(`<style>body{margin:0;display:grid;grid-template-columns:repeat(${variants.length},1fr);font:14px sans-serif}
      figure{margin:0;position:relative}img{width:100%;display:block}figcaption{position:absolute;top:6px;left:6px;background:#000b;color:#fff;padding:3px 8px}</style>${rows}`);
    await page.screenshot({ path: join(output, `${name}.png`), fullPage: true });
  }
  await page.close();
}, { cache: "vite-shots" });
console.log(output);
