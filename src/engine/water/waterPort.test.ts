// Applicable geometry, atlas and interaction checks ported from Forge WebGL @ forge-webgl-final.
import assert from "node:assert/strict";
import { test as check } from "vitest";
import { applyTerrainUndoPatches, revertTerrainUndoPatches, createTerrainEditWorld, createTerrainRegionPatches } from "../terrain/terrainEdit.ts";
import { terrainHeightAt } from "../terrain/terrainHeightQuery.ts";
import { createFlatTerrainTile, tileKey, type WorldTerrainDef } from "../terrain/terrainTypes.ts";
import { finishWork } from "../work/cooperativeWork.ts";
import { createOceanCoverageStorage, packOceanCoverage } from "./oceanCoverageStorage.ts";
import { buildOceanCoverage, sampleOceanCoverage, type OceanWaterBody } from "./oceanCoverage.ts";
import { oceanShoreSteps } from "./oceanShore.ts";
import { LakeSurfaceQuery, LakeRippleState, lakeWheelContact, LAKE_MAX_RIPPLES, LAKE_RIPPLE_LIFETIME, type LakeWheelContact } from "./lakeInteraction.ts";
import type { VehicleWheelState } from "../physics/vehicle/vehicleTypes.ts";
import { WaterWheelFoamState } from "./waterWheelInteraction.ts";
import { buildLakeGeometry, prepareLakeSnapshot } from "./terrainLakeWater.ts";
import { lakeWaveParameters } from "./lakeWaves.ts";
import { LAKE_SURFACE_WAVE_DEFAULTS } from "./lakePlacement.ts";
import { createLakeFixture } from "./lakeTestFixture.ts";
const wheel = (patch: Partial<VehicleWheelState> = {}): VehicleWheelState => ({ position: [0, 0, 0], radius: .5,
  suspensionLength: .3, suspensionForce: 0, steering: 0, rotation: 0, inContact: false,
  groundEntityId: null, contactPoint: null, hardPoint: [-20, 12.4, -12],
  worldCenter: [-20, 12.1, -12], worldAxle: [1, 0, 0], tractionSlip: 0, ...patch });
const contact = (patch: Partial<LakeWheelContact> = {}): LakeWheelContact => ({ id: "wheel", x: -20, y: 12.1, z: -12,
  radius: .5, rotation: 0, tractionSlip: 0, ...patch });

check("Ocean keeps disconnected depressions dry and a live river mouth owns the overlapping water", () => {
  const body: OceanWaterBody = { bounds: { min: [0, 0], max: [16, 16] }, openEdges: ["west"], surfaceLevel: 0,
    offshoreDepth: 20, offshorePolicy: "connectedBoundary", inlets: ["river"] };
  const bed = (x: number, z: number): number => x < 5 ? -2 : x > 11 && x < 14 && z > 4 && z < 11 ? -0.5 : 2;
  const inlet = { start: [1, 8] as [number, number], end: [4, 8] as [number, number], width: 0.6 };
  const coverage = buildOceanCoverage(body, 1, bed, [inlet]);
  assert.equal(sampleOceanCoverage(coverage, 2.4, 8.5).status, "dry");
  assert.equal(sampleOceanCoverage(coverage, 2.4, 8.7).status, "wet");
  coverage.inlets = [{ ...inlet, width: 1 }];
  assert.equal(sampleOceanCoverage(coverage, 2.4, 8.7).status, "dry");
  coverage.inlets = [{ ...inlet, active: false }];
  assert.equal(sampleOceanCoverage(coverage, 2.4, 8.5).status, "wet");
  assert.equal(sampleOceanCoverage(coverage, 12.5, 8.5).status, "dry");
  assert.equal(sampleOceanCoverage(coverage, 16.5, 3).status, "dry");
  assert.equal(sampleOceanCoverage(coverage, -1, 3).status, "wet");
  const { travel, width } = finishWork(oceanShoreSteps(coverage));
  assert.ok(travel[width + 1]! < travel[width]!);
  assert.equal(travel[width + 6], 24);
  const missing = buildOceanCoverage(body, 1, (x, z) => x === 1 && z === 1 ? null : bed(x, z), [inlet]);
  assert.equal(sampleOceanCoverage(missing, 2, 8).status, "unknown");
});

