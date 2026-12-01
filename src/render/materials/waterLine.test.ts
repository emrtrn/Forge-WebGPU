import assert from "node:assert/strict";
import { test } from "vitest";
import { NO_WATER_LEVEL, trackWaterLines, waterLineTable } from "./waterLine.ts";

test("the water line table follows a world's lakes: shore bounds with a margin and the level, cleared when untracked", () => {
  let lakes: { input: { level: number; shore: Float32Array } }[] = [{ input: { level: 6.3, shore: Float32Array.of(10, 20, 30, 20, 30, 40, 10, 40) } }];
  const listeners = new Set<() => void>();
  const untrack = trackWaterLines({ all: () => lakes, subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); } });
  const { bounds, levels } = waterLineTable();
  assert.deepEqual(bounds[0]!.toArray(), [6, 16, 34, 44]);
  assert.equal(levels[0]!.x, 6.3);
  assert.equal(levels[1]!.x, NO_WATER_LEVEL);
  lakes = [...lakes, { input: { level: 8, shore: Float32Array.of(100, 100, 120, 110) } }];
  for (const listener of listeners) listener();
  assert.equal(levels[1]!.x, 8);
  untrack();
  assert.equal(levels[0]!.x, NO_WATER_LEVEL);
  assert.ok(bounds[0]!.x > bounds[0]!.z, "an empty slot holds no point");
  assert.equal(listeners.size, 0);
});
