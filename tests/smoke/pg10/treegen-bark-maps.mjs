import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Color } from "three";
import sharp from "sharp";
import { normalizeJsonAsset } from "../../../src/core/index.ts";
import { bakeSurfaceRecipe } from "../../../src/engine/procgen/texture/surfaceRecipe.ts";
import { SurfaceTextureRecipeAssetType } from "../../../src/features/procgen/schema.ts";
import { decodeKtx2Rgba } from "../../../tools/procgen/ktx2.ts";
import { sha256 } from "../../../tools/procgen/outputs.ts";
import { withTreeGenSource } from "../../../tools/procgen/treegenSource.ts";
import { REPO_ROOT } from "../renderPaths.ts";

export const pin = {
  version: "2.4.0",
  commit: "0aaa342b00cbe9ac9fd698a60811272d1f5fe778",
  archiveSha256: "91351111ac86d16e8d37b048772535b84720719d3a1a099bde3614fc3b2b3a4e",
};
export const sourceInput = { species: "English Oak", seed: 334, habit: "natural", barkScale: 1 };
export const barkInput = {
  barkType: "furrowed", bark: "#796955", weathering: 0.62,
  scars: 0.38, lichen: 0.35, ridges: 1, roughness: 0.82, barkDevelopment: 1,
};
export const importJson = async (path) => JSON.parse(await readFile(path, "utf8"));
export const writeJson = (path, value) => writeFile(path, JSON.stringify(value, null, 2) + "\n");

const slots = { basecolor: "baseColor", normal: "normal", orm: "orm" };
const bytesOf = array => Buffer.from(array.buffer, array.byteOffset, array.byteLength);
const channelNames = {
  basecolor: ["R", "G", "B", "A"], normal: ["X", "Y", "Z", "A"], orm: ["AO", "roughness", "metalness", "height"],
};

function comparePixels(expected, actual, names) {
  assert.equal(expected.length, actual.length);
  const channel = names.map(() => ({ changed: 0, error: 0, max: 0, min: 255, peak: 0 }));
  for (let i = 0; i < expected.length; i++) {
    const stats = channel[i % names.length], error = Math.abs(expected[i] - actual[i]);
    stats.changed += Number(error > 0);
    stats.error += error;
    stats.max = Math.max(stats.max, error);
    stats.min = Math.min(stats.min, actual[i]);
    stats.peak = Math.max(stats.peak, actual[i]);
  }
  return Object.fromEntries(names.map((name, i) => {
    const { error, ...stats } = channel[i];
    return [name, { ...stats, mae: error / (expected.length / names.length) }];
  }));
}

async function rawReference(folder, size) {
  const upstream = name => import(pathToFileURL(join(folder, "src", name + ".js")).href);
  const [{ rules }, { growthParameters }, { conditionMaterial }, { generateMaps }, { paintBark }, { noiseSource }] =
    await Promise.all(["rules", "growth", "conditions", "maps", "bark", "noise"].map(upstream));
  const input = { ...sourceInput, barkResolution: size };
  const params = conditionMaterial(growthParameters(rules(input)));
  const resolvedBark = Object.fromEntries(Object.keys(barkInput).map(key => [key, params[key] ?? 1]));
  assert.deepEqual(resolvedBark, barkInput);
  assert.equal(params.seed, sourceInput.seed);
  assert.equal(params.barkScale, sourceInput.barkScale);
  const { albedo, normal, orm } = generateMaps(input, "bark");
  assert.equal(albedo.colorSpace, "srgb");
  assert.equal(normal.colorSpace, "");
  assert.equal(orm.colorSpace, "");
  assert.equal(albedo.flipY, false);
  const height = new Float32Array(size * size);
  // generateMaps does not return the float field. Capture it with the same upstream painter and resolved inputs.
  const scratch = () => new Uint8ClampedArray(size * size * 4);
  paintBark(params, noiseSource(params.seed + 13), new Color(params.bark).convertLinearToSRGB().toArray(),
    { albedo: scratch(), orm: scratch(), height, n: size });
  return { baseColor: albedo.image.data, normal: normal.image.data, orm: orm.image.data, height };
}

