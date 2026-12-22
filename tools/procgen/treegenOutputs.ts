import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isJsonObject, type JsonObject } from "../../src/core/index.ts";
import { convexHullCollider } from "../../src/engine/procgen/convexCollider.ts";
import { writeGlb, type GlbPrimitive } from "../../src/engine/procgen/glb.ts";
import { rockFootprint } from "../../src/engine/procgen/rock/rockFootprint.ts";
import { compressGlb } from "./glbCompress.ts";
import { decodeKtx2Rgba, encodeRgbaKtx2 } from "./ktx2.ts";
import { binaryWithMeta, documentOutput, GENERATED_MODEL_OPTIMIZE, GENERATOR_VERSIONS, outputId, placementFoliageFields, placementSinkField, round, srgbTriple, type Output } from "./outputs.ts";
import { makeFarOak, makeMiddleOak } from "./treegenCards.mjs";
import { resolveTreeGenSource, TREEGEN_PIN, treegenSourceUrl, withTreeGenSource, type TreeGenSource } from "./treegenSource.ts";
import { clusterRock, originAtTopFront, readRockCluster } from "./treegenRock.ts";
import { plantChannels, treegenImpostor } from "./treegenEnvironment.ts";

const ADAPTER_VERSION = GENERATOR_VERSIONS.treegen;
const SLOTS = ["albedo", "normal", "orm"] as const;
const STATIC_KINDS = new Set(["rock", "fungus", "debris", "moss"]);
const BUDGETS: Readonly<Record<string, readonly number[]>> = {
  tree: [40_000, 5_000, 800], shrub: [5_000, 800, 100], grass: [120, 80, 20], rock: [3_000, 600, 120],
};

interface TreeGenInput {
  readonly recipe: JsonObject;
  readonly profile: "game" | "full";
  readonly lodFactors?: readonly number[];
  readonly forest?: true;
  readonly environment?: true;
  readonly condition?: "dry" | "charred" | "defoliated";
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
  readonly kind: string;
  readonly evergreen: boolean;
}

function readTreeGenInput(data: JsonObject): TreeGenInput {
  const { adapterVersion, recipe, profile = "game", lodFactors, environment, condition } = data;
  if (!isJsonObject(recipe) || typeof recipe.species !== "string" || typeof recipe.seed !== "number" ||
      !Number.isInteger(recipe.seed) || recipe.seed < 0 || recipe.seed > 4294967295) {
    throw new Error("The TreeGen recipe needs a catalog species and an unsigned 32-bit seed.");
  }
  if (environment !== undefined && typeof environment !== "boolean") throw new Error("TreeGen environment must be a boolean");
  if (condition !== undefined && condition !== "dry" && condition !== "charred" && condition !== "defoliated") throw new Error("Unknown TreeGen condition");
  const extras: Pick<TreeGenInput, "environment" | "condition"> = {
    ...(environment ? { environment: true } : {}), ...(condition ? { condition } : {}),
  };
  if (profile === "forest") {
    if (adapterVersion !== 2 || lodFactors !== undefined) throw new Error("TreeGen forest profile requires adapterVersion 2 and uses fixed LOD factors.");
    if (recipe.species !== "English Oak" || recipe.seed !== 334 || condition) throw new Error("The clustered forest profile is for healthy English Oak, seed 334.");
    return { recipe, profile: "game", forest: true, lodFactors: [0.08, 0.00597, 0.0001, 0.12], ...extras };
  }
  if (adapterVersion !== ADAPTER_VERSION && adapterVersion !== 2) throw new Error("TreeGen adapterVersion must be 1 or 2");
  if ((environment || condition) && adapterVersion !== 2) throw new Error("TreeGen environment and shape presets require adapterVersion 2");
  if (profile !== "game" && profile !== "full") throw new Error("TreeGen profile must be game or full");
  if (lodFactors === undefined) return { recipe, profile, ...extras };
  if (profile !== "game" || !Array.isArray(lodFactors) || lodFactors.length !== 3 ||
      !lodFactors.every((factor, i) => typeof factor === "number" && Number.isFinite(factor) &&
        factor > 0 && factor <= 0.12 && (i === 0 || factor < lodFactors[i - 1]))) {
    throw new Error("TreeGen lodFactors requires three descending Game factors in (0, 0.12]");
  }
  return { recipe, profile, lodFactors: lodFactors as number[], ...extras };
}

