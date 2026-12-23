// FORGE_SMOKE_PORT=... node tests/smoke/yuzey/roadBudget.mjs <run> <label> [scene ...]
// FORGE_ROAD_VARIANTS=legacy,regional FORGE_ROAD_PROFILE=high FORGE_ROAD_WEBGL=1
// FORGE_ROAD_TUNING=original|distance|spacing tests just the road settings on High.
// FORGE_ROAD_DIAG=1 adds a Chrome CPU profile; FORGE_ROAD_SUBMIT=1 splits submission (diagnostics only).
// FORGE_ROAD_SUBMIT=flight defers instrumentation until flight and tracks compute uploads without per-draw probes.
// FORGE_ROAD_TRACE=1 records browser frame scheduling and main-thread events (diagnostics only); `gpu` the GPU process's work instead.
// FORGE_ROAD_FRAMES=1 attributes each frame to the calls that spent it (diagnostics only).
// A variant named `after~direct` runs `after` with `?gpuCommands=direct` (render/gpu/frameCommands.ts; also `merge`, `slices`).
// FORGE_ROAD_SCALE=0.5 draws at that render scale: what is left of a frame when the GPU's own work shrinks (diagnostics only).
// FORGE_ROAD_GPU=1 records each frame's GPU timeline by pass, with the time between passes (diagnostics only).
// FORGE_ROAD_VSYNC=1 keeps the display's frame limit: the intervals a player sees, not the budget's measure.
// FORGE_ROAD_COMPILE=1 records shader reuse and warmup costs separately from the frame probes.
import assert from "node:assert/strict";
import { mkdir, open, readFile, writeFile } from "node:fs/promises";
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
const gpuTrace = process.env.FORGE_ROAD_TRACE === "gpu";
const trace = gpuTrace || process.env.FORGE_ROAD_TRACE === "1";
const compile = process.env.FORGE_ROAD_COMPILE === "1";
const frames = process.env.FORGE_ROAD_FRAMES === "1";
const splitSubmit = process.env.FORGE_ROAD_SUBMIT === "flight" ? "flight" : process.env.FORGE_ROAD_SUBMIT === "1";
const gpuPasses = process.env.FORGE_ROAD_GPU === "1";
const vsync = process.env.FORGE_ROAD_VSYNC === "1";
const scale = Number(process.env.FORGE_ROAD_SCALE ?? 1);
const report = { scale, vsync, commit: git(["rev-parse", "HEAD"]), profile, tuning, diagnose, splitSubmit, trace, compile, frames, viewport: SMOKE_VIEWPORT, cases: [] };
const save = () => writeFile(join(output, "report.json"), JSON.stringify(report, null, 2) + "\n");

