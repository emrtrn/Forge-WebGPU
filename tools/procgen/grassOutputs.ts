import type { JsonObject } from "../../src/core/index.ts";
import { writeGlb } from "../../src/engine/procgen/glb.ts";
import { generateGrass, grassCropStage, grassHerbForm, grassIsWetland, grassSwayAmplitude } from "../../src/engine/procgen/grass.ts";
import { clumpTone } from "../../src/engine/procgen/grassClump.ts";
import { isFloatingForm, projectedCover } from "../../src/engine/procgen/grassFloating.ts";
import { isGardenForm, type GardenForm } from "../../src/engine/procgen/grassGarden.ts";
import { isSubmergedForm } from "../../src/engine/procgen/grassSubmerged.ts";
import { meshBounds } from "../../src/engine/procgen/mesh.ts";
import { streamForms } from "../../src/engine/procgen/grassStream.ts";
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
  // Lake shore stands: the cards come in while the High profile still draws across the lake.
  reed: { lod: 0.05, patchLod: 0.044, start: 50, end: 75, spread: 10 },
  cattail: { lod: 0.045, patchLod: 0.042, start: 45, end: 68, spread: 10 },
  sedge: { lod: 0.025, start: 35, end: 52, spread: 8 },
  rush: { lod: 0.025, start: 35, end: 52, spread: 8 },
  iris: { lod: 0.02, start: 35, end: 52, spread: 8 },
  "marsh-marigold": { lod: 0.015, start: 28, end: 43, spread: 6 },
  horsetail: { lod: 0.03, start: 29, end: 44, spread: 6 },
  butterbur: { lod: 0.025, start: 33, end: 50, spread: 7 },
  "water-mint": { lod: 0.025, start: 26, end: 40, spread: 6 },
  // Floating plants (PLE-04): lily pads read from across a lake; a duckweed patch drops its fronds for the
  // blended mat (LOD 1) within a few metres, so the far patches never shimmer.
  "water-lily": { lod: 0.03, patchLod: 0.019, start: 60, end: 90, spread: 10 },
  duckweed: { lod: 0.12, start: 50, end: 75, spread: 8 },
  // Submerged plants (PLE-05): the water hides them within metres of depth; their fine leaves give way to LOD 1's
  // broader ones early, so a leaf a pixel wide does not flicker.
  hornwort: { lod: 0.09, start: 16, end: 24, spread: 4 },
  milfoil: { lod: 0.08, start: 17, end: 25, spread: 4 },
  crowfoot: { lod: 0.075, start: 21, end: 32, spread: 5 },
  watercress: { lod: 0.05, start: 14, end: 22, spread: 4 },
  starwort: { lod: 0.06, start: 12, end: 19, spread: 3 },
  pondweed: { lod: 0.075, start: 11, end: 18, spread: 3 },
  eelgrass: { lod: 0.075, start: 11, end: 18, spread: 3 },
  "water-moss": { lod: 0.04, start: 8, end: 14, spread: 2 },
  // Vegetable beds (PSL.14c): 4 m wide, so the switch comes at about 20 m.
  "bed-cabbage": { lod: 0.22, start: 60, end: 90, spread: 10 },
  "bed-beans": { lod: 0.26, start: 70, end: 100, spread: 10 },
  "bed-leeks": { lod: 0.24, start: 60, end: 90, spread: 10 },
} as const;
/** A submerged type's slow sway in the water (foliage type `underwaterSway`): tip travel per metre of plant, and the period. */
const UNDERWATER_SWAY = { amplitude: 0.08, period: 7 };
// Tip travel per metre of shoot and period in seconds. Moss clings tightly to the rock.
const STREAM_SWAY = {
  pondweed: { amplitude: 0.095, period: 4.2 }, eelgrass: { amplitude: 0.16, period: 3.5 },
  "water-moss": { amplitude: 0.035, period: 2.8 },
};
const CROP_REACH = { lod: 0.035, start: 34, end: 57, spread: 13 };
const PATCH_LOD_GENERATOR_VERSION = 2;
const FLOWER_GENERATOR_VERSION = 3;

export function grassGeneratorVersion(form: GrassRecipeData["form"]): number {
  if (form === "crowfoot" || form === "iris" || form === "marsh-marigold" || form === "water-mint" || form === "water-lily") return FLOWER_GENERATOR_VERSION;
  return form === "reed" || form === "cattail" ? PATCH_LOD_GENERATOR_VERSION : GENERATOR_VERSIONS.grass;
}

/** A clump's draw distances follow its height: a short sward fades sooner than a tall mound. */
function clumpReach(height: number) {
  const start = Math.round(Math.min(50, 25 + 70 * height));
  return { lod: 0.035, start, end: Math.round(start * 1.5), spread: 20 };
}

