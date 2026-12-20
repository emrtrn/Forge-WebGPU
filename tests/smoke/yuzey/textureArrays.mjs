// node tests/smoke/yuzey/textureArrays.mjs
// Compare both Yüzey.4a candidates with the current v3 palettes and weather snow.
import assert from "node:assert/strict";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";
import { SMOKE_PORT } from "../renderPaths.ts";
import { normalizeGroundCover } from "../../../src/engine/worldbuilder/groundCover.ts";
import { HILLS_MATERIALS } from "../../../src/engine/worldbuilder/naturalTerrain.ts";

const output = ".forge-cache/yuzey/arrays";
const pack = "content/packs/worldbuilder";
const candidateFolders = { 1024: `${pack}/surfaces`, 2048: ".forge-cache/yuzey/materials/2048" };
const readJson = async file => JSON.parse(await readFile(file, "utf8"));
const slash = path => path.replaceAll("\\", "/");
const sourceFiles = await Promise.all(["content/packs/starter", pack].map(async root =>
  (await readdir(root, { recursive: true })).map(file => slash(join(root, file)))));

async function assetsAt(files) {
  return Object.fromEntries(await Promise.all(files.map(async path => {
    const value = await readJson(path);
    const material = path.endsWith(".material.json");
    const file = material ? path : path.slice(0, -".meta.json".length);
    return [value.id, material ? { type: "forge.material", file }
      : { type: "forge.texture", file, import: value.import }];
  })));
}

const assetFiles = files => files.filter(file => /\.(material\.json|(?:png|jpe?g|webp|ktx2)\.meta\.json)$/i.test(file));
const baseAssets = await assetsAt(assetFiles(sourceFiles.flat()));
const names = ["PathGround", "Earth", "ForestFloor", "Meadow"];
const candidates = await Promise.all(Object.entries(candidateFolders).map(async ([size, folder]) => {
  const replacements = await assetsAt(assetFiles((await readdir(folder)).map(file => `${folder}/${file}`)));
  const ids = Object.fromEntries(await Promise.all(names.map(async name => [
    (await readJson(`${folder}/${name}.material.json`)).id, name,
  ])));
  return { size: Number(size), ids, assets: { ...baseAssets, ...replacements } };
}));
assert.deepEqual(candidates[0].ids, candidates[1].ids, "candidate material IDs must match");

const cases = [];
for (const name of ["forest", "meadow", "farmland", "steppe", "desert", "alpine"]) {
  const { cover, issues } = normalizeGroundCover((await readJson(`${pack}/covers/${name}.cover.json`)).data);
  assert.deepEqual(issues, []);
  const layers = cover.layers.map(({ id, material, color }) => ({
    id, color, material: id === "rock" ? HILLS_MATERIALS.get(id) : material,
  }));
  cases.push({ name: `${name}-inland`, layers });
}