function runWorker<T>(source: string, version: string, input: TreeGenInput | { catalog: true }): Promise<T> {
  return new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(new URL("./treegenWorker.mjs", import.meta.url)), [], {
      execArgv: [], serialization: "advanced", stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    let reply: { result?: T; error?: string } | undefined;
    child.once("message", message => { reply = message as typeof reply; });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0 && reply?.result) resolve(reply.result);
      else reject(new Error(`TreeGen worker: ${reply?.error ?? signal ?? `exit ${code} without geometry`}`));
    });
    child.send({ source, version, ...input });
  });
}

export async function treeGenCatalog(engineRoot: string, source: TreeGenSource = TREEGEN_PIN) {
  const records = await withTreeGenSource(engineRoot, source, folder =>
    runWorker<readonly { name: string; kind: string; tags: readonly string[] }[]>(folder, source.version, { catalog: true }));
  return { source, assets: records.map(record => ({
    ...record, output: STATIC_KINDS.has(record.kind) ? "model" : "plant", triangleBudgets: BUDGETS[record.kind] ?? null,
  })) };
}

export async function treegenOutputs(
  engineRoot: string, recipeId: string, data: JsonObject, folder: string, stem: string, stats: string[], warnings: string[],
): Promise<Output[]> {
  const input = readTreeGenInput(data);
  const source = await resolveTreeGenSource(engineRoot, data.source);
  const { lods: generatedLods, surfaces, height, kind, evergreen } = await withTreeGenSource(engineRoot, source, folder =>
    runWorker<TreeGenGeometry>(folder, source.version, input));
  if (data.collision !== undefined && data.collision !== "none" && ((data.collision !== "hull" && data.collision !== "surface") || kind !== "rock")) {
    throw new Error("TreeGen hull and surface collision are only available for rocks.");
  }
  if (data.origin !== undefined && data.origin !== "base" && (data.origin !== "front" || kind !== "rock")) {
    throw new Error("TreeGen front origin is only available for rocks.");
  }
  if (data.foliage !== undefined && kind !== "rock") throw new Error("TreeGen foliage placement is only available for rocks.");
  const cluster = readRockCluster(data.cluster);
  if (cluster && kind !== "rock") throw new Error("TreeGen clusters are only available for rocks.");
  const native = cluster ? clusterRock(generatedLods, cluster, input.recipe.seed as number) : generatedLods;
  if (data.origin === "front") originAtTopFront(native);
  const provenance = { license: "MIT", author: "SamG-Coder and contributors", url: treegenSourceUrl(source.commit) };
  const seed = input.recipe.seed as number;
  const outputs: Output[] = [];
  const generated = { recipe: recipeId, generator: "treegen", generatorVersion: data.adapterVersion as number };
  const id = (role: string): string => outputId(recipeId, `treegen/${role}`);
  const materials: Array<string | null> = [];
  const active = new Set(native.flatMap(lod => lod.primitives.map(part => part.material)));
  let leafAlbedo: Uint8Array | undefined;
  for (const [i, surface] of surfaces.entries()) {
    if (!active.has(i)) { materials.push(null); continue; }
    const { name, alphaTest, baseColor, roughness, metalness, aoIntensity } = surface;
    const slots = {} as Record<typeof SLOTS[number], string>;
    for (const slot of SLOTS) {
      const { width, height, data: rgba } = surface.maps[slot];
      const bytes = await encodeRgbaKtx2(width, height, rgba, { srgb: slot === "albedo" });
      if (name === "leaf" && slot === "albedo") leafAlbedo = bytes;
      slots[slot] = id(`${name}/${slot}`);
      binaryWithMeta(outputs, `${folder}/${stem}_${name}_${slot}.ktx2`, slots[slot], "forge.texture@2", bytes,
        { anisotropy: 4, mipmaps: true }, generated, provenance);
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
      nodes: [{ name, primitives: primitives.map((part, i) => ({ ...part, material: i })), extras: { forgeGenerated: { ...generated, seed, lod },
        treegen: { version: source.version, commit: source.commit, profile: input.forest ? "forest" : input.profile, factor,
          ...(cards ? { leafClusterCards: true } : {}) } } }],
      materials: primitives.map(({ material }) => ({ name: surfaces[material]!.name, doubleSided: surfaces[material]!.name === "bark" || !cards })),
      generator: `TreeGen ${source.version} / Forge adapter ${generated.generatorVersion}`,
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
      const atlas = id(`${role}/atlas`), normal = id(`${role}/normal`), material = id(`${role}/material`);
      const bytes = await encodeRgbaKtx2(bake.atlas.width, bake.atlas.height, bake.atlas.rgba, { srgb: true });
      binaryWithMeta(outputs, `${folder}/${stem}_lod${lod}_cards.ktx2`, atlas, "forge.texture@2", bytes,
        { anisotropy: 4, mipmaps: true }, generated, provenance);
      const normalBytes = await encodeRgbaKtx2(bake.atlas.width, bake.atlas.height, bake.normals, { srgb: false });
      binaryWithMeta(outputs, `${folder}/${stem}_lod${lod}_cards_normal.ktx2`, normal, "forge.texture@2", normalBytes,
        { anisotropy: 4, mipmaps: true }, generated, provenance);
      documentOutput(outputs, `${folder}/${stem}_lod${lod}_cards.material.json`, {
        schema: "forge.material/1", id: material, materialType: "standard", baseColor: leaf.baseColor,
        baseColorTexture: atlas, normalTexture: normal, normalSpace: "object", alphaMode: "mask", alphaTest: 0.32, side: "front", flipY: false,
        roughness: leaf.roughness, metalness: leaf.metalness,
      });
      lods[lod] = { ...lods[lod]!, primitives: [bake.wood, bake.primitive] };
      cardMaterials.set(lod, material);
    }
  }

  const chain = [];
  const screenSizes = [1, 0.42, 0.17];
  const budgets = BUDGETS[kind];
  let radius = 0;
  const staticModel = STATIC_KINDS.has(kind);
  const environment = input.environment && !staticModel;
  const footprint = kind === "rock" ? rockFootprint(lods[0]!.primitives[0]!.mesh.positions) : undefined;
  const collider = data.collision === "hull" ? convexHullCollider(lods[0]!.primitives[0]!.mesh.positions) : null;
  if (data.collision === "hull" && !collider) throw new Error("TreeGen rock has no usable convex hull.");
  // An opening a hull would close (an arch) collides by the lowest level's own surface.
  const surface = data.collision === "surface" ? lods.at(-1)!.primitives.map(({ mesh }) => ({ points: Array.from(mesh.positions, round), indices: Array.from(mesh.indices) })) : null;
  for (const [lod, { factor, primitives: original }] of lods.entries()) {
    const name = `${stem}_${seed}_lod${lod}`;
    const cardMaterial = cardMaterials.get(lod);
    const primitives = environment ? original.map(part => plantChannels(part, height, part.material === 1, cardMaterial !== undefined)) : original;
    const bytes = await model(name, lod, primitives, factor, cardMaterial !== undefined);
    const mesh = id(`${seed}/lod${lod}`);
    chain.push({ mesh, screenSize: screenSizes[lod]! });
    binaryWithMeta(outputs, `${folder}/${name}.glb`, mesh, "forge.model@2", bytes,
      { materials: primitives.map(part => part.material === 1 && cardMaterial ? cardMaterial : materials[part.material] ?? null),
        optimize: GENERATED_MODEL_OPTIMIZE, ...(lod === 0 && collider ? {
          collision: { convex: [{ points: Array.from(collider.points, round) }], physicalMaterial: "stone" },
        } : {}), ...(lod === 0 && surface ? { collision: { triangles: surface, physicalMaterial: "stone" } } : {}) }, generated, provenance);
    const counts = primitives.map(({ mesh }) => ({ vertices: mesh.positions.length / 3, triangles: mesh.indices.length / 3 }));
    const vertices = counts.reduce((total, part) => total + part.vertices, 0);
    const triangles = counts.reduce((total, part) => total + part.triangles, 0);
    const bark = counts[primitives.findIndex(part => part.material === 0)]?.triangles ?? 0;
    stats.push(`${name}.glb: ${vertices} vertices, ${triangles} triangles (bark ${bark}, leaf ${triangles - bark}, factor ${factor})`);
    const budget = budgets?.[lod];
    if (input.profile === "game" && budget !== undefined && triangles > budget) {
      if (input.forest) throw new Error(`${name}: ${triangles} triangles exceed the forest LOD${lod} budget ${budget}`);
      warnings.push(`${name}: ${triangles} source triangles exceed the ${kind} LOD${lod} target ${budget}`);
    }
    if (lod === 0) for (const { mesh: { positions } } of primitives) {
      for (let i = 0; i < positions.length; i += 3) radius = Math.max(radius, Math.hypot(positions[i]!, positions[i + 2]!));
    }
  }

  let impostor: JsonObject | undefined;
  if (environment) {
    const baked = treegenImpostor(lods[0]!.primitives.map(part => plantChannels(part, height, part.material === 1, false)),
      surfaces.map(surface => {
        const { data, width, height } = surface.maps.albedo;
        return { name: surface.name, alphaTest: surface.alphaTest, color: srgbTriple(surface.baseColor),
          texture: { rgba: data, width, height } };
      }), !input.forest);
    for (const slot of ["albedo", "normal"] as const) {
      const bytes = await encodeRgbaKtx2(baked.width, baked.height, baked[slot], { srgb: slot === "albedo" });
      binaryWithMeta(outputs, `${folder}/${stem}_impostor_${slot}.ktx2`, id(`impostor/${slot}`), "forge.texture@2", bytes,
        { anisotropy: 1, mipmaps: true }, generated, provenance);
    }
    impostor = { albedo: id("impostor/albedo"), normal: id("impostor/normal"), screenSize: 0.055,
      views: baked.views, frameSize: baked.frameSize, frames: baked.frames };
  }
  const family = id("family");
  if (!staticModel) documentOutput(outputs, `${folder}/${stem}.plantfamily.json`, {
    schema: "forge.plantFamily/1", id: family, generatorVersion: generated.generatorVersion,
    prototypes: [{ seed, height: round(height), lods: chain, ...(impostor ? { impostor } : {}) }],
    materials: { wood: materials[0] ?? null, leaf: materials[1] ?? null,
      ...(environment && cardMaterials.size ? { leafLods: [...cardMaterials.values()] } : {}) },
    collider: "none", sway: { amplitude: environment ? 0.22 : 0 }, response: {
      habit: evergreen ? "evergreen" : "deciduous",
      ...(environment && evergreen ? { spring: { foliage: 1, tint: "#e7f2de" }, autumn: { foliage: 1, tint: "#f0ead7" } } : {}),
    },
  });
  documentOutput(outputs, `${folder}/${stem}_${seed}.foliagetype.json`, {
    schema: "forge.foliageType/1", id: id(`${seed}/foliageType`),
    ...(staticModel ? {} : { family, prototype: 0 }), mesh: chain[0]!.mesh, lods: chain.slice(1), radius: round(radius),
    collision: collider !== null || surface !== null, ...(footprint ? { footprint } : {}),
    ...placementFoliageFields(data.foliage), ...placementSinkField(data.foliage, lods[0]!.primitives[0]!.mesh),
    alignToNormal: false, sway: environment ? { enabled: true, source: "vertex", amplitude: 0.22, height: round(height) } : { enabled: false },
    ...(impostor ? { impostor } : {}),
  });
  return outputs;
}
