// Packs the road and structure surface textures of the worldbuilder pack (docs/planned/PRI_PROCEDURAL_ROADS_PLAN.md, PRI.5).
//
//   node tools/road-surfaces/bake.ts [surface…]
//
// The sources are photographed, tileable Poly Haven surfaces (CC0, PRI-K4), found and fetched through
// api.polyhaven.com and kept in .forge-cache/road-surfaces/; the repo holds only the packed result. Per surface:
//   T_<Name>_BC   base colour, sRGB, its tone moved to `mean` (see below)
//   T_<Name>_N    tangent normal, OpenGL (+Y up)
//   T_<Name>_ORM  R ambient occlusion, G roughness, B metalness
// KTX2, stored upside down for a `flipY` material (tools/procgen/ktx2.ts). The same sources give the same bytes.
// The materials beside them (M_*.material.json) are edited by hand and are not written here; a surface's real
// size is `metres`, so its material's UV Tiling is 1 / metres (a road module's UVs are metres).
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { encodeRgbaKtx2 } from "../procgen/ktx2.ts";

interface Surface {
  readonly source: string;
  /** One tile's side on the ground. */
  readonly metres: number;
  readonly size: 1024 | 2048;
  /**
   * The colour's wanted sRGB mean. The photographs differ in exposure and white balance (one asphalt is olive, one
   * paver almost black), so each channel gets one gain in linear light.
   */
  readonly mean: readonly [number, number, number];
  /** Evens out the photograph's wide light and dark areas, which repeat as stripes along a road. */
  readonly even?: true;
  /** Wanted mean roughness (0-1), added evenly, for a photograph scanned too glossy to be an outdoor road. */
  readonly roughness?: number;
  /** Remove paint colour before applying the target tone. */
  readonly desaturate?: true;
  readonly metalness?: number;
  /** Fixed, so a re-bake keeps the assets' identities. */
  readonly ids: { readonly BC: string; readonly N: string; readonly ORM: string };
}