check("Ocean covers the far corner of a 4 km island and keeps four-metre shore samples", () => {
  const body: OceanWaterBody = { bounds: { min: [-2048, -2048], max: [2048, 2048] }, openEdges: ["east"], surfaceLevel: 0,
    offshoreDepth: 40, offshorePolicy: "all" };
  const coverage = buildOceanCoverage(body, 2, x => 2040 - x);
  assert.equal(sampleOceanCoverage(coverage, 2047, 2047).status, "wet");
  assert.equal(sampleOceanCoverage(coverage, 2039, 2047).status, "dry");
  const field = finishWork(oceanShoreSteps(coverage));
  assert.equal(field.width, 1024);
  assert.equal(field.height, 1024);
  assert.equal(field.reach.at(-2), -2);
  assert.equal(field.reach.at(-3), 2);
  assert.throws(() => buildOceanCoverage(body, 1, () => 0), /bounded terrain grid/);
});

check("Ocean run-up reads the sub-cell distance to a diagonal coast", () => {
  const body: OceanWaterBody = { bounds: { min: [0, 0], max: [16, 16] }, openEdges: ["west"], surfaceLevel: 0,
    offshoreDepth: 20, offshorePolicy: "connectedBoundary" };
  const coverage = buildOceanCoverage(body, 1, (x, z) => x + z * 0.5 - 8.25);
  const { reach, width } = finishWork(oceanShoreSteps(coverage));
  const row = 3 * width; // Texel centres at z = 7 m.
  assert.ok(Math.abs(reach[row + 3]! - 2.25 / Math.sqrt(1.25)) < 1e-5);
  assert.ok(Math.abs(reach[row + 1]! + 1.75 / Math.sqrt(1.25)) < 1e-5);
});

check("lake quality: ripple caps retain recent waves and continuous wheel-contact history", async () => {
  const state = new LakeRippleState();
  const contacts = (frame: number) => Array.from({ length: 24 }, (_, i) => ({ id: String(i), x: i + frame * .05, y: 12, z: 0, radius: .5, rotation: frame, tractionSlip: .8 }));
  state.advance(1 / 60, contacts(0)); state.advance(1 / 60, contacts(1)); assert.equal(state.ripples.length, 24);
  const newest = state.ripples.at(-1);
  state.setLimit(8); assert.equal(state.ripples.length, 8); assert.equal(state.ripples.at(-1), newest);
  state.setLimit(12); state.advance(.13, []); // contacts expire normally, not through a quality reset
  state.advance(1 / 60, contacts(2)); state.advance(1 / 60, contacts(3)); assert.equal(state.ripples.length, 12);
  state.setLimit(24); state.advance(.13, contacts(4)); state.advance(1 / 60, contacts(5)); assert.equal(state.ripples.length, 24);
});

check("ocean atlas: all 65536 flag words roundtrip without changing height bits; tail cells stay separate", async () => {
  const storage = createOceanCoverageStorage(1024, 512), flags = new Uint8Array(524288);
  storage.heights[0] = -17.12345; const firstBits = new Uint32Array(storage.data.buffer)[0];
  for (let word = 0; word < 65536; word++) for (let j = 0; j < 8; j++) flags[word * 8 + j] = (word >> (j * 2)) & 3;
  finishWork(packOceanCoverage(storage, flags));
  for (let word = 0; word < 65536; word++) assert.equal(storage.data[storage.vertices + word], word);
  assert.equal(new Uint32Array(storage.data.buffer)[0], firstBits);
  assert.equal(storage.heights.buffer, storage.data.buffer);
  const tail = createOceanCoverageStorage(5, 3), odd = Uint8Array.from({ length: 15 }, (_, i) => i & 3);
  finishWork(packOceanCoverage(tail, odd));
  for (let i = 0; i < odd.length; i++) assert.equal((tail.data[tail.vertices + (i >> 3)]! >> ((i & 7) * 2)) & 3, odd[i]);
  assert.equal(tail.data[tail.vertices + 1]! >> 14, 0, "unused eighth cell cannot become connected");
  assert.ok(tail.data.subarray(tail.vertices + 2).every(v => v === 0));
});

