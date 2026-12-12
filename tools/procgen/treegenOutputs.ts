import { execFile, fork } from "node:child_process";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { isJsonObject, type JsonObject } from "../../src/core/index.ts";
import { writeGlb, type GlbPrimitive } from "../../src/engine/procgen/glb.ts";
import { compressGlb } from "./glbCompress.ts";
import { decodeKtx2Rgba, encodeRgbaKtx2 } from "./ktx2.ts";
import { binaryWithMeta, documentOutput, GENERATED_MODEL_OPTIMIZE, GENERATOR_VERSIONS, outputId, round, sha256, type Output } from "./outputs.ts";
import { makeFarOak, makeMiddleOak } from "./treegenCards.mjs";

const VERSION = "2.1.0";
const COMMIT = "a9ef045835155df44eb5b3ec6ad1fbef980a5646";
const ARCHIVE_SHA256 = "e030cc757d765d5caf25b4e1d87e2cfb94f27578d58b01f1c48b6b0f1499eb73";
const SOURCE_URL = `https://github.com/SamG-Coder/ProcThreeTree/tree/${COMMIT}`;
const ARCHIVE_URL = `https://codeload.github.com/SamG-Coder/ProcThreeTree/zip/${COMMIT}`;
const PROVENANCE = { license: "MIT", author: "SamG-Coder and contributors", url: SOURCE_URL };
const ADAPTER_VERSION = GENERATOR_VERSIONS.treegen;
const SLOTS = ["albedo", "normal", "orm"] as const;

interface TreeGenInput {
  readonly recipe: JsonObject;
  readonly profile: "game" | "full";
  readonly lodFactors?: readonly number[];
  readonly forest?: true;
}

interface TreeGenSurface {
  readonly name: "bark" | "leaf";
  readonly maps: Record<typeof SLOTS[number], { data: Uint8Array; width: number; height: number }>;
  readonly baseColor: string;
  readonly alphaTest: number;
  readonly roughness: number;
  readonly metalness: number;
  readonly aoIntensity: number;
}

interface TreeGenGeometry {
  readonly surfaces: readonly TreeGenSurface[];
  readonly lods: readonly { factor: number; primitives: GlbPrimitive[] }[];
  readonly height: number;
}

function readTreeGenInput(data: JsonObject): TreeGenInput {
  const { source, adapterVersion, recipe, profile = "game", lodFactors } = data;
  if (!isJsonObject(source) || source.version !== VERSION || source.commit !== COMMIT || source.archiveSha256 !== ARCHIVE_SHA256) {
    throw new Error(`TreeGen source must be v${VERSION}, commit ${COMMIT}, archive SHA-256 ${ARCHIVE_SHA256}`);
  }
  if (!isJsonObject(recipe) || recipe.species !== "English Oak" || recipe.seed !== 334 || recipe.asset !== undefined) {
    throw new Error("This TreeGen adapter supports English Oak, seed 334.");
  }
  if (profile === "forest") {
    if (adapterVersion !== 2 || lodFactors !== undefined) throw new Error("TreeGen forest profile requires adapterVersion 2 and uses fixed LOD factors.");
    return { recipe, profile: "game", forest: true, lodFactors: [0.08, 0.00597, 0.0001, 0.12] };
  }
  if (adapterVersion !== ADAPTER_VERSION) throw new Error(`TreeGen adapterVersion must be ${ADAPTER_VERSION}`);
  if (profile !== "game" && profile !== "full") throw new Error("TreeGen profile must be game or full");
  if (lodFactors === undefined) return { recipe, profile };
  if (profile !== "game" || !Array.isArray(lodFactors) || lodFactors.length !== 3 ||
      !lodFactors.every((factor, i) => typeof factor === "number" && Number.isFinite(factor) &&
        factor > 0 && factor <= 0.12 && (i === 0 || factor < lodFactors[i - 1]))) {
    throw new Error("TreeGen lodFactors requires three descending Game factors in (0, 0.12]");
  }
  return { recipe, profile, lodFactors: lodFactors as number[] };
}

