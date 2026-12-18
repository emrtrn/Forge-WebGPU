// `forge generate` for `forge.roadRecipe` (roads plan PRI.2, PRI-K6): the recipe's straight module as one GLB a
// road spline repeats, with its meta. One primitive per surface material (slot order = the section's), metre UVs,
// the edge strip's `_GROUNDBLEND` weight (the material's vertex ground blend), and the module's triangles as its
// collision with the carriageway's physical material (T27). Rebuilt on the road at draw time, the collider is the
// bent visual geometry; it carries the same physical material (render/sync/roadMeshes.ts).

import type { JsonObject } from "../../src/core/index.ts";
import { writeGlb } from "../../src/engine/procgen/glb.ts";
import { generateRoadModule } from "../../src/engine/procgen/road/roadModule.ts";
import { ROAD_MODULE_ROLE, roadRecipeInput, type RoadRecipeDocument } from "../../src/engine/procgen/road/roadRecipe.ts";
import { PHYSICAL_MATERIAL_IDS } from "../../src/engine/physics/collision.ts";
import { binaryWithMeta, GENERATED_MODEL_OPTIMIZE, GENERATOR_VERSIONS, outputId, round, type Output } from "./outputs.ts";

export function roadOutputs(recipeId: string, data: RoadRecipeDocument, folder: string, stem: string, stats: string[]): Output[] {
  const physicalMaterial = data.carriageway.physicalMaterial.trim() || "default";
  if (!PHYSICAL_MATERIAL_IDS.includes(physicalMaterial)) {
    throw new Error(`carriageway.physicalMaterial "${physicalMaterial}" is not one of ${PHYSICAL_MATERIAL_IDS.join(", ")}`);
  }
  const version = GENERATOR_VERSIONS.road;
  const module = generateRoadModule(roadRecipeInput(data));
  const name = `${stem}_module`;
  const bytes = writeGlb({
    nodes: [{
      name,
      primitives: module.parts.map((part) => ({
        mesh: part.mesh, uvs: part.uvs, material: part.material,
        attributes: { _GROUNDBLEND: { data: part.groundBlend, size: 1 } },
      })),
      extras: { forgeGenerated: { recipe: recipeId, role: ROAD_MODULE_ROLE, section: module.section as unknown as JsonObject } },
    }],
    materials: module.section.materials.map((_, index) => ({ name: `Road${index}`, baseColor: [0.5, 0.5, 0.5, 1], roughness: 0.9 })),
    generator: `Forge procgen road ${version}`,
  });
  const collision: JsonObject = {
    triangles: [{ points: module.collision.points.map(round), indices: module.collision.indices }],
    physicalMaterial,
  };
  const outputs: Output[] = [];
  binaryWithMeta(outputs, `${folder}/${name}.glb`, outputId(recipeId, ROAD_MODULE_ROLE), "forge.model@2", bytes, {
    // Past the module's own slots: the surfaces a worn road takes instead, so the asset names what it needs.
    materials: [...new Set([...module.section.materials, ...Object.values(module.section.surfaces ?? {}).filter((id) => id !== null)])],
    optimize: GENERATED_MODEL_OPTIMIZE,
    collision,
  }, { recipe: recipeId, generator: "road", generatorVersion: version });
  const { section } = module;
  stats.push(`${name}.glb: ${module.length} m, ${module.rings} rings, ${module.vertices} vertices, ${module.triangles} triangles, ${module.parts.length} material(s)`);
  stats.push(`section: mesh ${round(section.meshExtent[1] - section.meshExtent[0])} m, paint ${round(section.paintWidth)} m, corridor ${round(section.corridorWidth)} m`);
  return outputs;
}