check("lake interaction: exact clipped wet mesh excludes islands, separate basin, dry partial faces and supports large origins", async () => {
  for (const origin of [[-64, 10, -64], [1_000_000, 10, -2_000_000]] as [number, number, number][]) {
    const f = createLakeFixture(origin), dx = origin[0] + 64, dz = origin[2] + 64;
    const data = await buildLakeGeometry(await prepareLakeSnapshot(f, f.lake, async key => f.tiles.get(key)!));
    const q = new LakeSurfaceQuery(data);
    assert.equal(q.depthAt(-20 + dx, -12 + dz), 2);
    const waves = lakeWaveParameters(LAKE_SURFACE_WAVE_DEFAULTS, dx, dz);
    const open = q.offsetAt(-20 + dx, -12 + dz, 1, waves)!;
    assert.ok(Math.abs(open) > 1e-6);
    assert.ok(Math.abs(q.offsetAt(-20 + dx, -12 + dz, 1, waves, 0.25)! - open / 2) < 1e-8);
    assert.equal(Math.abs(q.offsetAt(-20 + dx, -12 + dz, 1, waves, 0.5)!), 0);
    assert.equal(q.depthAt(dx, dz), null);
    assert.equal(q.depthAt(30 + dx, dz), null);
    assert.equal(q.depthAt(-20 + dx, -40 + dz), null);
    assert.ok(q.depthAt(-31.9 + dx, -12 + dz)! > 0);
    assert.equal(q.depthAt(-32.1 + dx, -12 + dz), null);
    assert.ok(q.depthAt(dx, -12 + dz)! > 0, "tile seam remains wet");
    const partial = await buildLakeGeometry(await prepareLakeSnapshot(f, { ...f.lake, surfaceLevel: 12.13 }, async key => f.tiles.get(key)!));
    const partialQuery = new LakeSurfaceQuery(partial);
    assert.ok(partialQuery.depthAt(-32.2 + dx, -12 + dz)! > 0);
    assert.equal(partialQuery.depthAt(-32.4 + dx, -12 + dz), null, "dry part of the very same source cell is excluded");
  }
});

check("lake interaction: surface cuts hanging tyres without terrain contact; rejects air, submerged, rock, dry and malformed wheels", async () => {
  const f = createLakeFixture(), data = await buildLakeGeometry(await prepareLakeSnapshot(f, f.lake, async key => f.tiles.get(key)!));
  const q = new LakeSurfaceQuery(data);
  assert.ok(lakeWheelContact("a", wheel(), .35, 12, q));
  for (const w of [wheel({ worldCenter: [-20, 13, -12] }), wheel({ worldCenter: [-20, 11, -12] }),
    wheel({ inContact: true, contactPoint: [-20, 12.2, -12], groundEntityId: "rock", worldCenter: [-20, 12.7, -12] }),
    wheel({ worldCenter: [0, 12.1, 0] }), wheel({ worldCenter: [30, 12.1, 0] }),
    wheel({ worldCenter: [NaN, 12.1, -12] }), wheel({ radius: -1 })]) assert.equal(lakeWheelContact("a", w, .35, 12, q), null);
  assert.equal(lakeWheelContact("a", wheel({ worldAxle: [0, 1, 0], worldCenter: [-20, 12.2, -12] }), .2, 12, q), null,
    "rolled tyre uses its width as the vertical extent");
});

