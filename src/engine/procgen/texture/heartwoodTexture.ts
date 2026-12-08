// Procedural cut/broken wood heartwood texture (vegetation plan PG6):
// concentric growth rings, sapwood-to-heartwood gradient, and radial checks,
// baked deterministically on the CPU as colour (sRGB), normal, and ORM.

import { fbm3 } from "../noise.ts";
import { streamSeed } from "../random.ts";

export interface HeartwoodAtlas {
  readonly size: number;
  readonly baseColor: Uint8Array;
  readonly normal: Uint8Array;
  readonly orm: Uint8Array;
}

const clamp = (value: number, min = 0, max = 1): number => Math.max(min, Math.min(max, value));
const byte = (value: number): number => Math.round(255 * clamp(value));

const parseHex = (hex: string): [number, number, number] => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const mix3 = (a: readonly [number, number, number], b: readonly [number, number, number], t: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/**
 * Bakes a radial cut-wood cross-section texture centered at UV (0.5, 0.5).
 * Ring frequency, heartwood warmth, and crack depth come from `seed`.
 */
export function bakeHeartwoodTexture(
  seed: number,
  size = 256,
  options: { readonly heartwoodHex?: string; readonly sapwoodHex?: string } = {},
): HeartwoodAtlas {
  const ringSeed = streamSeed(seed, "heartwood/rings");
  const raySeed = streamSeed(seed, "heartwood/rays");
  const heart = parseHex(options.heartwoodHex ?? "#785334");
  const sap = parseHex(options.sapwoodHex ?? "#c7a87d");
  const dark = mix3(heart, [0.18, 0.11, 0.06], 0.55);

  const height = new Float32Array(size * size);
  const baseColor = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(size * size * 4);
  const orm = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size * 2 - 1;
      const v = (y + 0.5) / size * 2 - 1;
      const r = Math.hypot(u, v);
      const angle = Math.atan2(v, u);
      const warp = fbm3(u * 3.5 + 4.1, v * 3.5 - 2.3, 0, { seed: ringSeed, octaves: 3, lacunarity: 2, gain: 0.5 }) * 0.06;
      const rings = Math.sin((r + warp) * 58) * 0.5 + 0.5;
      const latewood = rings ** 2.4;
      const grain = fbm3(u * 24, v * 24, 0, { seed: ringSeed + 17, octaves: 2, lacunarity: 2, gain: 0.5 }) * 0.5 + 0.5;
      const rays = Math.abs(Math.sin(angle * 23 + fbm3(Math.cos(angle) * 2, Math.sin(angle) * 2, 0, { seed: raySeed, octaves: 2, lacunarity: 2, gain: 0.5 }) * 2.5));
      const crack = rays > 0.985 && r > 0.08 && r < 0.92 ? clamp((rays - 0.985) / 0.015) : 0;

      const sapRatio = clamp((r - 0.52) / 0.36);
      let rgb = mix3(heart, sap, sapRatio);
      rgb = mix3(rgb, dark, latewood * 0.38 + crack * 0.72);
      const shade = 0.88 + 0.22 * grain;

      const i = y * size + x;
      const offset = i * 4;
      height[i] = clamp(0.65 - latewood * 0.14 - crack * 0.45 + (grain - 0.5) * 0.12);
      baseColor[offset] = byte(rgb[0] * shade);
      baseColor[offset + 1] = byte(rgb[1] * shade);
      baseColor[offset + 2] = byte(rgb[2] * shade);
      baseColor[offset + 3] = 255;

      const rough = clamp(0.76 + latewood * 0.1 + crack * 0.14);
      const ao = clamp(1 - crack * 0.65 - latewood * 0.12);
      orm[offset] = byte(ao);
      orm[offset + 1] = byte(rough);
      orm[offset + 2] = 0;
      orm[offset + 3] = 255;
    }
  }

  const at = (x: number, y: number) => height[clamp(y, 0, size - 1) * size + clamp(x, 0, size - 1)]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * 2.6;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 2.6;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const offset = (y * size + x) * 4;
      normal[offset] = byte(dx * inv * 0.5 + 0.5);
      normal[offset + 1] = byte(dy * inv * 0.5 + 0.5);
      normal[offset + 2] = byte(inv * 0.5 + 0.5);
      normal[offset + 3] = 255;
    }
  }

  return { size, baseColor, normal, orm };
}
