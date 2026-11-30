// Ported unchanged except for the asset path from Forge WebGL @ forge-webgl-final.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { test as check } from "vitest";

check("Water look: foam material texture is seamless, equalised and not an edge network", async () => {
  const png = readFileSync(new URL("./water-foam.png", import.meta.url));
  assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const idat: Buffer[] = [];
  let width = 0, height = 0, ended = false;
  for (let offset = 8; offset < png.length;) {
    assert.ok(offset + 12 <= png.length, "complete PNG chunk header and CRC");
    const length = png.readUInt32BE(offset), end = offset + 12 + length;
    assert.ok(end <= png.length, "complete PNG chunk data");
    const type = png.toString("ascii", offset + 4, offset + 8);
    const data = png.subarray(offset + 8, end - 4);
    if (type === "IHDR") {
      assert.equal(length, 13);
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      assert.equal(width, 512); assert.equal(height, 512);
      assert.equal(data[8], 8, "RGBA8 bit depth");
      assert.equal(data[9], 6, "RGBA colour type");
      assert.deepEqual([...data.subarray(10)], [0, 0, 0], "standard compression/filtering, no interlace");
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") { ended = true; break; }
    offset = end;
  }
  assert.equal(width, 512); assert.equal(height, 512);
  assert.ok(ended && idat.length > 0, "PNG contains image data and an end chunk");
  const stride = 1 + width * 4, rows = inflateSync(Buffer.concat(idat));
  assert.equal(rows.length, height * stride);
  const red = new Uint8Array(width * height), histogram = new Array<number>(8).fill(0);
  for (let y = 0; y < height; y++) {
    assert.equal(rows[y * stride], 0, `row ${y} uses PNG filter type 0`);
    for (let x = 0; x < width; x++) {
      const value = rows[y * stride + 1 + x * 4]!;
      red[y * width + x] = value;
      histogram[Math.floor(value / 32)]! += 1;
    }
  }
  const fractions = histogram.map(count => count / red.length);
  fractions.forEach((fraction, bin) => assert.ok(fraction >= 0.09 && fraction <= 0.16,
    `equalised R bin ${bin}: ${fraction * 100}%`));
  let interior = 0, topBottom = 0, leftRight = 0;
  for (let y = 0; y < height - 1; y++) for (let x = 0; x < width; x++) {
    interior += Math.abs(red[y * width + x]! - red[(y + 1) * width + x]!);
  }
  for (let x = 0; x < width; x++) topBottom += Math.abs(red[x]! - red[(height - 1) * width + x]!);
  for (let y = 0; y < height; y++) leftRight += Math.abs(red[y * width]! - red[y * width + width - 1]!);
  interior /= width * (height - 1); topBottom /= width; leftRight /= height;
  assert.ok(topBottom < 3 * interior, `top/bottom seam ${topBottom} vs interior ${interior}`);
  assert.ok(leftRight < 3 * interior, `left/right seam ${leftRight} vs interior ${interior}`);
  const foam = red.map(value => value / 255 >= 0.7 ? 1 : 0);
  const foamPixels = foam.reduce((sum, value) => sum + value, 0);
  assert.ok(foamPixels > 0 && foamPixels < red.length);
  const visited = new Uint8Array(red.length), queue = new Int32Array(red.length);
  let components = 0, largest = 0;
  for (let pixel = 0; pixel < foam.length; pixel++) {
    if (!foam[pixel] || visited[pixel]) continue;
    components++;
    let head = 0, tail = 1;
    queue[0] = pixel; visited[pixel] = 1;
    while (head < tail) {
      const current = queue[head++]!, x = current % width, y = Math.floor(current / width);
      const neighbours = [y * width + (x + width - 1) % width, y * width + (x + 1) % width,
        ((y + height - 1) % height) * width + x, ((y + 1) % height) * width + x];
      for (const neighbour of neighbours) if (foam[neighbour] && !visited[neighbour]) {
        visited[neighbour] = 1; queue[tail++] = neighbour;
      }
    }
    largest = Math.max(largest, tail);
  }
  const largestFraction = largest / foamPixels;
  // A Voronoi-edge network joins most foam into one giant component.
  assert.ok(largestFraction < 0.6, `largest wrapped component contains ${largestFraction * 100}% of foam`);
});
