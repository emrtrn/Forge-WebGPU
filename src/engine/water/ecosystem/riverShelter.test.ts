import assert from "node:assert/strict";
import { test } from "vitest";
import type { Vec3 } from "../../../core/index.ts";
import { finishWork } from "../../work/cooperativeWork.ts";
import { buildRiverWaterRibbon } from "../riverRibbon.ts";
import { RiverHabitatFlag } from "./riverHabitat.ts";
import { riverHabitatSetSteps, sampleRiverSet, type RiverHabitatSet } from "./riverHabitatSet.ts";
import { riverFlowShelter } from "./riverShelter.ts";

type Ground = (x: number, z: number) => number | null;

function buildRiver(line: Vec3[], groundAt: Ground, width = 6, breakAt = -1) {
  const ribbon = buildRiverWaterRibbon({
    id: "brook", smooth: false,
    points: line.map((position, i) => ({ id: String(i), position, width, falloff: 0 })),
    segments: line.slice(1).map((_, i) => ({ id: "s" + i, startPointId: String(i), endPointId: String(i + 1) }))
      .filter((_, i) => i + 1 !== breakAt),
  }, { surfaceLevel: line[0]![1], widthScale: 1, sampleSpacing: 1, heightAt: groundAt, falls: { width: 1 } });
  return finishWork(riverHabitatSetSteps({ ribbon, origin: [0, 0, 0], groundAt, body: "brook", terrain: "land", version: 3 }));
}

function channel({ nose = false, reverse = false, rotated = false, ripple = false, hole = -Infinity, center = 12 } = {}) {
  const level = (x: number) => 12 - x / 8;
  const groundAt: Ground = (worldX, worldZ) => {
    const x = rotated ? worldZ : worldX, z = rotated ? -worldX : worldZ;
    if (x === hole) return null;
    const protrusion = nose ? Math.max(0, 3 - Math.max(0, Math.abs(x - 24) - 2)) : 0;
    const bed = Math.max(Math.abs(z - center) - 4, z - center - 4 + protrusion) / 2;
    return level(x) + bed + (ripple ? 0.06 * Math.sin(x) : 0);
  };
  const line = (reverse ? [80, -16] : [-16, 80]).map((x): Vec3 =>
    rotated ? [-center, level(x), x] : [x, level(x), center]);
  return buildRiver(line, groundAt);
}

function shelter(set: RiverHabitatSet) {
  const sampleAt = (x: number, z: number) => sampleRiverSet(set, x, z);
  return (x: number, z: number) => riverFlowShelter(sampleAt, x, z);
}

test("sloping straight channels are open at both banks and in the middle, even with small ripples", () => {
  for (const set of [channel(), channel({ ripple: true })]) {
    const read = shelter(set);
    for (const x of [12, 20.5, 32, 40.25]) {
      for (const z of [7.5, 8, 8.5, 9, 12, 15, 15.5, 16, 16.5]) {
        assert.equal(read(x, z), 0, `${x}, ${z}`);
      }
    }
  }
});

test("a right-bank headland shelters its downstream margin and the effect fades with distance", () => {
  const set = channel({ nose: true }), read = shelter(set);
  assert.ok(!(sampleRiverSet(set, 29, 16.5)!.flags & RiverHabitatFlag.wet));
  assert.ok(read(29, 16.5) > 0.8, "the dry margin probes the water in front of it");
  assert.equal(read(19, 15.5), 0);
  assert.equal(read(29, 8.5), 0);
  assert.equal(read(29, 12), 0);
  assert.equal(read(29, 15.5), 1);
  assert.equal(read(32, 15.5), 10 / 21);
  assert.equal(read(35, 15.5), 3 / 21);
  assert.equal(read(38, 15.5), 0);
});

test("reversing the flow changes the sheltered side and rotating the world preserves shelter", () => {
  const read = shelter(channel({ nose: true }));
  const reversed = shelter(channel({ nose: true, reverse: true }));
  const rotated = shelter(channel({ nose: true, rotated: true }));
  assert.ok(reversed(19, 15.5) > 0.8);
  assert.equal(reversed(29, 15.5), 0);
  assert.equal(reversed(19, 8.5), 0);
  for (const x of [19, 24, 29, 32, 35, 38]) {
    for (const z of [8.5, 12, 15, 15.5, 16.5]) {
      assert.equal(rotated(-z, x), read(x, z));
    }
  }
});

test("unknown, fall and contested samples are rejected before probing the surroundings", () => {
  const hole = channel({ nose: true, hole: 29 });
  const waterfall = buildRiver([[0, 8, 8], [10, 8, 8], [13, 2, 8], [30, 2, 8]],
    (x, z) => Math.max(0, 6 - (2 / 3) * Math.max(0, x - 10) ** 2) + Math.abs(z - 8), 4);
  const crossing = buildRiver([[0, 4, 8], [24, 4, 8], [12, 2, 24], [12, 2, 0]], () => 0, 2, 2);
  for (const [set, x, z, flag] of [
    [hole, 29, 15, RiverHabitatFlag.unknown],
    [waterfall, 12, 8, RiverHabitatFlag.fall],
    [crossing, 12, 8, RiverHabitatFlag.contested],
  ] as const) {
    const sample = sampleRiverSet(set, x, z);
    assert.ok(sample && sample.flags & flag);
    let calls = 0;
    assert.equal(riverFlowShelter((x, z) => {
      calls++;
      return sampleRiverSet(set, x, z);
    }, x, z), 0);
    assert.equal(calls, 1);
  }
});

test("upstream sampling stops at missing patches and unknown terrain", () => {
  const set = channel({ nose: true });
  assert.ok(shelter(set)(33, 15) > 0);
  const patches = new Map(set.patches);
  patches.delete("0_0");
  const incomplete = { ...set, patches };
  assert.equal(sampleRiverSet(incomplete, 29, 15), null);
  assert.equal(shelter(incomplete)(29, 15), 0);
  assert.equal(shelter(incomplete)(33, 15), 0);

  const hole = channel({ nose: true, hole: 31 });
  assert.ok(sampleRiverSet(hole, 31.5, 15)!.flags & RiverHabitatFlag.unknown);
  assert.equal(shelter(hole)(33, 15), 0);
});

test("a shorter inward probe can recover wet ground just outside a missing patch", () => {
  for (const center of [28.5, 28]) {
    const set = channel({ nose: true, center });
    assert.ok(shelter(set)(31, 33) > 0);
    const patches = new Map(set.patches);
    patches.delete("0_0");
    assert.equal(shelter({ ...set, patches })(31, 33), center === 28.5 ? 15 / 21 : 0);
  }
});
