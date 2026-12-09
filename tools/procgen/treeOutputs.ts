// `forge generate` for a `forge.treeRecipe` (vegetation plan PG2 / PG3, §5.2,
// §6.4; user decision 2026-11-18: one GLB per LOD, wood and leaves two
// material slots). Beside `<dir>/<stem>.treerecipe.json`, in `<dir>/<stem>/`:
// - `<stem>_leaf.ktx2` and `<stem>_leaf_normal.ktx2`: the spray atlas
//   (engine/procgen/texture/sprayTexture.ts), stored for the leaf material's V
//   flip (ktx2.ts);
// - optional `<stem>_leaf_points.ktx2`: the seasonal blossom and fruit mask;
// - per seed and LOD `<stem>_<seed>_lod<i>.glb` (meshopt, glbCompress.ts; user
//   decision 2026-11-25): primitive 0 the wood (slot 0, bark UVs), primitive 1
//   the spray cards (slot 1, atlas UVs); both carry `_WIND` (trunk bend, branch
//   sway, phase, flutter) and `_LEAF` (shedding threshold, on wood the share of
//   the twig tint; crown light), stable across LODs;
// - per seed `<stem>_<seed>_impostor_{albedo,normal}.ktx2`: the prototype's
//   impostor (engine/procgen/tree/treeImpostor.ts: wood left, leaves right);
// - the young seeds' (`young`) as `<stem>_<seed>_young…`, after the mature ones;
// - `<stem>.plantfamily.json`: one prototype per seed (its LOD chain,
//   impostor, height), the recipe's materials, collider and response profile;
// - per seed `<stem>_<seed>.foliagetype.json`: the prototype as a foliage type
//   (the family's, LOD0 and its LODs, its impostor, swaying from the vertex
//   weights).
// Textures are KTX2 (tools/procgen/ktx2.ts; PG3, user decision 2026-11-19).

import type { JsonObject } from "../../src/core/index.ts";
import { writeGlb, type GlbPrimitive } from "../../src/engine/procgen/glb.ts";
import { meshBounds } from "../../src/engine/procgen/mesh.ts";
import { defaultTreeLeafMaterial, treePrototypeRecipe, treePrototypes, treeRecipeAtlas, treeRecipePoints } from "../../src/engine/procgen/tree/treeRecipe.ts";
import { generateTree } from "../../src/engine/procgen/tree/treeGenerator.ts";
import { bakeTreeImpostor } from "../../src/engine/procgen/tree/treeImpostor.ts";
import { encodeImpostorFrames } from "../../src/engine/procgen/bake/impostorBounds.ts";
import { treeImpostorSurfaces, type TreeLooks } from "../../src/engine/procgen/tree/treeLook.ts";
import { compressGlb } from "./glbCompress.ts";
import { binaryWithMeta, documentOutput, GENERATED_MODEL_OPTIMIZE, GENERATOR_VERSIONS, outputId, round, type Output } from "./outputs.ts";
import { encodeRgbaKtx2 } from "./ktx2.ts";


const toLinear = (byte: number): number => { const c = byte / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const toSrgbByte = (linear: number): number => {
  const c = Math.min(1, Math.max(0, linear));
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
};

/**
 * The leaf layer's (the atlas's right half) coverage-weighted mean colour, averaged in linear light, as sRGB
 * `#rrggbb`: the far tint's colour (render/foliage/farBillboards.ts; the run-time read of an uncompressed
 * atlas, modelImpostor.ts `meanColor`, does the same). Null for an empty layer.
 */
function leafMeanHex(rgba: Uint8Array, width: number): string | null {
  let r = 0, g = 0, b = 0, weight = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if ((i / 4) % width < width / 2) continue;
    const alpha = rgba[i + 3]! / 255;
    if (alpha <= 0) continue;
    r += toLinear(rgba[i]!) * alpha; g += toLinear(rgba[i + 1]!) * alpha; b += toLinear(rgba[i + 2]!) * alpha;
    weight += alpha;
  }
  if (weight <= 0) return null;
  return `#${[r, g, b].map((c) => toSrgbByte(c / weight).toString(16).padStart(2, "0")).join("")}`;
}

