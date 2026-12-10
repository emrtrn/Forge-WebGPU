import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { MAX_GEOLOGY_LANDFORMS, normalizeTerrainGeology, type GeologyGully, type TerrainGeology } from "../terrain/terrainGeology.ts";
import { createBriefTerrain } from "./briefTerrain.ts";
import { benchFootprint, prepareBench } from "./geologyBench.ts";
import { planGeologyLandforms, shapeBriefTerrain } from "./geologyLandforms.ts";
import { normalizeGeologyProfile, worldGeologySelection } from "./geologyProfile.ts";
import { planTerrainGeology } from "./geologySurface.ts";
import { oceanLandDistance } from "./island.ts";
import { randomWorldBrief } from "./randomWorld.ts";
import { normalizeWorldBrief } from "./worldBrief.ts";

const worlds = [
  { landform: "coast", seed: 1203, selection: worldGeologySelection("rugged", "granite") },
  { landform: "valley", seed: 37687, selection: worldGeologySelection("terraced", "sandstone") },
] as const;

function fixture({ landform, seed, selection }: (typeof worlds)[number]) {
  const { brief: raw } = randomWorldBrief({
    id: landform, name: landform, size: "1km", mountainHeight: "medium", landform, seed, cover: "meadow",
    settlements: [], roads: "between", lakes: 0, rivers: 0, seaSide: "west", geology: selection,
  });
  const { brief, issues } = normalizeWorldBrief(raw);
  assert.deepEqual(issues, []);
  assert.ok(brief);
  const file = new URL(`../../../${selection.profile.slice(7)}`, import.meta.url);
  const profile = normalizeGeologyProfile(JSON.parse(readFileSync(file, "utf8")).data);
  const terrain = createBriefTerrain(brief);
  const geology = planTerrainGeology(brief, terrain, profile)!;
  return { brief, profile, terrain, geology };
}

for (const world of worlds) {
  test(`${world.landform} landforms repeat, terrace the slopes and drain downhill`, () => {
    const { brief, profile, terrain, geology } = fixture(world);
    const forms = geology.landforms!;
    assert.deepEqual(forms, planGeologyLandforms(brief, terrain, profile, world.selection, geology.seed));
    assert.deepEqual(normalizeTerrainGeology(geology), geology);
    const benches = forms.filter((form) => form.kind === "bench");
    const gullies = forms.filter((form) => form.kind === "gully");
    assert.ok(benches.length && gullies.length);
    assert.ok(forms.every((form, i) => i === 0 || form.priority <= forms[i - 1]!.priority));

    const shaped = shapeBriefTerrain(brief, terrain, geology);
    assert.equal(shaped.ground, terrain.ground);
    const samePoint = (a: readonly number[], b: readonly number[]): boolean => a[0] === b[0] && a[1] === b[1];
    let joins = 0;
    for (const [index, { points }] of gullies.entries()) {
      const toe = points.at(-1)!;
      const join = gullies.slice(0, index).flatMap(({ points }) => points).find(({ at }) => samePoint(at, toe.at));
      if (join) {
        assert.ok(Math.abs(join.depth - toe.depth) < 0.15, "tributary and stem share a bed at the join");
        joins += 1;
      }
      let last = shaped.height(...points[0]!.at);
      for (let i = 1; i < points.length; i += 1) {
        const a = points[i - 1]!, b = points[i]!;
        assert.ok(b.halfWidth >= a.halfWidth - 1e-9, "gully width grows with contributing area");
        const [x, z] = a.at, [nx, nz] = b.at;
        const steps = Math.ceil(Math.hypot(nx - x, nz - z) / 2);
        for (let j = 1; j <= steps; j += 1) {
          const height = shaped.height(x + (nx - x) * j / steps, z + (nz - z) * j / steps);
          assert.ok(height <= last + 0.15, "the gully bed drains downstream");
          last = height;
        }
      }
    }
    assert.ok(joins > 0);
    assert.ok(gullies.some(({ points }) => points.at(-1)!.halfWidth > points[0]!.halfWidth + 0.5));

    const benched = shapeBriefTerrain(brief, terrain, { ...geology, landforms: benches });
    let terraced = 0;
    for (const bench of benches) {
      const { c, s, patch, sample } = prepareBench(benchFootprint(bench), terrain.height);
      const { center: [x, z], radii: [contour, across] } = bench;
      let hasTread = false, hasRiser = false;
      for (let v = -0.6 * contour; v <= 0.6 * contour; v += 10) {
        for (let u = -0.6 * across; u <= 0.6 * across; u += 2) {
          const px = x + c * u - s * v, pz = z + s * u + c * v;
          patch.sample(px, pz, sample);
          const grade = Math.hypot(sample[1]!, sample[2]!);
          const slope = Math.atan(grade) * 180 / Math.PI;
          if (slope < bench.slope[0] + 3 || slope > bench.slope[1]) continue;
          const dx = sample[1]! / grade, dz = sample[2]! / grade;
          const rise = Math.abs(benched.height(px + dx, pz + dz) - benched.height(px - dx, pz - dz));
          hasTread ||= rise < 2 * grade * 0.6;
          hasRiser ||= rise > 2 * grade * 1.5;
        }
      }
      if (hasTread && hasRiser) terraced += 1;
    }
    assert.ok(terraced > benches.length / 2);

    const coarse = { ...brief, terrain: { ...brief.terrain, spacing: 16 } };
    assert.deepEqual(planGeologyLandforms(coarse, terrain, profile, world.selection, geology.seed), []);
    assert.equal(shapeBriefTerrain(brief, terrain, undefined), terrain);
    assert.equal(shapeBriefTerrain(brief, terrain, { ...geology, landforms: [] }), terrain);
    const oldProfile = normalizeGeologyProfile({
      ...profile, version: 1, characters: Object.fromEntries(Object.entries(profile.characters)
        .map(([key, { landforms: _, ...paint }]) => [key, paint])),
    });
    const v1 = { ...brief, geology: { ...world.selection, profileVersion: 1, generatorVersion: 1 as const } };
    assert.equal(shapeBriefTerrain(v1, terrain, planTerrainGeology(v1, terrain, oldProfile)), terrain);
    assert.throws(() => planGeologyLandforms(brief, terrain, oldProfile, world.selection, geology.seed), /generator 2 requires landforms/);
  });
}

