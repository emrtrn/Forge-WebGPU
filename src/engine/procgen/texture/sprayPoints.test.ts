import assert from "node:assert/strict";
import { test } from "vitest";
import { normalizeCrownParams } from "../tree/crown/crownParams.ts";
import { bakeSprayPoints } from "./sprayPoints.ts";
import { bakeSprayAtlas, SPRAY_CUT } from "./sprayTexture.ts";

const seed = 37;
const spray = normalizeCrownParams({ spray: { length: 0.5, aspect: 0.87, leafShape: "ovate", textureSize: 128 } }).spray;
const atlas = bakeSprayAtlas(spray, seed);
const blossom = { ...spray, blossom: { density: 0.2, size: 0.018, cluster: 7 } };

test("sprays without dots keep just their leaf atlas; adding dots does not change its bytes", () => {
  assert.equal(bakeSprayPoints(spray, seed, atlas), null);
  assert.deepEqual(bakeSprayAtlas(blossom, seed), atlas);
});

test("blossom coverage is deterministic, clipped to the spray, and reaches the requested share", () => {
  const points = bakeSprayPoints(blossom, seed, atlas);
  assert.ok(points);
  assert.equal(points.size, atlas.size / 2);
  assert.deepEqual(bakeSprayPoints(blossom, seed, atlas), points);

  let covered = 0, painted = 0, eyes = 0;
  for (let y = 0; y < points.size; y++) for (let x = 0; x < points.size; x++) {
    const i: number = (y * points.size + x) * 4;
    const source = (2 * y * atlas.size + 2 * x) * 4 + 3, next = source + atlas.size * 4;
    const alpha = (atlas.rgba[source]! + atlas.rgba[source + 4]! + atlas.rgba[next]! + atlas.rgba[next + 4]!) / 1020;
    const petals: number = points.rgba[i]!;
    if (alpha >= SPRAY_CUT) covered++;
    if (petals >= 128) painted++;
    if (points.rgba[i + 3]! < 255) eyes++;
    assert.equal(points.rgba[i + 1], 0);
    if (alpha < 0.01) assert.equal(petals, 0);
    if (petals === 0) {
      assert.equal(points.rgba[i + 2], 128);
      assert.equal(points.rgba[i + 3], 255);
    }
  }
  assert.ok(eyes > 0);
  assert.ok(Math.abs(painted / covered - blossom.blossom.density) < 0.025, `covered share: ${painted / covered}`);
});

test("a fruit-only spray has berry coverage and no petals or eyes", () => {
  const points = bakeSprayPoints({ ...spray, fruit: { density: 0.1, size: 0.012, cluster: 2 } }, seed, atlas);
  assert.ok(points);
  let berries = 0;
  for (let i = 0; i < points.rgba.length; i += 4) {
    assert.equal(points.rgba[i], 0);
    assert.equal(points.rgba[i + 3], 255);
    if (points.rgba[i + 1]! >= 128) berries++;
  }
  assert.ok(berries > 0);
});