const SURFACES: Readonly<Record<string, Surface>> = {
  AsphaltNew: {
    source: "clean_asphalt", metres: 2.1, size: 1024, mean: [82, 82, 83],
    ids: { BC: "ast_5e0b61c2a94d4f7fb1d83c07e26a9f14", N: "ast_c1f7a3905b8e4d26a47092be6df3581c", ORM: "ast_0a94de7b3c6148f5923fb7c5e1d08a62" },
  },
  AsphaltWorn: {
    source: "asphalt_04", metres: 4.04, size: 2048, mean: [112, 109, 105],
    ids: { BC: "ast_7b2c90f4e1d34a68bd05f7a6931ce84b", N: "ast_e83d15a7064f4bc9a2716cf0db94e352", ORM: "ast_26f9c0b8d7514e3a8c49d1e35ba7f068" },
  },
  AsphaltNeglected: {
    source: "tarred_gravel", metres: 2.2, size: 1024, mean: [124, 120, 113], even: true, roughness: 0.93,
    ids: { BC: "ast_e3d1454c74534b3194d2a74f85251b82", N: "ast_6d17dfb0e5874838b69cd396ca030925", ORM: "ast_a07cc232763f42e493c6479d85ba5120" },
  },
  Pavers: {
    source: "concrete_pavers", metres: 1.92, size: 1024, mean: [142, 138, 131],
    ids: { BC: "ast_94a6e2d05f7b4c138e60b3d9c7f1a425", N: "ast_3fd8b71ce6a9405fb85d24a0971ec36b", ORM: "ast_b05c4f93a82e47d6917ae8d36c2bf150" },
  },
  Gravel: {
    source: "gravel_floor_02", metres: 2, size: 1024, mean: [152, 140, 120], roughness: 0.9,
    ids: { BC: "ast_d17e8a4b92c6430fa5b3e90d6c74f281", N: "ast_48b0f6d3c91a4e7596fd2ca7e8351b0d", ORM: "ast_6ac39e15d04b4f82b7e1905fc83da27e" },
  },
  Earth: {
    source: "rocky_trail_02", metres: 2, size: 1024, mean: [134, 115, 95], even: true,
    ids: { BC: "ast_f25a07c8b64d4193ae7c10d5e93b6f84", N: "ast_81ce4d9f2a7b40e6bc583f6ad0e17592", ORM: "ast_5d73b8e0c61f4a29904be2f7a8d6c13f" },
  },
  Cobble: {
    source: "cobblestone_floor_09", metres: 2.17, size: 1024, mean: [124, 119, 111],
    ids: { BC: "ast_30dac302494542618a9726bea06d4e6b", N: "ast_7a3c7a599a054cabaf4f008ec8f4c14e", ORM: "ast_271e4f4c71bf4ae58f8efa69c1bd638a" },
  },
  Sidewalk: {
    source: "concrete_pavement_02", metres: 1.8, size: 1024, mean: [150, 147, 140],
    ids: { BC: "ast_ec9210ce336649989149102133fba78d", N: "ast_34c98d14c16644e9b6a74342bfcdba2c", ORM: "ast_218260066b04446393600e51527ab31e" },
  },
  Concrete: {
    source: "concrete_floor_worn_001", metres: 3.0, size: 1024, mean: [158, 155, 148], roughness: 0.85,
    ids: { BC: "ast_f9ce659def49411bad3522176465bfb9", N: "ast_1c9257c1dd314f50be940d084036542d", ORM: "ast_5b59f4db36bd42dcbee333aed04d0cb0" },
  },
  Mud: {
    source: "brown_mud_03", metres: 1.3, size: 1024, mean: [112, 93, 72], even: true,
    ids: { BC: "ast_ea3653b54d194e518756e23109c16739", N: "ast_143521a1789e4e7fa80132343a5bcea4", ORM: "ast_655b8831f0c142efbdc41d95a549b77c" },
  },
  Rocky: {
    source: "rocky_trail", metres: 2, size: 1024, mean: [138, 127, 112], even: true,
    ids: { BC: "ast_06c8804736714f68a74ef7aaf15fa6e3", N: "ast_8fe9e60267b24fbb834ee9c79a8eadde", ORM: "ast_e303c5e04c7c482cb7896bf6d39468f0" },
  },
  Forest: {
    source: "forest_ground_04", metres: 3.15, size: 1024, mean: [134, 122, 104], even: true,
    ids: { BC: "ast_a93f6500fc3448eda463d8ceca903d26", N: "ast_cc790f03a9b8430ea361f6c81585fcd4", ORM: "ast_22b3e09673134bb6bfbc585d124ba680" },
  },
  Mountain: {
    source: "dry_mud_field_001", metres: 3, size: 1024, mean: [156, 136, 110], even: true,
    ids: { BC: "ast_fe2e0a7b4eea4cb1ae887e59372d0a2e", N: "ast_89468b374dfd4550aa1e71026b66d446", ORM: "ast_d0d46efb33314aea8a1915a4b4f405b5" },
  },
  Sand: {
    source: "gravelly_sand", metres: 2.48, size: 1024, mean: [190, 165, 128], even: true, roughness: 0.92,
    ids: { BC: "ast_9d50c03d2c124889a1dd12a14df49597", N: "ast_487f458990b94cb3a6919a087ec45557", ORM: "ast_60ded76afff34fb39c8dba40046c0ed0" },
  },
  StructureStone: {
    source: "stone_wall", metres: 2, size: 1024, mean: [132, 126, 116],
    ids: { BC: "ast_84fadc419b08cc73dc560cf07a7bbb2c", N: "ast_bba9515090fd2e0eedc7e60f058c1718", ORM: "ast_e22fa9278e7de2c099517ba07fccfece" },
  },
  StructureMasonry: {
    source: "rustic_stone_wall", metres: 1.52, size: 1024, mean: [128, 118, 102],
    ids: { BC: "ast_5249e2ac4d7e01823c1721c9340099f5", N: "ast_4b008fa2c0a7bb7b185e7a459bc97b8e", ORM: "ast_068d5ebcd37483184cb22fcc03b2a3e2" },
  },
  StructureTimber: {
    source: "weathered_planks", metres: 2, size: 1024, mean: [112, 100, 86],
    ids: { BC: "ast_0a5e164ac9d89861a67898262c4db5d0", N: "ast_e66a431cf756281ffa8c66fba90220bf", ORM: "ast_d3df0428f4d8b18789d4b7697b906218" },
  },
  StructurePost: {
    source: "rough_wood", metres: 0.5, size: 1024, mean: [106, 95, 82],
    ids: { BC: "ast_1139c498ff4709847fc3ea2f62cacef6", N: "ast_d14b7e204e70c0c689c2afdbd5d549f5", ORM: "ast_047ef0b355f107d8dfe941c8e36174e5" },
  },
  StructureSteel: {
    source: "blue_metal_plate", metres: 2.5, size: 1024, mean: [150, 153, 156], desaturate: true, metalness: 0.7, roughness: 0.45,
    ids: { BC: "ast_7a6f6d88ca22f78832ddcfa2e9bbdc13", N: "ast_5ffe9aa1793de41718157da90b6edd99", ORM: "ast_1772ac9f84e5867d5cac1989f6e73e67" },
  },
  StructureConcrete: {
    source: "concrete_wall_008", metres: 2.71, size: 1024, mean: [150, 147, 140], roughness: 0.85,
    ids: { BC: "ast_1b37f7407ae394c389ad45848cd90ec0", N: "ast_99b157e71c50d1e270984021deae0a3a", ORM: "ast_f6fd8a524393fdf53e69022846b8e1f6" },
  },
};

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const cache = here("../../.forge-cache/road-surfaces/");

