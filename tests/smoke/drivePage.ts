// What measure:drive runs in the page: counters under WebGPU's queue and device from the first script on, and
// the drive itself: the vehicle follows the road through a fake gamepad while every frame is recorded
// (tools/measure/driveFrames.ts). The functions are sent to the page as text: they see nothing outside themselves.
import type { Compile, DriveFrame, LongFrame, Parts } from "../../tools/measure/driveFrames.ts";

interface Counters { submits: number; submitMs: number; writes: number; writeMs: number; writeBytes: number; modules: number; syncPipelines: number; asyncPipelines: number; textures: number; buffers: number; compileMs: number }
interface Log {
  counters: Counters;
  compiles: Compile[];
  longFrames: LongFrame[];
  /** Runs first in every animation frame: its loop starts before the game's. */
  onFrame: ((now: number) => void) | null;
}
export interface DriveProgress { frames: number; d: number; err: number; speed: number; finished: string | null }
export interface DriveOptions { road: [number, number][]; vehicle: string; length: number; timeoutMs: number }

/** A headed page locks the user's real cursor: the lock is a fake one. */
export function fakePointerLock(): void {
  let locked: Element | null = null;
  const change = (element: Element | null): void => { locked = element; queueMicrotask(() => document.dispatchEvent(new Event("pointerlockchange"))); };
  Object.defineProperty(Document.prototype, "pointerLockElement", { configurable: true, get: () => locked });
  Element.prototype.requestPointerLock = function () { change(this); return Promise.resolve(); };
  Document.prototype.exitPointerLock = () => { if (locked) change(null); };
}

export function installDriveLog(): void {
  const counters: Counters = { submits: 0, submitMs: 0, writes: 0, writeMs: 0, writeBytes: 0, modules: 0, syncPipelines: 0, asyncPipelines: 0, textures: 0, buffers: 0, compileMs: 0 };
  const log: Log = { counters, compiles: [], longFrames: [], onFrame: null };
  (window as unknown as { __driveLog: Log }).__driveLog = log;
  const tick = (now: number): void => {
    requestAnimationFrame(tick);
    log.onFrame?.(now);
  };
  requestAnimationFrame(tick);
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const frame = entry as PerformanceEntry & { blockingDuration: number; scripts: readonly { startTime: number; duration: number; invoker: string; sourceFunctionName: string; sourceURL: string; sourceCharPosition: number }[] };
      log.longFrames.push({
        at: frame.startTime, ms: frame.duration, blocking: frame.blockingDuration,
        scripts: frame.scripts.map((script) => ({
          at: script.startTime, ms: script.duration, invoker: script.invoker,
          source: `${script.sourceFunctionName} ${script.sourceURL.split("/").pop()?.split("?")[0] ?? ""}:${script.sourceCharPosition}`,
        })),
      });
    }
  }).observe({ type: "long-animation-frame", buffered: true });

  type Method = (this: unknown, ...args: unknown[]) => unknown;
  const page = globalThis as unknown as { GPUDevice?: { prototype: Record<string, Method> }; GPUQueue?: { prototype: Record<string, Method> } };
  const wrap = (target: Record<string, Method> | undefined, name: string, after: (ms: number, args: unknown[], result: unknown, at: number) => void): void => {
    const original = target?.[name];
    if (!target || !original) return;
    target[name] = function (...args) {
      const at = performance.now();
      const result = original.apply(this, args);
      after(performance.now() - at, args, result, at);
      return result;
    };
  };
  const device = page.GPUDevice?.prototype, queue = page.GPUQueue?.prototype;
  wrap(queue, "submit", (ms) => { counters.submits += 1; counters.submitMs += ms; });
  wrap(queue, "writeBuffer", (ms, args) => {
    const data = args[2] as ArrayBufferView & { BYTES_PER_ELEMENT?: number };
    counters.writes += 1; counters.writeMs += ms;
    counters.writeBytes += typeof args[4] === "number" ? args[4] * (data.BYTES_PER_ELEMENT ?? 1) : data.byteLength;
  });
  wrap(queue, "writeTexture", (ms, args) => { counters.writes += 1; counters.writeMs += ms; counters.writeBytes += (args[1] as ArrayBufferView).byteLength; });
  wrap(queue, "copyExternalImageToTexture", (ms) => { counters.writes += 1; counters.writeMs += ms; });
  wrap(device, "createTexture", () => { counters.textures += 1; });
  wrap(device, "createBuffer", () => { counters.buffers += 1; });
  const label = (args: unknown[]) => String((args[0] as { label?: string } | undefined)?.label ?? "");
  wrap(device, "createShaderModule", (ms, args, _result, at) => {
    counters.modules += 1; counters.compileMs += ms;
    log.compiles.push({ at, ms, kind: "module", sync: true, label: label(args) });
  });
  for (const kind of ["Render", "Compute"]) {
    wrap(device, `create${kind}Pipeline`, (ms, args, _result, at) => {
      counters.syncPipelines += 1; counters.compileMs += ms;
      log.compiles.push({ at, ms, kind: kind.toLowerCase(), sync: true, label: label(args) });
    });
    wrap(device, `create${kind}PipelineAsync`, (_ms, args, result, at) => {
      counters.asyncPipelines += 1;
      const name = label(args);
      const done = (): void => { log.compiles.push({ at, ms: performance.now() - at, kind: kind.toLowerCase(), sync: false, label: name }); };
      void (result as Promise<unknown>).then(done, done);
    });
  }
}

