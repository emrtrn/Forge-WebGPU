// Bakes the lake ice textures of the starter pack (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-12).
//
//   node tools/lake-ice/bake.ts
//
// The sources (source/*.png) were made with Codex's image generation: straight-down pictures of one feature each,
// white on black. They are made tileable (tile.ts) and packed, linear:
//   T_LakeIce_Detail   R the fracture sheets, G hairline cracks, B frozen bubbles, A hoar frost
//   T_LakeIce_Surface  RG the surface's slope (0.5 flat; R falls along +U, G along +V), B its height, A 1
// The sources resolve about 1000 texels, so both are 1024². The same sources give the same bytes. Preview sheets
// (2 × 2 tiles, so a seam would cross the middle) go to .forge-cache/lake-ice/.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { encodeRgbaKtx2 } from "../procgen/ktx2.ts";
import { tileMask } from "./tile.ts";

const SIZE = 1024;
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const out = here("../../content/packs/starter/lake-ice/");
const sheets = here("../../.forge-cache/lake-ice/");

/** Fixed, so a re-bake keeps the assets' identities; the engine reads them by these (render/resources/textures.ts). */
const ASSETS = {
  T_LakeIce_Detail: "ast_7d0c4e61b9f24a5c8e37a1d25f60b843",
  T_LakeIce_Surface: "ast_2be95af07c1643d8a4f6093ed871c52a",
} as const;

/** Box blur that wraps, repeated: close to a Gaussian of `radius` texels. */
function blur(source: ArrayLike<number>, radius: number): Float32Array {
  let from = Float32Array.from(source);
  for (let pass = 0; pass < 3; pass++) {
    for (const step of [1, SIZE]) {
      const next = new Float32Array(from.length);
      for (let line = 0; line < SIZE; line++) {
        const at = (i: number) => step === 1 ? line * SIZE + ((i + SIZE) % SIZE) : ((i + SIZE) % SIZE) * SIZE + line;
        let sum = 0;
        for (let i = -radius; i <= radius; i++) sum += from[at(i)]!;
        for (let i = 0; i < SIZE; i++) {
          next[at(i)] = sum / (radius * 2 + 1);
          sum += from[at(i + radius + 1)]! - from[at(i - radius)]!;
        }
      }
      from = next;
    }
  }
  return from;
}

async function sheet(name: string, rgb: (i: number) => readonly [number, number, number]): Promise<void> {
  const pixels = Buffer.alloc(SIZE * SIZE * 3);
  for (let i = 0; i < SIZE * SIZE; i++) pixels.set(rgb(i), i * 3);
  const tile = await sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 3 } }).png().toBuffer();
  const places = [[0, 0], [SIZE, 0], [0, SIZE], [SIZE, SIZE]] as const;
  await sharp({ create: { width: SIZE * 2, height: SIZE * 2, channels: 3, background: "#000" } })
    .composite(places.map(([left, top]) => ({ input: tile, left, top }))).png().toFile(`${sheets}${name}.png`);
}

async function save(name: keyof typeof ASSETS, rgba: Uint8Array): Promise<void> {
  await writeFile(`${out}${name}.ktx2`, await encodeRgbaKtx2(SIZE, SIZE, rgba, { srgb: false }));
  await writeFile(`${out}${name}.ktx2.meta.json`, `${JSON.stringify({
    schema: "forge.assetMeta/1", id: ASSETS[name], type: "forge.texture@2", license: "LicenseRef-forge-project",
    source: { origin: "generated (Codex image generation; tools/lake-ice/bake.ts)", author: "", url: "" },
    import: { anisotropy: 8, mipmaps: true },
  }, null, 2)}\n`);
}

await mkdir(out, { recursive: true });
await mkdir(sheets, { recursive: true });
const source = (name: string, white: number, gamma: number, feather = 0) => tileMask(here(`source/${name}.png`), SIZE, white, gamma, feather);
const major = await source("cracks-major", 0.9985, 1.05);
const fine = await source("cracks-fine", 0.9985, 0.8);
const bubbles = await source("bubbles", 0.999, 1);
const frost = await source("frost", 0.99, 1, 90);

const detail = new Uint8Array(SIZE * SIZE * 4);
for (let i = 0; i < SIZE * SIZE; i++) detail.set([major[i]!, fine[i]!, bubbles[i]!, frost[i]!], i * 4);

// Healed fractures stand a little proud of the sheet; frost lies on it as a soft, grainy crust.
const ridge = blur(major, 2), crust = blur(frost, 1), drift = blur(frost, 10);
const height = Float32Array.from(ridge, (value, i) => (value * 0.9 + crust[i]! * 0.35 + drift[i]! * 1.1) / 255);
const surface = new Uint8Array(SIZE * SIZE * 4);
const byte = (value: number) => Math.round(255 * Math.min(1, Math.max(0, value)));
for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
  const at = (dx: number, dy: number) => height[((y + dy + SIZE) % SIZE) * SIZE + (x + dx + SIZE) % SIZE]!;
  const i = y * SIZE + x;
  surface.set([byte(0.5 - (at(1, 0) - at(-1, 0)) * 2.5), byte(0.5 - (at(0, 1) - at(0, -1)) * 2.5), byte(height[i]! / 2.35), 255], i * 4);
}
await save("T_LakeIce_Detail", detail);
await save("T_LakeIce_Surface", surface);

for (const [name, mask] of Object.entries({ major, fine, bubbles, frost })) await sheet(name, (i) => [mask[i]!, mask[i]!, mask[i]!]);
await sheet("surface", (i) => [surface[i * 4]!, surface[i * 4 + 1]!, surface[i * 4 + 2]!]);
for (const [name, mask] of Object.entries({ major, fine, bubbles, frost })) {
  let sum = 0, lit = 0;
  for (const value of mask) { sum += value; lit += value > 25 ? 1 : 0; }
  console.log(`${name}: mean ${(sum / mask.length / 255).toFixed(3)}, over 0.1: ${(lit / mask.length * 100).toFixed(1)} %`);
}