check("lake interaction: fixed-step movement, turning and slip emit; stationary/reset/teleport/reentry do not; waves decay and stay bounded", async () => {
  const run = (hz: number) => {
    const s = new LakeRippleState();
    for (let i = 0; i < hz; i++) s.advance(1 / hz, [contact({ x: -20 + i * 2 / hz })]);
    return s;
  };
  for (const hz of [30, 60, 144]) {
    const s = run(hz); assert.ok(s.ripples.length >= 7 && s.ripples.length <= 9);
    assert.ok(s.ripples.every(r => Math.abs(r.strength - 1 / 3) < 1e-8));
  }
  const s = new LakeRippleState(); s.advance(1 / 60, [contact()]);
  s.advance(1 / 60, [contact({ rotation: 900 })]); assert.equal(s.ripples.length, 0);
  s.advance(1 / 60, [contact({ tractionSlip: .8 })]); assert.ok(s.ripples[0]!.strength > .4);
  s.clear(); s.advance(1 / 60, [contact()]); s.advance(1 / 60, [contact({ z: -11.95 })]);
  assert.ok(s.ripples.length > 0, "turning path supplies motion independent of chassis forward speed");
  s.clear(); s.advance(1 / 60, [contact()]); s.advance(1 / 60, [contact({ x: 100 })]); assert.equal(s.ripples.length, 0);
  s.advance(1 / 60, []); s.advance(1 / 60, [contact()]); assert.equal(s.ripples.length, 0);
  for (let i = 0; i < 120; i++) s.advance(1 / 60, Array.from({ length: 200 }, (_, n) => contact({ id: String(n), x: -20 + i / 60 })));
  assert.equal(s.ripples.length, LAKE_MAX_RIPPLES);
  s.advance(LAKE_RIPPLE_LIFETIME, []); assert.equal(s.ripples.length, 0);
});

check("terrain lake: two seams, island and isolated depression; exact triangle depths and escape threshold", async () => {
  const doc = createLakeFixture(); const before = structuredClone([...doc.tiles]);
  const geometry = await buildLakeGeometry(await prepareLakeSnapshot(doc, doc.lake));
  assert.equal(geometry.status, "ready"); assert.equal(geometry.escapeLevel, 15); assert.ok(geometry.indices.length);
  const covers = (x: number, z: number) => {
    const p = geometry.positions;
    for (let k = 0; k < geometry.indices.length; k += 3) {
      const a = geometry.indices[k]! * 3, b = geometry.indices[k + 1]! * 3, c = geometry.indices[k + 2]! * 3;
      const cross = (u: number, v: number) => (p[v]! - p[u]!) * (z - p[u + 2]!) - (p[v + 2]! - p[u + 2]!) * (x - p[u]!);
      if (cross(a, b) <= 1e-7 && cross(b, c) <= 1e-7 && cross(c, a) <= 1e-7) return true;
    } return false;
  };
  assert.equal(covers(0, 0), false); assert.equal(covers(30, 0), false);
  assert.equal(covers(-20.2, -12.2), true); assert.ok(geometry.positions.some((v, i) => i % 3 === 0 && v > 0));
  for (let i = 0; i < geometry.depths.length; i++) {
    const x = geometry.positions[i * 3]! + geometry.position[0], z = geometry.positions[i * 3 + 2]! + geometry.position[2];
    const h = terrainHeightAt(doc.def, { tile: (tx, tz) => doc.tiles.get(tileKey(tx, tz)) }, x, z)!;
    assert.ok(Math.abs(geometry.depths[i]! - Math.max(0, doc.lake.surfaceLevel - h)) < 1e-4);
  }
  doc.lake.surfaceLevel = 14.25;
  const joined = await buildLakeGeometry(await prepareLakeSnapshot(doc, doc.lake));
  assert.equal(joined.status, "ready"); assert.ok(joined.indices.length > geometry.indices.length);
  doc.lake.surfaceLevel = 15;
  assert.equal((await buildLakeGeometry(await prepareLakeSnapshot(doc, doc.lake))).status, "open-boundary");
  doc.lake.surfaceLevel = 10;
  assert.equal((await buildLakeGeometry(await prepareLakeSnapshot(doc, doc.lake))).status, "dry-seed");
  assert.deepEqual([...doc.tiles], before);
});