export interface DriveTrial { readonly names: readonly string[]; set(variant: number): void }

/**
 * Compares variants within one drive (FORGE_DRIVE_TRIAL): the script sets `window.__trial`, and every `block` frames
 * the next one runs, forward then backward, so the road's own changes fall on all of them alike.
 */
export function startTrial(block: number): void {
  const win = window as unknown as { __trial: DriveTrial; __trialFrames: { at: number; variant: number; settled: boolean }[]; __driveLog: Log };
  const { __trial: trial, __driveLog: log } = win;
  const order = [...trial.names.keys(), ...[...trial.names.keys()].reverse()];
  const record = log.onFrame!;
  let frame = 0, current = -1;
  win.__trialFrames = [];
  log.onFrame = (now) => {
    record(now);
    const variant = order[Math.floor(frame / block) % order.length]!;
    if (variant !== current) trial.set(current = variant);
    win.__trialFrames.push({ at: now, variant, settled: frame % block >= 5 });
    frame += 1;
  };
}

/** What each kind of draw costs the main thread (FORGE_DRIVE_CPU): `window.__drawCosts()` answers ms and draws a frame. */
export function installDrawCosts(): void {
  interface Drawn { name: string; type: string; userData: Record<string, unknown>; parent: Drawn | null }
  type Draw = (object: Drawn, material: { name: string; type: string }, scene: unknown, camera: { isOrthographicCamera?: boolean; name?: string }, ...rest: unknown[]) => void;
  const win = window as unknown as { __forgeDev: { host(): { camera: unknown; renderer: { _renderObjectDirect: Draw } } }; __drawCosts?: () => unknown };
  const host = win.__forgeDev.host(), { renderer } = host;
  const costs = new Map<string, { ms: number; draws: number }>();
  const direct = renderer._renderObjectDirect;
  let frames = 0;
  const count = (): void => { frames += 1; requestAnimationFrame(count); };
  requestAnimationFrame(count);
  renderer._renderObjectDirect = function (object, material, scene, camera, ...rest) {
    const began = performance.now();
    direct.call(this, object, material, scene, camera, ...rest);
    const ms = performance.now() - began;
    let named: Drawn | null = object;
    while (named && !named.name) named = named.parent;
    const pass = camera === host.camera ? "main" : camera.isOrthographicCamera ? "ortho" : "mirror";
    const key = `${pass} | ${String(object.userData.forgeSceneSource ?? "-")} | ${named?.name.slice(0, 40) ?? "-"} | ${material.name || material.type}`;
    const cost = costs.get(key) ?? { ms: 0, draws: 0 };
    cost.ms += ms; cost.draws += 1;
    costs.set(key, cost);
  };
  win.__drawCosts = () => [...costs].map(([key, { ms, draws }]) => ({ key, ms: ms / frames, draws: draws / frames })).sort((a, b) => b.ms - a.ms);
}

