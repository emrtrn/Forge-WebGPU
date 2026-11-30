import assert from "node:assert/strict";
import { basename } from "node:path";
import { isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

const summarize = (values) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p) => Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(3));
  return { p50: at(0.5), p95: at(0.95) };
};

export async function capturePg8(browser, url, { level, pose, types, destination, viewport, quality, warmFrames, sampleFrames, strictWebGpu = false }) {
  const page = await browser.newPage({ baseURL: url, viewport, deviceScaleFactor: 1 });
  try {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if ((message.type() === "error" && !isOptionalHlodMiss(message)) || /Foliage worker failed|far billboards not drawn/i.test(message.text())) errors.push(message.text());
    });
    await openSmokeLevel(page, level, pose, "", quality);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    const backend = await canvas.getAttribute("data-forge-backend");
    if (strictWebGpu) assert.equal(backend, "webgpu");
    await page.evaluate(({ position, target }) => {
      const dev = window.__forgeDev;
      dev.moveCamera(...position, target);
      dev.setWeather("clear");
      dev.setSeason("summer");
      dev.setSurface({ snowCoverage: 0, wetness: 0 });
    }, pose);
    const settled = async (webgpu) => {
      const dev = window.__forgeDev, ring = webgpu ? await dev.gpuDriven.level() : null;
      return (!webgpu || (ring && ring.cells > 0 && ring.pending === 0)) && dev.streaming().cache?.pending === 0;
    };
    await page.waitForFunction(settled, backend === "webgpu", { timeout: 90_000 });
    // Let the render binding attach loaded models, then check the worker queue again.
    await page.waitForTimeout(1250);
    await page.waitForFunction(settled, backend === "webgpu", { timeout: 90_000 });

    const record = await page.evaluate(async ({ warm, samples, types }) => {
      const host = window.__forgeDev.host();
      const info = host.renderer.info;
      const oldAutoReset = info.autoReset, original = host.frame;
      const timestamp = host.proof.backend === "webgpu" && host.proof.timestampQuery;
      const frames = await new Promise((resolve, reject) => {
        let count = 0, reading = false;
        const rows = [];
        const restore = () => {
          clearTimeout(timeout);
          host.frame = original;
          info.autoReset = oldAutoReset;
        };
        const timeout = setTimeout(() => {
          restore();
          reject(new Error(`Only ${rows.length} frames recorded`));
        }, 65_000);
        info.autoReset = false;
        host.frame = function (time) {
          info.reset();
          original.call(host, time);
          if (++count <= warm || reading) return;
          const draws = info.render.drawCalls + host.gpuDriven.lastDraws;
          reading = true;
          void (timestamp ? host.gpuTime() : Promise.resolve(null)).then((gpuMs) => {
            reading = false;
            rows.push({ gpuMs, draws });
            if (rows.length === samples) {
              restore();
              resolve(rows);
            }
          }, (error) => {
            restore();
            reject(error);
          });
        };
      });
      const byFamily = {};
      if (host.proof.backend === "webgpu") {
        for (const family of Object.values(types)) byFamily[family] ??= { instances: 0, triangles: 0, draws: 0, lods: {} };
        const { drawPasses } = await import("/src/render/gpu/gpuDrivenBatch.ts");
        const { foliageProbe } = await import("/src/render/sync/debugTags.ts");
        for (const batch of foliageProbe(host.world.scene).batches()) {
          const family = types[batch.name];
          if (!family) continue;
          const drawsByLod = Array(batch.lodCount).fill(0);
          for (const mesh of batch.allMeshes) {
            const lod = /\/lod(\d+)\//.exec(mesh.name);
            if (mesh.visible && lod) drawsByLod[Number(lod[1])] += drawPasses(mesh.material);
          }
          const counts = await batch.readCounts(host.renderer);
          for (const [index, count] of counts.entries()) {
            const triangles = count * batch.lodTriangles[index];
            const key = batch.name.startsWith("foliage-far/") ? "billboard" : `lod${index}`;
            const lod = byFamily[family].lods[key] ??= { instances: 0, triangles: 0, draws: 0 };
            lod.instances += count;
            lod.triangles += triangles;
            lod.draws += drawsByLod[index];
            byFamily[family].instances += count;
            byFamily[family].triangles += triangles;
            byFamily[family].draws += drawsByLod[index];
          }
        }
      }
      return {
        frames, proof: host.proof, byFamily, position: host.camera.position.toArray(),
        quaternion: host.camera.quaternion.toArray(), fov: host.camera.fov, exposure: host.world.output.exposure,
      };
    }, { warm: warmFrames, samples: sampleFrames, types });
    await canvas.screenshot({ path: destination });
    assert.deepEqual(errors, [], pose.id);
    const { frames, byFamily, ...witness } = record;
    const gpu = frames.map(({ gpuMs }) => gpuMs).filter((value) => Number.isFinite(value) && value > 0);
    if (strictWebGpu) assert.equal(gpu.length, sampleFrames, pose.id + ": GPU timestamp count");
    return {
      ...witness, screenshot: basename(destination), timestampSamples: gpu.length, gpuMs: summarize(gpu),
      drawCalls: summarize(frames.map(({ draws }) => draws)),
      meadowInstances: backend === "webgpu" ? Object.values(byFamily).reduce((sum, row) => sum + row.instances, 0) : null,
      byFamily,
    };
  } finally {
    await page.close();
  }
}
