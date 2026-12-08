import assert from "node:assert/strict";
import { test } from "vitest";
import { decodeImpostorFrames, encodeImpostorFrames, frameRectShare, impostorFrameBounds, isEmptyFrameRect } from "./impostorBounds.ts";

/** An empty RGBA atlas of `views` × `views` frames, `layers` side by side, and a setter for one texel's alpha. */
function atlas(views: number, frameSize: number, layers = 1) {
  const size = views * frameSize, width = size * layers;
  const data = new Uint8Array(width * size * 4);
  const cover = (layer: number, i: number, j: number, x: number, y: number, alpha = 255) => {
    data[((j * frameSize + y) * width + layer * size + i * frameSize + x) * 4 + 3] = alpha;
  };
  return { data, cover };
}

test("impostorFrameBounds: a frame's covered texels, padded, in the frame plane", () => {
  const { data, cover } = atlas(2, 8);
  // Frame (1, 0): texels x 2..5, y 1..3.
  for (let y = 1; y <= 3; y += 1) for (let x = 2; x <= 5; x += 1) cover(0, 1, 0, x, y);
  const bounds = impostorFrameBounds(data, { views: 2, frameSize: 8, padTexels: 0 });
  assert.equal(bounds.length, 4);
  // Columns 2..5 -> edges 2 and 6 of 8: -0.5 .. 0.5; rows 1..3 -> edges 1 and 4: y 0.75 .. 0.
  assert.deepEqual(bounds[1]!.rect, { minX: -0.5, maxX: 0.5, minY: 0, maxY: 0.75 });
  for (const k of [0, 2, 3]) assert.ok(isEmptyFrameRect(bounds[k]!.rect), `frame ${k} empty`);
  // 1 × 0.75 of the 2 × 2 frame.
  assert.equal(frameRectShare(bounds[1]!.rect), 0.1875);

  const padded = impostorFrameBounds(data, { views: 2, frameSize: 8, padTexels: 1 });
  assert.deepEqual(padded[1]!.rect, { minX: -0.75, maxX: 0.75, minY: -0.25, maxY: 1 });
});

test("impostorFrameBounds: the pad never leaves the frame; faint texels below the cut do not count", () => {
  const { data, cover } = atlas(1, 8);
  cover(0, 0, 0, 0, 0);
  cover(0, 0, 0, 7, 7, 4);
  const [frame] = impostorFrameBounds(data, { views: 1, frameSize: 8, padTexels: 2, alphaCut: 8 });
  assert.deepEqual(frame!.rect, { minX: -1, maxX: -0.25, minY: 0.25, maxY: 1 });
});

test("impostorFrameBounds: every layer of a side-by-side atlas counts for the same frame", () => {
  const { data, cover } = atlas(2, 8, 2);
  cover(0, 0, 1, 1, 6); // wood, frame (0, 1)
  cover(1, 0, 1, 6, 2); // leaves, same frame
  const bounds = impostorFrameBounds(data, { views: 2, frameSize: 8, layers: 2, padTexels: 0 });
  assert.deepEqual(bounds[2]!.rect, { minX: -0.75, maxX: 0.75, minY: -0.75, maxY: 0.5 });
  assert.ok(isEmptyFrameRect(bounds[0]!.rect));
  assert.throws(() => impostorFrameBounds(data, { views: 2, frameSize: 8 }), /bytes/);
});

test("impostorFrameBounds: bands follow the silhouette and reach across their edge by the pad", () => {
  const { data, cover } = atlas(1, 16);
  // A narrow trunk (x 7..8) in the lower half, a wide crown (x 2..13) in rows 2..7.
  for (let y = 2; y <= 7; y += 1) for (let x = 2; x <= 13; x += 1) cover(0, 0, 0, x, y);
  for (let y = 8; y <= 15; y += 1) for (let x = 7; x <= 8; x += 1) cover(0, 0, 0, x, y);
  const [tight] = impostorFrameBounds(data, { views: 1, frameSize: 16, padTexels: 0, bands: 4 });
  assert.deepEqual(tight!.bands, [[-0.75, 0.75], [-0.75, 0.75], [-0.125, 0.125], [-0.125, 0.125]]);
  const [padded] = impostorFrameBounds(data, { views: 1, frameSize: 16, padTexels: 1, bands: 4 });
  // Band 2 (rows 8..11) now sees row 7 of the crown within its pad.
  assert.deepEqual(padded!.bands, [[-0.875, 0.875], [-0.875, 0.875], [-0.875, 0.875], [-0.25, 0.25]]);
  const { data: empty } = atlas(1, 16);
  assert.deepEqual(impostorFrameBounds(empty, { views: 1, frameSize: 16, bands: 2 })[0]!.bands, [null, null]);
});

test("encode / decodeImpostorFrames: texel edges round-trip exactly; empty and malformed tables", () => {
  const { data, cover } = atlas(2, 8);
  for (let y = 1; y <= 3; y += 1) for (let x = 2; x <= 5; x += 1) cover(0, 1, 0, x, y);
  const bounds = impostorFrameBounds(data, { views: 2, frameSize: 8, padTexels: 1 });
  const hex = encodeImpostorFrames(bounds, 8);
  // Frame (1, 0): columns 1..7 (edges 1, 7), rows 0..5 (edges 0, 5); the others empty.
  assert.equal(hex, "00000000" + "01070005" + "00000000" + "00000000");
  const rects = decodeImpostorFrames(hex, 2, 8)!;
  assert.deepEqual([...rects.subarray(4, 8)], [bounds[1]!.rect.minX, bounds[1]!.rect.maxX, bounds[1]!.rect.minY, bounds[1]!.rect.maxY]);
  assert.deepEqual([...rects.subarray(0, 4)], [0, 0, 0, 0], "an empty frame is the centre point");
  assert.equal(decodeImpostorFrames(hex, 3, 8), null, "wrong frame count");
  assert.equal(decodeImpostorFrames(hex.replace("0107", "zz07"), 2, 8), null, "not hex");
  assert.equal(decodeImpostorFrames(undefined, 2, 8), null);
  assert.throws(() => encodeImpostorFrames(bounds, 256), /byte/);
});
