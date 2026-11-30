import type { JsonObject } from "../../src/core/index.ts";
import { writeGlb } from "../../src/engine/procgen/glb.ts";
import { generateGrass, grassCropStage, grassSwayAmplitude } from "../../src/engine/procgen/grass.ts";
import { clumpTone } from "../../src/engine/procgen/grassClump.ts";
import { meshBounds } from "../../src/engine/procgen/mesh.ts";
import type { GrassRecipeData } from "../../src/features/plant/schema.ts";
import { binaryWithMeta, documentOutput, GENERATED_MODEL_OPTIMIZE, GENERATOR_VERSIONS, outputId, round, type Output } from "./outputs.ts";

/** Scales the draw distances of all grass and ground cover; the LOD switch stays. */
const GROUND_REACH_SCALE = 2;

const REACH = {
  ribbon: { lod: 0.023, start: 46, end: 70, spread: 30 },
  "ground-mat": { lod: 0.025, start: 16, end: 30, spread: 7 },
  clover: { lod: 0.009, start: 36, end: 54, spread: 6 },
  wildflower: { lod: 0.012, start: 41, end: 60, spread: 6 },
  "seed-head": { lod: 0.016, start: 44, end: 66, spread: 6 },
  rosette: { lod: 0.016, start: 27, end: 43, spread: 6 },
  bellflower: { lod: 0.012, start: 35, end: 52, spread: 6 },
  umbel: { lod: 0.012, start: 40, end: 58, spread: 6 },
} as const;
const CROP_REACH = { lod: 0.035, start: 34, end: 57, spread: 13 };

/** A clump's draw distances follow its height: a short sward fades sooner than a tall mound. */
function clumpReach(height: number) {
  const start = Math.round(Math.min(50, 25 + 70 * height));
  return { lod: 0.035, start, end: Math.round(start * 1.5), spread: 20 };
}

export function grassOutputs(recipeId: string, data: GrassRecipeData, folder: string, stem: string, stats: string[]): Output[] {
  const outputs: Output[] = [];
  const version = GENERATOR_VERSIONS.grass;
  const generated = { recipe: recipeId, generator: "grass", generatorVersion: version };
  const family = outputId(recipeId, "grass/family");
  const prototypes: JsonObject[] = [];
  const seeds = [...new Set(data.variants)];
  if (seeds.length === 0) throw new Error("A grass recipe needs at least one seed.");
  if (!seeds.every(Number.isInteger)) throw new Error("Grass seeds must be whole numbers.");
  const form = data.form ?? "ribbon";
  const reach = form === "clump" ? clumpReach(data.height) : grassCropStage(data) ? CROP_REACH : REACH[form];
  const sway = { amplitude: round(grassSwayAmplitude(data)), frequency: 0.72 };
  for (const [prototype, seed] of seeds.entries()) {
    const meshes = generateGrass(data, seed, clumpTone(prototype, seeds.length, data.toneSpread));
    const bounds = meshBounds(meshes[0].mesh);
    const height = round(bounds.max[1]);
    const lods = meshes.map(({ mesh, wind }, lod) => {
      const id = outputId(recipeId, `grass/${seed}/lod${lod}`);
      const name = `${stem}_${seed}_lod${lod}`;
      const bytes = writeGlb({
        nodes: [{ name, primitives: [{ mesh, material: 0, attributes: { _WIND: { data: wind, size: 4 } } }],
          extras: { forgeGenerated: { recipe: recipeId, seed, lod } } }],
        // A clump draws both windings itself, so its dome normals are not flipped on back faces.
        materials: [{ name: "Grass", baseColor: [1, 1, 1, 1], roughness: 0.88, doubleSided: form !== "clump" }],
        generator: `Forge procgen grass ${version}`,
      });
      binaryWithMeta(outputs, `${folder}/${name}.glb`, id, "forge.model@2", bytes, {
        optimize: GENERATED_MODEL_OPTIMIZE, collision: { convex: [] },
      }, generated);
      stats.push(`${name}.glb: ${mesh.positions.length / 3} vertices, ${mesh.indices.length / 3} triangles`);
      return { mesh: id, screenSize: lod === 0 ? 1 : reach.lod };
    });
    prototypes.push({ seed, height, lods });
    documentOutput(outputs, `${folder}/${stem}_${seed}.foliagetype.json`, {
      schema: "forge.foliageType/1", id: outputId(recipeId, `grass/${seed}/foliageType`),
      family, prototype, mesh: lods[0]!.mesh, lods: lods.slice(1),
      radius: round(form === "ribbon" ? Math.max(data.width, data.height * 0.37)
        : Math.max(bounds.max[0] - bounds.min[0], bounds.max[2] - bounds.min[2]) / 2),
      scaleMin: 0.8, scaleMax: 1.22, alignToNormal: form === "ground-mat" || form === "clump", castShadow: false, collision: false,
      cullStart: reach.start * GROUND_REACH_SCALE, cullEnd: reach.end * GROUND_REACH_SCALE, fadeSpread: reach.spread * GROUND_REACH_SCALE,
      sway: { ...sway, enabled: true, source: "vertex", height },
    });
  }
  documentOutput(outputs, `${folder}/${stem}.plantfamily.json`, {
    schema: "forge.plantFamily/1", id: family, generatorVersion: version, prototypes,
    collider: "none", sway, response: { habit: "evergreen" },
  });
  return outputs;
}
