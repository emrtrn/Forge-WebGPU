import assert from "node:assert/strict";
import { test } from "vitest";
import {
  cropTexelRect, decodeImpostorFrames, encodeImpostorFrames, frameRectShare, impostorTexelRects, texelRectToPlane,
} from "./impostorBounds.ts";

/** An empty RGBA atlas of `views` × `views` frames, `layers` side by side, and a setter for one texel's alpha. */
function atlas(views: number, frameSize: number, layers = 1) {
  const size = views * frameSize, width = size * layers;
  const data = new Uint8Array(width * size * 4);
  const cover = (layer: number, i: number, j: number, x: number, y: number, alpha = 255) => {
    data[((j * frameSize + y) * width + layer * size + i * frameSize + x) * 4 + 3] = alpha;
  };
  return { data, cover };
}

test("impostorTexelRects: a frame's covered texels, padded, and in the frame plane", () => {
  const { data, cover } = atlas(2, 8);
  // Frame (1, 0): texels x 2..5, y 1..3.
  for (let y = 1; y <= 3; y += 1) for (let x = 2; x <= 5; x += 1) cover(0, 1, 0, x, y);
  const rects = impostorTexelRects(data, { views: 2, frameSize: 8, padTexels: 0 });
  assert.equal(rects.length, 4);
  assert.deepEqual(rects[1], { left: 2, right: 6, top: 1, bottom: 4 });
  for (const k of [0, 2, 3]) assert.equal(rects[k], null, `frame ${k} empty`);
  // Columns 2..5 -> -0.5 .. 0.5; rows 1..3 -> y 0.75 .. 0; 1 × 0.75 of the 2 × 2 frame.
  const plane = texelRectToPlane(rects[1]!, 8);
  assert.deepEqual(plane, { minX: -0.5, maxX: 0.5, minY: 0, maxY: 0.75 });
  assert.equal(frameRectShare(plane), 0.1875);
  assert.deepEqual(impostorTexelRects(data, { views: 2, frameSize: 8, padTexels: 1 })[1], { left: 1, right: 7, top: 0, bottom: 5 });
});

test("impostorTexelRects: the pad never leaves the frame; faint texels below the cut do not count", () => {
  const { data, cover } = atlas(1, 8);
  cover(0, 0, 0, 0, 0);
  cover(0, 0, 0, 7, 7, 4);
  assert.deepEqual(impostorTexelRects(data, { views: 1, frameSize: 8, padTexels: 2, alphaCut: 8 })[0], { left: 0, right: 3, top: 0, bottom: 3 });
});

test("impostorTexelRects: every layer of a side-by-side atlas counts for the same frame", () => {
  const { data, cover } = atlas(2, 8, 2);
  cover(0, 0, 1, 1, 6); // wood, frame (0, 1)
  cover(1, 0, 1, 6, 2); // leaves, same frame
  const rects = impostorTexelRects(data, { views: 2, frameSize: 8, layers: 2, padTexels: 0 });
  assert.deepEqual(rects[2], { left: 1, right: 7, top: 2, bottom: 7 });
  assert.equal(rects[0], null);
  assert.throws(() => impostorTexelRects(data, { views: 2, frameSize: 8 }), /bytes/);
});

test("cropTexelRect: leaves the gutter empty once the crop fills the frame, on texel edges, within the frame", () => {
  // 64 texels wide in a 128 frame; gutter 8 of 128 cropped texels -> 64 / (1 - 16 / 128) = 73.1 wide.
  const crop = cropTexelRect({ left: 32, right: 96, top: 10, bottom: 110 }, 128, 8);
  assert.deepEqual(crop, { left: 27, right: 101, top: 2, bottom: 118 });
  // The covered part keeps >= 8 cropped texels to every edge.
  assert.ok(((32 - crop.left) / (crop.right - crop.left)) * 128 >= 8);
  assert.ok(((crop.bottom - 110) / (crop.bottom - crop.top)) * 128 >= 8);
  // Near the frame's edge it clamps.
  assert.deepEqual(cropTexelRect({ left: 0, right: 128, top: 2, bottom: 40 }, 128, 8), { left: 0, right: 128, top: 0, bottom: 43 });
});

test("encode / decodeImpostorFrames: texel edges round-trip exactly; empty and malformed tables", () => {
  const rects = [null, { left: 1, right: 7, top: 0, bottom: 5 }, null, null];
  const hex = encodeImpostorFrames(rects, 8);
  assert.equal(hex, "000000000000" + "001007000005" + "000000000000" + "000000000000");
  const table = decodeImpostorFrames(hex, 2, 8)!;
  const plane = texelRectToPlane(rects[1]!, 8);
  assert.deepEqual([...table.subarray(4, 8)], [plane.minX, plane.maxX, plane.minY, plane.maxY]);
  assert.deepEqual([...table.subarray(0, 4)], [0, 0, 0, 0], "an empty frame is the centre point");
  assert.equal(decodeImpostorFrames(hex, 3, 8), null, "wrong frame count");
  assert.equal(decodeImpostorFrames(hex.replace("001007", "zz1007"), 2, 8), null, "not hex");
  assert.equal(decodeImpostorFrames(undefined, 2, 8), null);
  assert.equal(decodeImpostorFrames(encodeImpostorFrames([{ left: 0, right: 256, top: 3, bottom: 250 }], 256), 1, 256)![1], 1, "a 256 px frame's right edge");
  assert.throws(() => encodeImpostorFrames(rects, 4096), /digits/);
});