async function measure({ candidate, cases }) {
  const progress = message => console.log(`[texture arrays] ${message}`);
  progress("loading terrain modules");
  const {
    WebGPURenderer, SRGBColorSpace, NoColorSpace, createTerrainLayerTextures, readTerrainLayerPixels,
    createSurfaceMaterials, MaterialAssetType, createTextureSource, assetUrlsFromIndex, createResourceCache,
    terrainLayerAppearance, TERRAIN_SNOW_MATERIAL,
  } = await import("/array-probe-deps.mjs");
  function equal(actual, expected, label) {
    if (actual !== expected) throw new Error(`${label}: ${actual}, expected ${expected}`);
  }
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter || adapter.info.isFallbackAdapter) throw new Error("Hardware WebGPU adapter required");
  const { vendor, architecture, device: model, description, isFallbackAdapter } = adapter.info;
  progress(`hardware adapter (${vendor} ${architecture})`);
  const device = await adapter.requestDevice();
  const gpuErrors = [];
  device.addEventListener("uncapturederror", ({ error }) => gpuErrors.push(error.message));
  const renderer = new WebGPURenderer({ device });
  await renderer.init();
  equal(renderer.backend.isWebGPUBackend, true, "render backend");
  progress(`WebGPU ready (${vendor} ${architecture})`);
  const warnings = [];
  const urls = assetUrlsFromIndex(candidate.assets, file => `/array-source/${encodeURIComponent(file)}`);
  const textures = createTextureSource(urls, null, () => renderer.getMaxAnisotropy());
  const materials = createSurfaceMaterials({ urls, type: MaterialAssetType, textures, strict: true,
    textureOwner: createResourceCache().owner("surface candidate"), warn: message => warnings.push(message) });
  const byId = new Map();
  const appearance = async id => {
    if (!byId.has(id)) byId.set(id, materials.terrainLayer(id).then(material => terrainLayerAppearance(2048, material)));
    return byId.get(id);
  };
  const dimensions = texture => texture ? [texture.image.width, texture.image.height] : null;
  const source = ({ texture, normalTexture, roughnessTexture, detail }) => ({
    color: dimensions(texture), normal: dimensions(normalTexture), roughness: dimensions(roughnessTexture),
    detail: dimensions(detail?.normalTexture), detailSlices: detail ? detail.atlasSize ** 2 : 0,
  });
  const describe = (texture, format) => {
    if (!texture) return null;
    renderer.initTexture(texture);
    const gpu = renderer.backend.get(texture).texture;
    const { width, height, depthOrArrayLayers: slices, mipLevelCount } = gpu;
    equal(gpu.format, format, "GPU texel format");
    equal(mipLevelCount, Math.floor(Math.log2(Math.max(width, height))) + 1, "mip count");
    const cpuBytes = texture.image.data.byteLength;
    equal(cpuBytes, width * height * slices * 4, "CPU base bytes");
    const mips = Array.from({ length: mipLevelCount }, (_, level) => ({
      level, bytes: Math.max(1, width >> level) * Math.max(1, height >> level) * slices * 4,
    }));
    return { width, height, slices, format, cpuBytes, mips,
      gpuDescriptorBytes: mips.reduce((sum, mip) => sum + mip.bytes, 0) };
  };

  const measurements = [];
  const validated = new Map();
  const weatherSnow = await appearance(TERRAIN_SNOW_MATERIAL);
  try {
    for (const [id, name] of Object.entries(candidate.ids)) {
      const input = await appearance(id);
      // Use a single full-resolution candidate slice for a byte-exact check.
      // Snow can resize the complete palette's color array above 1K.
      const arrays = createTerrainLayerTextures([input]);
      try {
        equal(arrays.albedo.image.width, candidate.size, `${name} array size`);
        equal(input.texture.colorSpace, SRGBColorSpace, `${name} source color`);
        equal(input.roughnessTexture.colorSpace, NoColorSpace, `${name} source roughness`);
        equal(input.normalTexture.colorSpace, NoColorSpace, `${name} source normal`);
        equal(arrays.roughnessInAlpha[0], true, `${name} roughness alpha flag`);
        const color = readTerrainLayerPixels(input.texture, input.flipY).data;
        const roughness = readTerrainLayerPixels(input.roughnessTexture, input.flipY).data;
        equal(color.length, candidate.size ** 2 * 4, `${name} source resolution`);
        equal(roughness.length, color.length, `${name} roughness resolution`);
        const packed = arrays.albedo.image.data;
        let min = 255, max = 0, originalAlphaChanged = 0;
        for (let pixel = 0; pixel < packed.length; pixel += 4) {
          const green = roughness[pixel + 1];
          if (packed[pixel] !== color[pixel] || packed[pixel + 1] !== color[pixel + 1]
            || packed[pixel + 2] !== color[pixel + 2] || packed[pixel + 3] !== green) {
            throw new Error(`${name} RGB / roughness G→A mismatch at pixel ${pixel / 4}`);
          }
          min = Math.min(min, green);
          max = Math.max(max, green);
          originalAlphaChanged += Number(color[pixel + 3] !== green);
        }
        if (min === max || !originalAlphaChanged) throw new Error(`${name} needs a varying roughness map`);
        validated.set(name, { pixels: color.length / 4, min, max, originalAlphaChanged });
      } finally {
        arrays.dispose();
      }
    }
    for (const { name, layers } of cases) {
      progress(name);
      const inputs = await Promise.all(layers.map(layer => layer.material ? appearance(layer.material)
        : { color: layer.color, flipY: false }));
      const arrays = createTerrainLayerTextures(inputs, weatherSnow);
      try {
        const layerSources = layers.map((layer, i) => ({ ...layer, ...source(inputs[i]),
          colorSlice: arrays.albedoIndex[i], normalSlice: arrays.normalIndex[i], detailSlice: arrays.detailIndex[i],
          roughnessInAlpha: arrays.roughnessInAlpha[i],
        }));
        equal(arrays.albedo.colorSpace, SRGBColorSpace, "color array interpretation");
        equal(arrays.normals.colorSpace, NoColorSpace, "normal array interpretation");
        const edge = arrays.albedo.image.width;
        let checkedAlpha = 0;
        for (let i = 0; i < layers.length; i += 1) {
          if (!candidate.ids[layers[i].material] || edge === candidate.size) continue;
          const { data, width, height } = readTerrainLayerPixels(inputs[i].roughnessTexture, inputs[i].flipY);
          const wrap = (coordinate, size) => (coordinate + size) % size;
          const green = (x, y) => data[(wrap(y, height) * width + wrap(x, width)) * 4 + 1];
          const coordinates = [0, 1, Math.floor(edge / 4), Math.floor(edge / 2), edge - 2, edge - 1];
          for (const x of coordinates) for (const y of coordinates) {
            const sourceX = (x + 0.5) * width / edge - 0.5;
            const sourceY = (y + 0.5) * height / edge - 0.5;
            const left = Math.floor(sourceX), top = Math.floor(sourceY);
            const dx = sourceX - left, dy = sourceY - top;
            const mix = (a, b, t) => a + (b - a) * t;
            const expected = Math.round(mix(mix(green(left, top), green(left + 1, top), dx),
              mix(green(left, top + 1), green(left + 1, top + 1), dx), dy));
            const offset = ((arrays.albedoIndex[i] * edge + y) * edge + x) * 4 + 3;
            equal(arrays.albedo.image.data[offset], expected, `${name} ${layers[i].id} resampled alpha ${x},${y}`);
            checkedAlpha += 1;
          }
        }
        const color = describe(arrays.albedo, "rgba8unorm-srgb");
        const normal = describe(arrays.normals, "rgba8unorm");
        if (!arrays.snow || arrays.snow.slice < 0) throw new Error(`${name} weather snow slice missing`);
        await device.queue.onSubmittedWorkDone();
        measurements.push({ name, layerSources, checkedAlpha, weatherSnow: {
          ...source(weatherSnow), colorSlice: arrays.snow.slice, sharesPaintSlice: layers.some(l => l.material === TERRAIN_SNOW_MATERIAL),
        }, color, normal, cpuBytes: color.cpuBytes + normal.cpuBytes,
        gpuDescriptorBytes: color.gpuDescriptorBytes + normal.gpuDescriptorBytes });
      } finally {
        arrays.dispose();
      }
    }
    if (warnings.length) throw new Error(warnings.join("\n"));
    if (gpuErrors.length) throw new Error(gpuErrors.join("\n"));
    equal(validated.size, Object.keys(candidate.ids).length, "validated candidates");
    return { size: candidate.size, adapter: { vendor, architecture, model, description, isFallbackAdapter },
      measurements, alpha: Object.fromEntries(validated) };
  } finally {
    renderer.dispose();
    device.destroy();
  }
}

