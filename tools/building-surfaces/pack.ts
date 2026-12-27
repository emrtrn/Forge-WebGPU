// The surfaces of the anatolian-town pack (buildings plan PB2, §6.5): packs the atlases atlas.py composed as KTX2 and
// writes their materials. `node tools/building-surfaces/pack.ts <png folder> [name…]`; README.md beside this file.

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { encodeRgbaKtx2 } from "../procgen/ktx2.ts";

const OUT = "content/packs/anatolian-town/textures";
const from = process.argv[2];
if (!from) throw new Error("give the folder with the composed PNG files");
/** Stable ids from the names, so the styles and recipes can be written by hand. */
const id = (name: string): string => `ast_${createHash("sha256").update(`forge/anatolian-town/${name}`).digest("hex").slice(0, 32)}`;

interface Surface { readonly pages: readonly string[]; readonly variation: number; readonly tint: "mask" | "none"; readonly wetting?: number; readonly images?: true }
const SURFACES: Readonly<Record<string, Surface>> = {
  TimberWall: { pages: ["stone_wall", "painted_plaster_wall", "patterned_clay_plaster"], variation: 0.1, tint: "mask" },
  RenderWall: { pages: ["plastered_wall", "painted_plaster_wall", "concrete_wall_008"], variation: 0.08, tint: "mask" },
  Pantile: { pages: ["clay_roof_tiles_02"], variation: 0.2, tint: "none" },
  FlatTile: { pages: ["roof_09"], variation: 0.15, tint: "none" },
  BuildingTrim: { pages: ["rough_wood", "weathered_brown_planks"], variation: 0, tint: "none", images: true },
};

const template = JSON.parse(await readFile("content/packs/worldbuilder/structures/M_StructureStone.material.json", "utf8")) as Record<string, unknown>;
await mkdir(OUT, { recursive: true });
const only = process.argv.slice(3);
for (const [name, { pages, variation, tint, images }] of Object.entries(SURFACES)) {
  if (only.length > 0 && !only.includes(name)) continue;
  for (const kind of ["BC", "N", "ORM"]) {
    const { data, info } = await sharp(join(from, `T_${name}_${kind}.png`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const bytes = await encodeRgbaKtx2(info.width, info.height, new Uint8Array(data), { srgb: kind === "BC", flipY: true });
    const file = join(OUT, `T_${name}_${kind}.ktx2`);
    await writeFile(file, bytes);
    await writeFile(`${file}.meta.json`, `${JSON.stringify({
      schema: "forge.assetMeta/1", id: id(`T_${name}_${kind}`), type: "forge.texture@2", license: images ? "LicenseRef-forge-project" : "CC0-1.0",
      source: { origin: `Poly Haven (CC0): ${pages.join(", ")}${images ? "; curtains generated with Codex" : ""}; composed by tools/building-surfaces`, author: "", url: `https://polyhaven.com/a/${pages[0]}` },
      import: { anisotropy: 8, mipmaps: true },
    }, null, 2)}\n`);
    console.log(name, kind, `${info.width}x${info.height}`, (bytes.length / 1e6).toFixed(2), "MB");
  }
  const doc = structuredClone(template);
  Object.assign(doc, { id: id(`M_${name}`), baseColorTexture: id(`T_${name}_BC`), normalTexture: id(`T_${name}_N`), ormTexture: id(`T_${name}_ORM`), uvTiling: [1, 1], flipY: true, placementColor: tint });
  Object.assign(doc.variation as object, { enabled: variation > 0, scale: 7, tint: "#b8ab98", strength: variation });
  await writeFile(`content/packs/anatolian-town/styles/M_${name}.material.json`, `${JSON.stringify(doc, null, 2)}\n`);
  console.log(`M_${name}`, doc.id);
}
