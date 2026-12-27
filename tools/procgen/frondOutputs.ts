import type { JsonObject } from "../../src/core/index.ts";
import { frondSway, generateFronds } from "../../src/engine/procgen/frond.ts";
import { writeGlb } from "../../src/engine/procgen/glb.ts";
import { meshBounds, validateMesh } from "../../src/engine/procgen/mesh.ts";
import type { FrondRecipeData } from "../../src/features/plant/schema.ts";
import { binaryWithMeta, documentOutput, GENERATED_MODEL_OPTIMIZE, GENERATOR_VERSIONS, outputId, round, type Output } from "./outputs.ts";

export function frondOutputs(recipeId: string, data: FrondRecipeData, folder: string, stem: string, stats: string[]): Output[] {
  const version = GENERATOR_VERSIONS.frond;
  const generated = { recipe: recipeId, generator: "frond", generatorVersion: version };
  const family = outputId(recipeId, "frond/family");
  const seeds = [...new Set(data.variants)];
  if (seeds.length === 0) throw new Error("A frond recipe needs at least one seed.");
  if (!seeds.every(Number.isInteger)) throw new Error("Frond seeds must be whole numbers.");
  const outputs: Output[] = [], prototypes: JsonObject[] = [];
  const sway = frondSway(data.height);
  sway.amplitude = round(sway.amplitude);

  for (const [prototype, seed] of seeds.entries()) {
    const meshes = generateFronds(data, seed);
    const { min, max } = meshBounds(meshes[0].mesh);
    const height = round(max[1]);
    const lods = meshes.map(({ mesh, wind }, lod) => {
      const name = `${stem}_${seed}_lod${lod}`;
      const id = outputId(recipeId, `frond/${seed}/lod${lod}`);
      const problems = validateMesh(mesh);
      if (problems.length) throw new Error(`${name}: ${problems.join(", ")}`);
      const bytes = writeGlb({
        nodes: [{ name, primitives: [{ mesh, material: 0, attributes: { _WIND: { data: wind, size: 4 } } }],
          extras: { forgeGenerated: { recipe: recipeId, seed, lod } } }],
        materials: [{ name: "Grass", roughness: 0.88, doubleSided: true }],
        generator: `Forge procgen frond ${version}`,
      });
      binaryWithMeta(outputs, `${folder}/${name}.glb`, id, "forge.model@2", bytes, { optimize: GENERATED_MODEL_OPTIMIZE }, generated);
      stats.push(`${name}.glb: ${mesh.positions.length / 3} vertices, ${mesh.indices.length / 3} triangles`);
      return { mesh: id, screenSize: lod === 0 ? 1 : 0.088 };
    });
    prototypes.push({ seed, height, lods });
    documentOutput(outputs, `${folder}/${stem}_${seed}.foliagetype.json`, {
      schema: "forge.foliageType/1", id: outputId(recipeId, `frond/${seed}/foliageType`),
      family, prototype, mesh: lods[0]!.mesh, lods: lods.slice(1),
      radius: round(Math.max(max[0] - min[0], max[2] - min[2]) / 2),
      scaleMin: 0.8, scaleMax: 1.22, alignToNormal: true, castShadow: false, collision: false,
      cullStart: 29, cullEnd: 48, fadeSpread: 6,
      sway: { ...sway, enabled: true, height, source: "vertex" },
    });
  }
  documentOutput(outputs, `${folder}/${stem}.plantfamily.json`, {
    schema: "forge.plantFamily/1", id: family, generatorVersion: version,
    prototypes, collider: "none", sway, response: data.response?.herb?.enabled ? data.response : { habit: "evergreen" },
  });
  return outputs;
}
