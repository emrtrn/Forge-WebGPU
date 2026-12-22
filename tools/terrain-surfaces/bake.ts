// node tools/terrain-surfaces/bake.ts [PathGround Earth ForestFloor Meadow]
// World Builder terrain, Yüzey.4a v1. One native Poly Haven scan per tile.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const surfaces = {
  PathGround: { source: "gravel_ground_01", metres: 3, mean: [166, 142, 110], strength: 0.86, rough: 0.88 },
  Earth: { source: "dry_mud_field_001", metres: 3.3, mean: [139, 107, 75], strength: 0.76, rough: 0.87 },
  ForestFloor: { source: "forest_leaves_04", metres: 1.6, mean: [132, 105, 73], strength: 0.65, rough: 0.82 },
  Meadow: { source: "grass_ground", metres: 3.8, mean: [116, 124, 58], strength: 0.8, rough: 0.91 },
  // The river's bars and bed (Yuzey.8.4b). The scan also paves the rocky track.
  RiverGravel: { source: "rocky_trail", metres: 4.2, mean: [150, 145, 136], strength: 1, rough: 0.86 },
} as const;

// Turf and stones larger than the balancing radius keep their own light and relief.
const COARSE = new Set(["Meadow", "RiverGravel"]);

type MapName = "Diffuse" | "nor_gl" | "Rough" | "Displacement";
interface Scan {
  author: string;
  sha256: Record<MapName, string>;
}
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const cache = here("../../.forge-cache/yuzey/materials/");
const pack = here("../../content/packs/worldbuilder/surfaces/");
const scans: Record<string, Scan> = JSON.parse(await readFile(here("sources.json"), "utf8"));
type Files = Record<MapName, { "2k": { png: { url: string } } }>;
const downloads = new Map<string, Files>();
const size = 2048;
const count = size * size;
const byte = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)));
const linear = (v: number) => v < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const srgb = (v: number) => v < 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
const mean = (data: Float32Array) => data.reduce((a, b) => a + b, 0) / data.length;

