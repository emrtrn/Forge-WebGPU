import assert from "node:assert/strict";
import { join } from "node:path";
import sharp from "sharp";
import { unit } from "../../../src/engine/procgen/vector.ts";

export function pixels(png) {
  return sharp(png).removeAlpha().raw().toBuffer();
}

const green = (r, g, b) => g >= r + 5 && g >= b + 10;

export function crownMask(rgb) {
  return Uint8Array.from({ length: rgb.length / 3 }, (_, i) => Number(green(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2])));
}

export function mask(rgb, background) {
  return Uint8Array.from({ length: rgb.length / 3 }, (_, i) => {
    const offset = i * 3;
    return [0, 1, 2].some(channel => Math.abs(rgb[offset + channel] - background[offset + channel]) > 10) ? 1 : 0;
  });
}

export function overlap(a, b) {
  let reference = 0, candidate = 0, intersection = 0, union = 0;
  for (let i = 0; i < a.length; i++) {
    reference += a[i]; candidate += b[i];
    intersection += a[i] & b[i];
    union += a[i] | b[i];
  }
  assert.ok(reference > 0 && candidate > 0, "Both masks must contain visible geometry");
  return { referencePixels: reference, candidatePixels: candidate, iou: intersection / union, coverageRatio: candidate / reference };
}

export async function strip(path, shots, background) {
  // Keep the full screenshots, and apply the same crop to each panel.
  const crop = { left: 720, top: 360, width: 480, height: 360 };
  const panels = await Promise.all(shots.map(path => sharp(path).extract(crop).png().toBuffer()));
  await sharp({ create: { width: crop.width * panels.length, height: crop.height, channels: 3, background } })
    .composite(panels.map((input, i) => ({ input, left: i * crop.width, top: 0 }))).png().toFile(path);
  return path;
}

/** Display luminance of green pixels in the crown, excluding the grey backdrop and brown bark. */
export function crownLuminance(rgb) {
  let total = 0, pixels = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2];
    if (!green(r, g, b)) continue;
    total += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    pixels++;
  }
  assert.ok(pixels > 0, "Expected a visible green crown");
  return { mean: total / pixels, pixels };
}

export async function measureNaturalTransition(page, canvas, pose, run, name, { nextLod = 2 } = {}) {
  const settings = await page.evaluate(async () => {
    const dev = window.__forgeDev;
    await dev.foliageLod(null);
    const { camera, gpuDriven } = dev.host();
    const batch = gpuDriven.lastBatches[0];
    return { batches: gpuDriven.lastBatches.length, instances: batch.instances.count,
      starts: [...batch.cullBatch.lodStarts], mode: batch.cullBatch.distanceMode, fov: camera.fov };
  });
  assert.equal(settings.batches, 1);
  assert.equal(settings.instances, 1);
  assert.equal(settings.mode, "origin");
  const threshold = settings.starts[nextLod - 1];
  assert.ok(Number.isFinite(threshold) && threshold > (settings.starts[nextLod - 2] ?? 0) + 3);
  const direction = unit(pose.position);
  const offsets = Array.from({ length: 18 }, (_, i) => (i - 8.5) * 0.3);
  const frames = [];
  await page.evaluate(() => window.__forgeDev.pause());
  try {
    for (const [pass, samples] of [["out", offsets], ["back", offsets.toReversed()]]) {
      for (const offset of samples) {
        const at = direction.map(value => value * (threshold + offset));
        const frame = await page.evaluate(async ({ at, target }) => {
          const dev = window.__forgeDev;
          dev.moveCamera(...at, target);
          const stepped = await dev.step(1000 / 60);
          const host = dev.host();
          const batch = host.gpuDriven.lastBatches[0];
          const view = host.gpuDriven.lastViews.find(view => view.role === "main");
          const viewIndex = batch.viewLayers.indexOf(view.layer);
          if (viewIndex < 0) throw new Error("Plant has no main WebGPU cull view");
          return { drew: stepped.ran, distance: Math.hypot(...view.origin), counts: await batch.readCounts(host.renderer, viewIndex) };
        }, { at, target: pose.target });
        assert.ok(frame.drew);
        const lod = offset < 0 ? nextLod - 1 : nextLod;
        assert.deepEqual(frame.counts, Array.from({ length: settings.starts.length + 1 }, (_, i) => Number(i === lod)));
        const row = { pass, ...frame, lod };
        if (Math.abs(offset) < 0.5) {
          row.path = join(run, `transition-${name}-${pass}-${frames.length}.png`);
          const image = await canvas.screenshot({ path: row.path });
          row.crownLuminance = crownLuminance(await pixels(image));
        }
        frames.push(row);
      }
    }
  } finally {
    await page.evaluate(() => window.__forgeDev.resume());
  }
  const switches = frames.flatMap((next, i) => i > 0 && next.lod !== frames[i - 1].lod ? [{
    pass: next.pass, from: frames[i - 1], to: next,
  }] : []);
  assert.deepEqual(switches.map(({ from, to }) => [from.lod, to.lod]), [[nextLod - 1, nextLod], [nextLod, nextLod - 1]]);
  return { settings, stepHz: 60, metersPerSecond: 18, frames, switches };
}