check("terrain lake: bounded temporary reads, failure/retry, real holes and cancellation never change residency", async () => {
  const doc = createLakeFixture(), disk = new Map(doc.tiles); doc.tiles.clear(); let peak = 0, active = 0;
  const keys: string[] = [];
  const load = async (key: string) => { keys.push(key); peak = Math.max(peak, ++active); await Promise.resolve(); active--; return disk.get(key)!; };
  const snapshot = await prepareLakeSnapshot(doc, doc.lake, load);
  assert.equal(keys.length, 4); assert.ok(peak <= 4); assert.equal(doc.tiles.size, 0);
  assert.equal((await buildLakeGeometry(snapshot)).status, "ready");
  await assert.rejects(prepareLakeSnapshot(doc, doc.lake, async () => { throw new Error("HTTP 503"); }), /503/);
  assert.equal((await buildLakeGeometry(await prepareLakeSnapshot(doc, doc.lake, load))).status, "ready");
  doc.def.tiles = doc.def.tiles.filter((t) => t.key !== "1_0");
  assert.equal((await buildLakeGeometry(await prepareLakeSnapshot(doc, doc.lake, load))).status, "open-boundary");
  const cancel = new AbortController(); cancel.abort();
  await assert.rejects(prepareLakeSnapshot(doc, doc.lake, load, cancel.signal), /cancelled/);
  assert.equal(doc.tiles.size, 0);
});

check("terrain lake: local geometry at million-metre origin, immutable snapshot and grid budget", async () => {
  const doc = createLakeFixture(), snap = await prepareLakeSnapshot(doc, doc.lake);
  for (const tile of doc.tiles.values()) tile.heights.fill(100);
  assert.equal((await buildLakeGeometry(snap)).status, "ready");
  const large = createLakeFixture([1000000.25, 37.5, -1000000.75]);
  const result = await buildLakeGeometry(await prepareLakeSnapshot(large, large.lake));
  assert.equal(result.status, "ready"); assert.equal(result.escapeLevel, 42.5);
  assert.ok(result.positions.every((v) => Math.abs(v) <= 48));
  const def: WorldTerrainDef = { ...large.def, tilesX: 100, tilesZ: 100 };
  const lake = { ...large.lake, seed: [def.origin[0] + 10, def.origin[2] + 10] as [number, number],
    bounds: { min: [def.origin[0], def.origin[2]] as [number, number], max: [def.origin[0] + 1024, def.origin[2] + 1024] as [number, number] } };
  await assert.rejects(prepareLakeSnapshot({ def, tiles: new Map() }, lake), /over-budget/);
  const single = { ...doc.def, tilesX: 1, tilesZ: 1, origin: [0, 0, 0] as [number, number, number], tiles: [{ key: "0_0", minHeight: 0, maxHeight: 8 }] };
  const tile = createFlatTerrainTile(single, 0, 0); tile.heights.fill(8);
  for (let z = 5; z < 25; z++) for (let x = 5; x < 25; x++) tile.heights[z * tile.size + x] = 0;
  assert.equal((await buildLakeGeometry(await prepareLakeSnapshot({ def: single, tiles: new Map([["0_0", tile]]) },
    { ...doc.lake, seed: [10, 10], surfaceLevel: 2, bounds: { min: [0, 0], max: [32, 32] } }))).status, "ready");
});

