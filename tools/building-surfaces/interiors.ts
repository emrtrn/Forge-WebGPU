// The rooms behind the windows of the anatolian-town pack (PB6): packs the
// pictures of InteriorLibrary/AnatolianTown into T_Interiors.ktx2 and writes
// M_InteriorTrim. The pictures live in the Forge-Assets repository, beside this
// one (FORGE_ASSETS_ROOT for another place). Run from the repository root:
//   node tools/building-surfaces/interiors.ts [--sheet <file.png>]
// `--sheet` writes the atlas over its masks instead of the pack's files.
//
// A row per room, in the order of the styles' `interiors`; eight cells of
// 384 x 224 with a gutter of 8 texels (the encoder takes 12 Mpix): back, side, floor, ceiling, far and near
// furniture, drapes, sheer. Alpha is explained in
// src/render/materials/interiorWindow.ts, which reads all this.
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { encodeRgbaKtx2 } from "../procgen/ktx2.ts";

const LIBRARY = `${process.env.FORGE_ASSETS_ROOT ?? "../Forge-Assets"}/InteriorLibrary/AnatolianTown`, PACK = "content/packs/anatolian-town";
const ATLAS = "ast_abf22911fe914a0f8a4647a1488ca052", TRIM = "ast_83f753adc29f461d911cfbeea8246f6c";
const CELL = [384, 224] as const, GUTTER = 8, W = CELL[0] - 2 * GUTTER, H = CELL[1] - 2 * GUTTER;

/** Which colours of a picture the engine may change: hue in degrees (may wrap), saturation and value, inside a part of the cell. */
interface Key { readonly h?: readonly [number, number]; readonly s?: readonly [number, number]; readonly v?: readonly [number, number]; readonly box?: readonly [number, number, number, number] }
/** A cutout's place. `frame`: the whole picture in the cell, 0 to 1. `metres`: left edge and width of what is drawn, on the floor; the height follows unless given. `rise`: a stovepipe in the picture's left part, as wide as this share of it, goes on to the ceiling. */
type Place = { readonly frame: readonly [number, number, number, number] } | { readonly metres: readonly [left: number, width: number, height?: number]; readonly rise?: number };
interface Room {
  readonly name: string;
  readonly from: string;
  readonly wide?: boolean;
  /** Cells taken from another room. */
  readonly side?: string; readonly floor?: string; readonly ceiling?: string; readonly drapes?: string; readonly sheer?: string;
  readonly far: Place; readonly near?: Place;
  /** How dense the drapes and the sheer are; 0: none. */
  readonly cloth: readonly [number, number];
  readonly walls?: Key; readonly fittings?: Key; readonly farKey?: Key; readonly nearKey?: Key;
}

