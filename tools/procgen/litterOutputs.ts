// `forge generate` for `forge.litterRecipe` (vegetation plan PG6, §4, §6.5, §7.2):
// writes low-poly LOD GLBs (no collider) and one `forge.foliageType` per seed.

import type { JsonObject } from "../../src/core/index.ts";
import { writeGlb } from "../../src/engine/procgen/glb.ts";
import { generateLitter } from "../../src/engine/procgen/litter/litterGenerator.ts";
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

export function litterOutputs(
  recipeId: string,
  data: JsonObject,
  folder: string,
  stem: string,
  stats: string[],
  linkedTree: JsonObject | null = null,
  linkedRock: JsonObject | null = null,
): Output[] {
  const outputs: Output[] = [];
  const version = GENERATOR_VERSIONS.litter;
  const generated = { recipe: recipeId, generator: "litter", generatorVersion: version };
  const kind = data.kind === "cones" || data.kind === "twigs" || data.kind === "pebbles" ? data.kind : "leaves";
  const material = typeof data.material === "string"
    ? data.material
    : kind === "pebbles" && typeof linkedRock?.material === "string"
      ? linkedRock.material
      : null;

  const variants = data.variants as number[] | undefined;
  const seeds = [...new Set(variants?.length ? variants : [1])];
  for (const seed of seeds) {
    const result = generateLitter({ ...data, seed }, { linkedTree, linkedRock });
    if (!result.ok) throw new Error(`seed ${seed}: ${result.report.message}`);
    const lodIds: string[] = [];
    result.lods.forEach((mesh, index) => {
      const name = `${stem}_${seed}_lod${index}`;
      const bytes = writeGlb({
        nodes: [{ name, primitives: [{ mesh, material: 0 }], extras: { forgeGenerated: { recipe: recipeId, seed, lod: index } } }],
        materials: [{ name: "Litter", baseColor: [1, 1, 1, 1], roughness: kind === "pebbles" ? 0.9 : 0.88, doubleSided: kind === "leaves" || kind === "cones" }],
        generator: `Forge procgen litter ${version}`,
      });
      const id = outputId(recipeId, `litter/${seed}/lod${index}`);
      lodIds.push(id);
      binaryWithMeta(outputs, `${folder}/${name}.glb`, id, "forge.model@2", bytes, {
        materials: [material],
        optimize: GENERATED_MODEL_OPTIMIZE,
        collision: { convex: [] },
      }, generated);
      const lodStats = result.stats[index]!;
      stats.push(`${name}.glb: ${lodStats.vertices} vertices, ${lodStats.triangles} triangles`);
    });

    const typeId = outputId(recipeId, `litter/${seed}/foliageType`);
    documentOutput(outputs, `${folder}/${stem}_${seed}.foliagetype.json`, {
      schema: "forge.foliageType/1",
      id: typeId,
      mesh: lodIds[0]!,
      collision: false,
      alignToNormal: true,
      randomYaw: true,
      castShadow: kind !== "leaves",
      lods: lodIds.slice(1).map((mesh, index) => ({ mesh, screenSize: round(0.18 / 2.2 ** index) })),
      ...placementFoliageFields(data.foliage),
      ...placementSinkField(data.foliage, result.lods[0]!),
    });
  }
  return outputs;
}