check("terrain lake: sculpt/undo changes connected depth without mutating authored water", async () => {
  const doc = createLakeFixture(), source = structuredClone(doc.lake), world = createTerrainEditWorld(doc.def, doc.tiles.values());
  const build = () => prepareLakeSnapshot(world, doc.lake).then((s) => buildLakeGeometry(s));
  const before = await build();
  const patches = createTerrainRegionPatches(world, { minX: -3, minZ: -15, maxX: 3, maxZ: -9 }, { affects: () => true, sample: (_x, _z, height) => ({ height: height - 2 }) });
  applyTerrainUndoPatches(world, patches); const after = await build();
  assert.ok(Math.max(...after.depths) > Math.max(...before.depths));
  revertTerrainUndoPatches(world, patches); const undo = await build();
  assert.deepEqual(undo.positions, before.positions); assert.deepEqual(undo.depths, before.depths);
  applyTerrainUndoPatches(world, patches); assert.deepEqual((await build()).depths, after.depths);
  assert.deepEqual(doc.lake, source);
});

check("terrain lake: clipped shore lies exactly on terrain and dry holes do not invalidate a basin", async () => {
  const doc = createLakeFixture(), geometry = await buildLakeGeometry(await prepareLakeSnapshot(doc, doc.lake));
  assert.ok(geometry.shore.length > 0);
  for (let i = 0; i < geometry.shore.length; i += 2) {
    const x = geometry.shore[i]! + geometry.position[0], z = geometry.shore[i + 1]! + geometry.position[2];
    assert.ok(Math.abs(terrainHeightAt(doc.def, { tile: (tx, tz) => doc.tiles.get(tileKey(tx, tz)) }, x, z)! - doc.lake.surfaceLevel) < 1e-5);
  }
  // Extend the domain over a real hole beyond a closed high rim.
  doc.def.tilesX = 3;
  doc.lake.bounds = { ...doc.lake.bounds, max: [96, doc.lake.bounds.max[1]] };
  assert.equal((await buildLakeGeometry(await prepareLakeSnapshot(doc, doc.lake))).status, "ready");
  const mismatch = createLakeFixture(); mismatch.tiles.get("1_0")!.heights[16 * 65] = 0.1;
  await assert.rejects(prepareLakeSnapshot(mismatch, mismatch.lake), /seam mismatch/);
});

check("terrain lake: saddle diagonal and level-equal plateau never connect point-touching pools", async () => {
  const base = createLakeFixture(), def: WorldTerrainDef = { ...base.def, tilesX: 1, tilesZ: 1, tileQuads: 32, origin: [0, 7, 0], tiles: [{ key: "0_0", minHeight: 0, maxHeight: 6 }] };
  const tile = createFlatTerrainTile(def, 0, 0); tile.heights.fill(6);
  tile.heights[15 * 33 + 15] = 0; tile.heights[16 * 33 + 16] = 0;
  const doc = { def, tiles: new Map([["0_0", tile]]) };
  const lake = { ...base.lake, seed: [15.25, 15.25] as [number, number], surfaceLevel: 12, bounds: { min: [0, 0] as [number, number], max: [32, 32] as [number, number] } };
  const result = await buildLakeGeometry(await prepareLakeSnapshot(doc, lake));
  assert.equal(result.status, "ready"); assert.equal(result.escapeLevel, 13);
  assert.equal(terrainHeightAt(def, { tile: () => tile }, 15.5, 15.5), 13);
  for (let i = 0; i < result.depths.length; i++) assert.equal(result.positions[i * 3]! + 16 > 15.6 && result.positions[i * 3 + 2]! + 16 > 15.6, false);
  for (let i = 0; i < result.indices.length; i += 3) {
    const ids = [result.indices[i]!, result.indices[i + 1]!, result.indices[i + 2]!];
    const x = ids.reduce((s, v) => s + result.positions[v * 3]!, 0) / 3 + 16;
    const z = ids.reduce((s, v) => s + result.positions[v * 3 + 2]!, 0) / 3 + 16;
    const interpolated = ids.reduce((s, v) => s + result.depths[v]!, 0) / 3;
    assert.ok(Math.abs(interpolated - (12 - terrainHeightAt(def, { tile: () => tile }, x, z)!)) < 1e-5);
  }
  for (const level of [13 - 1e-5, 13, 13 + 1e-5]) assert.equal((await buildLakeGeometry(await prepareLakeSnapshot(doc, { ...lake, surfaceLevel: level }))).status, "open-boundary");
  // A one-cell-wide preview must not confuse its diagonal with a horizontal edge.
  const narrow = { ...lake, bounds: { min: [15, 0] as [number, number], max: [16, 32] as [number, number] } };
  const thin = await buildLakeGeometry(await prepareLakeSnapshot(doc, narrow));
  assert.equal(thin.status, "open-boundary");
  for (let i = 0; i < thin.depths.length; i++) {
    const x = thin.positions[i * 3]! + thin.position[0], z = thin.positions[i * 3 + 2]! + thin.position[2];
    assert.ok(Math.abs(thin.depths[i]! - Math.max(0, 12 - terrainHeightAt(def, { tile: () => tile }, x, z)!)) < 1e-4);
  }
});

