// The impostor cache's key (impostorCache.ts): a cached atlas is read back only for the same bake.
import { test } from "vitest";
import assert from "node:assert/strict";
import { IMPOSTOR_CROP } from "../../engine/procgen/bake/impostorAtlas.ts";
import type { BakeSurface } from "../../engine/procgen/bake/rasterizer.ts";
import { impostorBakeKey } from "./impostorCache.ts";

const OPTIONS = { views: 8, frameSize: 128, layers: 1, supersample: 2, dilate: 4 };

function surface(): BakeSurface {
  return {
    mesh: { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), indices: new Uint32Array([0, 1, 2]) },
    uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
    texture: { width: 1, height: 1, rgba: new Uint8Array([10, 20, 30, 255]) },
    color: [1, 1, 1], alphaTest: 0.5, layer: 0, doubleSided: true,
  };
}

test("the impostor cache key is stable for one bake and changes with any of its inputs", () => {
  const key = impostorBakeKey([surface()], OPTIONS);
  assert.equal(impostorBakeKey([surface()], { ...OPTIONS }), key);
  const moved = surface();
  moved.mesh.positions[4] = 0.5;
  const painted = surface();
  painted.texture!.rgba[1] = 21;
  assert.notEqual(impostorBakeKey([moved], OPTIONS), key);
  assert.notEqual(impostorBakeKey([painted], OPTIONS), key);
  assert.notEqual(impostorBakeKey([{ ...surface(), alphaTest: 0.4 }], OPTIONS), key);
  assert.notEqual(impostorBakeKey([{ ...surface(), doubleSided: false }], OPTIONS), key);
  assert.notEqual(impostorBakeKey([surface()], { ...OPTIONS, frameSize: 64 }), key);
  assert.notEqual(impostorBakeKey([surface(), surface()], OPTIONS), key);
});

test("a cropped imported model bake cannot reuse an uncropped atlas", () => {
  const surfaces = [surface()];
  const cropped = impostorBakeKey(surfaces, { ...OPTIONS, crop: IMPOSTOR_CROP });
  assert.notEqual(cropped, impostorBakeKey(surfaces, OPTIONS));
  assert.equal(cropped, impostorBakeKey(surfaces, { ...OPTIONS, crop: { ...IMPOSTOR_CROP } }));
  assert.notEqual(cropped, impostorBakeKey(surfaces, {
    ...OPTIONS, crop: { ...IMPOSTOR_CROP, gutter: IMPOSTOR_CROP.gutter + 1 },
  }));
});