function gully(...line: GeologyGully["points"][number]["at"][]): GeologyGully {
  return { kind: "gully", priority: 1, points: line.map((at) => ({ at, halfWidth: 8, depth: 3 })) };
}

test("shaping fades to zero on the beach and on reserved ground even inside a footprint", () => {
  const coast = fixture(worlds[0]);
  const ocean = coast.terrain.ocean!;
  const acrossShore = gully([-500, 0], [500, 0]);
  const shapedCoast = shapeBriefTerrain(coast.brief, coast.terrain, { ...coast.geology, landforms: [acrossShore] });
  let wet = 0, beach = 0, farInland = 0;
  for (let x = -470; x <= 470; x += 1) {
    const distance = oceanLandDistance(ocean, x, 0);
    const base = coast.terrain.height(x, 0), shaped = shapedCoast.height(x, 0);
    if (ocean.distance(x, 0) < 0) wet += 1;
    else if (distance <= 8) beach += 1;
    if (distance <= 8) assert.equal(shaped, base);
    if (distance >= 20) {
      farInland += 1;
      assert.equal(shaped, base - 3);
    }
  }
  assert.ok(wet && beach && farInland);

  const { brief, issues } = normalizeWorldBrief({
    schema: 1, type: "worldBrief", id: "clearance", seed: 2,
    area: { west: -500, east: 500, south: -500, north: 500 },
    terrain: { id: "ground", name: "Ground", tileQuads: 64, spacing: 2, heightRange: [-20, 100] },
    settlements: [{ id: "town", type: "hamlet", center: [-280, 0] }],
    roads: {
      nodes: [{ id: "a", at: [-100, 70], kind: "end" }, { id: "b", at: [0, 70], kind: "end" }],
      edges: [{ id: "ab", from: "a", to: "b", corridor: [[-50, 0]], roadClass: "track" }],
    },
    water: [
      { id: "river", kind: "river", line: [[60, 90], [60, -90]], width: 8, bedDepth: 2, surfaceDepth: 1 },
      { id: "lake", kind: "lake", polygon: [[170, -25], [220, -25], [220, 25], [170, 25]] },
    ],
    landmarks: [{ id: "pad", role: "marker", at: [320, 0], pad: { size: [30, 40], falloff: 10 } }],
  });
  assert.deepEqual(issues, []);
  assert.ok(brief);
  const terrain = createBriefTerrain(brief);
  const saved: TerrainGeology = {
    ...coast.geology, offset: [0, 20], landforms: [gully([-500, -20], [500, -20])],
  };
  const shaped = shapeBriefTerrain(brief, terrain, saved);
  // Settlement margin, corridor bend, river bank, lake ring, pad falloff and world edge.
  for (const x of [-490, -125, -49, 75, 233, 353, 490]) assert.equal(shaped.height(x, 0), terrain.height(x, 0), `protected ground at ${x}`);
  assert.equal(shaped.height(410, 0), terrain.height(410, 0) - 3);
  assert.equal(shaped.height(410, -20), terrain.height(410, -20));
});

test("terrain geology rejects malformed or oversized stored landforms", () => {
  const { geology } = fixture(worlds[1]);
  const [bench] = geology.landforms!;
  assert.ok(bench?.kind === "bench");
  const channel = gully([0, 0], [4, 0]);
  for (const invalid of [
    [{ ...bench, kind: "cliff" }],
    [{ ...bench, radii: [Infinity, 2] }],
    [{ ...bench, step: 0 }],
    [{ ...bench, slope: [32, 6] }],
    [{ ...bench, smooth: NaN }],
    [{ ...bench, unknown: true }],
    [{ ...channel, points: Array(257).fill(channel.points[0]) }],
    [{ ...channel, points: [{ at: [0, 0], halfWidth: -1, depth: 3 }, channel.points[1]] }],
    Array(MAX_GEOLOGY_LANDFORMS + 1).fill(bench),
  ]) assert.throws(() => normalizeTerrainGeology({ ...geology, landforms: invalid }), /geology landform|geology bench|geology gully/);
});