async function fetched(file: string, url: () => Promise<string>): Promise<Buffer> {
  try {
    return await readFile(cache + file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const response = await fetch(await url());
  if (!response.ok) throw new Error(`${file}: ${response.status} ${response.statusText}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  await writeFile(cache + file, bytes);
  return bytes;
}

async function json(file: string, url: string): Promise<Record<string, any>> {
  return JSON.parse((await fetched(file, async () => url)).toString("utf8")) as Record<string, any>;
}

async function pixels(bytes: Buffer, size: number): Promise<Uint8Array> {
  const { data, info } = await sharp(bytes).removeAlpha().toColourspace("srgb").resize(size, size, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  if (info.channels !== 3) throw new Error(`expected RGB, got ${info.channels} channels`);
  const rgba = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) rgba.set([data[i * 3]!, data[i * 3 + 1]!, data[i * 3 + 2]!, 255], i * 4);
  return rgba;
}

const toLinear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const toSrgb = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

/**
 * Divides each channel, in linear light, by its own wide average (three box blurs, a quarter of the tile across,
 * wrapped so the tile still repeats without a seam). The grain stays; only areas wider than about 0.5 m change.
 */
function evenOut(rgba: Uint8Array, size: number): void {
  const reach = size >> 3, count = size * size, wrap = size - 1;
  for (let channel = 0; channel < 3; channel++) {
    const source = Float64Array.from({ length: count }, (_, i) => toLinear(rgba[i * 4 + channel]! / 255));
    let wide = source.slice();
    for (let pass = 0; pass < 6; pass++) {
      // Rows on even passes, columns on odd ones.
      const along = pass % 2 ? size : 1, across = pass % 2 ? 1 : size, next = new Float64Array(count);
      for (let line = 0; line < size; line++) {
        const at = (i: number) => line * across + (i & wrap) * along;
        let sum = 0;
        for (let i = -reach; i <= reach; i++) sum += wide[at(i)]!;
        for (let i = 0; i < size; i++) {
          next[at(i)] = sum / (2 * reach + 1);
          sum += wide[at(i + reach + 1)]! - wide[at(i - reach)]!;
        }
      }
      wide = next;
    }
    const mean = source.reduce((sum, value) => sum + value, 0) / count;
    for (let i = 0; i < count; i++) rgba[i * 4 + channel] = Math.round(255 * toSrgb(Math.min(1, source[i]! / wide[i]! * mean)));
  }
}

/** One gain per channel so the linear mean becomes `mean`'s. Returns the share of texels it clips. */
function setMean(rgba: Uint8Array, mean: readonly [number, number, number]): number {
  let clipped = 0;
  for (let channel = 0; channel < 3; channel++) {
    let sum = 0;
    for (let i = channel; i < rgba.length; i += 4) sum += toLinear(rgba[i]! / 255);
    const gain = toLinear(mean[channel]! / 255) / (sum / (rgba.length / 4));
    for (let i = channel; i < rgba.length; i += 4) {
      const value = toLinear(rgba[i]! / 255) * gain;
      if (value > 1) clipped++;
      rgba[i] = Math.round(255 * toSrgb(Math.min(1, value)));
    }
  }
  return clipped / (rgba.length / 4 * 3);
}

function setRoughness(orm: Uint8Array, roughness: number): void {
  let sum = 0;
  for (let i = 1; i < orm.length; i += 4) sum += orm[i]!;
  const shift = roughness * 255 - sum / (orm.length / 4);
  for (let i = 1; i < orm.length; i += 4) orm[i] = Math.max(0, Math.min(255, Math.round(orm[i]! + shift)));
}

async function save(out: string, name: string, id: string, size: number, rgba: Uint8Array, srgb: boolean, author: string, url: string): Promise<number> {
  const bytes = await encodeRgbaKtx2(size, size, rgba, { srgb, flipY: true });
  await writeFile(`${out}${name}.ktx2`, bytes);
  await writeFile(`${out}${name}.ktx2.meta.json`, `${JSON.stringify({
    schema: "forge.assetMeta/1", id, type: "forge.texture@2", license: "CC0-1.0",
    source: { origin: "Poly Haven (packed by tools/road-surfaces/bake.ts)", author, url },
    import: { anisotropy: 8, mipmaps: true },
  }, null, 2)}\n`);
  return bytes.length;
}

await mkdir(cache, { recursive: true });
const asked = process.argv.slice(2);
for (const name of asked) if (!SURFACES[name]) throw new Error(`unknown surface ${name}; one of ${Object.keys(SURFACES).join(", ")}`);

for (const [name, { source, metres, size, mean, even, roughness, desaturate, metalness, ids }] of Object.entries(SURFACES)) {
  if (asked.length > 0 && !asked.includes(name)) continue;
  const structure = name.startsWith("Structure");
  const out = here(`../../content/packs/worldbuilder/${structure ? "structures" : "roads"}/textures/`);
  const prefix = structure ? "T_" : "T_Road";
  await mkdir(out, { recursive: true });
  const files = await json(`${source}.files.json`, `https://api.polyhaven.com/files/${source}`);
  const info = await json(`${source}.info.json`, `https://api.polyhaven.com/info/${source}`);
  const step = size === 2048 ? "2k" : "1k";
  const map = async (kind: string, format: "jpg" | "png") =>
    pixels(await fetched(`${source}_${kind}_${step}.${format}`, async () => {
      const url = files[kind]?.[step]?.[format]?.url as unknown;
      if (typeof url !== "string") throw new Error(`${source} has no ${kind} ${step} ${format}`);
      return url;
    }), size);
  const author = Object.keys(info.authors as object).join(", ");
  const url = `https://polyhaven.com/a/${source}`;
  const colour = await map("Diffuse", "png");
  if (even) evenOut(colour, size);
  if (desaturate) {
    for (let i = 0; i < colour.length; i += 4) {
      const luma = 0.2126 * toLinear(colour[i]! / 255) + 0.7152 * toLinear(colour[i + 1]! / 255) + 0.0722 * toLinear(colour[i + 2]! / 255);
      colour.fill(Math.round(255 * toSrgb(luma)), i, i + 3);
    }
  }
  const clipped = setMean(colour, mean);
  const orm = await map("arm", "png");
  if (roughness !== undefined) setRoughness(orm, roughness);
  if (metalness !== undefined) {
    for (let i = 2; i < orm.length; i += 4) orm[i] = Math.round(metalness * 255);
  }
  const bytes = [
    await save(out, `${prefix}${name}_BC`, ids.BC, size, colour, true, author, url),
    await save(out, `${prefix}${name}_N`, ids.N, size, await map("nor_gl", "png"), false, author, url),
    await save(out, `${prefix}${name}_ORM`, ids.ORM, size, orm, false, author, url),
  ];
  console.log(`${name}: ${source} by ${author}, ${metres} m, ${size} px, clipped ${(clipped * 100).toFixed(2)} %, ${bytes.map((b) => (b / 1e6).toFixed(2)).join(" + ")} MB`);
}