const SALON = "ApartmentClassic/Salon-01", KITCHEN = "ApartmentModern/Mutfak-01", BED = "ApartmentClassic/YatakOdasi-01", ODA = "Traditional/Oda-01", BAKKAL = "Commercial/Bakkal-01", SCHOOL = "Public/Sinif-01", STAIRS = "Common/Merdiven-01";
const PLASTER: Key = { s: [0, 0.32], v: [0.6, 1] };
const ROOMS: readonly Room[] = [
  { name: "living 1", from: SALON, far: { frame: [0, 0.13, 0.475, 0.87] }, near: { frame: [0.482, 0.501, 0.51, 0.51] }, cloth: [0.81, 0.16], walls: PLASTER, nearKey: { h: [140, 215], s: [0.12, 1] } },
  { name: "living 2", from: "ApartmentModern/Salon-02", side: SALON, ceiling: KITCHEN, sheer: SALON, far: { metres: [0.2, 3.4] }, near: { metres: [1.8, 3.2] }, cloth: [0.85, 0.12], walls: PLASTER, nearKey: { h: [190, 250], s: [0.08, 1] } },
  { name: "kitchen", from: KITCHEN, far: { frame: [0.744, 0.32, 0.235, 0.685] }, near: { frame: [0.025, 0.588, 0.315, 0.434] }, cloth: [0.88, 0.6], fittings: { s: [0, 0.3], v: [0.62, 1], box: [0, 0.1, 0.82, 1] }, walls: { ...PLASTER, box: [0.82, 0, 1, 1] }, nearKey: { h: [195, 250], s: [0.18, 1] } },
  { name: "bedroom 1", from: BED, far: { frame: [-0.012, 0.205, 0.412, 0.805] }, near: { frame: [0.45, 0.481, 0.55, 0.539] }, cloth: [0.85, 0.22], walls: PLASTER, nearKey: { h: [335, 14], s: [0.2, 1], v: [0.35, 1] } },
  { name: "bedroom 2", from: "ApartmentModern/CocukOdasi-01", side: SALON, ceiling: KITCHEN, sheer: BED, far: { metres: [0.15, 3.6] }, near: { metres: [2.7, 2.4] }, cloth: [0.88, 0.2], walls: PLASTER, farKey: { h: [150, 200], s: [0.2, 1] }, nearKey: { h: [34, 56], s: [0.65, 1] } },
  { name: "parlour", from: ODA, far: { frame: [0.39, 0.66, 0.604, 0.361] }, near: { frame: [0.001, 0.1, 0.228, 0.923] }, cloth: [0.85, 0.21], walls: { s: [0, 0.3], v: [0.6, 1], box: [0.42, 0, 1, 1] }, farKey: { h: [335, 12], s: [0.4, 1] } },
  { name: "old kitchen", from: "Traditional/Mutfak-01", side: ODA, ceiling: ODA, drapes: ODA, sheer: ODA, far: { metres: [0.2, 3.75], rise: 0.5 }, near: { metres: [1.2, 2.8] }, cloth: [0.85, 0.21], walls: PLASTER, nearKey: { h: [345, 14], s: [0.4, 1], box: [0, 0, 0.67, 1] } },
  { name: "old bedroom", from: "Traditional/YatakOdasi-01", side: ODA, floor: ODA, ceiling: ODA, drapes: ODA, sheer: ODA, far: { metres: [2, 2.7] }, near: { metres: [0.3, 2] }, cloth: [0.85, 0.21], walls: PLASTER, farKey: { h: [338, 12], s: [0.3, 1], v: [0.25, 1] } },
  { name: "shop: grocer", from: BAKKAL, far: { frame: [0.005, 0.21, 0.99, 0.8] }, near: { frame: [0.167, 0.46, 0.415, 0.555] }, cloth: [0.85, 0.32], walls: { h: [70, 160], s: [0.12, 0.6] } },
  { name: "shop: baker", from: "Commercial/Firin-01", side: KITCHEN, ceiling: BAKKAL, far: { metres: [0.4, 4.2, 1.95] }, near: { metres: [1.3, 2.6] }, cloth: [0, 0], nearKey: { h: [170, 205], s: [0.3, 1] } },
  { name: "shop: barber", from: "Commercial/Berber-01", side: SALON, ceiling: BAKKAL, far: { metres: [1.4, 2.9] }, near: { metres: [0.3, 1.9] }, cloth: [0, 0], walls: { h: [160, 215], s: [0.1, 0.45], v: [0.5, 1] }, farKey: { h: [338, 12], s: [0.45, 1] }, nearKey: { h: [130, 185], s: [0.15, 1] } },
  { name: "shop: tea house", from: "Commercial/Kahvehane-01", floor: BAKKAL, ceiling: BAKKAL, far: { metres: [0.3, 4.6, 1.7], rise: 1 }, near: { metres: [1.7, 1.95] }, cloth: [0, 0], walls: { h: [55, 115], s: [0.12, 0.55], v: [0.45, 1] }, farKey: { h: [125, 175], s: [0.25, 1] }, nearKey: { h: [125, 175], s: [0.25, 1] } },
  { name: "classroom", from: SCHOOL, wide: true, ceiling: BAKKAL, far: { metres: [0.8, 5.4, 1.2] }, near: { metres: [1.2, 4.6] }, cloth: [0.85, 0], walls: { h: [150, 195], s: [0.12, 0.6], v: [0.45, 1] } },
  { name: "office", from: "Public/Ofis-01", side: SALON, floor: SCHOOL, ceiling: BAKKAL, far: { metres: [1.4, 3.6] }, near: { metres: [0.3, 2.4] }, cloth: [0.9, 0], walls: PLASTER, nearKey: { h: [175, 225], s: [0.2, 1] } },
  { name: "meeting room", from: "Public/Toplanti-01", wide: true, side: SALON, ceiling: BAKKAL, drapes: "Public/Ofis-01", far: { metres: [1.2, 5] }, near: { metres: [1.6, 4.2, 1.1] }, cloth: [0.9, 0], walls: { s: [0.08, 0.32], v: [0.6, 1] }, farKey: { h: [335, 6], s: [0.35, 1] }, nearKey: { h: [335, 6], s: [0.35, 1] } },
  { name: "workshop", from: "Work/Atolye-01", wide: true, ceiling: BAKKAL, far: { metres: [0.6, 5.7] }, near: { metres: [1.2, 3.6] }, cloth: [0, 0], nearKey: { h: [195, 228], s: [0.4, 1] } },
  { name: "barn", from: "Work/Ahir-01", side: "Work/Ahir-01/01-back", floor: "Traditional/Mutfak-01", ceiling: ODA, far: { metres: [0.3, 4.4] }, near: { metres: [1.4, 3] }, cloth: [0, 0] },
  { name: "stairs", from: STAIRS, side: `${STAIRS}/01-back`, floor: BAKKAL, ceiling: KITCHEN, far: { metres: [0.3, 4.1, 2.75] }, cloth: [0, 0], walls: { h: [75, 155], s: [0.08, 0.45], v: [0.4, 1] } },
];

