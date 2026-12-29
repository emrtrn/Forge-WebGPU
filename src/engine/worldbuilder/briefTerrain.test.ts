/**
 * Macro terrain and water beds of a world brief (`engine/worldbuilder/briefTerrain.ts`,
 * pilot step 3a): any number of valleys, unevenly spaced sections, water lines
 * that need not follow the sections, and the relief block of the brief.
 */
// Ported from Forge WebGL tests/engine/briefTerrain.test.ts @ forge-webgl-final (04b5fb23): checks unchanged, run by
// Vitest; whole file. docs/PORT_LOG.md §2.
import assert from "node:assert/strict";
import { lakeBedDistance } from "../terrain/lakeBed.ts";
import { splineToPolyline } from "../terrain/landscape.ts";
import { createBriefTerrain, type BriefTerrain } from "./briefTerrain.ts";
import { waterSpline } from "./build/temporarySteps.ts";
import { buildRiverWaterRibbon } from "../water/riverRibbon.ts";
import { worldGeologySelection } from "./geologyProfile.ts";
import { riverBedAt, riverDistances } from "./riverBed.ts";
import { BRIDGE_BANK_REACH } from "./bridges.ts";
import { randomWorldBrief } from "./randomWorld.ts";
import { normalizeWorldBrief, type WorldBrief } from "./worldBrief.ts";
import { test } from "vitest";


type Check = (label: string, run: () => void) => void;

const FLOOR = 50;
const SLOPE_DEG = 20;

function valley(id: string, floor: [number, number], rock: [number, number], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id, axis: "northSouth", sideSlopeDeg: SLOPE_DEG,
    floorProfile: [{ north: 200, elevation: FLOOR }, { north: -200, elevation: FLOOR }],
    // Uneven spacing on purpose: 150 m, then 250 m.
    sections: [200, 50, -200].map((north) => ({ north, floor, rock })),
    ...extra,
  };
}

function brief(patch: Record<string, unknown>): WorldBrief {
  const result = normalizeWorldBrief({
    schema: 1, type: "worldBrief", id: "terrain-test", seed: 7,
    area: { west: -300, east: 300, south: -300, north: 300 },
    terrain: { id: "ground", name: "Ground", tileQuads: 64, spacing: 2, heightRange: [0, 400] },
    ...patch,
  });
  assert.deepEqual(result.issues, []);
  return result.brief!;
}

