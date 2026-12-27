import assert from "node:assert/strict";
import { test } from "vitest";
import { generateFoliageCell } from "../../foliage/proceduralFoliage.ts";
import { normalizeFoliageTypeParams } from "../../foliage/foliageTypeParams.ts";
import { riverEcosystemRules } from "./riverEcosystemRules.ts";
import { ecosystem, grass, surface } from "./riverTestFixture.ts";

test("rooted flowers follow the current and fit the water column without shrinking at the edge", () => {
  const rule = riverEcosystemRules("brook", ecosystem, [{ ...grass, id: "flowers", zone: "margin",
    alignToFlow: true, streamHeight: 0.32, edgeScale: 0.6 }]).rules[0]!.rule;
  const type = normalizeFoliageTypeParams({ randomYaw: true, alignToNormal: false,
    scaleMin: [0.8, 0.8, 0.8], scaleMax: [1.22, 1.22, 1.22] });
  const grow = (flowX: number, flowZ: number, depth = 0.3, channelMargin = 1) => generateFoliageCell(rule, type, {
    ...surface, heightAt: () => 2, water: () => ({ level: 2 + depth, distance: 0.6, shelter: 0, flowX, flowZ, channelMargin }),
  }, { cellX: 0, cellZ: 0, cellSize: 16, keepFraction: 1 });
  for (const [fx, fz] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
    const { count, matrices: m } = grow(fx, fz);
    assert.ok(count > 0);
    for (let j = 0; j < count * 16; j += 16) {
      assert.ok((m[j]! * fx + m[j + 2]! * fz) / m[j + 5]! > 0.995);
      assert.ok(Math.abs(m[j + 13]! + 0.32 * m[j + 5]! - 2.3) < 1e-6);
    }
  }
  assert.equal(grow(0, 0).count, 0);
  assert.equal(grow(1, 0, 0.18).count, 0);
  assert.equal(grow(1, 0, 0.43).count, 0);
  assert.equal(grow(1, 0, 0.3, -1).count, 0);
});
