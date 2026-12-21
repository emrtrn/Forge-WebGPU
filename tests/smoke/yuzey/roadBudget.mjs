// FORGE_SMOKE_PORT=... node tests/smoke/yuzey/roadBudget.mjs <run> <label> [scene ...]
// FORGE_ROAD_VARIANTS=legacy,regional FORGE_ROAD_PROFILE=high FORGE_ROAD_WEBGL=1
// FORGE_ROAD_TUNING=original|distance|spacing tests just the road settings on High.
// FORGE_ROAD_DIAG=1 adds a Chrome CPU profile for each segment (diagnostic runs only).
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { gpuMemory, installGpuMemory } from "../gpuMemory.ts";
import { SMOKE_VIEWPORT } from "../renderPaths.ts";
import { git, openSmokeLevel } from "../smokePage.ts";
import { requireWebGpu, settle, setCaptureEnvironment, stats, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";

const [directory, label, ...only] = process.argv.slice(2);
assert.ok(directory && label);
const run = resolve(directory), output = join(run, label);
await mkdir(output, { recursive: true });
const scenes = JSON.parse(await readFile(join(run, "generation.json"), "utf8"));
const profile = process.env.FORGE_ROAD_PROFILE ?? "high";
const variants = process.env.FORGE_ROAD_VARIANTS?.split(",");
const webgl = process.env.FORGE_ROAD_WEBGL === "1";
const tuning = process.env.FORGE_ROAD_TUNING;
const diagnose = process.env.FORGE_ROAD_DIAG === "1";
const report = { commit: git(["rev-parse", "HEAD"]), profile, tuning, diagnose, viewport: SMOKE_VIEWPORT, cases: [] };
const save = () => writeFile(join(output, "report.json"), JSON.stringify(report, null, 2) + "\n");

await withCaptureBrowser(run, async (browser, baseURL) => {
  report.browser = browser.version();
  for (const name of only.length ? only : Object.keys(scenes)) {
    const { levels, start, route } = scenes[name];
    for (const variant of variants ?? Object.keys(levels)) {
      assert.ok(levels[variant], `${name} has no ${variant} scene`);
      const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
      const errors = watchPageErrors(page);
      const row = { name, variant, level: levels[variant], errors, segments: [] };
      report.cases.push(row);
      const warnings = [];
      page.on("console", message => {
        if (message.type() === "warning" && warnings.length < 50) warnings.push(message.text());
      });
      try {
        await installGpuMemory(page);
        await installUploads(page);
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Performance.enable");
        const canvas = page.locator("canvas[data-forge-ready='1']");
        await openSmokeLevel(page, row.level, start, webgl ? "&forceWebGL" : "", profile);
        row.proof = webgl ? JSON.parse(await canvas.getAttribute("data-forge-backend-proof")) : await requireWebGpu(canvas);
        if (webgl) assert.equal(row.proof.backend, "webgl2");
        else assert.ok(row.proof.timestampQuery);
        await setCaptureEnvironment(page);
        await installRouteProbe(page, tuning);
        row.size = await canvas.evaluate(node => [node.width, node.height, devicePixelRatio]);
        if (profile === "high") assert.deepEqual(row.size, [1920, 1080, 1]);
        await page.waitForTimeout(webgl ? 3000 : 10000);
        await settle(page, false);
        row.boot = await page.evaluate(() => window.__roadBudget.snapshot());
        if (webgl && variant === "regional") {
          assert.equal(row.boot.regionalSource, 1);
          assert.equal(row.boot.paintConfig, null);
          assert.ok(row.boot.colliders > 0);
        }
        const segments = webgl ? [{ ...route[0], durationMs: 2000 }] : route;
        for (const segment of segments) {
          if (segment.id === "drive") {
            const pose = segment.keyframes[0];
            await page.evaluate(pose => window.__forgeDev.moveCamera(...pose.position, pose.target), pose);
            await page.waitForTimeout(2500);
            await settle(page, false);
          }
          if (diagnose) {
            await cdp.send("Profiler.enable");
            await cdp.send("Profiler.start");
          }
          const before = await cdp.send("Performance.getMetrics");
          const result = await measure(page, segment);
          const after = await cdp.send("Performance.getMetrics");
          if (diagnose) {
            const { profile } = await cdp.send("Profiler.stop");
            await writeFile(join(output, `${name}-${variant}-${segment.id}.cpuprofile`), JSON.stringify(profile));
          }
          const summary = summarize(result);
          const delta = key => 1000 * (after.metrics.find(metric => metric.name === key).value - before.metrics.find(metric => metric.name === key).value);
          summary.taskMsPerFrame = delta("TaskDuration") / summary.frameMs.samples;
          summary.scriptMsPerFrame = delta("ScriptDuration") / summary.frameMs.samples;
          row.segments.push({ id: segment.id, ...summary, ...result });
          await save();
        }
        const combined = summarize({ samples: row.segments.flatMap(segment => segment.samples), witnesses: row.segments.flatMap(segment => segment.witnesses) });
        row.summary = combined;
        if (!webgl) assert.ok(combined.gpuMs?.mean > 0, "missing WebGPU timestamps");
        assert.ok(row.segments.every(segment => segment.visible));
        assert.ok(row.segments.flatMap(segment => segment.witnesses).every(w => w.quality === profile && w.adaptive === false));
        await canvas.screenshot({ path: join(output, `${name}-${variant}.png`), timeout: 45000 });
        if (!webgl) row.gpuMemory = await gpuMemory(page);
        if (!webgl) row.fixedPose = await fixedPose(page);
        row.resourceErrors = Number(await canvas.getAttribute("data-forge-resource-errors"));
        assert.equal(row.resourceErrors, 0);
        assert.deepEqual(errors, []);
        console.log(name, variant, { frame: combined.frameMs, gpu: combined.gpuMs?.mean, terrain: combined.terrainMs?.mean });
      } catch (error) {
        row.failure = String(error);
        row.warnings = warnings;
        row.bootState = await page.evaluate(() => {
          const dev = window.__forgeDev, host = dev?.host();
          return { ui: document.body.innerText.slice(0, 2000), canvas: host ? { ...host.canvas.dataset } : null,
            warmup: host?.warmupProgress(), streaming: dev?.streaming() };
        }).catch(() => null);
        console.error(name, variant, row.failure, errors.slice(0, 3));
        process.exitCode = 1;
      } finally {
        await save();
        await page.close();
      }
    }
  }
}, { cache: "vite-budget" });

function summarize({ samples, witnesses }) {
  const values = (rows, key) => stats(rows.map(sample => sample[key]).filter(Number.isFinite));
  return {
    ...Object.fromEntries(["frameMs", "callbackMs", "submitMs", "terrainMs", "paintMs", "gridMs"].map(key => [key, values(samples, key)])),
    ...Object.fromEntries(["gpuMs", "triangles", "drawCalls", "jsHeapBytes"].map(key => [key, values(witnesses, key)])),
  };
}

async function installUploads(page) {
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(10000);
    let textureBytes = 0, bufferBytes = 0;
    const textures = {};
    window.__roadUploads = () => ({ textureBytes, bufferBytes, textures: { ...textures } });
    const queue = globalThis.GPUQueue?.prototype;
    if (!queue) return;
    const { writeTexture, writeBuffer } = queue;
    queue.writeTexture = function (...args) {
      const [, data, layout, size] = args;
      const rows = layout.rowsPerImage ?? (size.height ?? size[1] ?? 1);
      const depth = size.depthOrArrayLayers ?? size[2] ?? 1;
      const bytes = Math.min(data.byteLength, layout.bytesPerRow ? layout.bytesPerRow * rows * depth : data.byteLength);
      textureBytes += bytes;
      const t = args[0].texture, key = `${t.format}:${t.width}x${t.height}x${t.depthOrArrayLayers}`;
      textures[key] = (textures[key] ?? 0) + bytes;
      return writeTexture.apply(this, args);
    };
    queue.writeBuffer = function (...args) {
      const [, , data, offset = 0, size] = args;
      const stride = data.BYTES_PER_ELEMENT ?? 1;
      bufferBytes += size === undefined ? data.byteLength - offset * stride : size * stride;
      return writeBuffer.apply(this, args);
    };
  });
}