export async function treeOutputs(
  recipeId: string, data: JsonObject, folder: string, stem: string, stats: string[],
  looks: TreeLooks = { wood: null, leaf: null },
): Promise<Output[]> {
  const outputs: Output[] = [];
  const version = GENERATOR_VERSIONS.tree, shrub = data.habit === "shrub";
  const generated = { recipe: recipeId, generator: "tree", generatorVersion: version };
  const materials = { ...data.materials as { wood: string | null; leaf: string | null } };
  const leaf = defaultTreeLeafMaterial(recipeId, materials.leaf);
  if (leaf) {
    documentOutput(outputs, `${folder}/${stem}_leaf.material.json`, leaf);
    materials.leaf = leaf.id;
  }
  const lods = data.lods as Array<JsonObject & { screenSize: number }>;

  const leafStarted = performance.now();
  const leafAtlas = treeRecipeAtlas(data);
  // Stored for the leaf material's flip (without one the GLB's own "Leaf", drawn the generated way: flipped).
  const flipY = looks.leaf?.flipY ?? true;
  const leafBytes = await encodeRgbaKtx2(leafAtlas.size, leafAtlas.size, leafAtlas.rgba, { srgb: true, flipY });
  const leafTextureId = outputId(recipeId, "tree/leafTexture");
  binaryWithMeta(outputs, `${folder}/${stem}_leaf.ktx2`, leafTextureId, "forge.texture@2", leafBytes, { anisotropy: 4, mipmaps: true }, generated);
  const normalBytes = await encodeRgbaKtx2(leafAtlas.size, leafAtlas.size, leafAtlas.normal, { srgb: false, flipY });
  binaryWithMeta(outputs, `${folder}/${stem}_leaf_normal.ktx2`, outputId(recipeId, "tree/leafNormal"), "forge.texture@2", normalBytes, { anisotropy: 4, mipmaps: true }, generated);
  stats.push(`${stem}_leaf.ktx2: ${leafAtlas.size} × ${leafAtlas.size} (sprays + normals), ${leafBytes.length + normalBytes.length} bytes, ${Math.round(performance.now() - leafStarted)} ms`);

  const pointsStarted = performance.now(), points = treeRecipePoints(data, leafAtlas);
  let familyPoints: JsonObject | null = null;
  if (points) {
    const path = `${stem}_leaf_points.ktx2`, mask = outputId(recipeId, "tree/leafPoints");
    const bytes = await encodeRgbaKtx2(points.size, points.size, points.rgba, { srgb: false, flipY });
    binaryWithMeta(outputs, `${folder}/${path}`, mask, "forge.texture@2", bytes, { anisotropy: 4, mipmaps: true }, generated);
    const { blossom, fruit } = data.spray as { blossom: JsonObject; fruit: JsonObject };
    familyPoints = { mask, blossomColor: blossom.color, centerColor: blossom.centerColor, fruitColor: fruit.color };
    stats.push(`${path}: ${points.size} × ${points.size}, ${bytes.length} bytes, ${Math.round(performance.now() - pointsStarted)} ms`);
  }

  const impostorLooks = treeImpostorSurfaces(looks, leafAtlas, data);

  const familyId = outputId(recipeId, "tree/family");
  const prototypes: JsonObject[] = [];
  for (const [prototype, { seed, young, key }] of treePrototypes(data).entries()) {
    const started = performance.now();
    const own = treePrototypeRecipe(data, { seed, young });
    const impostorSettings = (own.impostor ?? { enabled: false }) as { enabled: boolean; views: number; frameSize: string; screenSize: number; woodCutoff?: number; leafCutoff?: number; mipBias?: number };
    const result = generateTree(own);
    if (!result.ok) throw new Error(`seed ${key}: ${result.report.message}`);
    const lodIds: string[] = [];
    let height = 0;
    for (const [lod, mesh] of result.lods.entries()) {
      const name = `${stem}_${key}_lod${lod}`;
      const primitives: GlbPrimitive[] = [{ mesh: mesh.wood, uvs: mesh.wood.uvs, material: 0, attributes: { _WIND: { data: mesh.wood.attributes.wind, size: 4 }, _LEAF: { data: mesh.wood.attributes.leaf, size: 2 } } }];
      if (mesh.leaves) {
        primitives.push({
          mesh: mesh.leaves, uvs: mesh.leaves.uvs, material: 1,
          attributes: { _WIND: { data: mesh.leaves.attributes.wind, size: 4 }, _LEAF: { data: mesh.leaves.attributes.leaf, size: 2 } },
        });
      }
      const bytes = await compressGlb(writeGlb({
        nodes: [{ name, primitives, extras: { forgeGenerated: { recipe: recipeId, seed, ...(young ? { young } : {}), lod } } }],
        materials: [{ name: "Wood", baseColor: [0.35, 0.27, 0.2, 1], roughness: 0.9 }, { name: "Leaf", baseColor: [0.3, 0.45, 0.16, 1], roughness: 0.8, doubleSided: true }],
        generator: `Forge procgen tree ${version}`,
      }));
      const id = outputId(recipeId, `tree/${key}/lod${lod}`);
      lodIds.push(id);
      binaryWithMeta(outputs, `${folder}/${name}.glb`, id, "forge.model@2", bytes, {
        materials: [materials.wood, materials.leaf], optimize: GENERATED_MODEL_OPTIMIZE, collision: { convex: [] },
      }, generated);
      if (lod === 0) height = Math.max(meshBounds(mesh.wood).max[1], mesh.leaves ? meshBounds(mesh.leaves).max[1] : 0);
      const lodStats = result.stats[lod]!;
      stats.push(`${name}.glb: wood ${lodStats.wood.triangles}, leaves ${lodStats.leaves?.triangles ?? 0} triangles, leaf area index ${(result.crown.leafArea[lod]! / result.crown.referenceArea).toFixed(1)}, ${bytes.length} bytes`);
    }
    stats.push(`seed ${key}: ${result.stems} stems, ${result.sprays} sprays, ${Math.round(performance.now() - started)} ms`);

    let impostor: JsonObject = { albedo: null, normal: null, views: 8, screenSize: 0.03, color: null };
    if (!shrub && impostorSettings.enabled) {
      const bakeStarted = performance.now();
      const baked = bakeTreeImpostor(result.lods[0]!, impostorLooks, { views: impostorSettings.views, frameSize: Number(impostorSettings.frameSize) });
      const ids = { albedo: outputId(recipeId, `tree/${key}/impostor/albedo`), normal: outputId(recipeId, `tree/${key}/impostor/normal`) };
      let bytes = 0;
      for (const slot of ["albedo", "normal"] as const) {
        // Read with the atlas's own coordinates (impostorMaterial.ts): stored as baked.
        const ktx2 = await encodeRgbaKtx2(baked.width, baked.height, baked[slot], { srgb: slot === "albedo" });
        bytes += ktx2.length;
        binaryWithMeta(outputs, `${folder}/${stem}_${key}_impostor_${slot}.ktx2`, ids[slot], "forge.texture@2", ktx2, { anisotropy: 1, mipmaps: true }, generated);
      }
      // PG3b.2 / PG3b.4: every frame's crop, which is also the card's bounds (treeImpostor.ts TREE_IMPOSTOR_CROP).
      impostor = {
        albedo: ids.albedo, normal: ids.normal, views: baked.views, screenSize: round(impostorSettings.screenSize),
        color: leafMeanHex(baked.albedo, baked.width),
        frameSize: baked.frameSize, frames: encodeImpostorFrames(baked.crops, baked.frameSize),
        woodCutoff: round(impostorSettings.woodCutoff ?? 0.3), leafCutoff: round(impostorSettings.leafCutoff ?? 0.3),
        mipBias: round(impostorSettings.mipBias ?? -1),
      };
      stats.push(`seed ${key} impostor: ${baked.views} × ${baked.views} views, ${baked.width} × ${baked.height} × 2 textures, ${bytes} bytes, ${Math.round(performance.now() - bakeStarted)} ms`);
    }

    const chain = lodIds.map((mesh, lod) => ({ mesh, screenSize: lod === 0 ? 1 : round(Number(lods[lod]?.screenSize ?? 0.25)) }));
    prototypes.push({ seed, young, lods: chain, impostor, height: round(height) });
    const sway = data.sway as JsonObject;
    // Leave an LOD2 interval before fading a shrub out on the existing foliage path.
    const fadeStart = Math.max(75, height * 65);
    documentOutput(outputs, `${folder}/${stem}_${key}.foliagetype.json`, {
      schema: "forge.foliageType/1",
      id: outputId(recipeId, `tree/${key}/foliageType`),
      mesh: lodIds[0]!,
      family: familyId,
      prototype,
      radius: round(result.crown.radius),
      scaleMin: 0.85,
      scaleMax: 1.15,
      alignToNormal: false,
      collision: !shrub && data.collision !== "none",
      ...(shrub ? { cullStart: round(fadeStart), cullEnd: round(fadeStart * 1.35) } : {}),
      sway: { enabled: true, source: "vertex", amplitude: sway.amplitude, height: round(height), frequency: sway.frequency },
      lods: chain.slice(1),
      impostor,
    });
  }
  documentOutput(outputs, `${folder}/${stem}.plantfamily.json`, {
    schema: "forge.plantFamily/1",
    id: familyId,
    generatorVersion: version,
    prototypes,
    materials: { wood: materials.wood, leaf: materials.leaf },
    twigTint: (data.bark as JsonObject).twigTint,
    ...(familyPoints ? { points: familyPoints } : {}),
    collider: data.collision === "none" ? "none" : "trunk",
    sway: data.sway as JsonObject,
    response: data.response as JsonObject,
  });
  return outputs;
}