check("terrain lake: independent 2x1 basin welds its seam without inventing shoreline", async () => {
  const base = createLakeFixture(), def: WorldTerrainDef = { ...base.def, tilesZ: 1, origin: [-64, 10, -32], tiles: [] };
  const tiles = new Map<string, ReturnType<typeof createFlatTerrainTile>>();
  for (let tx = 0; tx < 2; tx++) {
    const tile = createFlatTerrainTile(def, tx, 0);
    for (let z = 0; z <= 64; z++) for (let x = 0; x <= 64; x++) tile.heights[z * 65 + x] = Math.min(6, Math.max(0, Math.max(Math.abs(tx * 64 + x - 64) / 1.5, Math.abs(z - 32)) - 12) * 0.5);
    const key = tileKey(tx, 0); tiles.set(key, tile); def.tiles.push({ key, minHeight: 0, maxHeight: 6 });
  }
  const lake = { ...base.lake, seed: [-12, -8] as [number, number], bounds: { min: [-48, -24] as [number, number], max: [48, 24] as [number, number] } };
  const result = await buildLakeGeometry(await prepareLakeSnapshot({ def, tiles }, lake));
  assert.equal(result.status, "ready"); assert.ok(result.positions.some((v, i) => i % 3 === 0 && v < 0));
  assert.ok(result.positions.some((v, i) => i % 3 === 0 && v > 0));
  for (let i = 0; i < result.shore.length; i += 4) assert.equal(Math.abs(result.shore[i]!) < 1e-6 && Math.abs(result.shore[i + 2]!) < 1e-6, false);
});

check("water wheels: foam emits only on continuous movement/slip, advects, stays bounded and expires", async () => {
  const state = new WaterWheelFoamState(), contact = { id: "w", x: 0, y: 0, z: 0, rotation: 0, radius: .5, tractionSlip: 0, flowX: 2, flowZ: 0 };
  for (let i = 0; i < 30; i++) state.advance(1 / 60, [contact]); assert.equal(state.puffs.length, 0);
  state.advance(1 / 60, [{ ...contact, tractionSlip: .8 }]); assert.equal(state.puffs.length, 1);
  const puff = state.puffs[0]!; state.advance(.05, []); assert.ok(puff.x > .09); assert.ok(puff.age > 0);
  state.advance(3, []); assert.equal(state.puffs.length, 0);
  state.clear(); state.setLimit(4);
  for (let i = 0; i < 120; i++) state.advance(1 / 60, [{ ...contact, x: i / 60, tractionSlip: .8 }]);
  assert.equal(state.puffs.length, 4); state.setLimit(0); assert.equal(state.puffs.length, 0);
  state.clear(); state.setLimit(24); state.advance(1 / 60, [contact]);
  state.advance(1 / 60, [{ ...contact, x: 50, tractionSlip: 1 }]); assert.equal(state.puffs.length, 0, "teleports cannot splash along the jump");
});