type Pixels = Float32Array; // W x H x RGBA, 0 to 255
const empty = (): Pixels => new Float32Array(W * H * 4);
const file = (from: string, name: string): string => `${LIBRARY}/${/\/\d\d-/.test(from) ? from : `${from}/${name}`}.png`;

/** A whole picture. `trim`: without its outermost texels, which many pictures have darker and the gutter would repeat. */
async function plane(path: string, trim = true): Promise<Pixels> {
  const { width, height } = await sharp(path).metadata(), cut = trim ? 5 : 0;
  return Float32Array.from(await sharp(path).extract({ left: cut, top: cut, width: width - 2 * cut, height: height - 2 * cut }).ensureAlpha().resize(W, H, { fit: "fill", kernel: "lanczos3" }).raw().toBuffer());
}

/** A cutout on its place in the cell. */
async function cutout(path: string, place: Place, wide: boolean): Promise<Pixels> {
  let image = sharp(path).ensureAlpha(), at: [number, number, number, number];
  if ("frame" in place) at = [...place.frame];
  else {
    const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
    const [x0, x1, y0, y1] = extent(data, info.width, info.height), room = wide ? [7.5, 3.3] as const : [5.25, 2.8] as const;
    const [left, width, high = width * (y1 - y0) / (x1 - x0)] = place.metres;
    image = sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 });
    at = [left / room[0], 1 - high / room[1], width / room[0], high / room[1]];
  }
  const [x, y, w, h] = [Math.round(at[0] * W), Math.round(at[1] * H), Math.round(at[2] * W), Math.round(at[3] * H)];
  const pixels = await image.resize(w, h, { fit: "fill", kernel: "lanczos3" }).raw().toBuffer(), out = empty();
  for (let j = Math.max(0, -y); j < h && j + y < H; j += 1) for (let i = Math.max(0, -x); i < w && i + x < W; i += 1) {
    for (let c = 0; c < 4; c += 1) out[((j + y) * W + i + x) * 4 + c] = pixels[(j * w + i) * 4 + c]!;
  }
  // From just under the top, where the edge is not half covered.
  if ("rise" in place && place.rise) for (let j = 0; j < y + 3; j += 1) out.copyWithin(j * W * 4, (y + 3) * W * 4, ((y + 3) * W + x + Math.round(w * place.rise)) * 4);
  return out;
}

/** What is drawn in a picture: the smallest box around everything but faint specks. */
function extent(data: Uint8Array, width: number, height: number): [number, number, number, number] {
  let [x0, x1, y0, y1] = [width, 0, height, 0];
  for (let j = 0; j < height; j += 1) for (let i = 0; i < width; i += 1) if (data[(j * width + i) * 4 + 3]! > 40) {
    x0 = Math.min(x0, i); x1 = Math.max(x1, i + 1); y0 = Math.min(y0, j); y1 = Math.max(y1, j + 1);
  }
  if (x1 <= x0) throw new Error("the cutout is empty");
  return [x0, x1, y0, y1];
}

