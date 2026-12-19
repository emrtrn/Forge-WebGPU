// `forge generate` for `forge.deadwoodRecipe` (vegetation plan PG6, §4, §5.2, §6.5, §7.2):
// writes LOD GLBs (bark + optional heartwood cut caps), convex hull collider on LOD0,
// procedural heartwood KTX2 + material when blank, and one `forge.foliageType` per seed.

import type { JsonObject } from "../../src/core/index.ts";
import { defaultDeadwoodHeartwoodMaterial, generateDeadwood } from "../../src/engine/procgen/deadwood/deadwoodGenerator.ts";
import { writeGlb, type GlbPrimitive } from "../../src/engine/procgen/glb.ts";
import { bakeHeartwoodTexture } from "../../src/engine/procgen/texture/heartwoodTexture.ts";
import { encodeRgbaKtx2 } from "./ktx2.ts";
import {
  binaryWithMeta,
  documentOutput,
  GENERATED_MODEL_OPTIMIZE,
  GENERATOR_VERSIONS,
  outputId,
  placementFoliageFields,
  placementSinkField,
  round,
  type Output,
} from "./outputs.ts";

export async function deadwoodOutputs(
  recipeId: string,
  data: JsonObject,
  folder: string,
  stem: string,
  stats: string[],
  linkedTree: JsonObject | null = null,
): Promise<Output[]> {
  const outputs: Output[] = [];
  const version = GENERATOR_VERSIONS.deadwood;
  const generated = { recipe: recipeId, generator: "deadwood", generatorVersion: version };
  const materials = { ...(data.materials ?? {}) as { wood?: string | null; heartwood?: string | null } };
  const linkedMaterials = (linkedTree?.materials ?? {}) as { wood?: string | null };
  const woodMaterial = typeof materials.wood === "string"
    ? materials.wood
    : typeof linkedMaterials.wood === "string"
      ? linkedMaterials.wood
      : null;

  const variants = data.variants as number[] | undefined;
  const seeds = [...new Set(variants?.length ? variants : [1])];
  const defaultHeartwood = defaultDeadwoodHeartwoodMaterial(recipeId, materials.heartwood ?? null);
  let heartwoodMaterial: string | null = typeof materials.heartwood === "string" ? materials.heartwood : null;
  if (defaultHeartwood) {
    const baked = bakeHeartwoodTexture(seeds[0] ?? 1);
    for (const [slot, role, pixels, srgb] of [
      ["basecolor", "deadwood/heartwoodBaseColor", baked.baseColor, true],
      ["normal", "deadwood/heartwoodNormal", baked.normal, false],
      ["orm", "deadwood/heartwoodOrm", baked.orm, false],
    ] as const) {
      const ktx2 = await encodeRgbaKtx2(baked.size, baked.size, pixels, { srgb });
      binaryWithMeta(outputs, `${folder}/${stem}_heartwood_${slot}.ktx2`, outputId(recipeId, role), "forge.texture@2", ktx2, { anisotropy: 4, mipmaps: true }, generated);
    }
    documentOutput(outputs, `${folder}/${stem}_heartwood.material.json`, defaultHeartwood);
    heartwoodMaterial = defaultHeartwood.id;
  }

  for (const seed of seeds) {
    const result = generateDeadwood({ ...data, seed }, { linkedTree, collision: data.collision === "none" ? "none" : "hull" });
    if (!result.ok) throw new Error(`seed ${seed}: ${result.report.message}`);
    const lodIds: string[] = [];
    result.lods.forEach((lod, index) => {
      const name = `${stem}_${seed}_lod${index}`;
      const primitives: GlbPrimitive[] = [{ mesh: lod.bark, uvs: lod.bark.uvs, material: 0 }];
      if (lod.heartwood) primitives.push({ mesh: lod.heartwood, uvs: lod.heartwood.uvs, material: 1 });
      const bytes = writeGlb({
        nodes: [{ name, primitives, extras: { forgeGenerated: { recipe: recipeId, seed, lod: index } } }],
        materials: [
          { name: "Bark", baseColor: [0.32, 0.24, 0.17, 1], roughness: 0.9 },
          ...(lod.heartwood ? [{ name: "Heartwood", baseColor: [0.65, 0.52, 0.36, 1] as [number, number, number, number], roughness: 0.84 }] : []),
        ],
        generator: `Forge procgen deadwood ${version}`,
      });
      const id = outputId(recipeId, `deadwood/${seed}/lod${index}`);
      lodIds.push(id);
      const collision = index === 0 && result.collider && data.collision !== "none"
        ? { convex: [{ points: Array.from(result.collider.points, round) }] }
        : { convex: [] };
      binaryWithMeta(outputs, `${folder}/${name}.glb`, id, "forge.model@2", bytes, {
        materials: lod.heartwood ? [woodMaterial, heartwoodMaterial] : [woodMaterial],
        optimize: GENERATED_MODEL_OPTIMIZE,
        collision,
      }, generated);
      const lodStats = result.stats[index]!;
      stats.push(`${name}.glb: bark ${lodStats.bark.triangles}${lodStats.heartwood ? `, heartwood ${lodStats.heartwood.triangles}` : ""} triangles${index === 0 && result.collider ? `, collider ${result.collider.points.length / 3} points` : ""}`);
    });

    const typeId = outputId(recipeId, `deadwood/${seed}/foliageType`);
    const kind = data.kind === "log" || data.kind === "branch" ? data.kind : "stump";
    documentOutput(outputs, `${folder}/${stem}_${seed}.foliagetype.json`, {
      schema: "forge.foliageType/1",
      id: typeId,
      mesh: lodIds[0]!,
      collision: result.collider !== null && data.collision !== "none",
      alignToNormal: kind !== "stump",
      randomYaw: true,
      lods: lodIds.slice(1).map((mesh, index) => ({ mesh, screenSize: round(0.28 / 2.4 ** index) })),
      ...placementFoliageFields(data.foliage),
      ...(result.contacts.length ? { contacts: result.contacts.map(value => Math.round(value * 1000) / 1000) } : {}),
      ...placementSinkField(data.foliage, result.lods[0]!.bark),
    });
  }
  return outputs;
}
