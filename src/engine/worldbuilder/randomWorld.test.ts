/**
 * Random world (docs/world-builder/RANDOM_WORLD_PLAN.md, step 2): choices
 * become a valid world brief, the same seed gives the same brief, settlements
 * stay apart and on the map (on the floor of a valley), one closed road network
 * serves every settlement and stays off the map edge; road guides and settlements
 * preserve the natural relief; a small world builds into villages; and
 * `world:random` writes the brief beside a new level.
 */
// Ported from Forge WebGL tests/engine/randomWorld.test.ts @ forge-webgl-final (04b5fb23): checks unchanged, run by
// Vitest; 7 check(s) not yet portable left out. docs/PORT_LOG.md §2.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { worldGeologySelection } from "./geologyProfile.ts";
import { createBriefTerrain, LAKE_SHORE_BAYS, naturalLandscape } from "./briefTerrain.ts";
import { lakeBedDistance } from "../terrain/lakeBed.ts";
import { insidePolygon, sourceDistance } from "./field.ts";
import { SEA_SIDES, islandHeight, islandOcean, islandShorePoint, oceanBeachWeight, oceanBedDepth, oceanLandDistance } from "./island.ts";
import { groundCoverForTerrain, coverPaint, normalizeGroundCover } from "./groundCover.ts";
import { oceanMask } from "./masks.ts";
import { paintWeights } from "./build/temporarySteps.ts";
import { generateIslandRadii, radialIslandArea, radialIslandRing } from "./islandShape.ts";
import { RIVER_SIZES, SETTLEMENT_WATER_GAP } from "./randomWater.ts";
import { DEFAULT_REGION_PROFILE, LAKE_SHELVES, LANDFORMS, randomWorldBrief, type RandomWorldOptions, worldExtent } from "./randomWorld.ts";
import { planningCore } from "./macroRelief.ts";
import { roadEdgeBand } from "./roadNetwork.ts";
import { checkRoadNetwork, roadNetworkIssues } from "./roadNetworkCheck.ts";
import { briefToWorld, briefWorldBounds, normalizeWorldBrief, type WorldBrief } from "./worldBrief.ts";
import { test } from "vitest";


type Check = (label: string, run: () => void) => void;
type CheckAsync = (label: string, run: () => Promise<void>) => Promise<void>;

const OPTIONS: RandomWorldOptions = {
  id: "random_test",
  name: "Random Test",
  seed: 11,
  size: "1km",
  landform: "mountains",
  mountainHeight: "medium",
  settlements: [{ type: "village" }, { type: "hamlet" }, { type: "hamlet" }],
};

function brief(options: Partial<RandomWorldOptions> = {}): WorldBrief {
  const { brief: raw } = randomWorldBrief({ ...OPTIONS, ...options });
  const { brief: normalized, issues } = normalizeWorldBrief(structuredClone(raw));
  assert.deepEqual(issues, []);
  return normalized!;
}

/** Every water entry's points with the settlements' gap to it (negative inside the gap). */
function waterGaps(world: WorldBrief, river: number = SETTLEMENT_WATER_GAP.river): Array<{ id: string; gap: number }> {
  return world.water.flatMap((water) => world.settlements.map((settlement) => {
    const points = water.line ?? water.polygon!;
    const nearest = Math.min(...points.map(([east, north]) => Math.hypot(east - settlement.center[0], north - settlement.center[1])));
    const asked = SETTLEMENT_WATER_GAP.share * settlement.radius! + (water.line ? river : SETTLEMENT_WATER_GAP.lake);
    return { id: `${water.id}/${settlement.id}`, gap: nearest - asked };
  }));
}

