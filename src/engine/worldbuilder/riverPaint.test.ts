import { expect, test } from "vitest";
import { ROCK_FAMILY_NAMES, RIVER_PEBBLES } from "./rockFamilies.ts";
import { riverPaintAt, riverPebbleRules } from "./riverPaint.ts";
import type { RiverShapeRow } from "./riverShape.ts";

// A cut bank on the right (scarp .8 m wide), a gravel bar behind the shore on the left.
const row: RiverShapeRow = {
  distance: 0, leftLip: -14, leftToe: -10, leftShore: -5, rightShore: 9, rightToe: 8.4, rightLip: 9.2,
  leftCrest: .4, leftBack: .2, rightCrest: 0, rightBack: 0, axis: 4, deep: 1, isle: 0, isleHalf: 0, isleTop: 0, hold: 0,
};

/** Mean shares along 400 m of bank: the noise breaks every edge, so one point says little. */
function mean(across: number, rise: number) {
  const sum = { gravel: 0, sand: 0, earth: 0 };
  for (let z = 0; z < 400; z++) {
    const share = riverPaintAt(row, across, z, across, rise, 7);
    expect(share.gravel + share.sand + share.earth).toBeLessThanOrEqual(1 + 1e-9);
    for (const key of ["gravel", "sand", "earth"] as const) sum[key] += share[key] / 400;
  }
  return sum;
}

test("the bed and the bar are gravel, the waterline has sand, the cut bank shows earth, the land beyond keeps its paint", () => {
  const bar = mean(-7, .35), line = mean(-5, .02), bed = mean(2, -.6), scarp = mean(8.9, .5);
  expect(bar.gravel).toBeGreaterThan(.75);
  expect(bed.gravel).toBeGreaterThan(.85);
  expect(line.sand).toBeGreaterThan(bar.sand + .15);
  expect(scarp.earth).toBeGreaterThan(.6);
  for (const beyond of [mean(11.5, 1.2), mean(-17, 1)]) expect(beyond).toEqual({ gravel: 0, sand: 0, earth: 0 });
  expect(riverPaintAt(row, 3, 5, -7, .3, 7)).toEqual(riverPaintAt(row, 3, 5, -7, .3, 7));
});

test("loose stones share one stand on the gravel, whatever the rock", () => {
  for (const family of ROCK_FAMILY_NAMES) {
    const rules = riverPebbleRules(RIVER_PEBBLES[family], 4);
    expect(new Set(rules.map(({ foliageTypeId }) => foliageTypeId)).size).toBe(RIVER_PEBBLES[family].length);
    expect(new Set(rules.map(({ seed, density, layerId }) => `${seed}/${density}/${layerId}`)).size).toBe(1);
    expect(rules.map(({ stand }) => [stand!.from, stand!.to])).toEqual(rules.length === 1 ? [[0, 1]] : [[0, .8], [.8, 1]]);
  }
  expect(riverPebbleRules([], 4)).toEqual([]);
});
