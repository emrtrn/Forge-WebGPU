import { expect, test, vi } from "vitest";
import { PerspectiveCamera } from "three/webgpu";
import { createServices, type WorldActor } from "../../core/index.ts";
import { actorId } from "../../core/level/testKit.ts";
import { snowTrackReader } from "../../engine/environment/snowTraffic.ts";
import { bakeLaneStrips } from "../../engine/environment/snowTrackMap.ts";
import { wornGroundSnow } from "../../engine/terrain/roadSurface.ts";
import { WORLD_ENVIRONMENT_DEFAULTS } from "../../engine/environment/worldEnvironment.ts";
import { WorldEnvironmentController } from "../../engine/environment/worldEnvironmentController.ts";
import { WorldEnvironmentKey } from "../../engine/environment/worldEnvironmentRuntime.ts";
import { StaticCollisionSourceKey } from "../../engine/physics/physicsService.ts";
import { createTerrainResidency } from "../../engine/terrain/terrainResidency.ts";
import { createRoadTops } from "../../engine/terrain/roadTops.ts";
import { doorPath } from "../../engine/terrain/doorPaths.ts";
import { createFootpaths } from "../../engine/terrain/footpaths.ts";
import { emptySnowUse, pathProfile, SnowUseProfiles } from "../../engine/terrain/snowUse.ts";
import { createBrushRegion } from "../../engine/terrain/surfaceRegions.ts";
import { buildTerrainGlobalAttributes, worldTerrainRenderSource } from "../../engine/terrain/terrainRenderSource.ts";
import { terrainVisualSample } from "../../engine/terrain/terrainVisualHeight.ts";
import { createFlatWorldTerrain } from "../../engine/terrain/worldTerrainCreate.ts";
import { TerrainView } from "./terrainView.ts";
import { snowDoors } from "./snowDoors.ts";
import { terrainRegionGeometry } from "./terrainRegionGeometry.ts";
import { TerrainRegionPaint } from "./terrainRegionPaint.ts";

function fixture() {
  const { def, tiles } = createFlatWorldTerrain({ name: "Plain", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 100 });
  def.splines = [{ id: "road", points: [], segments: [] }];
  const global = buildTerrainGlobalAttributes(worldTerrainRenderSource(def, tiles));
  const view = new TerrainView({ def, tiles, global, layers: [{
    color: "#808080", texture: null, scale: [0.1, 0.1], roughness: 1, flipY: false, normalTexture: null, roughnessTexture: null, detail: null,
  }] });
  const camera = new PerspectiveCamera();
  camera.position.set(30, 112, 18);
  view.mesh.position.set(30, 4, 18);
  const draw = () => {
    view.update(camera, [], false);
    return view.visualSurface();
  };
  return { view, camera, draw, tiles };
}

const brush = { id: "stroke", version: 1, priority: 1, source: "road", x: 30, z: 18, radius: 4, falloff: 1, strength: 1 };
const target = createBrushRegion({ ...brush, operation: "flatten", geometrySpacing: .25, height: 110 });