export async function registerRandomWorldTests(check: Check, checkSlowAsync: CheckAsync): Promise<void> {
  check("legacy island A3: balanced area, saved seed forms, exact shore distances and safe frame band", () => {
    const radialBrief = (size: "1km" | "2km", seed: number) => {
      const world = brief({ size, seed, landform: "island", settlements: [] });
      const extent = worldExtent(size), radius = Math.round(extent * .37 * 10) / 10;
      world.terrain.island = { center: [0, 0], radius, shoreWidth: 60, landHeight: 12, radii: generateIslandRadii(radius, extent, seed) };
      return world;
    };
    const signatures = new Set<string>();
    for (const size of ["1km", "2km"] as const) for (const seed of [4, 11, 12, 29, 48213, 0xffffffff]) {
      const world = radialBrief(size, seed), shape = world.terrain.island!;
      const radius = shape.radius, half = worldExtent(size) / 2, ocean = islandOcean(world)!;
      assert.equal(shape.radii!.length, 128);
      assert.deepEqual(world, radialBrief(size, seed));
      assert.deepEqual(normalizeWorldBrief(JSON.parse(JSON.stringify(world))).brief, world);
      assert.ok(Math.abs(radialIslandArea(shape.radii!) / (Math.PI * radius ** 2 * 1.00325) - 1) < .00001, "same total area as legacy island");
      const points = shape.radii!.map((_, i) => islandShorePoint(world, -i * 2 * Math.PI / 128));
      signatures.add(shape.radii!.map(r => (r / radius).toFixed(3)).join(","));
      for (const [x, z] of points) {
        assert.ok(half - Math.max(Math.abs(x), Math.abs(z)) >= Math.max(32, worldExtent(size) * .03) - .01);
        assert.ok(Math.abs(ocean.distance(x, z)) < 1e-8);
      }
      // The shore is the saved radii with every corner rounded (`smoothShoreRing`); its distance is exact.
      const [cx, cz] = briefToWorld(world, shape.center), ring = radialIslandRing(cx, cz, shape.radii!);
      const closed = [...ring, ring[0]!];
      // Generic all-edge geometry is independent of the accelerated query's cache.
      for (let j = 0; j < 33; j++) for (let i = 0; i < 33; i++) {
        const x = -half + (i + .17) * worldExtent(size) / 33, z = -half + (j + .31) * worldExtent(size) / 33;
        const reference = sourceDistance([x, z], { kind: "polyline", points: closed });
        const actual = ocean.distance(x, z);
        assert.ok(Math.abs(Math.abs(actual) - reference) < 1e-7, "cell pruning preserves exact distances");
        assert.equal(actual >= 0, insidePolygon(x, z, ring));
      }
      // Rounding only pulls a corner in a little: the saved radii stay within a few metres of the shore.
      shape.radii!.forEach((r, i) => {
        const [x, z] = [cx + r * Math.cos(i * 2 * Math.PI / 128), cz - r * Math.sin(i * 2 * Math.PI / 128)];
        assert.ok(Math.abs(ocean.distance(x, z)) < 16, "the rounded shore stays close to the saved radius");
      });
      const legacy = structuredClone(world); delete legacy.terrain.island!.radii;
      assert.deepEqual(normalizeWorldBrief(legacy).brief, legacy, "old briefs are not given new radii");
      const retained = structuredClone(world); retained.seed = (seed + 1) >>> 0;
      assert.deepEqual(islandShorePoint(retained, .7), islandShorePoint(world, .7), "saved radii freeze the coastline independently of later seed edits");
      const old = createBriefTerrain(legacy);
      for (const [x, z] of [[-half, -half], [half, -half], [half, half], [-half, half]]) assert.ok(old.height(x!, z!) < -25, "legacy corner depths are unchanged");
      assert.ok(ocean.distance(0, 0) > 120, "a broad connected inland kernel remains");
      assert.ok(Number.isNaN(ocean.distance(NaN, 0)));
    }
    assert.ok(signatures.size >= 6, "six seeds produce distinct main forms");
    for (const radii of [[], [1], Array(128).fill(0), Array(128).fill(Infinity), Array(128).fill(10000)]) {
      const raw = radialBrief("1km", OPTIONS.seed);
      raw.terrain.island!.radii = radii;
      assert.equal(normalizeWorldBrief(raw).brief, null, "invalid or out-of-map outlines are rejected");
    }
  });
  check("random world A2: smooth shallow shelf, unchanged dry terrain/shoreline and explicit legacy compatibility", () => {
    const spec = brief({ landform: "island" }).ocean!;
    assert.equal(oceanBedDepth(spec, 60, 0), 0);
    assert.equal(oceanBedDepth(spec, 60, 35), 2);
    const deep = spec.shoreProfile!.deepDistance;
    assert.equal(deep, 500, "the fall to the offshore depth is gradual");
    assert.equal(oceanBedDepth(spec, 60, deep), 40);
    assert.equal(oceanBedDepth(spec, 60, deep + 150), 40);
    let previous = 0, steepest = 0;
    for (let s = .25; s <= deep + 50; s += .25) {
      const depth = oceanBedDepth(spec, 60, s);
      assert.ok(Number.isFinite(depth) && depth >= previous && depth <= 40);
      steepest = Math.max(steepest, (depth - previous) / .25);
      previous = depth;
    }
    assert.ok(steepest < .13, `the seabed never falls steeper than ~7 degrees (${steepest})`);
    for (const join of [0, 35, deep]) {
      const h = .001;
      const left = (oceanBedDepth(spec, 60, join) - oceanBedDepth(spec, 60, join - h)) / h;
      const right = (oceanBedDepth(spec, 60, join + h) - oceanBedDepth(spec, 60, join)) / h;
      assert.ok(Math.abs(left - right) < .001, `${join}: continuous slope`);
    }
    for (const size of ["1km", "2km"] as const) for (const landform of ["island", "coast"] as const)
      for (const seaSide of landform === "coast" ? SEA_SIDES : ["west"] as const) for (const seed of [4, 11, 29]) {
        const next = brief({ size, landform, seaSide, seed, settlements: [] });
        const prior = structuredClone(next); delete prior.ocean!.shoreProfile;
        const before = islandOcean(prior)!, after = islandOcean(next)!, half = worldExtent(size) / 2;
        assert.deepEqual(normalizeWorldBrief(prior).brief, prior, "no default injection into an old explicit brief");
        for (let z = -half + 8; z < half; z += 32) for (let x = -half + 8; x < half; x += 32) {
          assert.equal(after.distance(x, z), before.distance(x, z), "Island shape / Coast A1 boundaries do not move");
          const d = after.distance(x, z), a = islandHeight(next, after, x, z, 19), b = islandHeight(prior, before, x, z, 19);
          if (d >= 0) assert.equal(a, b, "dry beach and relief stay identical");
          else assert.ok(a < after.surfaceLevel && b < before.surfaceLevel, "both profiles stay submerged without holes");
        }
        for (const s of [1, 10, 35, 80, 150]) assert.equal(oceanBedDepth(prior.ocean!, 60, s), 40 * (1 - Math.exp(-s / 60)));
      }
    for (const patch of [null, {}, { shallowDistance: 0 }, { shallowDistance: .00001 }, { shallowDepth: 40 }, { deepDistance: 35 }, { deepDistance: Infinity }, { extra: 1 }]) {
      const raw = randomWorldBrief({ ...OPTIONS, landform: "island" }).brief;
      const ocean = raw.ocean as Record<string, unknown>;
      ocean.shoreProfile = patch === null ? null : { ...(ocean.shoreProfile as object), ...patch };
      if (patch && Object.keys(patch).length === 0) ocean.shoreProfile = {};
      assert.ok(normalizeWorldBrief(raw).issues.some(issue => issue.includes("shoreProfile")), JSON.stringify(patch));
    }
  });
  check("random world coast A1: 70% interior and 2–3x measured painted beach across sizes, directions and seeds", () => {
    const forest = normalizeGroundCover(JSON.parse(readFileSync("content/packs/worldbuilder/covers/forest.cover.json", "utf8")).data).cover!;
    const cover = groundCoverForTerrain(forest, true);
    const sand = cover.layers.findIndex(layer => layer.id === cover.roles.seabed);
    for (const size of ["1km", "2km"] as const) for (const seaSide of SEA_SIDES) for (const seed of [4, 11, 29]) {
      const world = brief({ size, seaSide, seed, landform: "coast", settlements: [] });
      const terrain = createBriefTerrain(world), ocean = terrain.ocean!, extent = worldExtent(size), half = extent / 2;
      const paint = coverPaint(cover, world, terrain, { forest: "medium", rocks: "medium", fields: "medium" }, { clearings: [], snowLine: null });
      const pilot = paintWeights(world, terrain);
      let interior = 0;
      for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
        const x = -half + (i + .5) * extent / 128, z = -half + (j + .5) * extent / 128;
        const weights = paint(x, z, 0, terrain.height(x, z));
        const beach = weights[sand]!;
        assert.equal(beach, pilot(x, z, 0)[6], "preview/cover and fallback paint agree");
        if (ocean.distance(x, z) >= 0 && beach < .5) interior++;
      }
      assert.ok(Math.abs(interior / 128 ** 2 - .7) < .02, `${size}/${seaSide}/${seed}: interior ratio`);
      // Cross the actual paint, rather than equating shoreWidth with visible sand.
      const axis = seaSide === "west" ? [1, 0] : seaSide === "east" ? [-1, 0] : seaSide === "north" ? [0, 1] : [0, -1];
      const [cx, cz] = briefToWorld(world, world.terrain.coast!.center);
      for (const along of [-half * .7, 0, half * .7]) {
        const origin = [cx - axis[1]! * along, cz + axis[0]! * along] as const;
        const d = ocean.distance(...origin), shore = [origin[0] - axis[0]! * d, origin[1] - axis[1]! * d];
        let width = 0;
        while (paint(shore[0]! + axis[0]! * (width + .25), shore[1]! + axis[1]! * (width + .25), 0, 0)[sand]! >= .5) width += .25;
        assert.ok(width / 25 >= 2 && width / 25 <= 3);
        const sea = [shore[0]! - axis[0]! * 10, shore[1]! - axis[1]! * 10] as const;
        const oldProfile = structuredClone(world); delete oldProfile.ocean!.shoreProfile;
        assert.ok(Math.abs(createBriefTerrain(oldProfile).height(...sea) + 40 * (1 - Math.exp(-10 / 60))) < 1e-8, "A1/legacy submerged profile is unchanged");
        const beach = [shore[0]! + axis[0]! * 60, shore[1]! + axis[1]! * 60] as const;
        assert.ok(oceanLandDistance(ocean, ...beach) < 0);
        const mask = oceanMask({ origin: [beach[0] - 1, beach[1] - 1], cellSize: 2, width: 1, depth: 1 }, { ocean } as Parameters<typeof oceanMask>[1]);
        assert.equal(mask.values[0], 1, "roads/scatter masks protect the dry beach too");
      }
      const legacy = structuredClone(world);
      delete legacy.terrain.coast!.beachWidth;
      legacy.terrain.coast!.center = [0, 0];
      const roundTrip = normalizeWorldBrief(legacy);
      assert.deepEqual(roundTrip.issues, []); assert.deepEqual(roundTrip.brief, legacy);
      const old = islandOcean(legacy)!;
      assert.equal(old.landClearance, undefined);
      const d0 = old.distance(0, 0), x = axis[0]! * (25 - d0), z = axis[1]! * (25 - d0);
      assert.ok(Math.abs(oceanBeachWeight(old, x, z) - .5) < 1e-9, "legacy midpoint stays 25 m");
    }
    for (const beachWidth of [0, -1, Infinity, "wide"]) {
      const raw = randomWorldBrief({ ...OPTIONS, landform: "coast" }).brief;
      (raw.terrain as { coast: Record<string, unknown> }).coast.beachWidth = beachWidth;
      assert.ok(normalizeWorldBrief(raw).issues.some(issue => issue.includes("beachWidth")));
    }
  });
  check("random world coast: four sea directions keep settlements and roads dry; rivers drain to sea", () => {
    for (const size of ["1km", "2km"] as const) for (const seaSide of SEA_SIDES) {
      let mouths = 0;
      for (const seed of [4, 11, 29]) {
        const options = { ...OPTIONS, size, landform: "coast" as const, seaSide, seed, rivers: 1, settlements: [{ type: "hamlet" as const }] };
        const result = randomWorldBrief(options);
        const normalized = normalizeWorldBrief(result.brief);
        assert.deepEqual(normalized.issues, []);
        assert.deepEqual(result, randomWorldBrief(options));
        const world = normalized.brief!, ground = createBriefTerrain(world);
        assert.equal(world.settlements.length, 1);
        for (const node of world.roads.nodes) {
          const [x, z] = briefToWorld(world, node.at);
          assert.ok(oceanLandDistance(ground.ocean!, x, z) >= 20, `${seaSide} ${seed} ${node.id} is beyond the beach`);
        }
        for (const course of ground.courses) if (course.water.outlet === "ocean") {
          mouths++;
          assert.equal(course.surface.at(-1), 0);
          assert.ok(Math.abs(ground.ocean!.distance(...course.points.at(-1)!) - 4) < .15, "the mouth joins inside its shore channel");
          assert.ok(ground.ocean!.distance(...course.points.at(-2)!) >= 79);
          for (const [x, z] of course.points.slice(-2)) assert.ok(Math.min(x + worldExtent(size) / 2, worldExtent(size) / 2 - x,
            z + worldExtent(size) / 2, worldExtent(size) / 2 - z) > course.width * 10, "terminal live-width ribbon stays on terrain");
          course.surface.slice(1).forEach((height, i) => assert.ok(height <= course.surface[i]!));
        }
      }
      assert.ok(mouths > 0, `${seaSide}: at least one safe sea outlet across the fixtures`);
    }
  });
  check("random world island: deterministic coast, dry settlements and an internal road for a lone village", () => {
    for (const seed of [1, 11, 48213, 0xffffffff]) {
      const options = { landform: "island" as const, seed, rivers: 0, settlements: [{ type: "village" as const }] };
      const world = brief(options), ground = createBriefTerrain(world);
      assert.deepEqual(world, brief(options));
      assert.equal(world.settlements.length, 1);
      assert.ok(world.roads.edges.some(edge => [edge.from, edge.to].includes("settlement-1")), "a lone village still has a road to grow streets from");
      for (const node of world.roads.nodes) {
        const [x, z] = briefToWorld(world, node.at);
        assert.ok(ground.ocean!.distance(x, z) >= 20, `${seed}: road on dry land`);
        assert.ok(ground.ground(x, z) > ground.ocean!.surfaceLevel + 3, `${seed}: dry road end`);
      }
      for (const [x, z] of [[-512, -512], [512, -512], [512, 512], [-512, 512]]) assert.ok(ground.ground(x!, z!) < 0, "an offshore band remains even where capes approach the frame");
      assert.ok(ground.ground(0, 0) > 0);
    }
    assert.throws(() => brief({ landform: "island", rivers: 1 }), /river-mouth/);
    const coast11 = createBriefTerrain(brief({ landform: "island", seed: 11 })).ocean!;
    const coast12 = createBriefTerrain(brief({ landform: "island", seed: 12 })).ocean!;
    assert.ok(Math.abs(coast11.distance(380, 0) - coast12.distance(380, 0)) > 5, "adjacent seeds visibly change the shore");
    const raw = randomWorldBrief({ ...OPTIONS, landform: "island" }).brief;
    for (const ocean of [{ ...(raw.ocean as object), extra: true }, { ...(raw.ocean as object), offshoreDepth: 0 }, undefined]) {
      assert.equal(normalizeWorldBrief({ ...raw, ocean }).brief, null);
    }
    assert.equal(normalizeWorldBrief({ ...raw, terrain: { ...(raw.terrain as object), island: { center: [0, 0], radius: 500, shoreWidth: 50, landHeight: 10 } } }).brief, null);
  });

  // One test per size: each takes seconds alone, and the gate runs the files in parallel, where one combined test timed out.
  for (const size of ["1km", "2km"] as const) {
    check(`random world island: random ${size} lakes stay inland or report that no lake fits`, () => {
      let found = 0;
      for (const seed of [3, 11, 27, 91, 0, 12]) {
        const result = randomWorldBrief({ ...OPTIONS, size, landform: "island", seed, lakes: 1, rivers: 0, settlements: [] });
        const normalized = normalizeWorldBrief(result.brief);
        assert.deepEqual(normalized.issues, []);
        const terrain = createBriefTerrain(normalized.brief!);
        for (const lake of terrain.lakes) {
          found++;
          assert.ok(lake.surface > terrain.ocean!.surfaceLevel + 3, "an inland lake is above the sea");
          for (const [x, z] of lake.polygon) assert.ok(terrain.ocean!.distance(x, z) > 30, "no lake/sea surface overlap");
        }
        if (!terrain.lakes.length) assert.ok(result.notes.some(note => note.includes("lakes: room for 0")));
      }
      assert.ok(found > 0, `${size}: at least one generated island has room for an inland lake`);
    });
  }
  check("random world water: drainage informs sites without changing the underlying landform", () => {
    for (const landform of ["mountains", "hills", "plain"] as const) {
      const dry = randomWorldBrief({ ...OPTIONS, landform, size: "2km" }).brief;
      assert.deepEqual(dry, randomWorldBrief({ ...OPTIONS, landform, size: "2km", rivers: 0, lakes: 0 }).brief, "0 rivers and lakes: the same brief");
      assert.deepEqual(dry.water, []);
      const wet = randomWorldBrief({ ...OPTIONS, landform, size: "2km", rivers: 1, lakes: 1 }).brief;
      assert.ok((wet.water as unknown[]).length > 0, `${landform}: water`);
      const empty = randomWorldBrief({ ...OPTIONS, landform, size: "2km", rivers: 1, lakes: 1, settlements: [] }).brief;
      assert.deepEqual(wet.water, empty.water);
      assert.deepEqual(wet.terrain, dry.terrain, `${landform}: the same underlying relief`);
    }
    // A valley keeps the same floor and relief.
    const valleyDry = randomWorldBrief({ ...OPTIONS, landform: "valley", size: "2km" }).brief;
    const valleyWet = randomWorldBrief({ ...OPTIONS, landform: "valley", size: "2km", rivers: 1 }).brief;
    assert.deepEqual(valleyWet.terrain, valleyDry.terrain);
    assert.deepEqual(valleyWet.valleys, valleyDry.valleys);
  });

  check("coast drainage is independent of the village on steep ground", () => {
    const options = { ...OPTIONS, size: "1km", seed: 2, landform: "coast", seaSide: "west",
      mountainHeight: "high", rivers: 1, lakes: 1, cover: "meadow" } as const;
    const natural = brief({ ...options, settlements: [] });
    const built = brief({ ...options, settlements: [{ type: "village" }] });
    assert.deepEqual(built.water, natural.water);
    assert.equal(built.settlements.length, 1);
    assert.ok(built.water.some(w => w.kind === "river" && w.outlet === "ocean"));
  });

  check("random world water: a lake takes its cover's shore shelf, the bed under it is shallow", () => {
    const { brief: raw } = randomWorldBrief({ ...OPTIONS, landform: "valley", size: "2km", seed: 1042, rivers: 0, lakes: 2, cover: "meadow" });
    const normalized = normalizeWorldBrief(raw);
    assert.ok(normalized.brief, normalized.issues.join("; "));
    const lakes = normalized.brief!.water.filter(water => water.polygon);
    assert.ok(lakes.length > 0);
    for (const lake of lakes) assert.deepEqual(lake.shelf, LAKE_SHELVES.meadow);
    const terrain = createBriefTerrain(normalized.brief!);
    let checked = 0;
    for (const lake of terrain.lakes) {
      // Half way across the shelf, the bed is about half the shelf deep wherever the carve reaches the ground.
      for (let i = 0; i < lake.polygon.length; i += Math.max(1, Math.floor(lake.polygon.length / 8))) {
        const [x, z] = lake.polygon[i]!;
        const cx = (lake.min[0] + lake.max[0]) / 2, cz = (lake.min[1] + lake.max[1]) / 2, out = Math.hypot(x - cx, z - cz) || 1;
        const px = x - (x - cx) / out * 8, pz = z - (z - cz) / out * 8;
        const hit = terrain.lake(px, pz);
        if (!hit || Math.abs(hit.inside - 8) > 1) continue;
        const shelf = LAKE_SHELVES.meadow;
        const bed = lake.surface - shelf.depth * hit.inside / shelf.width;
        const ground = terrain.ground(px, pz);
        assert.ok(Math.abs(terrain.height(px, pz) - Math.min(ground, bed)) < 0.05, `bed at ${px}, ${pz}`);
        if (ground >= bed) checked += 1;
      }
    }
    assert.ok(checked >= 4, `shelf points checked: ${checked}`);
    assert.equal(normalizeWorldBrief({ ...raw, water: [{ id: "r", kind: "river", line: [[0, 0], [10, 10]], width: 4, bedDepth: 2, surfaceDepth: 1, shelf: { width: 4, depth: 1 } }] }).brief, null,
      "only a lake has a shelf");
  });

  check("random world water: a lake's shore stands out from its outline in bays, never inside it; an older brief keeps the outline", () => {
    const { brief: raw } = randomWorldBrief({ ...OPTIONS, landform: "valley", size: "2km", seed: 1042, rivers: 1, lakes: 2, cover: "meadow", terrainVersion: 3,
      geology: worldGeologySelection("auto", "granite") });
    const { brief: now, issues } = normalizeWorldBrief(raw);
    assert.ok(now, issues.join("; "));
    assert.equal(now.lakeShores, 1);
    const { lakeShores: _shores, ...older } = now;
    const terrain = createBriefTerrain(now), before = createBriefTerrain(older);
    assert.ok(terrain.lakes.length > 0);
    let least = Infinity, most = 0;
    for (const [index, lake] of terrain.lakes.entries()) {
      assert.equal(lake.surface, before.lakes[index]!.surface, "the same water level");
      for (const [x, z] of lake.polygon) {
        const out = terrain.lake(x, z)!.inside - before.lake(x, z)!.inside;
        assert.ok(out >= 0 && out <= LAKE_SHORE_BAYS);
        assert.ok(Math.abs(before.lake(x, z)!.inside) < 1e-6, "the older shore is the outline");
        assert.ok(terrain.height(x, z) <= before.height(x, z) + 1e-9);
        least = Math.min(least, out);
        most = Math.max(most, out);
      }
      const [cx, cz] = [(lake.min[0] + lake.max[0]) / 2, (lake.min[1] + lake.max[1]) / 2];
      assert.equal(terrain.height(cx, cz), before.height(cx, cz), "the middle of the bed is untouched");
    }
    assert.ok(most - least > 1.2, `bays of ${(most - least).toFixed(2)} m`);
  });

  check("random world water: rivers run downhill to the edge, a lake or another river; water keeps off the settlements", () => {
    let lakes = 0;
    for (const landform of LANDFORMS.filter(form => form !== "island" && form !== "coast")) {
      for (const seed of [3, 7, 11]) {
        const world = brief({ landform, seed, size: "2km", rivers: 2, lakes: 1 });
        const terrain = createBriefTerrain(world);
        // The rivers were drawn on the ground without them.
        const dry = createBriefTerrain({ ...world, water: [] });
        const rivers = world.water.filter((water) => water.line);
        assert.ok(rivers.length >= 1, `${landform} ${seed}: a river`);
        for (const river of rivers) {
          assert.equal(river.width, RIVER_SIZES["2km"].width);
          const line = river.line!;
          const [first, last] = [line[0]!, line[line.length - 1]!];
          const atEdge = Math.min(world.area.north - last[1], world.area.east - last[0], last[1] - world.area.south, last[0] - world.area.west) < 5;
          const end = briefToWorld(world, last);
          const inLake = terrain.lakes.some(lake => Math.abs(lakeBedDistance(lake.polygon, ...end) - 2) <= 0.1);
          const intoRiver = rivers.some(other => other !== river && other.line!.some(point => point[0] === last[0] && point[1] === last[1]));
          assert.ok(atEdge || inLake || intoRiver, `${landform} ${seed} ${river.id} ends at the edge, in a lake or a river`);
          // Water level never rises downstream; on the ground it was drawn on, the source stands above the mouth.
          const course = terrain.courses.find((entry) => entry.id === river.id)!;
          course.surface.slice(1).forEach((level, index) => assert.ok(level <= course.surface[index]!));
          const [sx, sz] = briefToWorld(world, first);
          const [ex, ez] = briefToWorld(world, last);
          assert.ok(dry.ground(sx, sz) >= dry.ground(ex, ez) - 1, `${landform} ${seed} ${river.id}: source above mouth`);
        }
        lakes += world.water.filter((water) => water.polygon).length;
        for (const { id, gap } of waterGaps(world, landform === "mountains" || landform === "valley" ? SETTLEMENT_WATER_GAP.mountainRiver : undefined)) assert.ok(gap >= -1, `${landform} ${seed} ${id}: ${gap.toFixed(1)} m inside the settlement's gap`);
      }
    }
    assert.ok(lakes >= 10, `${lakes} of 12 lakes found room`);
  });

  for (const landform of ["mountains", "coast"] as const) {
    check(`random world water: high ${landform} have lakes along their basin contours`, () => {
      let lakes = 0, natural = 0;
      for (let seed = 1; seed <= 8; seed++) {
        const options = { landform, mountainHeight: "high", size: "2km", seed, rivers: 2, lakes: 2, settlements: [] } as const;
        const world = brief({ ...options, settlements: [] });
        if (seed === 1) assert.deepEqual(world, brief({ ...options, settlements: [] }));
        const terrain = createBriefTerrain(world);
        lakes += Math.min(2, terrain.lakes.length);
        for (const lake of terrain.lakes) {
          // The carved fallback has 16 lobed control points.
          const followsContour = lake.water.polygon!.length !== 16;
          if (followsContour) natural++;
          for (const [i, [x, z]] of lake.polygon.entries()) {
            const [bx, bz] = lake.polygon[(i + 1) % lake.polygon.length]!;
            const length = Math.hypot(bx - x, bz - z);
            const steps = Math.ceil(length / 2);
            for (let k = 0; k < steps; k++) {
              const px = x + (bx - x) * k / steps, pz = z + (bz - z) * k / steps;
              const height = terrain.ground(px, pz) - lake.surface;
              const label = `${landform} ${seed} ${lake.id} at ${px}, ${pz}`;
              if (followsContour) assert.ok(height >= 0 && height <= 8, `${label}: ${height} m above the water`);
              for (const r of [0.5, 2, 4, 8, 16]) {
                const a = px + (bz - z) / length * r, b = pz - (bx - x) / length * r;
                if (lakeBedDistance(lake.polygon, a, b) < 0) {
                  assert.ok(terrain.height(a, b) >= lake.surface, `${label}: the bank holds at ${r} m`);
                }
              }
            }
          }
        }
      }
      assert.ok(lakes >= 12 && natural >= 12, `${lakes} of 16 lakes placed, ${natural} natural`);
    });
  }


  check("random world: every landform and size gives a valid brief; the same seed the same brief", () => {
    for (const landform of LANDFORMS) {
      for (const size of ["1km", "2km", "4km", "8km", "16km"] as const) {
        if ((landform === "coast" && size !== "1km" && size !== "2km")
          || (landform === "island" && (size === "8km" || size === "16km"))) {
          assert.throws(() => brief({ landform, size }), /Ocean terrain budget/);
          continue;
        }
        const world = brief({ landform, size });
        assert.equal(world.area.east - world.area.west, worldExtent(size));
        assert.equal(world.terrain.spacing, 2);
        assert.equal(world.playerStart, undefined, "no player start: the level opens with a free camera");
      }
    }
    assert.deepEqual(randomWorldBrief(OPTIONS), randomWorldBrief(OPTIONS));
    assert.notDeepEqual(randomWorldBrief(OPTIONS).brief, randomWorldBrief({ ...OPTIONS, seed: 12 }).brief);
    assert.equal(brief().regionProfile, DEFAULT_REGION_PROFILE);
  });

  check("random world: settlements stay apart and on the map; a valley's sit on its floor", () => {
    for (const landform of LANDFORMS.filter(form => form !== "island" && form !== "coast")) {
      for (const seed of [1, 2, 3]) {
        const world = brief({ landform, seed, size: "2km" });
        assert.equal(world.settlements.length, 3, `${landform} ${seed}`);
        world.settlements.forEach((a, i) => {
          assert.ok(Math.abs(a.center[0]) < world.area.east && Math.abs(a.center[1]) < world.area.north);
          if (landform === "valley") {
            const sections = world.valleys[0]!.sections;
            const k = sections.findIndex((section, index) => index > 0 && section.north <= a.center[1]);
            const [s0, s1] = [sections[k - 1]!, sections[k]!];
            const t = (s0.north - a.center[1]) / (s0.north - s1.north);
            const [floorW, floorE] = [0, 1].map((side) => s0.floor[side]! + (s1.floor[side]! - s0.floor[side]!) * t);
            assert.ok(a.center[0] > floorW! && a.center[0] < floorE!, `${a.id} on the valley floor`);
          }
          world.settlements.slice(i + 1).forEach((b) => {
            assert.ok(Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1]) >= (a.radius! + b.radius!) * 0.9 + 60, `${a.id} apart from ${b.id}`);
          });
        });
      }
    }
    const crowded = randomWorldBrief({ ...OPTIONS, settlements: Array.from({ length: 12 }, () => ({ type: "town" as const })) });
    assert.ok(crowded.notes.some((note) => note.includes("no room")), "a settlement with no room is reported, not forced in");
  });

  check("random world: one closed road network serves every settlement, and stands without any", () => {
    const types = [["town", "village", "hamlet"], []] as const;
    for (const landform of LANDFORMS) for (const settlements of types) {
      const world = brief({ landform, size: "2km", rivers: landform === "island" ? 0 : 1, settlements: settlements.map(type => ({ type })) });
      const bounds = briefWorldBounds(world), band = roadEdgeBand(bounds);
      const at = new Map(world.roads.nodes.map(node => [node.id, briefToWorld(world, node.at)]));
      const report = checkRoadNetwork({
        bounds, band, nodes: world.roads.nodes.map(({ id }) => ({ id, at: at.get(id)! })),
        edges: world.roads.edges.map(edge => ({ ...edge,
          points: [at.get(edge.from)!, ...(edge.corridor ?? []).map(p => briefToWorld(world, p)), at.get(edge.to)!] })),
        purposes: world.settlements.map(settlement => ({ at: briefToWorld(world, settlement.center), radius: planningCore(settlement) })),
      });
      assert.deepEqual(roadNetworkIssues(report), [], `${landform}, ${settlements.length} settlements`);
      for (const { id, type, center } of world.settlements) {
        const roads = world.roads.edges.filter(edge => edge.from === id || edge.to === id);
        assert.ok(roads.length >= (type === "hamlet" ? 1 : 2), `${landform} ${id}: ${roads.length} roads`);
        if (type !== "hamlet") assert.ok(roads.every(edge => edge.roadClass !== "track"), `${landform} ${id}: only tracks`);
        assert.deepEqual(world.roads.nodes.find(node => node.id === id)!.at, center);
      }
    }
  });

  check("random world: footpaths lead from the roads to natural landmarks and change neither", () => {
    for (const landform of LANDFORMS) {
      const options: Partial<RandomWorldOptions> = { landform, size: "2km", rivers: landform === "island" ? 0 : 1, lakes: 1, cover: "forest", settlements: [{ type: "village" }] };
      const open = brief(options), world = brief({ ...options, paths: true });
      assert.deepEqual([open.landmarks, open.roads.edges.some(edge => edge.roadClass === "path")], [[], false]);
      assert.ok(world.landmarks.length >= 3, `${landform}: ${world.landmarks.length} landmarks`);
      // The ground, and the coast planned on it, are the ones the paths were laid on.
      assert.deepEqual(naturalLandscape(world), naturalLandscape(open));
      assert.deepEqual(world.settlements, open.settlements);
      const length = (of: WorldBrief) => {
        const at = new Map(of.roads.nodes.map(node => [node.id, node.at]));
        return of.roads.edges.filter(edge => edge.roadClass !== "path").reduce((sum, edge) => {
          const line = [at.get(edge.from)!, ...edge.corridor ?? [], at.get(edge.to)!];
          return sum + line.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - line[i]![0], p[1] - line[i]![1]), 0);
        }, 0);
      };
      assert.ok(Math.abs(length(world) - length(open)) < 2, `${landform}: the roads keep their course`);
      for (const { id, role, at } of world.landmarks) {
        assert.ok(role.startsWith("landmark."));
        assert.deepEqual(world.roads.nodes.find(node => node.id === id)!.at, at);
        assert.ok(world.roads.edges.some(edge => edge.roadClass === "path" && (edge.from === id || edge.to === id)), `${landform} ${id}: no path`);
      }
    }
  });

  check("random world: mountain towns and their road guides preserve natural relief across the old transition", () => {
    const world = brief({ size: "2km", seed: 1, settlements: [{ type: "town" }, { type: "town" }] });
    const terrain = createBriefTerrain(world);
    const natural = createBriefTerrain({ ...world, settlements: [], roads: { nodes: [], edges: [] } });
    assert.equal(world.settlements.length, 2);
    const old = normalizeWorldBrief({ ...world, terrain: { ...world.terrain, relief: { ...world.terrain.relief,
      settlementSmoothing: { transition: 120 }, clear: { roads: { inner: 20, falloff: 180 } } } } });
    for (const path of ["settlementSmoothing", "clear.roads"]) {
      assert.ok(old.issues.some(issue => issue.includes("terrain.relief." + path)));
    }
    for (const settlement of world.settlements) {
      const [x, z] = briefToWorld(world, settlement.center);
      assert.ok(terrain.ground(x, z) > world.terrain.relief!.mountains!.lift);
      for (const d of [0, 100, 235, 260, 280, 300, 320, 340, 355, 420]) {
        assert.equal(terrain.ground(x + d, z), natural.ground(x + d, z));
        assert.equal(terrain.ground(x, z + d), natural.ground(x, z + d));
      }
      assert.equal(settlement.population, 180);
      assert.equal(settlement.radius, 320);
    }
    for (const node of world.roads.nodes.filter(n => n.kind === "end")) {
      const [x, z] = briefToWorld(world, node.at);
      assert.equal(terrain.ground(x, z), natural.ground(x, z));
    }
    let peak = -Infinity;
    for (let x = -1000; x <= 1000; x += 50) for (let z = -1000; z <= 1000; z += 50) peak = Math.max(peak, terrain.ground(x, z));
    assert.ok(peak > world.terrain.relief!.mountains!.height * 0.5, `mountains rise (${peak.toFixed(0)} m)`);
    assert.ok(peak < world.terrain.heightRange[1], "within the terrain's height range");
    const relief = normalizeWorldBrief({ ...randomWorldBrief(OPTIONS).brief, terrain: { ...world.terrain, relief: { hills: { height: 5, wavelength: 100, steep: true } } } });
    assert.ok(relief.issues.some((issue) => issue.includes("terrain.relief.hills.steep")), "an unknown relief field is reported");
  });
}

// Whole-gate load (500+ files in parallel) stretches these world builds well past the 90 s default.
const slow = (label: string, run: () => void | Promise<void>) => test(label, run, 300_000);
await registerRandomWorldTests(slow as unknown as Parameters<typeof registerRandomWorldTests>[0], slow as unknown as Parameters<typeof registerRandomWorldTests>[1]);