async function installRouteProbe(page, tuning) {
  await page.evaluate(async tuning => {
    const dev = window.__forgeDev, host = dev.host();
    const { taggedTerrainViews, terrainStreamingProbes } = await import("/src/render/sync/debugTags.ts");
    const tag = taggedTerrainViews(host.world.scene)[0];
    if (!tag) throw new Error("No terrain view");
    const view = tag.view;
    // Time only the rAF callback that actually submits a frame, including simulation.
    const raf = window.requestAnimationFrame.bind(window);
    let submitted = false, callbackMs = 0;
    const frame = host.frame;
    host.frame = function (...args) {
      submitted = true;
      return frame.apply(this, args);
    };
    window.requestAnimationFrame = callback => raf(time => {
      submitted = false;
      const start = performance.now();
      callback(time);
      if (submitted) callbackMs = performance.now() - start;
    });
    if (tuning) {
      const candidates = {
        original: { geometryRange: 48, paintSpans: [64, 128, 256], paintQuads: 64 },
        distance: { geometryRange: 32, paintSpans: [32, 64, 128], paintQuads: 32 },
        spacing: { geometryRange: 32, paintSpans: [32, 64, 128], paintQuads: 16 },
      };
      const detail = candidates[tuning];
      if (!detail) throw new Error(`Unknown road tuning ${tuning}`);
      const apply = view.setRoadDetail.bind(view);
      view.setRoadDetail = () => apply(detail);
      view.setRoadDetail();
    }
    const streams = terrainStreamingProbes(host.world.scene).map(probe => probe.stream);
    const { update } = view;
    let terrainMs = 0;
    const parts = { paintMs: 0, gridMs: 0 };
    for (const [name, part] of [["paintMs", view.regionalPaint], ["gridMs", view.regional?.grid]]) {
      if (!part) continue;
      const original = part.update;
      part.update = function (...args) {
        const start = performance.now();
        original.apply(this, args);
        parts[name] = performance.now() - start;
      };
    }
    view.update = function (...args) {
      parts.paintMs = parts.gridMs = 0;
      const start = performance.now();
      update.apply(this, args);
      terrainMs = performance.now() - start;
    };
    const snapshot = () => {
      let colliderBytes = 0, colliders = 0;
      for (const stream of streams) for (const bodies of stream.colliders?.values() ?? []) {
        for (const { primitive } of bodies) {
          colliderBytes += primitive.heightfield?.heights.byteLength ?? 0;
          colliders += 1;
        }
      }
      const { painted = 0, uploaded = 0, pending = 0 } = view.regionalPaintStats ?? {};
      const paint = view.regionalPaint?.input;
      const paintConfig = paint ? { quads: paint.quads, spans: [...paint.spans], bytes: paint.deltas.image.data.byteLength } : null;
      const resourceBytes = performance.getEntriesByType("resource").reduce((sum, resource) => sum + resource.transferSize, 0);
      const gpu = window.__forgeGpuMemory;
      return { painted, uploaded, pending, paintConfig, regionalSource: tag.def.regionalRoads ?? 0,
        colliderBytes, colliders, resourceBytes, ...window.__roadUploads(),
        gpuLiveBytes: gpu.liveBytes, gpuTextureBytes: gpu.textureBytes, gpuPeakBytes: gpu.peakBytes };
    };
    window.__roadBudget = { host, tag, snapshot, timings: () => ({ terrainMs, callbackMs, ...parts }) };
  }, tuning);
}

