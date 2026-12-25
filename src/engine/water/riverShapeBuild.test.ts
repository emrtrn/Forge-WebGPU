import assert from "node:assert/strict";
import { test } from "vitest";
import { createLakeFixture } from "./lakeTestFixture.ts";
import { prepareRiverShape } from "./riverShapeBuild.ts";
import { RIVER_SURFACE_TRIANGLES } from "./riverSurface.ts";

test("a wide river coarsens and only an ocean mouth holds the authored width", () => {
  const { def } = createLakeFixture();
  const build = prepareRiverShape(def, {
    id: "river", coordinateSpace: "world", smooth: false,
    points: [0, 1100].map((x, i) => ({ id: String(i), position: [x, 12, 0], width: 32, falloff: 0 })),
    segments: [{ id: "end", startPointId: "0", endPointId: "1" }],
  }, { widthScale: 1, surfaceOffset: 0.5, localFlow: true, waterfalls: { enabled: false, width: 1 } });
  const bed = (_x: number, z: number) => Math.abs(z) >= 34 ? 13 : 11;
  const shape = build(true, bed)!;
  assert.deepEqual(shape.origin, [0, 10, 0]);
  assert.equal(shape.ribbon.bedDepths[0], 1.5);
  assert.equal(Math.abs(shape.ribbon.lateralOffsets[0]!), 32);
  assert.ok(shape.ribbon.indices.length / 3 <= RIVER_SURFACE_TRIANGLES);
  assert.equal(Math.abs(build(false, bed)!.ribbon.lateralOffsets[0]!), 34);
  assert.equal(build(false, () => 13), null);
});