test("the same texels carry a road, its shoulder and nearby painted paths across turns, prefill and spline edits", () => {
  const { def, tiles } = createFlatWorldTerrain({ name: "Traffic", tilesX: 2, tilesZ: 2, tileQuads: 64, spacing: 2, baseHeight: 0 });
  def.splines = [128, 133].map((x, i) => ({
    id: "path" + i, coordinateSpace: "world",
    points: [4, 240].map(z => ({ id: String(z), position: [x, 0, z], width: 1.5, falloff: 1 })),
    segments: [{ id: "p", startPointId: "4", endPointId: "240", paint: { enabled: true, layerId: "dirt", strength: 1 } }],
  }));
  const profiles = new SnowUseProfiles();
  const profile = profiles.add({ ...pathProfile(6), path: false, lanes: 2, laneWidth: 3 });
  const tops = createRoadTops([{
    profile, positions: new Float32Array([-3, .08, 0, -3, .08, 180, 3, .08, 0, 3, .08, 180]),
    uv: new Float32Array([-3, 0, -3, 180, 3, 0, 3, 180]), use: new Float32Array([1, .5, 1, .5, 1, .5, 1, .5]),
    indices: new Uint32Array([0, 1, 2, 2, 1, 3]),
  }], [128, 0, 16], profiles.entries);
  const paths = createFootpaths(def, profiles.entries);
  const bed = createBrushRegion({ ...brush, x: 30, z: 30, radius: 2, operation: "flatten", geometrySpacing: .25, height: 0 });
  const region = terrainRegionGeometry(def, worldTerrainRenderSource(def, tiles), [bed], {})!;
  region.setRoadTops(tops);
  const grid = region.grid!, use = emptySnowUse(), road = { lift: 0, mask: 0, bank: 0 };
  grid.prefill(128, 64, 1000);
  for (const z of [64, 65, 68, 92, 144, 112]) {
    grid.update(128, 0, z);
    const at = grid.capture();
    for (const x of [125.25, 128, 129.5]) {
      const hit = { ...emptySnowUse(), strip: false };
      tops.topAt(x, z, hit);
      at(x, z, 0, road, use);
      expect(use).toMatchObject({ profile: hit.profile, framed: hit.framed });
      expect(use.traffic).toBeCloseTo(hit.traffic, 6);
      expect(use.across).toBeCloseTo(hit.across, 6);
      expect(use.along).toBeCloseTo(hit.along, 6);
    }
    at(131.75, z, 0, road, use);
    expect(use).toEqual({ ...emptySnowUse(), across: 3.75, along: z - 16, profile, traffic: .5, framed: true });
    for (const x of [132.5, 133, 134.5]) {
      at(x, z, 0, road, use);
      const path = paths.useAt(x, z, 1)!;
      expect(use.profile).toBe(path.profile);
      expect(use.traffic).toBeCloseTo(path.traffic, 6);
      expect(use.along).toBeCloseTo(path.along, 6);
      expect(use.across).toBeCloseTo(path.across, 6);
      expect(road).toEqual({ lift: 0, mask: 0, bank: 0 });
    }
  }
  grid.update(128, 0, 224);
  grid.capture()(133, 224, 0, road, use);
  expect(region.profiles[use.profile]?.path).toBe(true);
  def.splines[1]!.hidden = true;
  const ground = region.roadSnow!;
  expect(ground.paths!.useAt(133, 224, 1)?.traffic).toBeGreaterThan(0);
  region.refreshSplines();
  expect(ground.paths!.useAt(133, 224, 1)).toBeNull();
  grid.update(128, 0, 224);
  grid.capture()(133, 224, 0, road, use);
  expect(use).toEqual(emptySnowUse());
  grid.dispose();
});