/** 0 to 1 per texel: how well its colour fits the key, with soft ends. */
function covered(pixels: Pixels, key: Key | undefined): Float32Array {
  const out = new Float32Array(W * H);
  if (!key) return out;
  const within = (value: number, [lo, hi]: readonly [number, number], soft: number): number => Math.max(0, Math.min(1, Math.min(value - lo, hi - value) / soft + 1));
  const [x0, y0, x1, y1] = key.box ?? [0, 0, 1, 1];
  for (let i = 0; i < W * H; i += 1) {
    if (i % W < x0 * W || i % W >= x1 * W || Math.floor(i / W) < y0 * H || Math.floor(i / W) >= y1 * H) continue;
    const [r, g, b] = [pixels[4 * i]! / 255, pixels[4 * i + 1]! / 255, pixels[4 * i + 2]! / 255], v = Math.max(r, g, b), d = v - Math.min(r, g, b);
    const hue = d < 1e-4 ? 0 : 60 * (v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4);
    const [from, to] = key.h ?? [0, 360], middle = from <= to ? (from + to) / 2 : (from + to + 360) / 2 % 360, half = from <= to ? (to - from) / 2 : (to + 360 - from) / 2;
    const away = Math.abs((hue - middle + 540) % 360 - 180);
    out[i] = Math.max(0, Math.min(1, (half - away) / 8 + 1)) * within(d / (v || 1), key.s ?? [0, 1], 0.05) * within(v, key.v ?? [0, 1], 0.06);
  }
  // A texel of blur hides single texels that miss.
  const soft = new Float32Array(W * H);
  for (let j = 0; j < H; j += 1) for (let i = 0; i < W; i += 1) {
    let sum = 0, count = 0;
    for (let y = Math.max(0, j - 1); y <= Math.min(H - 1, j + 1); y += 1) for (let x = Math.max(0, i - 1); x <= Math.min(W - 1, i + 1); x += 1) { sum += out[y * W + x]!; count += 1; }
    soft[j * W + i] = sum / count;
  }
  return soft;
}

/** Colour under transparent texels comes from their neighbours, so mips and filtering bring in no black. */
function bleed(pixels: Pixels): Pixels {
  const out = pixels.slice(), known = new Uint8Array(W * H).map((_, i) => (out[4 * i + 3]! > 24 ? 1 : 0));
  for (let pass = 0; pass < 24; pass += 1) {
    const next = known.slice();
    for (let j = 0; j < H; j += 1) for (let i = 0; i < W; i += 1) {
      if (known[j * W + i]) continue;
      const sum = [0, 0, 0]; let count = 0;
      for (const [x, y] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]] as const) if (x >= 0 && y >= 0 && x < W && y < H && known[y * W + x]) {
        for (let c = 0; c < 3; c += 1) sum[c]! += out[(y * W + x) * 4 + c]!;
        count += 1;
      }
      if (!count) continue;
      for (let c = 0; c < 3; c += 1) out[(j * W + i) * 4 + c] = sum[c]! / count;
      next[j * W + i] = 1;
    }
    known.set(next);
  }
  return out;
}

const withAlpha = (pixels: Pixels, alpha: (i: number) => number): Pixels => pixels.map((value, i) => (i % 4 === 3 ? alpha((i - 3) / 4) : value));