/** Starts the recorded drive; poll `window.__drive.progress()` and take `window.__drive.result()` when it finished. */
export function startDrive(options: DriveOptions): void {
  const { road, vehicle, length, timeoutMs } = options;
  type Render = (scene: unknown, camera: Cam, ...rest: unknown[]) => unknown;
  interface Cam { isOrthographicCamera?: boolean; name?: string }
  interface Pool { timestamps: Map<string, number>; _resolveQueries(): Promise<unknown> }
  type Timed = Record<string, (...args: unknown[]) => unknown>;
  interface Host {
    camera: Cam;
    renderSubmitMs: number;
    frame(now: number, loading?: boolean): void;
    world: { scene: unknown; zones?: Timed; cover?: Timed; terrainSurface?: Timed };
    triangles: Timed;
    gpuDriven: Timed & { lastDraws: number; uncountedTriangles(): number };
    renderer: {
      _renderScene: Render;
      compute(...args: unknown[]): unknown;
      resolveTimestampsAsync(type: string): Promise<unknown>;
      info: { render: { drawCalls: number; triangles: number } };
      backend: { device: { queue: { onSubmittedWorkDone(): Promise<void> } }; timestampQueryPool: Record<string, Pool | null>; initTimestampQuery(type: string, uid: string, descriptor: unknown): unknown };
    };
  }
  interface Region { id: string; parent: string | null; frameMs: number | null }
  type Listener = (frame: { totalMs: number | null; regions: readonly Region[] }) => void;
  const win = window as unknown as {
    __driveLog: Log;
    __driveSync?: (name: string, ms: number) => void;
    __drive?: unknown;
    __forgeDev: { host(): Host | null; actor(id: string): { transform: { p: number[]; r: number[] } } | null; armFrameCapture: ((listener: Listener) => void) | null };
  };
  const dev = win.__forgeDev, log = win.__driveLog;
  const host = dev.host();
  const arm = dev.armFrameCapture;
  if (!host || !arm) throw new Error("measure:drive needs a running host opened with ?frameProfile");
  if (!dev.actor(vehicle)) throw new Error(`The vehicle ${vehicle} is not in the running world`);
  const { renderer } = host;
  const { backend } = renderer;

  const frames: DriveFrame[] = [];
  /** The frame being drawn: GPU passes carry its index until their times come back. */
  let index = -1;
  let sync: Parts = {}, stages: Parts = {}, passes: Parts = {}, now = 0;
  const add = (parts: Parts, name: string, ms: number): void => { parts[name] = (parts[name] ?? 0) + ms; };
  win.__driveSync = (name, ms) => add(sync, name, ms);
  const stage = (target: Timed | undefined, method: string, name: string): void => {
    const original = target?.[method];
    if (!target || !original) return;
    target[method] = (...args) => {
      const began = performance.now();
      try { return original.apply(target, args); } finally { add(stages, name, performance.now() - began); }
    };
  };
  stage(host.world.zones, "update", "zones");
  stage(host.triangles, "update", "lod");
  stage(host.gpuDriven, "cull", "cull");
  stage(host.world.cover, "render", "cover");
  stage(host.world.terrainSurface, "render", "surface");

  // Scene draws nest (a shadow inside the main pass): each pass gets its own time only.
  let pass = "other", nested = 0;
  const inPass = <T>(name: string, run: () => T): T => {
    const outer = pass, outerNested = nested, began = performance.now();
    pass = name; nested = 0;
    try { return run(); } finally {
      const ms = performance.now() - began;
      add(passes, name, ms - nested);
      pass = outer; nested = outerNested + ms;
    }
  };
  const renderScene = renderer._renderScene, compute = renderer.compute;
  renderer._renderScene = function (scene, camera, ...rest) {
    const world = scene === host.world.scene;
    const name = camera === host.camera ? (world ? "main" : "late")
      : camera.isOrthographicCamera ? (world ? (camera.name?.startsWith("precipitation") ? "cover" : "shadow") : "post")
        : world ? "mirror" : "sky";
    return inPass(name, () => renderScene.call(this, scene, camera, ...rest));
  };
  renderer.compute = function (...args) { return inPass("compute", () => compute.apply(this, args)); };

  // GPU time by pass: three keys a frame's queries by a name of ours, read back when they resolve.
  const gpuTimes: (Parts | undefined)[] = [];
  let serial = 0;
  const initQuery = backend.initTimestampQuery;
  backend.initTimestampQuery = function (type, _uid, descriptor) {
    return initQuery.call(this, type, `${type === "compute" ? "compute" : pass}:${serial += 1}:f${index + 1}`, descriptor);
  };
  const pools = ["render", "compute"];
  for (const type of pools) {
    const pool = backend.timestampQueryPool[type];
    if (!pool) throw new Error(`measure:drive: no ${type} timestamp queries on this device`);
    const resolve = pool._resolveQueries;
    pool._resolveQueries = async function () {
      const result = await resolve.call(this);
      for (const [key, ms] of this.timestamps) {
        const [name, id, frame] = key.split(":");
        if (!name || !id || !frame?.startsWith("f") || seen.has(key)) continue; // three's own keys: passes from before the drive
        seen.add(key);
        add(gpuTimes[Number(frame.slice(1))] ??= {}, name, ms); // slot 0: outside the drive
      }
      return result;
    };
  }
  /** A pool answers with its last batch again when nothing new came. */
  const seen = new Set<string>();

  // The road follower (28 December's gpuDrive.mjs): looks ahead with speed, slows down for the bend.
  const pad = { connected: true, mapping: "standard", id: "measure:drive", index: 0, timestamp: 0, buttons: [] as unknown[], axes: [0, 0, 0, 0] };
  Object.defineProperty(navigator, "getGamepads", { configurable: true, value: () => [pad] });
  const clamp = (value: number) => Math.min(1, Math.max(-1, value));
  const axis = (value: number) => Math.sign(value) * (0.12 + 0.88 * clamp(Math.abs(value)));
  const reach = [0];
  for (let i = 1; i < road.length; i += 1) reach.push(reach[i - 1]! + Math.hypot(road[i]![0] - road[i - 1]![0], road[i]![1] - road[i - 1]![1]));
  let at = 0, station = 0, start: number | null = null, speed = 0, still = 0, err = 0;
  let before = dev.actor(vehicle)!.transform.p, last: number | null = null;
  let finished: string | null = null;
  const steer = (): { d: number; x: number; z: number } => {
    const { p, r } = dev.actor(vehicle)!.transform;
    const [x, , z] = p as [number, number, number], [qx, qy, qz, qw] = r as [number, number, number, number];
    err = Infinity;
    for (let i = Math.max(0, at - 18); i < Math.min(road.length - 1, at + 60); i += 1) {
      const [u, v] = road[i]!, dx = road[i + 1]![0] - u, dz = road[i + 1]![1] - v;
      const t = Math.max(0, clamp(((x - u) * dx + (z - v) * dz) / (dx * dx + dz * dz || 1)));
      const off = Math.hypot(x - u - t * dx, z - v - t * dz);
      if (off < err) { err = off; station = reach[i]! + t * Math.hypot(dx, dz); at = i; }
    }
    start ??= station;
    speed = speed * 0.82 + 0.18 * Math.hypot(x - before[0]!, z - before[2]!) * 1000 / Math.max(1, now - (last ?? now - 16));
    before = p; last = now;
    let ahead = at;
    while (ahead + 1 < road.length && reach[ahead]! < station + Math.min(16, 9 + speed * 0.37)) ahead += 1;
    const dx = road[ahead]![0] - x, dz = road[ahead]![1] - z, fx = 2 * (qx * qz + qw * qy), fz = 1 - 2 * (qx * qx + qy * qy);
    const angle = Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz);
    const throttle = clamp((Math.max(7, 15 - Math.abs(angle) * 15) - speed) * 0.36 + 0.08);
    pad.axes = [axis(clamp(1.8 * angle)), -axis(throttle), 0, 0];
    const d = station - start;
    still = speed < 0.2 ? still + 1 : 0;
    finished = d >= length ? "arrived" : err > 9 ? "left the road" : still > 240 ? "stopped" : now - (frames[0]?.at ?? now) > timeoutMs ? "timed out" : null;
    if (finished) pad.axes = [0, 0, 0, 0];
    return { d, x, z };
  };

  let counted: Counters = { ...log.counters };
  let open: DriveFrame | null = null;
  // First in the animation frame: what ran since the last one belongs to the frame before.
  log.onFrame = (time) => {
    const c = log.counters, was = counted;
    counted = { ...c };
    if (open) {
      open.interval = time - open.at;
      open.queue = { submits: c.submits - was.submits, submitMs: c.submitMs - was.submitMs, writes: c.writes - was.writes, writeMs: c.writeMs - was.writeMs, writeBytes: c.writeBytes - was.writeBytes };
      open.made = {
        modules: c.modules - was.modules, syncPipelines: c.syncPipelines - was.syncPipelines, asyncPipelines: c.asyncPipelines - was.asyncPipelines,
        textures: c.textures - was.textures, buffers: c.buffers - was.buffers, compileMs: c.compileMs - was.compileMs,
      };
      open = null;
    }
    now = time;
    sync = {}; stages = {}; passes = {};
    index = finished ? -1 : frames.length;
  };
  const listener: Listener = (captured) => {
    const { d, x, z } = steer();
    const ms = (id: string) => captured.regions.find((region) => region.id === id)?.frameMs ?? 0;
    const systems: Parts = {};
    for (const region of captured.regions) if (region.parent === "engine" && region.frameMs) systems[region.id] = region.frameMs;
    // The host's own time less the stages wrapped above is the frame pipeline and the final submit.
    stages.pipeline = host.renderSubmitMs - Object.values(stages).reduce((sum, one) => sum + one, 0);
    const frame: DriveFrame = {
      at: now, interval: null, d, speed, x, z,
      cpu: { total: captured.totalMs ?? 0, engine: ms("engine"), render: ms("render") },
      systems, sync, stages, passes, gpu: null, gpuDone: null,
      queue: { submits: 0, submitMs: 0, writes: 0, writeMs: 0, writeBytes: 0 },
      made: { modules: 0, syncPipelines: 0, asyncPipelines: 0, textures: 0, buffers: 0, compileMs: 0 },
      draws: renderer.info.render.drawCalls + host.gpuDriven.lastDraws,
      triangles: renderer.info.render.triangles + host.gpuDriven.uncountedTriangles(),
    };
    frames.push(frame);
    open = frame;
    const ended = performance.now();
    void backend.device.queue.onSubmittedWorkDone().then(() => { frame.gpuDone = performance.now() - ended; });
    if (frames.length % 6 === 0) void renderer.resolveTimestampsAsync("compute");
    if (!finished) arm(listener);
  };
  arm(listener);

  win.__drive = {
    progress: (): DriveProgress => ({ frames: frames.length, d: frames.at(-1)?.d ?? 0, err, speed, finished }),
    async result() {
      for (let i = 0; i < 3; i += 1) for (const type of pools) await renderer.resolveTimestampsAsync(type);
      log.onFrame = null;
      const from = frames[0]?.at ?? 0;
      frames.forEach((frame, i) => { frame.gpu = gpuTimes[i + 1] ?? null; });
      return { frames, longFrames: log.longFrames.filter((entry) => entry.at + entry.ms > from), compiles: log.compiles.filter((entry) => entry.at >= from - 100) };
    },
  };
}