export function registerBriefTerrainTests(check: Check): void {
  check("brief terrain: two valleys meet at a ridge and each point belongs to the lower one", () => {
    const terrain = createBriefTerrain(brief({
      valleys: [valley("west", [-110, -70], [-250, 40]), valley("east", [70, 110], [-40, 250])],
    }));
    const westFloor = terrain.ground(-90, 0);
    const eastFloor = terrain.ground(90, 0);
    const ridge = terrain.ground(0, 0);
    assert.ok(Math.abs(westFloor - FLOOR) < 0.5 && Math.abs(eastFloor - FLOOR) < 0.5, `floors ${westFloor} ${eastFloor}`);
    assert.ok(ridge > FLOOR + 15, `ridge ${ridge}`);
    assert.equal(terrain.valleyAt(-90, 0)!.valleyId, "west");
    assert.equal(terrain.valleyAt(90, 0)!.valleyId, "east");
    assert.equal(terrain.valleyAt(-90, 0)!.slopeDistance, 0);
  });

  check("brief terrain: unevenly spaced sections and a closed valley end", () => {
    const terrain = createBriefTerrain(brief({ valleys: [valley("v", [-40, 40], [-200, 200])] }));
    for (const z of [-180, -60, 0, 120, 190]) {
      assert.ok(Math.abs(terrain.ground(0, z) - FLOOR) < 0.5, `floor at z ${z}: ${terrain.ground(0, z)}`);
    }
    // North 200 is world z -200: past it the valley closes and the ground rises.
    assert.ok(terrain.ground(0, -280) > FLOOR + 10, `head wall ${terrain.ground(0, -280)}`);
  });

  check("brief terrain: with no relief the slope is the plain valley shape", () => {
    const terrain = createBriefTerrain(brief({
      valleys: [valley("v", [-40, 40], [-280, 280], { relief: { slopeFoot: 10, spurs: 0, ridges: 0, noise: 0 } })],
    }));
    const out = 100;
    const expected = FLOOR + Math.tan(SLOPE_DEG * Math.PI / 180) * (Math.hypot(out, 10) - 10);
    assert.ok(Math.abs(terrain.ground(40 + out, 0) - expected) < 1e-9, `${terrain.ground(40 + out, 0)} vs ${expected}`);
    const roughened = createBriefTerrain(brief({ valleys: [valley("v", [-40, 40], [-280, 280])] }));
    assert.notEqual(roughened.ground(40 + out, 0), expected, "the default relief roughens the slope");
  });

  check("brief terrain: a water line off the sections carves its bed and never flows uphill", () => {
    const terrain = createBriefTerrain(brief({
      valleys: [valley("v", [-60, 60], [-250, 250])],
      // Listed from south to north, so it runs against the floor profile's fall: the level stays flat.
      water: [{ id: "creek", kind: "river", line: [[-20, -150], [25, 10], [-10, 170]], width: 6, bedDepth: 1.5, surfaceDepth: 0.6 }],
    }));
    const [course] = terrain.courses;
    assert.ok(course && course.points.length > 100, "a dense centreline");
    assert.equal(course.anchors.length, 3);
    course.surface.slice(1).forEach((level, index) => assert.ok(level <= course.surface[index]!, "never uphill"));
    for (const anchor of course.anchors) {
      const [x, z] = course.points[anchor]!;
      assert.ok(terrain.height(x, z) < course.surface[anchor]!, `bed below the water at ${x}, ${z}`);
      assert.ok(terrain.height(x + 20, z) > course.surface[anchor]!, `bank above the water at ${x + 20}, ${z}`);
      assert.ok(terrain.height(x, z) <= terrain.ground(x, z), "carving only lowers the ground");
    }
    const hit = terrain.water(25, -10)!;
    assert.equal(hit.course.id, "creek");
    assert.ok(hit.distance < 1);
    assert.equal(terrain.water(250, 250), null, "out of reach");
    assert.equal(terrain.height(200, 0), terrain.ground(200, 0), "far from water the ground is untouched");
  });

  check("brief terrain: a lake carves its bed below a level the ground around it holds in", () => {
    // A tilted plain: the ring's lowest ground is on the low (south, +z) side.
    const shore: Array<[number, number]> = Array.from({ length: 12 }, (_, i) => [60 * Math.cos(i * Math.PI / 6), 60 * Math.sin(i * Math.PI / 6)]);
    const terrain = createBriefTerrain(brief({
      valleys: [valley("v", [-280, 280], [-290, 290], { floorProfile: [{ north: 300, elevation: 60 }, { north: -300, elevation: 30 }] })],
      water: [{ id: "tarn", kind: "lake", polygon: shore, bedDepth: 3 }],
    }));
    assert.deepEqual(terrain.deferred, []);
    const [lake] = terrain.lakes;
    assert.ok(lake && lake.depth === 3);
    // Every ring point out to the transition stands at or above the water.
    for (let i = 0; i < 72; i += 1) {
      const angle = i * Math.PI / 36;
      for (const reach of [61, 68, 75]) {
        const [x, z] = [reach * Math.cos(angle), reach * Math.sin(angle)];
        assert.ok(terrain.height(x, z) >= lake.surface - 1e-9, `ring at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      }
    }
    assert.ok(Math.abs(terrain.height(0, 0) - (lake.surface - 3)) < 1e-9, "full depth in the middle");
    assert.ok(terrain.height(0, 0) <= terrain.ground(0, 0), "carving only lowers the ground");
    assert.ok(terrain.lake(0, 0)!.inside > 50 && terrain.lake(0, 200) === null);
    assert.equal(terrain.height(0, 200), terrain.ground(0, 200), "far from the lake the ground is untouched");
    assert.throws(() => createBriefTerrain(brief({ water: [{ id: "dry", kind: "river", line: [[0, 0], [0, 50]], width: 4 }] })),
      /dry needs width, bedDepth and surfaceDepth/);
  });

  check("brief terrain: the same brief builds the same ground", () => {
    const input = brief({
      valleys: [valley("v", [-40, 40], [-200, 200])],
      water: [{ id: "r", kind: "river", line: [[0, 200], [0, -200]], width: 8, bedDepth: 2, surfaceDepth: 1 }],
    });
    const [a, b] = [createBriefTerrain(input), createBriefTerrain(input)];
    for (const [x, z] of [[0, 0], [3, 7], [90, -120], [-160, 150]] as const) assert.equal(a.height(x, z), b.height(x, z));
  });

  check("brief terrain: the brief rejects unknown valley and relief fields", () => {
    const issues = (patch: Record<string, unknown>): string => normalizeWorldBrief({
      schema: 1, type: "worldBrief", id: "t", seed: 1,
      area: { west: -300, east: 300, south: -300, north: 300 },
      terrain: { id: "g", name: "G", tileQuads: 64, spacing: 1, heightRange: [0, 10] },
      valleys: [valley("v", [-40, 40], [-200, 200], patch)],
    }).issues.join();
    assert.match(issues({ width: 3 }), /valleys\[0\]\.width: is not a valley field/);
    assert.match(issues({ relief: { bumps: 3 } }), /relief\.bumps: is not a relief field/);
    assert.match(issues({ relief: { spurs: -1 } }), /relief\.spurs/);
    const kept = brief({ valleys: [valley("v", [-40, 40], [-200, 200], { relief: { spurs: 4 } })] });
    assert.deepEqual(kept.valleys[0]!.relief, { spurs: 4 });
  });
}

registerBriefTerrainTests(test as unknown as Parameters<typeof registerBriefTerrainTests>[0]);

/** Lazily sample the two triangles of each 2 m terrain cell. */
function terrainGrid(terrain: BriefTerrain) {
  const heights = new Map<string, number>();
  const read = (x: number, z: number) => {
    const key = `${x},${z}`;
    if (!heights.has(key)) heights.set(key, terrain.height(x, z));
    return heights.get(key)!;
  };
  return (x: number, z: number) => {
    const a = 2 * Math.floor(x / 2), b = 2 * Math.floor(z / 2);
    const u = (x - a) / 2, v = (z - b) / 2;
    const east = read(a + 2, b), south = read(a, b + 2);
    return u + v <= 1 ? read(a, b) * (1 - u - v) + east * u + south * v
      : read(a + 2, b + 2) * (u + v - 1) + east * (1 - v) + south * (1 - u);
  };
}

test("2 km mountains: organic beds preserve the fitted river and meet both ribbon edges on the terrain grid", () => {
  const { brief, issues } = normalizeWorldBrief({ ...randomWorldBrief({
    id: "r", name: "r", seed: 7, landform: "mountains", size: "2km", mountainHeight: "low", settlements: [],
    rivers: 1, lakes: 0, paths: false, terrainVersion: 3, cover: "meadow", geology: worldGeologySelection("auto", "granite"),
  }).brief, riverBeds: 1 });
  assert.ok(brief, issues.join(", "));
  assert.equal(brief.riverBeds, 1);
  const terrain = createBriefTerrain(brief);
  const legacy = { ...brief };
  delete legacy.riverBeds;
  const plain = createBriefTerrain(legacy);
  const [course] = terrain.courses;
  assert.ok(course?.sections && course.falls.length);
  const { sections, ...profile } = course;
  assert.deepEqual(profile, plain.courses[0]);
  const spline = waterSpline(course);
  assert.ok(spline.points.every(p => p.width >= course.width) && spline.points.some(p => p.width > course.width));
  const heightAt = terrainGrid(terrain);
  const ribbon = buildRiverWaterRibbon(spline, { heightAt, widthScale: 1, surfaceLevel: spline.points[0]!.position[1], falls: { width: 1 } });
  const columns = ribbon.uvs.findIndex((v, i) => i % 2 === 0 && v > 0) / 2;
  assert.ok(columns >= 5);
  const ends = [course.points[0]!, course.points.at(-1)!, ...course.falls.flatMap(f => [course.points[f.top]!, course.points[f.bottom]!])];
  let checked = 0;
  for (let i = 0; i < ribbon.bedDepths.length; i += columns) {
    const offset = ribbon.lateralOffsets[i]!;
    const x = ribbon.positions[3 * i]! + offset * ribbon.flowDirections[2 * i + 1]!;
    const z = ribbon.positions[3 * i + 2]! - offset * ribbon.flowDirections[2 * i]!;
    if (ends.some(([a, b]) => Math.hypot(x - a, z - b) < 24)) continue;
    assert.ok(heightAt(x, z) < ribbon.positions[3 * i + 1]!, `dry centre at ${x},${z}`);
    assert.ok(ribbon.bedDepths[i]! <= 0 && ribbon.bedDepths[i + columns - 1]! <= 0, `missing shore at ${x},${z}`);
    checked++;
  }
  assert.ok(checked > 1000);

  const arc = riverDistances(course.points);
  let cuts = 0;
  for (let i = 1; i < course.points.length - 1; i += 9) {
    if (riverBedAt(sections, arc[i]!).hold === 1) continue;
    const [x, z] = course.points[i]!, a = course.points[i - 1]!, b = course.points[i + 1]!;
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    const reach = course.width / 2 + BRIDGE_BANK_REACH;
    let previous: number | undefined, before = 0;
    for (let k = -20 * reach; k <= 20 * reach; k++) {
      const at = [x - dz / length * k / 20, z + dx / length * k / 20] as const;
      const h = terrain.height(...at), natural = plain.height(...at);
      // A hillside may be steeper by itself; the beds add no step to it.
      if (previous !== undefined) assert.ok(Math.abs(h - previous) < Math.max(.06, Math.abs(natural - before) + .01), `height step at point ${i}, offset ${k / 20}`);
      previous = h;
      before = natural;
    }
    cuts++;
  }
  assert.ok(cuts > 60);
  let outside = 0;
  for (let x = -200; x <= 200; x += 10) for (let z = -950; z <= 950; z += 10) {
    const hit = plain.water(x, z);
    if (hit && hit.distance <= hit.halfWidth + BRIDGE_BANK_REACH + hit.side) continue;
    assert.equal(terrain.height(x, z), plain.height(x, z));
    outside++;
  }
  assert.ok(outside > 3000);
});

const pond = {
  id: "pond", kind: "lake",
  polygon: Array.from({ length: 16 }, (_, i) => [60 * Math.cos(i * Math.PI / 8), 60 * Math.sin(i * Math.PI / 8)]),
};
const inlet = { id: "inlet", kind: "river", width: 8, surfaceDepth: 1, bedDepth: 2.5, line: [[0, 250], [0, 160], [0, 110], [0, 85], [0, 60]] };

function bowl(...rivers: typeof inlet[]): BriefTerrain {
  return createBriefTerrain(brief({
    valleys: [valley("bowl", [-280, 280], [-290, 290], {
      floorProfile: [{ north: 300, elevation: 80 }, { north: 0, elevation: 50 }, { north: -300, elevation: 80 }],
    })],
    water: [pond, ...rivers],
  }));
}

function checkShore(terrain: BriefTerrain): void {
  const { polygon, surface } = terrain.lakes[0]!;
  polygon.forEach(([x, z], i) => {
    const [u, v] = polygon[(i + 1) % polygon.length]!;
    const steps = Math.ceil(Math.hypot(u - x, v - z));
    for (let j = 0; j < steps; j++) {
      const a = x + (u - x) * j / steps, b = z + (v - z) * j / steps;
      for (let out = 1; out <= 8; out++) {
        const scale = 1 + out / Math.hypot(a, b);
        assert.ok(terrain.height(a * scale, b * scale) >= surface, `leak near ${a}, ${b}`);
      }
    }
  });
}

test("an inlet holds the lake at its natural level across the whole bed", () => {
  const terrain = bowl(inlet);
  const lake = terrain.lakes[0]!, course = terrain.courses[0]!;
  assert.ok(Math.abs(lake.surface - bowl().lakes[0]!.surface) < 0.05);
  assert.ok(Math.abs(course.surface.at(-1)! - lake.surface - 0.3) < 0.01);
  assert.ok(Math.abs(course.bed.at(-1)! - lake.surface - 0.1) < 0.01);
  for (let x = -5; x <= 5; x++) for (let z = -68; z <= -61; z++) {
    assert.ok(terrain.height(x, z) >= lake.surface + 0.05, `sill at ${x}, ${z}`);
  }
  for (const { start, end } of splineToPolyline(waterSpline(course), 24)) assert.ok(end.position[1] <= start.position[1]);
  checkShore(terrain);
});

test("a passing river cuts the ring even when another river ends in it", () => {
  const terrain = bowl(inlet, { ...inlet, id: "crossing", line: [[-200, 0], [200, 0]] });
  assert.ok(terrain.lakes[0]!.surface < bowl(inlet).lakes[0]!.surface - 1);
  checkShore(terrain);
});

test("the bank of a lake on a 15 percent slope stays below 35 degrees", () => {
  const terrain = createBriefTerrain(brief({
    valleys: [valley("slope", [-280, 280], [-290, 290], {
      floorProfile: [{ north: 300, elevation: 95 }, { north: -300, elevation: 5 }],
    })],
    water: [pond],
  }));
  for (let z = -60; z > -110; z--) {
    assert.ok(terrain.height(0, z - 1) - terrain.height(0, z) < Math.tan(35 * Math.PI / 180), `bank at ${z}`);
  }
});

for (const landform of ["valley", "hills", "mountains"] as const) {
  test(`2 km ${landform}: rivers run downhill and the 2 m terrain holds the lakes`, () => {
    let lakes = 0;
    for (const seed of [2, 4, 5]) {
      const { brief, issues } = normalizeWorldBrief(randomWorldBrief({
        id: "r", name: "r", seed, landform, size: "2km", mountainHeight: "low", settlements: [], rivers: 2, lakes: 2,
      }).brief);
      assert.ok(brief, issues.join(", "));
      const terrain = createBriefTerrain(brief);
      for (const { surface } of terrain.courses) {
        surface.slice(1).forEach((y, i) => assert.ok(y <= surface[i]!, `uphill at seed ${seed}`));
      }
      for (const { min, max, polygon, surface } of terrain.lakes) {
        lakes++;
        for (let x = Math.floor(min[0] / 2) * 2 - 8; x <= max[0] + 8; x += 2) {
          for (let z = Math.floor(min[1] / 2) * 2 - 8; z <= max[1] + 8; z += 2) {
            const inside = lakeBedDistance(polygon, x, z);
            if (inside < 0 && inside >= -8) assert.ok(terrain.height(x, z) >= surface, `seed ${seed}: leak at ${x}, ${z}`);
          }
        }
      }
    }
    assert.ok(lakes > 0);
  });
}