// UUIDv5, URL namespace. The candidate uses the same IDs so only pixels change between runs.
function id(name: string): string {
  const hash = createHash("sha1").update(Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex"))
    .update("forge:worldbuilder/surfaces/" + name).digest();
  hash[6] = 0x50 | (hash[6]! & 15);
  hash[8] = 0x80 | (hash[8]! & 63);
  return "ast_" + hash.toString("hex", 0, 16);
}

async function download(url: string) {
  const response = await fetch(url, { headers: { "User-Agent": "Forge-WebGPU/1.0 (local terrain material preparation)" } });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}

async function sourceMap(source: string, map: MapName) {
  const file = cache + `sources/${source}_${map}.png`;
  let bytes: Buffer;
  let fetched = false;
  try {
    bytes = await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    if (!downloads.has(source)) {
      const response = await download("https://api.polyhaven.com/files/" + source);
      downloads.set(source, await response.json() as Files);
    }
    const url = downloads.get(source)![map]["2k"].png.url;
    if (!url.startsWith("https://dl.polyhaven.org/")) throw new Error("Unexpected Poly Haven download host");
    bytes = Buffer.from(await (await download(url)).arrayBuffer());
    fetched = true;
  }
  if (createHash("sha256").update(bytes).digest("hex") !== scans[source]!.sha256[map]) throw new Error("Scan changed: " + file);
  if (fetched) await writeFile(file, bytes);
  const { data, info } = await sharp(bytes, { ignoreIcc: map !== "Diffuse" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== size || info.height !== size || info.channels !== 3) throw new Error("Expected native 2K RGB: " + file);
  return data;
}

// Two separable box filters with periodic boundaries.
function blur(data: Float32Array, radius: number) {
  let broad = data;
  for (let pass = 0; pass < 4; pass++) {
    const next = new Float32Array(count);
    const stride = pass % 2 ? size : 1;
    for (let line = 0; line < size; line++) {
      const at = (i: number) => line * (size / stride) + (i & (size - 1)) * stride;
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += broad[at(i)]!;
      for (let i = 0; i < size; i++) {
        next[at(i)] = sum / (2 * radius + 1);
        sum += broad[at(i + radius + 1)]! - broad[at(i - radius)]!;
      }
    }
    broad = next;
  }
  return broad;
}

// Reduce large pools of light or colour that would reveal the repeat. Keep local
// differences in linear light. Use a shorter radius for small gravel and twigs.
function balance(data: Float32Array, target: number, name: string) {
  const fine = !COARSE.has(name);
  const broad = blur(data, fine ? 28 : 100);
  const average = mean(data);
  for (let i = 0; i < count; i++) {
    data[i] = data[i]! / (fine ? 0.96 * broad[i]! + 0.04 * average : 0.9 * broad[i]! + 0.1 * average);
  }
  if (fine) {
    // Bands of higher contrast in the gravel and clods form stripes in a 4×4 grid.
    const variance = blur(data.map((v) => (v - 1) ** 2), 28);
    const averageVariance = mean(variance);
    for (let i = 0; i < count; i++) {
      const contrast = Math.sqrt(averageVariance / (variance[i]! * 0.85 + averageVariance * 0.15));
      data[i] = Math.max(0.03, 1 + (data[i]! - 1) * contrast);
    }
  }
  if (name === "ForestFloor") {
    // Soften the brightest twigs without blurring the leaves.
    for (let i = 0; i < count; i++) {
      const value = data[i]!;
      if (value > 1.4) data[i] = 1.4 + 0.9 * (1 - Math.exp(-(value - 1.4) / 0.9));
    }
  }
  const gain = linear(target / 255) / mean(data);
  for (let i = 0; i < count; i++) {
    const value = data[i]! * gain;
    data[i] = value <= 0.72 ? value : 1 - 0.28 * Math.exp((0.72 - value) / 0.28);
  }
}

// Positive agreement with the independently supplied height map on BOTH axes.
// Rows run downwards. OpenGL normal G points up the image, terrain flipY=true.
function checkNormal(n: Float32Array, height: Buffer, axis: 0 | 1) {
  const step = axis === 0 ? 1 : size;
  let dot = 0, nn = 0, hh = 0;
  for (let y = 1; y < size - 1; y++) for (let x = 1; x < size - 1; x++) {
    const i = y * size + x;
    const h = (height[(i - step) * 3]! - height[(i + step) * 3]!) * (axis ? -1 : 1);
    dot += h * n[i]!;
    nn += n[i]! ** 2;
    hh += h * h;
  }
  const agreement = dot / Math.sqrt(nn * hh);
  if (!(agreement > 0.1)) throw new Error(`Normal/height alignment axis ${axis}: ${agreement}`);
  return agreement.toFixed(3);
}

// Aligned 2×2 footprints, before sRGB encoding and normal renormalisation.
function reduce(data: Float32Array) {
  const out = new Float32Array(count / 4);
  let j = 0;
  for (let y = 0; y < size; y += 2) for (let x = 0; x < size; x += 2) {
    const i = y * size + x;
    out[j++] = (data[i]! + data[i + 1]! + data[i + size]! + data[i + size + 1]!) * 0.25;
  }
  return out;
}

// One split stick reads as a repeated slash under raking light. Replace just
// that capsule with nearby leaf litter, using identical scan coordinates and
// smooth weights for colour, relief, roughness and the independent height check.
function coverStick(maps: Buffer[]) {
  const dx = 172, dy = -336;
  for (let y = 1280; y < 1760; y++) for (let x = 680; x < 1000; x++) {
    const u = x - 756, v = y - 1682;
    const along = Math.max(0, Math.min(1, (u * dx + v * dy) / (dx * dx + dy * dy)));
    const distance = Math.hypot(u - along * dx, v - along * dy);
    const t = Math.max(0, Math.min(1, (60 - distance) / 26));
    if (!t) continue;
    const weight = t * t * (3 - 2 * t);
    const dst = 3 * (y * size + x), src = dst - 3 * (576 * size + 116);
    for (const map of maps) for (let c = 0; c < 3; c++) {
      map[dst + c] = Math.round(map[dst + c]! * (1 - weight) + map[src + c]! * weight);
    }
  }
}

const json = (file: string, data: unknown) => writeFile(file, JSON.stringify(data, null, 2) + "\n");
await mkdir(cache + "sources/", { recursive: true });
await mkdir(cache + "2048/", { recursive: true });
await mkdir(pack, { recursive: true });
const heightOnly = process.argv.includes("--height-only");
const requested = process.argv.slice(2).filter(arg => arg !== "--height-only");
for (const name of requested) if (!Object.hasOwn(surfaces, name)) throw new Error("Unknown terrain surface " + name);
for (const [name, { source, metres, mean: target, strength, rough }] of Object.entries(surfaces)) {
  if (requested.length && !requested.includes(name)) continue;
  const height = await sourceMap(source, "Displacement");
  if (name === "ForestFloor") coverStick([height]);
  // Retain the relief of the aligned scan, with a common neutral height
  // between materials. This is a blend signal, not a vertex displacement.
  const relief = Float32Array.from({ length: count }, (_, i) => height[i * 3]! / 255);
  const average = mean(relief);
  for (let i = 0; i < count; i++) relief[i] = 0.5 + (relief[i]! - average) * (name === "PathGround" ? 0.8 : 1.35);
  const heightFile = name + "_Height.png";
  for (const width of [1024, 2048]) {
    const dir = width === size ? cache + "2048/" : pack;
    const bytes = Buffer.from((width === size ? relief : reduce(relief)).map(byte));
    await sharp(bytes, { raw: { width, height: width, channels: 1 } }).toColourspace("b-w").png().toFile(dir + heightFile);
    await json(dir + heightFile + ".meta.json", {
      schema: "forge.assetMeta/1", id: id(heightFile), type: "forge.texture@2", license: "CC0-1.0",
      source: { origin: "Poly Haven (tools/terrain-surfaces/bake.ts v1)", author: scans[source]!.author, url: "https://polyhaven.com/a/" + source },
      import: { anisotropy: 8, mipmaps: true },
    });
    if (heightOnly) {
      const file = dir + name + ".material.json";
      const material = JSON.parse(await readFile(file, "utf8"));
      await json(file, { ...material, terrainHeightTexture: id(heightFile) });
    }
    console.log(name, "height", width);
  }
  if (heightOnly) continue;
  const diffuse = await sourceMap(source, "Diffuse");
  const normals = await sourceMap(source, "nor_gl");
  const roughness = await sourceMap(source, "Rough");
  if (name === "ForestFloor") coverStick([diffuse, normals, roughness]);
  const channels = [0, 1, 2].map((c) => {
    const data = Float32Array.from({ length: count }, (_, i) => linear(diffuse[3 * i + c]! / 255));
    balance(data, target[c]!, name);
    return data;
  });
  if (name === "RiverGravel") {
    // Pale stones over dark gaps, hue kept: the bars are seen from far above, where the scan's own contrast is one grey.
    const [r, g, b] = channels as [Float32Array, Float32Array, Float32Array];
    const light = r.map((v, i) => 0.2126 * v + 0.7152 * g[i]! + 0.0722 * b[i]!), average = mean(light);
    const gain = light.map((v) => Math.max(0.12, 1 + (v / average - 1) * 1.9) * average / Math.max(v, 1e-4));
    for (const data of channels) for (let i = 0; i < count; i++) data[i] = Math.min(1, data[i]! * gain[i]!);
  }
  const normal = [0, 1, 2].map((c) => {
    const data = Float32Array.from({ length: count }, (_, i) => {
      const v = normals[3 * i + c]! / 255;
      // The gravel PNG encodes neutral XY at ~184, not 128.
      return (source === "gravel_ground_01" ? linear(v) : v) * 2 - 1;
    });
    if (c < 2) {
      const bias = mean(data);
      // Suppress long ridges in raking light while retaining local slopes.
      const broad = COARSE.has(name) ? null : blur(data, 14);
      const suppression = name === "PathGround" ? 0.8 : 0.94;
      for (let i = 0; i < count; i++) {
        const ridge = broad ? suppression * (broad[i]! - bias) : 0;
        data[i] = (data[i]! - bias - ridge) * strength;
      }
    }
    return data;
  });
  if (name === "ForestFloor") {
    // Balance leaf clusters without rotating the tangent-space normals.
    const x = normal[0]!, y = normal[1]!;
    const power = blur(x.map((v, i) => v * v + y[i]! * y[i]!), 32);
    const avg = mean(power);
    for (let i = 0; i < count; i++) {
      const gain = Math.sqrt(avg / (0.6 * power[i]! + 0.4 * avg));
      x[i] = x[i]! * gain;
      y[i] = y[i]! * gain;
    }
  }
  console.log(name, "normal/height", checkNormal(normal[0]!, height, 0), checkNormal(normal[1]!, height, 1));
  const r = Float32Array.from({ length: count }, (_, i) => roughness[3 * i + 1]! / 255);
  const shift = rough - mean(r);
  for (let i = 0; i < count; i++) r[i] = Math.min(1, Math.max(0, r[i]! + shift));
  const material = name + ".material.json";
  const colorFile = name + "_Color.webp", normalFile = name + "_Normal.png", roughFile = name + "_Roughness.png";
  for (const width of [1024, 2048]) {
    const dir = width === size ? cache + "2048/" : pack;
    const sample = (data: Float32Array) => width === size ? data : reduce(data);
    const colorBytes = Buffer.alloc(width * width * 3), normalBytes = Buffer.alloc(width * width * 3);
    const roughBytes = Buffer.from(sample(r).map(byte));
    const rgb = channels.map(sample);
    const [nx, ny, nz] = normal.map(sample) as [Float32Array, Float32Array, Float32Array];
    for (let i = 0; i < width * width; i++) {
      const x = nx[i]!, y = ny[i]!, z = Math.max(0.05, nz[i]!);
      const scale = 0.5 / Math.sqrt(x * x + y * y + z * z);
      normalBytes[3 * i] = byte(0.5 + x * scale);
      normalBytes[3 * i + 1] = byte(0.5 + y * scale);
      normalBytes[3 * i + 2] = byte(0.5 + z * scale);
      for (let c = 0; c < 3; c++) colorBytes[3 * i + c] = byte(srgb(rgb[c]![i]!));
    }
    const raw = { width, height: width, channels: 3 } as const;
    await sharp(colorBytes, { raw }).webp({ quality: 96, smartSubsample: true }).toFile(dir + colorFile);
    await sharp(normalBytes, { raw }).png().toFile(dir + normalFile);
    await sharp(roughBytes, { raw: { ...raw, channels: 1 } }).toColourspace("b-w").png().toFile(dir + roughFile);
    for (const file of [colorFile, normalFile, roughFile]) {
      await json(dir + file + ".meta.json", {
        schema: "forge.assetMeta/1", id: id(file), type: "forge.texture@2", license: "CC0-1.0",
        source: {
          origin: "Poly Haven (tools/terrain-surfaces/bake.ts v1)",
          author: scans[source]!.author, url: "https://polyhaven.com/a/" + source,
        },
        import: { anisotropy: 8, mipmaps: true },
      });
    }
    await json(dir + material, {
      schema: "forge.material/1", id: id(material), materialType: "standard",
      baseColor: "#" + Buffer.from(target).toString("hex"), baseColorTexture: id(colorFile),
      normalTexture: id(normalFile), roughnessTexture: id(roughFile),
      terrainHeightTexture: id(heightFile),
      uvTiling: [1, 1], terrainMetersPerRepeat: metres, flipY: true, roughness: 1,
    });
    console.log(id(material), width, (width / metres).toFixed(1), "px/m");
  }
}
