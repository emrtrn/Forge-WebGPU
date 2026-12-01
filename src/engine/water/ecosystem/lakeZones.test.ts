import assert from "node:assert/strict";
import { test as check } from "vitest";
import { defaultLakeZones, LAKE_ZONE_IDS, lakeZoneWeight, lakeZoneWeights, type LakeZoneBands } from "./lakeZones.ts";

check("default zones follow shore distance and depth, with overlapping surface and submerged bands", () => {
  const zones = defaultLakeZones(3);
  const at = (depth: number, distance: number) => lakeZoneWeights(zones, { depth, distance, slope: 2, shelter: 0.5 });
  assert.deepEqual(LAKE_ZONE_IDS, ["shore", "shallow", "surface", "submerged", "open"]);
  const shore = at(-0.3, -1), shallow = at(0.6, 0.2), surface = at(1.5, 1), open = at(6, 8);
  assert.deepEqual(shore, Float32Array.of(1, 0, 0, 0, 0));
  assert.equal(shallow[1], 1);
  assert.equal(surface[2], 1);
  assert.equal(surface[3], 1);
  assert.equal(open[1], 0);
  assert.equal(open[4], 1);
  for (const weights of [shore, shallow, surface, open]) assert.ok(weights.every(value => value >= 0 && value <= 1));
});

check("zone bands multiply smooth falloffs, leave infinity sides open and use hard edges at zero falloff", () => {
  const bands: LakeZoneBands = {
    depth: { min: -Infinity, max: 0, falloff: 1 },
    distance: { min: 0, max: Infinity, falloff: 0 },
    slope: { min: 0, max: 10, falloff: 10 },
    shelter: { min: 0.5, max: 1, falloff: 0.5 },
  };
  const point = { depth: -1000, distance: 1000, slope: 5, shelter: 0.75 };
  assert.equal(lakeZoneWeight({}, point), 1);
  assert.equal(lakeZoneWeight(bands, point), 1);
  assert.equal(lakeZoneWeight(bands, { ...point, distance: 0 }), 1);
  assert.equal(lakeZoneWeight(bands, { ...point, distance: -0.001 }), 0);
  assert.equal(lakeZoneWeight(bands, { ...point, depth: 0.5, slope: 15, shelter: 0.25 }), 0.125);
});

check("all zone weights can be written into a reusable output array in zone order", () => {
  const zones = defaultLakeZones(3);
  const point = { depth: 1.35, distance: 0.8, slope: 5, shelter: 0.75 };
  const out = new Float32Array(6).fill(-1);
  assert.equal(lakeZoneWeights(zones, point, out), out);
  assert.deepEqual(out.subarray(0, 5), Float32Array.from(LAKE_ZONE_IDS, id => lakeZoneWeight(zones[id], point)));
  assert.equal(out[5], -1);
});
