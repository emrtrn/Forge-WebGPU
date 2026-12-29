// The surfaces of the anatolian-town pack (buildings plan PB2, §6.5): packs the atlases atlas.py and wear.py composed as
// KTX2 and writes their materials. `node tools/building-surfaces/pack.ts <png folder> [name…]`; README.md beside this file.

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { encodeRgbaKtx2 } from "../procgen/ktx2.ts";

const OUT = "content/packs/anatolian-town/textures";
const from = process.argv[2]!;
if (!from) throw new Error("give the folder with the composed PNG files");
/** Stable ids from the names, so the styles and recipes can be written by hand. */
const id = (name: string): string => `ast_${createHash("sha256").update(`forge/anatolian-town/${name}`).digest("hex").slice(0, 32)}`;

interface Surface { readonly pages: readonly string[]; readonly variation: number; readonly tint: "mask" | "none"; readonly wetting?: number; readonly images?: true; /** The atlas weathering uncovers, and the metres one page covers. */ readonly under?: readonly [string, number]; /** Its cloth moves in the wind: metres, and times a second. */ readonly cloth?: readonly [number, number] }
const SURFACES: Readonly<Record<string, Surface>> = {
  TimberWall: { pages: ["stone_wall", "painted_plaster_wall", "patterned_clay_plaster"], variation: 0.1, tint: "mask", under: ["WearWall", 3] },
  RenderWall: { pages: ["plastered_wall", "painted_plaster_wall", "concrete_wall_008"], variation: 0.08, tint: "mask", under: ["WearWall", 3] },
  Pantile: { pages: ["clay_roof_tiles_02"], variation: 0.2, tint: "none" },
  FlatTile: { pages: ["roof_09"], variation: 0.15, tint: "none" },
  BuildingTrim: { pages: ["rough_wood", "weathered_brown_planks"], variation: 0, tint: "none", images: true, under: ["WearTrim", 0.8], cloth: [0.12, 0.7] },
};
/** What lies under a coat (PB3b): colour with height in alpha, and normals. No material of their own. */
const UNDER: Readonly<Record<string, readonly string[]>> = { WearWall: ["brick_wall_006", "stone_wall"], WearTrim: ["rough_wood", "rust_coarse_01", "rough_linen"] };
/** The most a placement shows (`forge.staticMesh` `wear` 1): a lived-in building, not a ruin. */
const MOST = { amount: 0.3, edges: 0.35, grime: 0.4, streaks: 0.4 };

const template = JSON.parse(await readFile("content/packs/worldbuilder/structures/M_StructureStone.material.json", "utf8")) as Record<string, unknown>;
await mkdir(OUT, { recursive: true });
const only = process.argv.slice(3);
async function textures(name: string, kinds: readonly string[], pages: readonly string[], images = false): Promise<void> {
  for (const kind of kinds) {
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
}
for (const [name, pages] of Object.entries(UNDER)) if (only.length === 0 || only.includes(name)) await textures(name, ["BC", "N"], pages);
for (const [name, { pages, variation, tint, images, under, cloth }] of Object.entries(SURFACES)) {
  if (only.length > 0 && !only.includes(name)) continue;
  await textures(name, ["BC", "N", "ORM"], pages, images);
  const doc = structuredClone(template);
  Object.assign(doc, { id: id(`M_${name}`), baseColorTexture: id(`T_${name}_BC`), normalTexture: id(`T_${name}_N`), ormTexture: id(`T_${name}_ORM`), uvTiling: [1, 1], flipY: true, placementColor: tint });
  Object.assign(doc.variation as object, { enabled: variation > 0, scale: 7, tint: "#b8ab98", strength: variation });
  if (under) doc.wear = { enabled: true, bevel: 0.012, ...MOST, texture: id(`T_${under[0]}_BC`), normalTexture: id(`T_${under[0]}_N`), metres: under[1], undercoat: "#94866f", grimeColor: "#3a3329" };
  if (cloth) doc.sway = { ...doc.sway as object, enabled: true, amplitude: cloth[0], frequency: cloth[1], mask: "cloth" };
  await writeFile(`content/packs/anatolian-town/styles/M_${name}.material.json`, `${JSON.stringify(doc, null, 2)}\n`);
  console.log(`M_${name}`, doc.id);
}