async function cells(room: Room): Promise<Pixels[]> {
  const { from, wide = false, cloth } = room;
  const back = await plane(file(from, "01-back")), side = await plane(file(room.side ?? from, "02-side"));
  const floor = await plane(file(room.floor ?? from, "03-floor")), ceiling = await plane(file(room.ceiling ?? from, "04-ceiling"));
  const far = await cutout(file(from, "05-far"), room.far, wide), near = room.near ? await cutout(file(from, "06-near"), room.near, wide) : empty();
  const signed = (pixels: Pixels, walls: Key | undefined, fittings?: Key): Pixels => {
    const wall = covered(pixels, walls), other = covered(pixels, fittings);
    return withAlpha(pixels, (i) => 127.5 + 127.5 * (wall[i]! - other[i]!));
  };
  // Another room's plain side wall is painted where the back wall is.
  const sideKey = room.walls && (!room.side || room.side.startsWith(from) ? { ...room.walls, box: [0, 0, 1, 1] as const } : PLASTER), farMask = covered(far, room.farKey), nearMask = covered(near, room.nearKey);
  const hung = async (name: string, source: string | undefined, density: number): Promise<Pixels> => {
    if (density === 0) return empty();
    const pixels = await plane(file(source ?? from, name), false);
    return bleed(withAlpha(pixels, (i) => pixels[4 * i + 3]! * density));
  };
  return [
    signed(back, room.walls, room.fittings), signed(side, sideKey),
    withAlpha(floor, (i) => 255 * farMask[i]!), withAlpha(ceiling, (i) => 255 * nearMask[i]!), bleed(far), bleed(near),
    await hung("07-drapes", room.drapes, cloth[0]), await hung("08-sheer", room.sheer, cloth[1]),
  ];
}

const width = CELL[0] * 8, height = CELL[1] * ROOMS.length, rgba = new Uint8Array(width * height * 4);
for (const [row, room] of ROOMS.entries()) for (const [column, pixels] of (await cells(room)).entries()) {
  for (let j = 0; j < CELL[1]; j += 1) for (let i = 0; i < CELL[0]; i += 1) {
    const from = (Math.min(H - 1, Math.max(0, j - GUTTER)) * W + Math.min(W - 1, Math.max(0, i - GUTTER))) * 4, to = ((row * CELL[1] + j) * width + column * CELL[0] + i) * 4;
    for (let c = 0; c < 4; c += 1) rgba[to + c] = Math.max(0, Math.min(255, Math.round(pixels[from + c]!)));
  }
}

const sheet = process.argv.indexOf("--sheet");
if (sheet > 0) {
  // Colours with the masks beside them; what the engine recolours is green (walls) or red (furniture).
  const view = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    const column = Math.floor(i % width / CELL[0]), a = rgba[4 * i + 3]! / 255, paint = column < 2 ? Math.abs(a - 0.5) * 2 : column < 4 ? 0 : 1 - a;
    const key = column < 2 ? (a > 0.5 ? [0, 255, 0] : [255, 0, 0]) : [255, 0, 255];
    for (let c = 0; c < 3; c += 1) view[3 * i + c] = rgba[4 * i + c]! * (1 - paint * (column < 2 ? 0.6 : 1)) + key[c]! * paint * (column < 2 ? 0.6 : 1);
  }
  for (let i = 0; i < width * height; i += 1) {
    const column = Math.floor(i % width / CELL[0]);
    if (column !== 4 && column !== 5) continue;
    const a = rgba[4 * i + 3]! / 255, m = rgba[4 * (i - 2 * CELL[0]) + 3]! / 255 * 0.6 * a;
    for (let c = 0; c < 3; c += 1) view[3 * i + c] = (rgba[4 * i + c]! * a + [255, 0, 255][c]! * (1 - a)) * (1 - m) + [255, 0, 0][c]! * m;
  }
  await sharp(view, { raw: { width, height, channels: 3 } }).resize(width / 2).png().toFile(process.argv[sheet + 1]!);
} else {
  const texture = `${PACK}/textures/T_Interiors.ktx2`, json = (path: string, value: unknown): Promise<void> => writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
  // The shader reads rows from the top, whatever the trim's flipY.
  await writeFile(texture, await encodeRgbaKtx2(width, height, rgba, { srgb: true }));
  await json(`${texture}.meta.json`, {
    schema: "forge.assetMeta/1", id: ATLAS, type: "forge.texture@2", license: "LicenseRef-forge-project",
    source: { origin: "Packed by tools/building-surfaces/interiors.ts from InteriorLibrary/AnatolianTown (built-in ImageGen, prompts beside the pictures)", author: "", url: "" }, import: { anisotropy: 1, mipmaps: true },
  });
  await json(`${PACK}/styles/M_InteriorTrim.material.json`, { ...JSON.parse(await readFile(`${PACK}/styles/M_BuildingTrim.material.json`, "utf8")) as object, id: TRIM, interiorAtlas: ATLAS });
  console.log(`${texture}: ${width} x ${height}, ${ROOMS.length} rooms`);
}
