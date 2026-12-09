import assert from "node:assert/strict";
import { test } from "vitest";
import { encodeImpostorFrames } from "../../engine/procgen/bake/impostorBounds.ts";
import { impostorRef, type ImpostorSlot } from "./plantFamilies.ts";

const legacySlot: ImpostorSlot = {
  albedo: "legacy-albedo", normal: "legacy-normal", views: 2, screenSize: 0.08,
};

test("uncropped legacy slots keep the full card; cropped slots use their frame table", () => {
  const legacy = impostorRef(legacySlot);
  assert.ok(legacy);
  assert.equal(legacy.frames, null);
  assert.equal(legacy.mipBias, 0);

  const frames = encodeImpostorFrames(Array.from({ length: 4 }, () => ({
    left: 32, right: 96, top: 16, bottom: 112,
  })), 128);
  const cropped = impostorRef({ ...legacySlot, frameSize: 128, frames, leafCutoff: 0.6, mipBias: -1 });
  assert.ok(cropped?.frames);
  assert.deepEqual(Array.from(cropped.frames), Array.from({ length: 4 }, () => [-0.5, 0.5, -0.75, 0.75]).flat());
  assert.equal(cropped.leafCutoff, 0.6);
  assert.equal(cropped.mipBias, -1);
});

test("a slot without both atlas texture references leaves the mesh LOD chain available", () => {
  assert.equal(impostorRef(undefined), null);
  assert.equal(impostorRef({ ...legacySlot, albedo: null }), null);
  assert.equal(impostorRef({ ...legacySlot, normal: null }), null);
});
