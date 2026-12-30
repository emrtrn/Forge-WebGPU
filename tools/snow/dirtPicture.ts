import sharp from "sharp";
import { TRACK_SIZE as size } from "../../src/engine/environment/snowTrackMap.ts";

// Both passes wrap. The source and the repeat are square.
function blur(field: Float32Array, radius: number) {
  const pass = (input: Float32Array) => {
    const output = new Float32Array(input.length);
    for (let y = 0; y < size; y++) {
      const at = (x: number) => input[y * size + (x + size) % size]!;
      let sum = 0;
      for (let x = -radius; x <= radius; x++) sum += at(x);
      for (let x = 0; x < size; x++) {
        output[x * size + y] = sum / (radius * 2 + 1);
        sum += at(x + radius + 1) - at(x - radius);
      }
    }
    return output;
  };
  return pass(pass(field));
}

const source = await sharp("tools/snow/art/dirty.png").removeAlpha().raw().toBuffer({ resolveWithObject: true });
if (source.info.width !== 2 * size || source.info.height !== 2 * size) throw new Error("Expected double-size dirt art");
const light = new Float32Array(size ** 2), dirt = new Float32Array(light.length);
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const k = y * size + x, first = 6 * (2 * y * size + x);
  const mean = (i: number) => (source.data[i]! + source.data[i + 3]! + source.data[i + 6 * size]! + source.data[i + 6 * size + 3]!) / 4;
  const r = mean(first), g = mean(first + 1), b = mean(first + 2);
  light[k] = .213 * r + .715 * g + .072 * b;
  dirt[k] = 255 - light[k]! + 2 * (r - b);
}
const patch = blur(dirt, 3), sorted = patch.slice().sort();
const quantile = (q: number) => sorted[Math.floor(q * sorted.length)]!;
const low = quantile(.1), range = Math.max(1, quantile(.9) - low);
const fine = blur(light, 1), broad = blur(light, Math.round(.12 * size / 4.1));
const height = light.map((v, i) => v - broad[i]!);
const contrast = 38 / Math.sqrt(height.reduce((sum, v) => sum + v * v, 0) / height.length);
const byte = (x: number) => Math.max(0, Math.min(255, Math.round(x)));
const rgb = Buffer.alloc(light.length * 3);
for (let i = 0; i < light.length; i++) {
  rgb[3 * i] = byte(255 * (patch[i]! - low) / range);
  rgb[3 * i + 1] = byte(6 * (fine[i]! - light[i]!));
  rgb[3 * i + 2] = byte(128 + contrast * height[i]!);
}
await sharp(rgb, { raw: { width: size, height: size, channels: 3 } })
  .png({ compressionLevel: 9 }).toFile("src/render/materials/snow-dirt.png");