export function grassOutputs(recipeId: string, data: GrassRecipeData, folder: string, stem: string, stats: string[]): Output[] {
  const outputs: Output[] = [];
  const version = grassGeneratorVersion(data.form);
  const family = outputId(recipeId, "grass/family");
  const prototypes: JsonObject[] = [];
  const seeds = [...new Set(data.variants)];
  if (seeds.length === 0) throw new Error("A grass recipe needs at least one seed.");
  if (!seeds.every(Number.isInteger)) throw new Error("Grass seeds must be whole numbers.");
  const form = data.form ?? "ribbon";
  const herb = grassHerbForm(form);
  // A herb clump is as wide as a grass clump and switches LOD like one.
  const herbReach = herb ? REACH[herb.herb] : null;
  const floating = isFloatingForm(form), submerged = isSubmergedForm(form);
  const waterMotion = submerged ? UNDERWATER_SWAY : STREAM_SWAY[form as keyof typeof STREAM_SWAY];
  const reach = form === "clump" ? clumpReach(data.height)
    : grassCropStage(data) ? CROP_REACH
      : herbReach ? (herb!.clump ? { ...herbReach, lod: 0.035 } : herbReach) : REACH[form as "ribbon" | "ground-mat" | "water-lily" | "duckweed" | "hornwort" | "milfoil" | GardenForm];
  const grounded = form === "ground-mat" || form === "clump" || herb?.clump === true || isGardenForm(form);
  const sway = { amplitude: round(grassSwayAmplitude(data)), frequency: 0.72 };
  // Wetland stands sway each at their own phase (a foliage type field: the family document stays as it was).
  const instancePhase = grassIsWetland(form) ? 1 : 0;
  const groundTint = floating || submerged || form in streamForms || grassIsWetland(form) ? 0 : data.groundTint;
  for (const [prototype, seed] of seeds.entries()) {
    const meshes = generateGrass(data, seed, clumpTone(prototype, seeds.length, data.toneSpread));
    const bounds = meshBounds(meshes[0].mesh), baseBounds = meshes[0].base ? meshBounds(meshes[0].base.mesh) : null;
    if (baseBounds) for (let axis = 0; axis < 3; axis++) {
      bounds.min[axis] = Math.min(bounds.min[axis]!, baseBounds.min[axis]!);
      bounds.max[axis] = Math.max(bounds.max[axis]!, baseBounds.max[axis]!);
    }
    const height = round(bounds.max[1]);
    const lods = meshes.map(({ mesh, wind, base }, lod) => {
      // Only the patch LOD changed for reed and cattail. Flowers carry marks at every LOD.
      const generatorVersion = version === PATCH_LOD_GENERATOR_VERSION && lod < 2 ? GENERATOR_VERSIONS.grass : version;
      const id = outputId(recipeId, `grass/${seed}/lod${lod}`);
      const name = `${stem}_${seed}_lod${lod}`;
      const bytes = writeGlb({
        nodes: [{ name, primitives: [
          { mesh, material: 0, attributes: { _WIND: { data: wind, size: 4 } } },
          ...(base ? [{ mesh: base.mesh, material: 1, attributes: { _WIND: { data: base.wind, size: 4 as const } } }] : []),
        ], extras: { forgeGenerated: { recipe: recipeId, seed, lod } } }],
        // A clump draws both windings itself, so its dome normals are not flipped on back faces; a herb clump's base is one.
        materials: [
          { name: "Grass", baseColor: [1, 1, 1, 1], roughness: 0.88, doubleSided: form !== "clump" },
          ...(base ? [{ name: "GrassBase", baseColor: [1, 1, 1, 1] as [number, number, number, number], roughness: 0.88, doubleSided: false }] : []),
        ],
        generator: `Forge procgen grass ${generatorVersion}`,
      });
      binaryWithMeta(outputs, `${folder}/${name}.glb`, id, "forge.model@2", bytes, {
        optimize: GENERATED_MODEL_OPTIMIZE, collision: { convex: [] },
      }, { recipe: recipeId, generator: "grass", generatorVersion });
      const vertices = mesh.positions.length / 3 + (base ? base.mesh.positions.length / 3 : 0);
      const triangles = mesh.indices.length / 3 + (base ? base.mesh.indices.length / 3 : 0);
      stats.push(`${name}.glb: ${vertices} vertices, ${triangles} triangles`);
      const screenSize = lod === 0 ? 1 : lod === 2 && "patchLod" in reach ? reach.patchLod : reach.lod;
      return { mesh: id, screenSize };
    });
    prototypes.push({ seed, height, lods });
    documentOutput(outputs, `${folder}/${stem}_${seed}.foliagetype.json`, {
      schema: "forge.foliageType/1", id: outputId(recipeId, `grass/${seed}/foliageType`),
      family, prototype, mesh: lods[0]!.mesh, lods: lods.slice(1),
      // A floating type's radius is the circle of the area its pads cover (the lake's open water share reads it).
      radius: round(floating ? Math.sqrt(projectedCover(meshes[0].mesh) / Math.PI)
        : form === "ribbon" ? Math.max(data.width, data.height * 0.37)
          : Math.max(bounds.max[0] - bounds.min[0], bounds.max[2] - bounds.min[2]) / 2),
      // Lily pads shade the shallow bed under them; duckweed's thin mat does not.
      scaleMin: 0.8, scaleMax: 1.22, alignToNormal: grounded, castShadow: form === "water-lily" || isGardenForm(form), collision: false,
      // Overlapping pads and mats of two instances stand a few millimetres apart.
      ...(floating ? { zOffsetMin: 0, zOffsetMax: 0.006 } : {}),
      // Submerged plants sway in the water, not the wind; the sway reaches its full travel at the plant's height.
      ...(waterMotion ? { underwaterSway: { enabled: true, amplitude: round(waterMotion.amplitude * data.height), period: waterMotion.period, height } } : {}),
      cullStart: reach.start * GROUND_REACH_SCALE, cullEnd: reach.end * GROUND_REACH_SCALE, fadeSpread: reach.spread * GROUND_REACH_SCALE,
      ...(groundTint > 0 ? { groundTint, groundTintHeight: round(Math.max(0.01, Math.min(2, height * 0.6))) } : {}),
      sway: { ...sway, enabled: true, source: "vertex", height, instancePhase },
    });
  }
  documentOutput(outputs, `${folder}/${stem}.plantfamily.json`, {
    schema: "forge.plantFamily/1", id: family, generatorVersion: version, prototypes,
    collider: "none", sway, response: data.response?.herb?.enabled ? data.response : { habit: "evergreen" },
  });
  return outputs;
}