function normalizedRecipe(size) {
  const raw = { profile: "treeGenBark", size: String(size), seed: sourceInput.seed, treeGenBark: barkInput };
  const doc = normalizeJsonAsset(SurfaceTextureRecipeAssetType, {
    schema: "forge.surfaceTextureRecipe/1", id: "ast_7fcef5726dfe48378b5c6450cb2ecd54", ...raw,
  }, { strict: true });
  assert.ok(doc.ok, JSON.stringify(doc.issues));
  return doc.value;
}

export async function compareSource(output) {
  const results = await withTreeGenSource(REPO_ROOT, pin, async folder => {
    const reports = [];
    for (const size of [512, 1024]) {
      const expected = await rawReference(folder, size), recipe = normalizedRecipe(size);
      const dir = join(output, "raw", String(size));
      await mkdir(dir, { recursive: true });
      const start = performance.now();
      const actual = bakeSurfaceRecipe(recipe);
      const bakeMs = Math.round(performance.now() - start);
      const repeated = bakeSurfaceRecipe(recipe);
      const maps = {};
      for (const key of [...Object.values(slots), "height"]) {
        const reference = bytesOf(expected[key]), candidate = bytesOf(actual[key]);
        await Promise.all([
          writeFile(join(dir, "treegen-" + key + ".bin"), reference),
          writeFile(join(dir, "forge-" + key + ".bin"), candidate),
        ]);
        const hash = sha256(candidate), sourceHash = sha256(reference);
        const perChannel = key === "height" ? undefined : comparePixels(reference, candidate,
          channelNames[Object.keys(slots).find(slot => slots[slot] === key)]);
        maps[key] = { sourceHash, hash, equal: sourceHash === hash, perChannel };
        assert.equal(sha256(bytesOf(repeated[key])), hash, "determinism " + key);
      }
      const repeatedTile = await sharp(bytesOf(actual.baseColor), { raw: { width: size, height: size, channels: 4 } })
        .resize(384, 384).png().toBuffer();
      await sharp({ create: { width: 1152, height: 1152, channels: 3, background: "#000" } })
        .composite(Array.from({ length: 9 }, (_, i) => ({ input: repeatedTile, left: i % 3 * 384, top: Math.floor(i / 3) * 384 })))
        .png().toFile(join(output, "treegen-" + size + "-tiles.png"));
      reports.push({ size, bakeMs, maps });
      console.log("PG10.1 raw source comparison", size, Object.entries(maps).map(([key, value]) => [key, value.equal]));
    }
    return reports;
  });
  await writeJson(join(output, "raw.json"), { pin, sourceInput, barkInput, results });
  assert.ok(results.every(({ maps }) => Object.values(maps).every(map => map.equal)));
  await compareResolutions(output);
  return results;
}

/** Compare like footprints by averaging a 2×2 texel block from the full-resolution raw map. */
export async function compareResolutions(output) {
  const results = {};
  for (const [slot, key] of Object.entries({ ...slots, height: "height" })) {
    const height = key === "height";
    const channels = height ? ["float height"] : channelNames[slot];
    const load = async (size) => {
      const bytes = await readFile(join(output, "raw", String(size), "forge-" + key + ".bin"));
      return height ? new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4) : bytes;
    };
    const [low, high] = await Promise.all([load(512), load(1024)]);
    const stride = channels.length;
    const errors = channels.map(() => 0);
    const row = 1024 * stride;
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
      for (let channel = 0; channel < stride; channel++) {
        const i = (y * 512 + x) * stride + channel;
        const j = (y * 2048 + x * 2) * stride + channel;
        const average = (high[j] + high[j + stride] + high[j + row] + high[j + row + stride]) * 0.25;
        errors[channel] += Math.abs(low[i] - average);
      }
    }
    results[slot] = Object.fromEntries(channels.map((channel, i) => [channel, errors[i] / (512 * 512)]));
  }
  await writeJson(join(output, "resolution-mae.json"), results);
}