test("a wheel and the captured grid share the shoulder, entrance and path-end gaps", () => {
  const { def, tiles } = createFlatWorldTerrain({ name: "Street", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  def.splines = [{ id: "trail", coordinateSpace: "world", entrances: [{ position: [35.25, 0, 32], width: 3 }],
    points: [26.5, 18].map(x => ({ id: String(x), position: [x, 0, 32], width: 1, falloff: .25 })),
    segments: [{ id: "s", startPointId: "26.5", endPointId: "18", paint: { enabled: true, layerId: "soil", strength: 1 } }] }];
  const profiles = new SnowUseProfiles();
  const profile = profiles.add({ lanes: 2, laneWidth: 3, half: 3, centre: 0, path: false, walks: [null, [3.25, 5.25]] });
  const tops = createRoadTops([{
    profile, positions: new Float32Array([-3, 0, 0, -3, 0, 64, 5.25, 0, 0, 5.25, 0, 64]),
    uv: new Float32Array([-3, 0, -3, 64, 5.25, 0, 5.25, 64]), use: new Float32Array([1, .9, 1, .9, 1, .9, 1, .9]),
    indices: new Uint32Array([0, 1, 2, 2, 1, 3]),
  }], [32, 0, 0], profiles.entries);
  const bed = createBrushRegion({ ...brush, x: 32, z: 32, operation: "flatten", geometrySpacing: .25, height: 0 });
  const region = terrainRegionGeometry(def, worldTerrainRenderSource(def, tiles), [bed], {})!;
  region.setRoadTops(tops);
  const ground = region.roadSnow!, grid = region.grid!, use = emptySnowUse(), read = snowTrackReader();
  ground.tracks = { strips: bakeLaneStrips(), tiles: [] };
  const wear = { amount: 1, fresh: 0, thaw: 0 };
  const direct = { tops, paths: ground.paths!, openings: ground.openings!, tracks: ground.tracks, baseAt: ground.baseAt };
  expect(wornGroundSnow(direct, .3, 32, 64.5, wear)!.depth).toBe(.3);
  for (const side of [-1, 1]) {
    // Inside the frame the passage stays swept, including over the sidewalk's inner edge.
    for (let i = 87; i >= 53; i--) {
      const depth = wornGroundSnow(direct, .3, 32 + side * i * .05, 32, wear)!.depth;
      expect(depth).toBeLessThanOrEqual(.051);
    }
  }
  grid.prefill(32, 32, 1000);
  grid.update(32, 0, 32);
  let capture = grid.capture();
  const at = (x: number, z: number) => {
    capture(x, z, 0, undefined, use);
    const drawn = read(ground.tracks, .3, use, region.profiles[use.profile], x, z, wear);
    expect(wornGroundSnow(ground, .3, x, z, wear)!.depth).toBeCloseTo(drawn, 5);
    if (!def.splines![0]!.hidden) expect(wornGroundSnow(direct, .3, x, z, wear)!.depth).toBeCloseTo(drawn, 5);
    return drawn;
  };
  expect(at(28.5, 36)).toBeGreaterThan(.4);
  expect(at(28.5, 32)).toBeLessThan(.05);
  expect(at(35, 32)).toBeLessThan(.05);
  for (let x = 35.25; x <= 37.25; x += .25) expect(at(x, 32)).toBeLessThanOrEqual(.05);
  expect(use).toMatchObject({ traffic: .9, churn: 0, opening: 1 });
  // Open a cell inside the bank's foot too: pixels interpolate from there.
  at(34.25, 32);
  expect(use.opening).toBe(1);
  at(35.25, 33.5);
  expect(use.opening).toBeCloseTo(.583, 2);
  def.splines[0]!.hidden = true;
  region.refreshSplines();
  grid.update(32, 0, 32);
  capture = grid.capture();
  expect(at(35.25, 32)).toBeGreaterThan(.4);
  expect(at(28.5, 32)).toBeGreaterThan(.4);
  // Compare quarter-metre neighbours along the crest and interpolate between grid rows.
  for (const x of [28.5, 35.25]) {
    let last = at(x, 16);
    for (let i = 1; i <= 128; i++) {
      const z = 16 + i / 4, y = at(x, z);
      expect(Math.abs(y - last)).toBeLessThan(.25);
      const wheel = wornGroundSnow(ground, .3, x, z - .125, wear)!.depth;
      expect(Math.abs(wheel - (y + last) / 2)).toBeLessThanOrEqual(.02);
      last = y;
    }
  }
  grid.dispose();
});

test("resident doors follow their placement and share one opening with a nearby dropped kerb", () => {
  const { def, tiles } = createFlatWorldTerrain({ name: "Doors", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  def.splines = [{ id: "street", coordinateSpace: "world", entrances: [{ position: [37, 0, 33], width: 3 }],
    points: [], segments: [] }];
  const profiles = new SnowUseProfiles();
  const profile = profiles.add({ lanes: 2, laneWidth: 3, half: 3, centre: 0, path: false, walks: [null, [3.25, 5]] });
  const tops = createRoadTops([{
    profile, positions: new Float32Array([-3, 0, 0, -3, 0, 64, 5, 0, 0, 5, 0, 64]),
    uv: new Float32Array([-3, 0, -3, 64, 5, 0, 5, 64]), use: new Float32Array([1, .9, 1, .9, 1, .9, 1, .9]),
    indices: new Uint32Array([0, 1, 2, 2, 1, 3]),
  }], [32, 0, 0], profiles.entries);
  const bed = createBrushRegion({ ...brush, x: 32, z: 32, operation: "flatten", geometrySpacing: .25, height: 0 });
  const region = terrainRegionGeometry(def, worldTerrainRenderSource(def, tiles), [bed], {})!;
  region.setRoadTops(tops);
  const grid = region.grid!, ground = region.roadSnow!, paths = ground.paths!;
  const tracks = ground.tracks = { strips: bakeLaneStrips(), tiles: [] };
  const actor: WorldActor = { id: actorId("2"), name: "House", parent: null, origin: "level",
    transform: { p: [44, 0, 32], r: [0, -Math.SQRT1_2, 0, Math.SQRT1_2], s: [2, 1, 3] },
    components: { model: { type: "forge.staticMesh@2", mesh: "house" } } };
  const lookup = vi.fn(() => ({ entrances: [{ position: [0, 0, 1], yaw: 0 }, { position: [3, 0, 1], yaw: 0 }] }));
  const feed = snowDoors({ actor: () => actor, componentsOf: () => [], services: createServices() }, lookup);
  feed.read(true);
  const wear = { amount: 1, fresh: 1, thaw: 0 };
  const depth = (x: number, z: number) => wornGroundSnow(ground, .3, x, z, wear)!.depth;
  const sample = () => {
    grid.update(32, 0, 32);
    const capture = grid.capture(), use = emptySnowUse(), read = snowTrackReader();
    const points = [[39, 32], [39, 38], [35.25, 32], [35.25, 38], [35.25, 34]] as const;
    return points.map(([x, z]) => {
      capture(x, z, 0, undefined, use);
      const y = depth(x, z);
      expect(read(tracks, .3, use, paths.profiles[use.profile], x, z, wear)).toBeCloseTo(y, 5);
      return y;
    });
  };
  const before = sample();
  grid["useTexture"]!.clearLayerUpdates();
  feed.change(actor, true);
  feed.change(actor);
  const doors = feed.read(true), [door] = doors;
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(doors.size).toBe(2);
  expect(doorPath(tops, door!)).toMatchObject({ x: 41, z: 32, endX: 37, endZ: 32 });
  expect(doorPath(tops, { ...door!, x: 49.01 })).toBeNull();
  expect(region.syncDoors(doors)).toBe(true);
  const after = sample();
  expect(grid["useTexture"]!.layerUpdates.size).toBeLessThan(12);
  expect(after[0]).toBeLessThan(.16);
  expect(after[1]).toBeLessThan(.16);
  expect(after[3]).toBeLessThan(.11);
  expect(after[4]).toBeGreaterThan(.4);
  expect(paths.openings).toHaveLength(2);
  const hit = paths.useAt(39, 32, 0)!;
  expect(hit.along).not.toBe(paths.useAt(39, 38, 0)!.along);
  expect(snowTrackReader()(tracks, .3, hit, pathProfile(1.1), 39, 32, wear)).toBeGreaterThan(.27);
  feed.change(actor);
  expect(region.syncDoors(feed.read(true))).toBe(false);
  feed.change({ ...actor, transform: { ...actor.transform, p: [44, 0, 24] } });
  expect(region.syncDoors(feed.read(true))).toBe(true);
  expect(sample()).toEqual(before);
  expect(depth(39, 24)).toBeLessThan(.16);
  feed.change(actor, true);
  expect(region.syncDoors(feed.read(true))).toBe(true);
  expect(sample()).toEqual(before);
  expect(depth(39, 24)).toBe(.3);
  expect(ground.tracks).toBe(tracks);
  grid.dispose();
});

test("a terrain wheel follows both drawn triangles on a footpath without any roads", () => {
  const document = createFlatWorldTerrain({ name: "Path", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  const { def, tiles } = document;
  def.splines = [{ id: "trail", coordinateSpace: "world",
    points: [-20, 20].map(z => ({ id: String(z), position: [0, 0, z], width: 1.2, falloff: 1 })),
    segments: [{ id: "s", startPointId: "-20", endPointId: "20", paint: { enabled: true, layerId: "soil", strength: 1 } }] }];
  const global = buildTerrainGlobalAttributes(worldTerrainRenderSource(def, tiles));
  const view = new TerrainView({ def, tiles, global, layers: [{
    color: "#808080", texture: null, scale: [.1, .1], roughness: 1, flipY: false, normalTexture: null, roughnessTexture: null, detail: null,
  }] });
  view.setSurfaceRegions([createBrushRegion({ ...brush, source: "bed", x: 0, z: 0, radius: 10,
    operation: "flatten", geometrySpacing: .25, height: 0 })]);
  const services = createServices(), controller = new WorldEnvironmentController();
  controller.load({});
  controller.setWeatherDrivesSurface(true);
  controller.setSurface({ snowCoverage: 1, snowDepth: .3 });
  services.provide(WorldEnvironmentKey, { controller, environment: WORLD_ENVIRONMENT_DEFAULTS });
  let collider = "";
  services.provide(StaticCollisionSourceKey, { add(id) { collider = id; }, remove() {}, ray: () => null });
  const residency = createTerrainResidency(services);
  let shown = true;
  residency.place({ actor: actorId("1"), component: "terrain", document, readGround: () => shown ? view.roadSnow : null });
  const depth = (x: number, z: number) => residency.samplerFor(collider)!.contactAt([x, 0, z])!.terrain!.snowDepth;
  view.setSurfaceCover({ state: controller.current()!.surface, settings: WORLD_ENVIRONMENT_DEFAULTS.surface });
  const camera = new PerspectiveCamera();
  camera.position.set(0, 3, 0);
  for (let i = 0; i < 2000 && !view.snowTracksReady; i++) view.update(camera, [], false);
  expect(view.snowTracksReady).toBe(true);
  expect(depth(0, 0)).toBeLessThan(depth(1.5, 0) - .1);
  const { surface, nodes } = view.visualSurface(true);
  const { paths, tracks } = view.roadSnow!, read = snowTrackReader();
  for (const [x, z] of [[.3, .075], [.45, .175]] as const) {
    shown = false;
    const loose = depth(x, z);
    shown = true;
    const corner = (x: number, z: number) => {
      const hit = paths!.useAt(x, z, 1)!;
      return read(tracks, loose, hit, paths!.profiles[hit.profile], x, z, { amount: 1, fresh: 0, thaw: 0 });
    };
    const expected = x < .375 ? .5 * corner(.25, 0) + .2 * corner(.5, 0) + .3 * corner(.25, .25)
      : .5 * corner(.5, .25) + .3 * corner(.5, 0) + .2 * corner(.25, .25);
    expect(depth(x, z)).toBeCloseTo(expected, 9);
  }
  let gap = 0;
  for (let i = -20; i <= 20; i++) for (let j = -10; j <= 10; j++) {
    const x = i * .05, z = j * .37;
    const drawn = terrainVisualSample(surface, nodes, x + 64, z + 64)!.height;
    gap = Math.max(gap, Math.abs(depth(x, z) - drawn));
  }
  expect(gap).toBeLessThan(.02);
  residency.dispose();
  view.dispose();
});

test("the snow lift of a road diagonal to the lattice runs out beside it without a step", () => {
  const { def, tiles } = createFlatWorldTerrain({ name: "Plain", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  const bed = createBrushRegion({ ...brush, x: 64, z: 64, radius: 20, operation: "flatten", geometrySpacing: .25, height: 0 });
  const { grid, setRoadTops } = terrainRegionGeometry(def, worldTerrainRenderSource(def, tiles), [bed], { bakedSources: new Set() })!;
  // Its edge is the diagonal through the terrain's centre, (64, 64).
  // Beside it the edge strip dips below the ground within 0.4 m.
  setRoadTops(createRoadTops([{
    positions: new Float32Array([-30, .12, -30, -30, .12, 30, 30, .12, 30, 30.28, -.08, 29.72, -29.72, -.08, -30.28]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3, 0, 3, 4]), blend: new Float32Array([0, 0, 0, 1, 1]),
  }], [64, 0, 64]));
  grid!.update(64, 0, 64);
  const at = grid!.capture(), road = { lift: 0, mask: 0, bank: 0 };
  const lift = (along: number, beside: number) => {
    at(64 + (along + beside) * Math.SQRT1_2, 64 + (along - beside) * Math.SQRT1_2, 0, road);
    return road.lift;
  };
  for (let along = -2; along <= 2; along += .05) {
    expect(lift(along, -.4)).toBeCloseTo(.12, 5);
    expect(lift(along, 1.4)).toBe(0);
    // One contour, whatever its phase on the lattice.
    expect(Math.abs(lift(along, .5) - .06)).toBeLessThan(.004);
    for (let d = -.4; d < 1.4; d += .05) expect(Math.abs(lift(along, d + .05) - lift(along, d))).toBeLessThan(.012);
  }
  grid!.dispose();
});

test("snow banks up to a kerb's top and the road beyond keeps its own lift", () => {
  const { def, tiles } = createFlatWorldTerrain({ name: "Plain", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  const bed = createBrushRegion({ ...brush, x: 64, z: 64, radius: 20, operation: "flatten", geometrySpacing: .25, height: 0 });
  const { grid, setRoadTops } = terrainRegionGeometry(def, worldTerrainRenderSource(def, tiles), [bed], { bakedSources: new Set() })!;
  const half = (sign: number, y: number) => ({
    positions: new Float32Array([0, y, -20, 0, y, 20, sign * 8, y, -20, sign * 8, y, 20]), indices: new Uint32Array(sign > 0 ? [0, 1, 2, 2, 1, 3] : [0, 2, 1, 2, 3, 1]),
  });
  setRoadTops(createRoadTops([half(-1, .02), half(1, .14)], [64.125, 0, 64]));
  grid!.update(64, 0, 64);
  const at = grid!.capture(), road = { lift: 0, mask: 0, bank: 0 };
  const top = (x: number) => { at(64.125 + x, 64, 0, road); return road.lift + road.bank; };
  expect(top(-1)).toBeCloseTo(.02, 5);
  expect(top(1)).toBeCloseTo(.14, 5);
  expect(top(-.125)).toBeGreaterThan(.11);
  for (let x = -1; x < 1; x += .05) expect(top(x + .05)).toBeGreaterThan(top(x) - 1e-6);
  expect(road.mask).toBe(1);
  grid!.dispose();
});

test("costly fine road pages spread over frames without losing queued paint or changing the atlas", () => {
  const { def, tiles } = createFlatWorldTerrain({ name: "Plain", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  const source = worldTerrainRenderSource(def, tiles);
  const paint = createBrushRegion({ ...brush, x: 0, z: 0, radius: 60, operation: "paint", paintSpacing: .125, layer: 1 });
  const create = () => new TerrainRegionPaint(def, source, undefined, [32], 64);
  const slow = create(), fast = create();
  let now = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now += 6);
  const draw = (view: TerrainRegionPaint) => view.update(0, 0, def.origin[0], def.origin[2]);
  try {
    for (const view of [slow, fast]) view.setRegions([paint]);
    draw(slow);
    expect(slow.stats.painted).toBe(1);
    expect(slow.stats.pending).toBeGreaterThan(0);
    clock.mockReturnValue(0);
    for (let i = 0; i < 16; i++) { draw(slow); draw(fast); }
    expect(slow.stats.pending).toBe(0);
    expect(slow.stats.painted).toBe(fast.stats.painted);
    const expected = fast.input.deltas.image.data!;
    expect(slow.input.deltas.image.data!.every((value, i) => value === expected[i])).toBe(true);
  } finally {
    clock.mockRestore();
    slow.dispose();
    fast.dispose();
  }
});

test("preparing road paint ahead preserves each frame's atlas and readiness through edits and reversals", () => {
  const { def, tiles } = createFlatWorldTerrain({ name: "Plain", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  const source = worldTerrainRenderSource(def, tiles);
  const create = () => new TerrainRegionPaint(def, source, undefined, [32], 16);
  const ahead = create(), demand = create();
  const setStroke = (strength: number) => {
    const region = createBrushRegion({ ...brush, x: 0, z: 0, radius: 60, strength, operation: "paint", paintSpacing: .125, layer: 1 });
    for (const view of [ahead, demand]) view.setRegions([region]);
  };
  setStroke(1);
  for (let frame = 0; frame < 120; frame++) {
    const x = frame < 16 ? 0 : frame < 60 ? (frame - 16) * .4 : 20 - (frame - 60) * .4;
    if (frame === 45) setStroke(.35);
    const originX = def.origin[0] + Number(frame >= 80);
    // The reference has the same world windows and no movement prediction.
    demand.input.camera.set(x, 0);
    for (const view of [ahead, demand]) view.update(x, 0, originX, def.origin[2]);
    for (const channel of ["deltas", "readiness"] as const) {
      const a = ahead.input[channel].image.data!, b = demand.input[channel].image.data!;
      const expected = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
      expect(new Uint8Array(a.buffer, a.byteOffset, a.byteLength).every((v, i) => v === expected[i])).toBe(true);
    }
  }
  expect(ahead.stats.reused).toBeGreaterThan(0);
  expect(demand.stats.prefetched).toBe(0);
  ahead.dispose();
  demand.dispose();
});

test("regional paint changes the material without changing topology, and removing geometry detail releases the edge buffer", () => {
  const { view, draw } = fixture();
  const plain = draw(), { geometry, material } = view.mesh;
  const paint = createBrushRegion({ ...brush, id: "paint", source: "paint", operation: "paint", paintSpacing: .125, layer: 0 });
  view.setSurfaceRegions([target]);
  expect(view.mesh.material === material).toBe(true);
  view.setSurfaceRegions([target, paint]);
  expect(draw().nodes).toEqual(plain.nodes);
  expect(view.mesh.geometry).toBe(geometry);
  const paintMaterial = view.mesh.material;
  expect(paintMaterial === material).toBe(false);
  view.setSurfaceRegions([target, createBrushRegion({ ...brush, id: "paint", source: "paint", operation: "paint", paintSpacing: .125, layer: 0, x: 31 })]);
  expect(view.mesh.material === paintMaterial).toBe(true);

  view.setSurfaceRegions([target, paint], { bakedSources: new Set() });
  const detailed = draw();
  expect(detailed.nodes.some(n => n.edgeMorph?.some(v => v !== 0))).toBe(true);
  expect(Math.min(...detailed.nodes.map(n => n.size)) / detailed.surface.patchQuads).toBe(.25);
  const edges = view.mesh.geometry;
  expect(edges.getAttribute("terrainNodeD").count).toBeGreaterThanOrEqual(detailed.nodes.length);
  let released = false;
  edges.addEventListener("dispose", () => { released = true; });
  view.setSurfaceRegions([]);
  expect(released).toBe(true);
  expect(view.mesh.geometry.hasAttribute("terrainNodeD")).toBe(false);
  expect(draw().nodes).toEqual(plain.nodes);
  view.dispose();
});

test("absolute world heights survive base edits, tile reload and a moving datum even if the local camera stays still", () => {
  const { view, camera, draw, tiles } = fixture();
  view.setSurfaceRegions([target], { bakedSources: new Set() });
  const first = draw();
  expect(terrainVisualSample(first.surface, first.nodes, 64, 64)?.height).toBeCloseTo(6);
  expect(view.heightRange().max).toBe(6);
  const tile = tiles.get("0_0")!;
  tile.heights[32 * tile.size + 32] = 2;
  view.updateTile("0_0", { x0: 32, x1: 32, z0: 32, z1: 32 });
  expect(draw().surface.regionalOffset!(64, 64, 2)).toBeCloseTo(4);
  tiles.delete("0_0");
  view.refreshTile("0_0");
  expect(draw().surface.regionalOffset!(64, 64, 0)).toBe(0);
  tiles.set("0_0", tile);
  view.refreshTile("0_0");
  expect(draw().surface.regionalOffset!(64, 64, 2)).toBeCloseTo(4);
  camera.position.set(40, 113, 10);
  view.mesh.position.set(40, 5, 10);
  const moved = draw();
  expect(terrainVisualSample(moved.surface, moved.nodes, 54, 72)?.height).toBeCloseTo(5);
  expect(moved.surface.regionalOffset!(64, 64, 2)).toBe(0);
  expect(first.surface.regionalOffset!(64, 64, 0)).toBeCloseTo(6);
  view.dispose();
});

test("tile streaming retains a generated preview but editing drops its reconstruction and keeps independent strokes", () => {
  const { view, draw, tiles } = fixture();
  const paint = createBrushRegion({ ...brush, source: "paint", operation: "paint", paintSpacing: .125, layer: 0 });
  view.setSurfaceRegions([{ ...target, discardOnEdit: true }, paint], { bakedSources: new Set(), roadLayer: 0 });
  view.refreshTile("0_0");
  expect(draw().surface.regionalOffset!(64, 64, 0)).toBeCloseTo(6);
  const tile = tiles.get("0_0")!;
  tile.heights[32 * tile.size + 32] = 2;
  view.updateTile("0_0", { x0: 32, x1: 32, z0: 32, z1: 32 });
  expect(draw().surface.regionalOffset).toBeUndefined();
  expect(view["surfaceInput"].roadLayer).toBeUndefined();
  expect(view.regionalPaintStats).toBeDefined();
  view.dispose();
});

test("a spline edit clears the generated preview including material-only comparisons", () => {
  const { view, draw } = fixture();
  view.setSurfaceRegions([{ ...target, discardOnEdit: true }], { bakedSources: new Set(), roadLayer: 0 });
  view.discardGeneratedSurface();
  expect(draw().surface.regionalOffset).toBeUndefined();
  expect(view["surfaceInput"].roadLayer).toBeUndefined();
  view.setSurfaceRegions([], { roadLayer: 0 });
  view.discardGeneratedSurface();
  expect(view["surfaceInput"].roadLayer).toBeUndefined();
  view.dispose();
});

test("regional paint waits for missing base weights and retries only affected pages when the tile returns", () => {
  const { view, draw, tiles } = fixture();
  const tile = tiles.get("0_0")!;
  tiles.delete("0_0");
  view.refreshTile("0_0");
  const paint = createBrushRegion({ ...brush, source: "paint", operation: "paint", paintSpacing: .125, layer: 0 });
  view.setSurfaceRegions([paint]);
  for (let i = 0; i < 16; i++) draw();
  const missing = view.regionalPaintStats!;
  expect(missing.missing).toBeGreaterThan(0);
  expect(missing.painted).toBe(0);
  draw();
  expect(view.regionalPaintStats).toEqual(missing);
  tiles.set("0_0", tile);
  view.refreshTile("0_0");
  for (let i = 0; i < 16; i++) draw();
  const ready = view.regionalPaintStats!;
  expect(ready.missing).toBe(0);
  expect(ready.painted).toBe(missing.missing);
  expect(ready.drawn - missing.drawn).toBeLessThan(192);
  view.dispose();
});

test("a fixed world bed without profiles holds its grid from far away and needs no displacement texture", () => {
  const { view, camera, draw } = fixture();
  view.setSurfaceRegions([], { fixed: [{ minX: 32, minZ: 20, maxX: 35, maxZ: 23, levels: 2 }] });
  camera.position.set(1500, 200, 1000);
  const { nodes, surface } = draw();
  const bed = terrainVisualSample(surface, nodes, 67, 67)!.node;
  expect(bed.size / surface.patchQuads).toBe(.5);
  expect(bed.morph[0]).toBeGreaterThan(1e15);
  expect(surface.regionalOffset).toBeUndefined();
  expect(view.mesh.geometry.hasAttribute("terrainNodeD")).toBe(true);
  view.dispose();
});
