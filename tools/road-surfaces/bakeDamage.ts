// Packs the road damage masks of the worldbuilder pack (docs/planned/PRI_PROCEDURAL_ROADS_PLAN.md, PRI.9).
//
//   node tools/road-surfaces/bakeDamage.ts
//
// The sources (source/*.png) were made with Codex's image generation. T_RoadDamage, linear, 2048²:
//   R cracks (1 in a crack) and G tar-sealed cracks, tiling, 8 m of road
//   B repair patches (1 inside), a 4 × 4 atlas of 3 m cells
// A material's `damage` group reads it (src/render/materials/surfaceDamage.ts). Not flipped: the shader reads it
// with its own coordinates. The same sources give the same bytes.
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { encodeRgbaKtx2 } from "../procgen/ktx2.ts";

const SIZE = 2048;
const ID = "ast_6b1f0d5ce8a94c27b35d7e402f9a816c";
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const grey = async (name: string): Promise<Buffer> =>
  sharp(here(`source/${name}.png`)).resize(SIZE, SIZE, { fit: "fill" }).removeAlpha().extractChannel(0).raw().toBuffer();

const [cracks, sealed, patches] = await Promise.all([grey("cracks"), grey("sealed"), grey("patches")]);
const rgba = new Uint8Array(SIZE * SIZE * 4);
for (let i = 0; i < SIZE * SIZE; i++) rgba.set([255 - cracks[i]!, 255 - sealed[i]!, patches[i]!, 255], i * 4);
const bytes = await encodeRgbaKtx2(SIZE, SIZE, rgba, { srgb: false });
const file = here("../../content/packs/worldbuilder/roads/textures/T_RoadDamage.ktx2");
await writeFile(file, bytes);
await writeFile(`${file}.meta.json`, `${JSON.stringify({
  schema: "forge.assetMeta/1", id: ID, type: "forge.texture@2", license: "LicenseRef-forge-project",
  source: { origin: "generated (Codex image generation; tools/road-surfaces/bakeDamage.ts)", author: "", url: "" },
  import: { anisotropy: 8, mipmaps: true },
}, null, 2)}\n`);
console.log(`T_RoadDamage: ${(bytes.length / 1e6).toFixed(2)} MB`);