const probeModule = `
export { WebGPURenderer, SRGBColorSpace, NoColorSpace } from "three/webgpu";
export { createTerrainLayerTextures } from "/src/render/materials/terrain.ts";
export { readTerrainLayerPixels } from "/src/render/materials/terrainLayerArray.ts";
export { terrainLayerAppearance, TERRAIN_SNOW_MATERIAL } from "/src/render/resources/terrains.ts";
export { createSurfaceMaterials } from "/src/render/resources/surfaceMaterials.ts";
export { createTextureSource } from "/src/render/resources/textures.ts";
export { assetUrlsFromIndex } from "/src/render/resources/assetUrls.ts";
export { createResourceCache } from "/src/render/resources/resourceCache.ts";
export { MaterialAssetType } from "/src/features/material/schema.ts";
`;
const sources = new Set(candidates.flatMap(({ assets }) => Object.values(assets).map(({ file }) => file)));
const server = await createServer({ configFile: false, cacheDir: resolve(output, "vite"),
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { host: "127.0.0.1", port: SMOKE_PORT, strictPort: true, hmr: false,
    watch: { ignored: ["**/.forge-cache/**"] } },
  plugins: [{ name: "terrain-array-probe", resolveId: id => id === "/array-probe-deps.mjs" ? "\0array-probe-deps.mjs" : null,
    load: id => id === "\0array-probe-deps.mjs" ? probeModule : null }],
});
await mkdir(output, { recursive: true });
try {
  await server.listen();
  const browser = await chromium.launch({ channel: "chrome", headless: false });
  const results = [];
  try {
    for (const candidate of candidates) {
      const page = await browser.newPage({ baseURL: server.resolvedUrls.local[0] });
      page.on("console", message => {
        if (message.type() === "error" || message.text().startsWith("[texture arrays]")) console.log(message.text());
      });
      try {
        await page.route("**/array-probe", route => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
        await page.route("**/array-source/*", route => {
          const file = decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-1));
          return sources.has(file) ? route.fulfill({ path: file }) : route.abort();
        });
        await page.goto("/array-probe");
        console.log(`Measuring ${candidate.size} on WebGPU`);
        const result = await page.evaluate(measure, { candidate, cases });
        const sizes = await Promise.all(Object.entries(candidate.ids).map(async ([id, name]) => {
          const material = await readJson(candidate.assets[id].file);
          const paths = ["baseColorTexture", "normalTexture", "roughnessTexture"].map(slot => candidate.assets[material[slot]].file);
          return [name, Object.fromEntries(await Promise.all(paths.map(async file => [file, (await stat(file)).size])))];
        }));
        results.push({ ...result, sourceFileBytes: Object.fromEntries(sizes) });
        console.log(`${candidate.size}: ${result.measurements.length} palettes, ${Object.keys(result.alpha).length} validated RGBA sources`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  const report = join(output, "texture-arrays.json");
  await writeFile(report, JSON.stringify({
    units: "bytes", cpuBytes: "actual DataArrayTexture base-level Uint8Array lengths",
    gpuDescriptorBytes: "logical RGBA8 texel footprint from actual WebGPU texture descriptors, includes every mip; driver allocation is unavailable",
    results,
  }, null, 2) + "\n");
  console.log(report);
} finally {
  await server.close();
}
