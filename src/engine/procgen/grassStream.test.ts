import assert from "node:assert/strict";
import { test } from "vitest";
import { generateGrass } from "./grass.ts";
import { streamForms } from "./grassStream.ts";
import { meshBounds } from "./mesh.ts";

test("stream shoots share their root and downstream silhouette across both detail levels", () => {
  for (const form of Object.keys(streamForms) as (keyof typeof streamForms)[]) {
    const shape = { form, height: 0.32, width: 0.1, shoots: 6, bladeCount: 9, bend: 0.93, youngShoots: 0.2 };
    const pair = generateGrass(shape, 7);
    assert.deepEqual(pair, generateGrass(shape, 7));
    assert.ok(pair[1].mesh.indices.length < pair[0].mesh.indices.length);
    for (const { mesh } of pair) {
      const { min, max } = meshBounds(mesh);
      assert.ok(mesh.positions.every(Number.isFinite) && mesh.normals.every(Number.isFinite));
      assert.ok(Math.abs(min[1]) < 0.004 && max[0] > -min[0]);
      if (form === "crowfoot") {
        assert.ok(max[1] > shape.height && max[0] > 0.65);
        assert.ok(mesh.indices.length / 3 < 1800);
      }
    }
  }
});