function normalComparison(reference, decoded, size) {
  let meanAngle = 0, flippedMeanAngle = 0, flippedRowsError = 0, directionSamples = 0, agrees = 0;
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i += 4) {
    const rx = reference[i] - 128, ry = reference[i + 1] - 128, rz = reference[i + 2] - 128;
    const nx = decoded[i] - 128, ny = decoded[i + 1] - 128, nz = decoded[i + 2] - 128;
    const divisor = Math.hypot(rx, ry, rz) * Math.hypot(nx, ny, nz);
    const acos = dot => Math.acos(Math.max(-1, Math.min(1, dot / divisor))) * 180 / Math.PI;
    meanAngle += acos(rx * nx + ry * ny + rz * nz);
    flippedMeanAngle += acos(rx * nx - ry * ny + rz * nz);
    flippedRowsError += Math.abs(decoded[i + 1] - reference[4 * ((size - 1 - y) * size + x) + 1]);
    if (Math.abs(ry) >= 8) {
      directionSamples++;
      agrees += Number(Math.sign(ry) === Math.sign(ny));
    }
  }
  const pixels = size * size;
  return { meanAngle: meanAngle / pixels, ifGreenInvertedMeanAngle: flippedMeanAngle / pixels,
    ifRowsFlippedGreenMae: flippedRowsError / pixels, greenSignAgreement: agrees / directionSamples };
}

function meanChannel(bytes, channel) {
  let sum = 0;
  for (let index = channel; index < bytes.length; index += 4) sum += bytes[index];
  return sum / (bytes.length / 4);
}

export async function verifyKtx2(output, size, getFile) {
  const results = {};
  for (const [slot, key] of Object.entries(slots)) {
    const path = getFile(slot);
    const bytes = await readFile(path), meta = await importJson(path + ".meta.json");
    const reference = await readFile(join(output, "raw", String(size), "forge-" + key + ".bin"));
    assert.equal(meta.license, "MIT");
    assert.ok(meta.source.url.endsWith(pin.commit));
    assert.equal(meta.generated.contentHash, sha256(bytes));
    assert.equal(bytes.readUInt32LE(20), size);
    assert.equal(bytes.readUInt32LE(24), size);
    const mipCount = bytes.readUInt32LE(40), dfd = bytes.readUInt32LE(48);
    const transfer = bytes[dfd + 14];
    assert.equal(transfer, slot === "basecolor" ? 2 : 1, slot + " KTX2 transfer");
    assert.equal(mipCount, 1 + Math.log2(size));
    const levels = [];
    for (let level = 0; level < mipCount; level++) {
      const decoded = await decodeKtx2Rgba(bytes, level);
      assert.equal(decoded.width, size >> level);
      assert.equal(decoded.height, size >> level);
      assert.equal(decoded.data.length, decoded.width * decoded.height * 4);
      levels.push(decoded);
    }
    const decoded = levels[0].data;
    const channels = comparePixels(reference, decoded, channelNames[slot]);
    const normal = slot === "normal" ? normalComparison(reference, decoded, size) : undefined;
    if (normal) {
      assert.ok(normal.greenSignAgreement > 0.95);
      assert.ok(normal.meanAngle < normal.ifGreenInvertedMeanAngle);
      assert.ok(channels.Y.mae < normal.ifRowsFlippedGreenMae);
    }
    const mips = levels.map(({ width, data }) => ({
      width, meanRGBA: [0, 1, 2, 3].map(channel => meanChannel(data, channel)),
    }));
    if (slot === "orm") {
      assert.equal(channels.metalness.peak, 0);
      // UASTC is lossy. Allow a small byte error while requiring a varying height field.
      assert.ok(channels.height.mae < 6 && channels.height.peak > channels.height.min, JSON.stringify(channels.height));
      assert.ok(mips.every(mip => Math.abs(mip.meanRGBA[3] - mips[0].meanRGBA[3]) < 4));
    }
    results[slot] = { bytes: bytes.length, transfer: transfer === 2 ? "sRGB" : "linear", channels, normal, mips };
  }
  return results;
}
