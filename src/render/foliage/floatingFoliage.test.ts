import assert from "node:assert/strict";
import { test } from "vitest";
import { lakeWaveParameters, lakeWaveTime } from "../../engine/water/lakeWaves.ts";
import { LAKE_SURFACE_WAVE_DEFAULTS } from "../../engine/water/lakePlacement.ts";
import type { LakeShape } from "../../engine/water/ecosystem/lakeShapes.ts";
import { createFloatingWaves } from "./floatingFoliage.ts";

const shape = (lake: string, level: number, x: number, waves: boolean): LakeShape => ({
  lake: lake as LakeShape["lake"], terrain: "t" as LakeShape["terrain"], version: 1,
  input: { min: [x, 5], nx: 10, nz: 8, spacing: 2, heights: new Float32Array(99), level, wet: new Uint8Array(160), shore: new Float32Array(0) },
  ...(waves ? { waves: { parameters: lakeWaveParameters({ ...LAKE_SURFACE_WAVE_DEFAULTS, surfaceWavePeriod: 3 + level }, x + 9, 13), origin: [x + 9, 13] as const } } : {}),
});

test("the floating table holds the lakes with waves: grid box, level, height, shore depth, anchor, components, clock", () => {
  let lakes = [shape("a", 6, 100, true), shape("still", 7, 300, false), shape("b", 9, 500, true)];
  const listeners = new Set<() => void>();
  const waves = createFloatingWaves({ all: () => lakes, subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); } });
  const { table } = waves;
  assert.deepEqual(table[0]!.toArray(), [100, 5, 120, 21]);
  assert.deepEqual(table[1]!.toArray().slice(0, 3), [6, 0.02, 0.5]);
  assert.deepEqual(table[2]!.toArray().slice(0, 2), [109, 13]);
  assert.deepEqual(table[3]!.toArray(), [...lakes[0]!.waves!.parameters.components[0]!]);
  assert.equal(table[6]!.x, 500, "the still lake takes no slot");
  lakes[0]!.iceAmount = 0.5;
  waves.update(47.5, null);
  assert.equal(table[2]!.z, 0, "a live freeze stops the ride without a shape notification");
  assert.equal(table[8]!.z, 1, "the other lake keeps moving");
  assert.equal(table[1]!.w, lakeWaveTime(47.5, lakes[0]!.waves!.parameters));
  assert.equal(table[7]!.w, lakeWaveTime(47.5, lakes[2]!.waves!.parameters));
  lakes = [lakes[2]!];
  for (const listener of listeners) listener();
  assert.equal(table[0]!.x, 500);
  waves.dispose();
  assert.equal(listeners.size, 0);
});