async function fixedPose(page) {
  const frames = await page.evaluate(async () => {
    const dev = window.__forgeDev;
    dev.pause();
    try {
      const rows = [];
      for (let i = 0; i < 28; i++) {
        const row = await dev.step(1000 / 60, true);
        if (!row.ran) throw new Error("Could not step the road measurement frame");
        if (i >= 4) rows.push(row);
      }
      return rows;
    } finally { dev.resume(); }
  });
  return Object.fromEntries(["cpuMs", "gpuMs", "computeMs", "submitMs"].map(key => [key, stats(frames.map(frame => frame[key]).filter(Number.isFinite))]));
}

function measure(page, segment) {
  return page.evaluate(async ({ durationMs, keyframes }) => {
    const dev = window.__forgeDev, probe = window.__roadBudget;
    const canvas = probe.host.canvas;
    const samples = [], witnesses = [];
    const next = () => new Promise(requestAnimationFrame);
    const before = probe.snapshot();
    let now = await next(), previous = now, ms = 0, key = 0, witness = null, visible = true;
    const started = now;
    dev.moveCamera(...keyframes[0].position, keyframes[0].target);
    do {
      now = await next();
      ms = now - started;
      visible &&= !document.hidden;
      samples.push({ frameMs: now - previous, submitMs: probe.host.renderSubmitMs, ...probe.timings() });
      previous = now;
      const value = canvas.getAttribute("data-forge-perf");
      if (value && value !== witness) { witnesses.push(JSON.parse(value)); witness = value; }
      if (keyframes.length < 2) continue;
      while (key < keyframes.length - 2 && keyframes[key + 1].ms < ms) key++;
      const a = keyframes[key], b = keyframes[key + 1];
      const t = Math.min(1, (ms - a.ms) / (b.ms - a.ms));
      const interpolate = (from, to) => from.map((v, index) => v + (to[index] - v) * t);
      dev.moveCamera(...interpolate(a.position, b.position), interpolate(a.target, b.target));
    } while (ms < durationMs);
    return { before, after: probe.snapshot(), visible, durationMs: ms, samples, witnesses };
  }, segment);
}