await withCaptureBrowser(run, async (browser, baseURL) => {
  report.browser = browser.version();
  for (const name of only.length ? only : Object.keys(scenes)) {
    const { levels, start, route } = scenes[name];
    for (const variant of variants ?? Object.keys(levels)) {
      const [scene, mode] = variant.split("~");
      assert.ok(levels[scene], `${name} has no ${scene} scene`);
      const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
      const errors = watchPageErrors(page);
      const row = { name, variant, level: levels[scene], errors, segments: [] };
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
        await openSmokeLevel(page, row.level, start, `${webgl ? "&forceWebGL" : ""}${mode ? `&gpuCommands=${mode}` : ""}`, profile);
        row.proof = webgl ? JSON.parse(await canvas.getAttribute("data-forge-backend-proof")) : await requireWebGpu(canvas);
        if (webgl) assert.equal(row.proof.backend, "webgl2");
        else assert.ok(row.proof.timestampQuery);
        await setCaptureEnvironment(page);
        await installRouteProbe(page, tuning, trace || splitSubmit === true);
        if (splitSubmit === true) await installSubmitProbe(page, false);
        if (scale !== 1) await page.evaluate(scale => {
          const { host } = window.__roadBudget, setQuality = host.setQuality;
          host.setQuality = next => setQuality.call(host, { ...next, settings: { ...next.settings, renderScale: scale } });
          host.setQuality(host.quality);
        }, scale);
        row.size = await canvas.evaluate(node => [node.width, node.height, devicePixelRatio]);
        if (profile === "high" && scale === 1) assert.deepEqual(row.size, [1920, 1080, 1]);
        await page.waitForTimeout(webgl ? 3000 : 10000);
        await settle(page, false);
        row.boot = await page.evaluate(() => window.__roadBudget.snapshot());
        if (compile) await (await import("./roadCompile.mjs")).installCompileProbe(page);
        if (frames) await (await import("./roadFrames.mjs")).installFrameProbe(page);
        if (gpuPasses) await (await import("./roadGpuPasses.mjs")).installGpuPassProbe(page);
        if (webgl && variant === "regional") {
          assert.equal(row.boot.regionalSource, 1);
          assert.equal(row.boot.paintConfig, null);
          assert.ok(row.boot.colliders > 0);
        }
        const segments = webgl ? [{ ...route[0], durationMs: 2000 }] : route;
        if (trace) {
          await installTimerSites(page);
          await cdp.send("Tracing.start", {
            categories: gpuTrace ? "blink.user_timing,gpu,gpu.dawn,v8" : "devtools.timeline,disabled-by-default-devtools.timeline.frame,blink.user_timing",
            transferMode: "ReturnAsStream",
          });
        }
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
          if (splitSubmit === "flight" && segment.id === "flight") await installSubmitProbe(page, true);
          const before = await cdp.send("Performance.getMetrics");
          if (gpuPasses) await page.evaluate(() => window.__roadGpu.reset());
          const result = await measure(page, segment, trace);
          if (gpuPasses) result.gpuFrames = await page.evaluate(() => window.__roadGpu.take());
          if (compile) result.compile = await page.evaluate(() => window.__roadCompile.take());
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
        if (trace) {
          row.timerSites = await page.evaluate(() => window.__roadTimerSites);
          await saveTrace(cdp, join(output, `${name}-${variant}.trace.json`));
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
}, { cache: "vite-budget", vsync });

async function saveTrace(cdp, path) {
  const complete = new Promise(resolve => cdp.once("Tracing.tracingComplete", resolve));
  await cdp.send("Tracing.end");
  const { stream } = await complete;
  const file = await open(path, "wx");
  try {
    for (;;) {
      const { data, base64Encoded, eof } = await cdp.send("IO.read", { handle: stream });
      await file.write(base64Encoded ? Buffer.from(data, "base64") : data);
      if (eof) break;
    }
  } finally {
    await file.close();
    await cdp.send("IO.close", { handle: stream });
  }
}

async function installTimerSites(page) {
  await page.evaluate(() => {
    // DevTools' TimerFire event includes the browser's timer id, but not the
    // async continuation's origin. Match zero-delay timers to their callers.
    const sites = window.__roadTimerSites = {};
    const timeout = window.setTimeout;
    window.setTimeout = function (callback, delay, ...args) {
      const id = timeout.call(this, callback, delay, ...args);
      if (!delay) sites[id] = new Error().stack;
      return id;
    };
  });
}

function summarize({ samples, witnesses }) {
  const values = (rows, key) => stats(rows.map(sample => sample[key]).filter(Number.isFinite));
  return {
    ...Object.fromEntries(["frameMs", "callbackMs", "callbackGapMs", "callbackStartIntervalMs", "callbackStartDelayMs", "submitMs", "terrainMs", "paintMs", "gridMs"].map(key => [key, values(samples, key)])),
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

async function installRouteProbe(page, tuning, gpuDiagnostics) {
  await page.evaluate(async ({ tuning, gpuDiagnostics }) => {
    const dev = window.__forgeDev, host = dev.host();
    const { taggedTerrainViews, terrainStreamingProbes } = await import("/src/render/sync/debugTags.ts");
    const tag = taggedTerrainViews(host.world.scene)[0];
    if (!tag) throw new Error("No terrain view");
    const view = tag.view;
    // Time only the rAF callback that actually submits a frame, including simulation.
    const raf = window.requestAnimationFrame.bind(window);
    let submitted = false, completed = null, gpuQuery;
    if (gpuDiagnostics) {
      const perfFrame = host.perf.frame;
      host.perf.frame = function (...args) {
        const previous = host.perf.pendingGpu;
        perfFrame.apply(this, args);
        const pending = host.perf.pendingGpu;
        if (pending && pending !== previous) {
          const row = gpuQuery = {};
          const start = performance.now();
          // Observe the existing timestamp query, without requesting another
          // GPU readback or waiting on the main thread.
          void pending.then(ms => {
            row.drawMs = ms;
            row.notificationMs = performance.now() - start;
          });
        }
      };
    }
    const frame = host.frame;
    host.frame = function (...args) {
      submitted = true;
      return frame.apply(this, args);
    };
    window.requestAnimationFrame = callback => raf(time => {
      submitted = false;
      gpuQuery = undefined;
      const start = performance.now();
      callback(time);
      if (submitted) {
        const end = performance.now();
        completed = { rafMs: time, callbackStartMs: start, callbackEndMs: end, callbackStartDelayMs: start - time,
          callbackMs: end - start, submitMs: host.renderSubmitMs, terrainMs, ...parts,
          parts: window.__roadBudget.submitParts?.(), gpuQuery };
      }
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
      const { painted = 0, uploaded = 0, pending = 0, prefetched = 0, reused = 0 } = view.regionalPaintStats ?? {};
      const paint = view.regionalPaint?.input;
      const paintConfig = paint ? { quads: paint.quads, spans: [...paint.spans], bytes: paint.deltas.image.data.byteLength } : null;
      const resourceBytes = performance.getEntriesByType("resource").reduce((sum, resource) => sum + resource.transferSize, 0);
      const gpu = window.__forgeGpuMemory;
      return { painted, uploaded, pending, prefetched, reused, paintConfig, regionalSource: tag.def.regionalRoads ?? 0,
        colliderBytes, colliders, resourceBytes, ...window.__roadUploads(),
        gpuLiveBytes: gpu.liveBytes, gpuTextureBytes: gpu.textureBytes, gpuPeakBytes: gpu.peakBytes };
    };
    window.__roadBudget = { host, tag, snapshot, completed: () => completed };
  }, { tuning, gpuDiagnostics });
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

// Exclusive synchronous wall time inside the host's submission interval. A queue
// fence every 16 frames samples completion latency separately, without draining
// the queue or adding that asynchronous latency to a CPU phase.
async function installSubmitProbe(page, flightOnly) {
  await page.evaluate(light => {
    const probe = window.__roadBudget, host = probe.host, renderer = host.renderer;
    const queue = renderer.backend.device.queue;
    let times, inFrame = false, active = false, phase, mark, sequence = 0, fencePending = false;
    const switchTo = next => {
      const now = performance.now();
      if (phase) times[phase] += now - mark;
      phase = next;
      mark = now;
    };
    const wrap = (object, method, key) => {
      const original = object[method];
      object[method] = function (...args) {
        if (!active) return original.apply(this, args);
        const parent = phase;
        switchTo(key);
        try { return original.apply(this, args); } finally { switchTo(parent); }
      };
    };
    wrap(host.triangles, "update", "drawPrep");
    const triangles = host.triangles.update, perf = host.perf.frame;
    host.triangles.update = function (...args) {
      active = inFrame;
      return triangles.apply(this, args);
    };
    host.perf.frame = function (...args) {
      active = false;
      return perf.apply(this, args);
    };
    wrap(host.gpuDriven, "cull", "visibility");
    wrap(renderer, "compute", "compute");
    wrap(renderer, "_renderScene", "renderer");
    wrap(renderer, "_renderObjects", "drawObjects");
    if (!light) {
      wrap(renderer.backend, "draw", "encodeDraw");
      wrap(renderer._pipelines, "updateForRender", "pipelines");
      wrap(renderer._bindings, "updateForRender", "bindings");
      wrap(renderer._bindings, "updateSharedForRender", "bindings");
    }
    wrap(GPUDevice.prototype, "createRenderPipeline", "createPipeline");
    const createBuilder = renderer.backend.createNodeBuilder;
    renderer.backend.createNodeBuilder = function (...args) {
      const builder = createBuilder.apply(this, args);
      wrap(builder, "build", "buildShader");
      return builder;
    };
    const draw = renderer._renderObjectDirect;
    if (!light) renderer._renderObjectDirect = function (object, material, ...args) {
      const start = performance.now();
      try { return draw.call(this, object, material, ...args); } finally {
        const elapsed = performance.now() - start;
        if (active && elapsed > 8) (times.slowDraws ??= []).push({ elapsed, object: object.name,
          type: object.type, parent: object.parent?.name, geometry: object.geometry?.name,
          material: material.name, materialType: material.type });
      }
    };
    wrap(queue, "submit", "queueSubmit");
    if (light) {
      // Keep compute inclusive here. Its writes are a subset, not a separate phase.
      const write = queue.writeBuffer;
      queue.writeBuffer = function (...args) {
        if (!active || phase !== "compute") return write.apply(this, args);
        const [, , data, offset = 0, size] = args;
        const stride = data.BYTES_PER_ELEMENT ?? 1;
        times.computeBytes += size === undefined ? data.byteLength - offset * stride : size * stride;
        times.computeWrites++;
        const start = performance.now();
        try { return write.apply(this, args); } finally { times.computeWriteMs += performance.now() - start; }
      };
    } else {
      const write = queue.writeBuffer;
      queue.writeBuffer = function (...args) {
        if (!active) return write.apply(this, args);
        const parent = phase;
        const [, , data, offset = 0, size] = args;
        const stride = data.BYTES_PER_ELEMENT ?? 1;
        const bytes = size === undefined ? data.byteLength - offset * stride : size * stride;
        times.writeBufferCalls++;
        times.writeBufferBytes += bytes;
        const start = performance.now();
        switchTo("writeBuffer");
        try { return write.apply(this, args); } finally {
          switchTo(parent);
          if (parent === "compute") {
            times.computeWriteMs += performance.now() - start;
            times.computeBytes += bytes;
            times.computeWrites++;
          }
        }
      };
    }
    wrap(GPUCommandEncoder.prototype, "finish", "finish");
    wrap(GPUCanvasContext.prototype, "getCurrentTexture", "acquire");
    const frame = host.frame;
    host.frame = function (...args) {
      const row = times = { drawPrep: 0, visibility: 0, compute: 0, renderer: 0, drawObjects: 0,
        queueSubmit: 0, writeBuffer: 0, finish: 0, acquire: 0, encodeDraw: 0, pipelines: 0,
        bindings: 0, createPipeline: 0, buildShader: 0 };
      row.computeWrites = row.computeBytes = row.computeWriteMs = 0;
      if (!light) row.writeBufferCalls = row.writeBufferBytes = 0;
      inFrame = true;
      try { return frame.apply(this, args); } finally {
        active = inFrame = false;
        if ((light ? host.renderSubmitMs > 60 : ++sequence % 16 === 0) && !fencePending) {
          fencePending = true;
          const since = performance.now();
          queue.onSubmittedWorkDone().then(() => {
            row.fenceMs = performance.now() - since;
            fencePending = false;
          });
        }
      }
    };
    probe.submitParts = () => times;
  }, flightOnly);
}

function measure(page, segment, trace) {
  return page.evaluate(async ({ durationMs, keyframes, id, trace }) => {
    const dev = window.__forgeDev, probe = window.__roadBudget;
    const canvas = probe.host.canvas;
    const samples = [], witnesses = [];
    const next = () => new Promise(requestAnimationFrame);
    const before = probe.snapshot();
    let now = await next(), previous = now, ms = 0, key = 0, witness = null, visible = true;
    let prior = probe.completed();
    if (prior?.rafMs !== now) throw new Error("Engine callback did not precede the route sample");
    const started = now;
    if (trace) performance.mark(`road:${id}:start`);
    dev.moveCamera(...keyframes[0].position, keyframes[0].target);
    do {
      now = await next();
      ms = now - started;
      visible &&= !document.hidden;
      const current = probe.completed();
      if (current?.rafMs !== now || prior.rafMs !== previous) throw new Error("Engine/route rAF mismatch");
      // An interval ending at 'now' contains the callback at 'previous',
      // not the callback that just ran at 'now'. Retain actual wall times.
      samples.push({ frameMs: now - previous, ...prior, rafEndMs: now,
        nextCallbackStartDelayMs: current.callbackStartDelayMs,
        callbackGapMs: current.callbackStartMs - prior.callbackEndMs,
        callbackStartIntervalMs: current.callbackStartMs - prior.callbackStartMs });
      prior = current;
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
    if (trace) performance.mark(`road:${id}:end`);
    return { before, after: probe.snapshot(), visible, durationMs: ms, samples, witnesses };
  }, { ...segment, trace });
}