async function sourceArchive(engineRoot: string): Promise<Uint8Array> {
  let archive: Uint8Array;
  try {
    archive = await readFile(join(engineRoot, ".forge-cache", "pg10", "treegen-pilot", "source.zip"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const response = await fetch(ARCHIVE_URL, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`TreeGen archive download: HTTP ${response.status}`);
    archive = new Uint8Array(await response.arrayBuffer());
  }
  if (sha256(archive) !== ARCHIVE_SHA256) throw new Error("TreeGen archive SHA-256 does not match the pinned source");
  return archive;
}

function runWorker(source: string, input: TreeGenInput): Promise<TreeGenGeometry> {
  return new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(new URL("./treegenWorker.mjs", import.meta.url)), [], {
      execArgv: [], serialization: "advanced", stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    let reply: { result?: TreeGenGeometry; error?: string } | undefined;
    child.once("message", message => { reply = message as typeof reply; });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0 && reply?.result) resolve(reply.result);
      else reject(new Error(`TreeGen worker: ${reply?.error ?? signal ?? `exit ${code} without geometry`}`));
    });
    child.send({ source, version: VERSION, ...input });
  });
}

async function generateGeometry(engineRoot: string, input: TreeGenInput): Promise<TreeGenGeometry> {
  const archive = await sourceArchive(engineRoot);
  const scratch = await mkdtemp(join(tmpdir(), "forge-treegen-"));
  try {
    const zip = join(scratch, "source.zip");
    const sourceFolder = `ProcThreeTree-${COMMIT}`;
    await writeFile(zip, archive);
    // Resolve the upstream Three imports against Forge's installed revision, as in the pilot.
    await symlink(join(engineRoot, "node_modules"), join(scratch, "node_modules"), "junction");
    const windows = process.platform === "win32";
    await promisify(execFile)(windows ? "tar.exe" : "unzip", windows
      ? ["-xf", zip, "-C", scratch, `${sourceFolder}/src`, `${sourceFolder}/package.json`]
      : ["-q", zip, `${sourceFolder}/src/*`, `${sourceFolder}/package.json`, "-d", scratch]);
    return await runWorker(join(scratch, sourceFolder), input);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

export async function treegenOutputs(
  engineRoot: string, recipeId: string, data: JsonObject, folder: string, stem: string, stats: string[], warnings: string[],
): Promise<Output[]> {
  const input = readTreeGenInput(data);
  const { lods: native, surfaces, height } = await generateGeometry(engineRoot, input);
  const seed = 334;
  const outputs: Output[] = [];
  const generated = { recipe: recipeId, generator: "treegen", generatorVersion: input.forest ? 2 : ADAPTER_VERSION };
  const id = (role: string): string => outputId(recipeId, `treegen/${role}`);
  const materials = [];
  let leafAlbedo: Uint8Array | undefined;
  for (const surface of surfaces) {
    const { name, alphaTest, baseColor, roughness, metalness, aoIntensity } = surface;
    const slots = {} as Record<typeof SLOTS[number], string>;
    for (const slot of SLOTS) {
      const { width, height, data: rgba } = surface.maps[slot];
      const bytes = await encodeRgbaKtx2(width, height, rgba, { srgb: slot === "albedo" });
      if (name === "leaf" && slot === "albedo") leafAlbedo = bytes;
      slots[slot] = id(`${name}/${slot}`);
      binaryWithMeta(outputs, `${folder}/${stem}_${name}_${slot}.ktx2`, slots[slot], "forge.texture@2", bytes,
        { anisotropy: 4, mipmaps: true }, generated, PROVENANCE);
    }
    const material = id(`${name}/material`);
    materials.push(material);
    documentOutput(outputs, `${folder}/${stem}_${name}.material.json`, {
      schema: "forge.material/1", id: material, materialType: "standard", baseColor,
      baseColorTexture: slots.albedo, normalTexture: slots.normal, ormTexture: slots.orm,
      flipY: false, side: "double", alphaMode: alphaTest > 0 ? "mask" : "opaque",
      alphaTest, roughness, metalness, aoIntensity,
    });
  }

  const model = async (name: string, lod: number, primitives: GlbPrimitive[], factor: number, cards: boolean): Promise<Uint8Array> =>
    compressGlb(writeGlb({
      nodes: [{ name, primitives, extras: { forgeGenerated: { ...generated, seed, lod },
        treegen: { version: VERSION, commit: COMMIT, profile: input.forest ? "forest" : input.profile, factor,
          ...(cards ? { leafClusterCards: true } : {}) } } }],
      materials: surfaces.map(surface => ({ name: surface.name, doubleSided: surface.name === "bark" || !cards })),
      generator: `TreeGen ${VERSION} / Forge adapter ${generated.generatorVersion}`,
    }));

  const lods = native.slice(0, 3);
  const cardMaterials = new Map<number, string>();
  if (input.forest) {
    const baselines = await Promise.all([3, 1, 2].map(i => model(`source-lod${i}`, i, native[i]!.primitives, native[i]!.factor, false)));
    const decoded = await decodeKtx2Rgba(leafAlbedo!);
    const texture = { width: decoded.width, height: decoded.height, rgba: decoded.data };
    const leaf = surfaces[1]!;
    const bakes = [
      await makeMiddleOak(baselines[0]!, baselines[1]!, texture, leaf.alphaTest),
      await makeFarOak(baselines[0]!, baselines[2]!, texture, leaf.alphaTest, { pairedFaces: true }),
    ];
    for (const [i, bake] of bakes.entries()) {
      const lod = i + 1, role = `lod${lod}/cards`;
      const atlas = id(`${role}/atlas`), material = id(`${role}/material`);
      const bytes = await encodeRgbaKtx2(bake.atlas.width, bake.atlas.height, bake.atlas.rgba, { srgb: true });
      binaryWithMeta(outputs, `${folder}/${stem}_lod${lod}_cards.ktx2`, atlas, "forge.texture@2", bytes,
        { anisotropy: 4, mipmaps: true }, generated, PROVENANCE);
      documentOutput(outputs, `${folder}/${stem}_lod${lod}_cards.material.json`, {
        schema: "forge.material/1", id: material, materialType: "standard", baseColor: "#d2d2d2",
        baseColorTexture: atlas, alphaMode: "mask", alphaTest: 0.32, side: "front", flipY: false,
        roughness: leaf.roughness, metalness: leaf.metalness,
      });
      lods[lod] = { ...lods[lod]!, primitives: [bake.wood, bake.primitive] };
      cardMaterials.set(lod, material);
    }
  }

  const chain = [];
  const screenSizes = [1, 0.42, 0.17];
  const budgets = [40_000, 5_000, 800];
  let radius = 0;
  for (const [lod, { factor, primitives }] of lods.entries()) {
    const name = `${stem}_${seed}_lod${lod}`;
    const cardMaterial = cardMaterials.get(lod);
    const bytes = await model(name, lod, primitives, factor, cardMaterial !== undefined);
    const mesh = id(`${seed}/lod${lod}`);
    chain.push({ mesh, screenSize: screenSizes[lod]! });
    binaryWithMeta(outputs, `${folder}/${name}.glb`, mesh, "forge.model@2", bytes,
      { materials: cardMaterial ? [materials[0]!, cardMaterial] : materials, optimize: GENERATED_MODEL_OPTIMIZE }, generated, PROVENANCE);
    const counts = primitives.map(({ mesh }) => ({ vertices: mesh.positions.length / 3, triangles: mesh.indices.length / 3 }));
    const vertices = counts.reduce((total, part) => total + part.vertices, 0);
    const triangles = counts.reduce((total, part) => total + part.triangles, 0);
    stats.push(`${name}.glb: ${vertices} vertices, ${triangles} triangles (bark ${counts[0]!.triangles}, leaf ${counts[1]!.triangles}, factor ${factor})`);
    if (input.profile === "game" && triangles > budgets[lod]!) {
      if (input.forest) throw new Error(`${name}: ${triangles} triangles exceed the forest LOD${lod} budget ${budgets[lod]}`);
      warnings.push(`${name}: ${triangles} source triangles exceed the experimental LOD${lod} target ${budgets[lod]}`);
    }
    if (lod === 0) for (const { mesh: { positions } } of primitives) {
      for (let i = 0; i < positions.length; i += 3) radius = Math.max(radius, Math.hypot(positions[i]!, positions[i + 2]!));
    }
  }
  const family = id("family");
  documentOutput(outputs, `${folder}/${stem}.plantfamily.json`, {
    schema: "forge.plantFamily/1", id: family, generatorVersion: generated.generatorVersion,
    prototypes: [{ seed, height: round(height), lods: chain }],
    materials: { wood: materials[0]!, leaf: materials[1]! },
    collider: "none", sway: { amplitude: 0 }, response: { habit: "deciduous" },
  });
  documentOutput(outputs, `${folder}/${stem}_${seed}.foliagetype.json`, {
    schema: "forge.foliageType/1", id: id(`${seed}/foliageType`),
    family, prototype: 0, mesh: chain[0]!.mesh, lods: chain.slice(1), radius: round(radius), collision: false,
    alignToNormal: false, sway: { enabled: false },
  });
  return outputs;
}
