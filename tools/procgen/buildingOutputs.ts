// `forge generate` for `forge.buildingRecipe` (buildings plan PB2, §5.2): one GLB per prototype beside the recipe,
// with its meta. One primitive per material slot (wall, roof, trim), a part and window id per vertex (`_PART`) and,
// on the walls, where the placement's colour shows (`_TINT`). The meta carries what World Builder places by: the
// collision box of the plan and the entrances, the main one first. `forge.propRecipe` (PB4) writes one such model.

import type { JsonObject } from "../../src/core/index.ts";
import type { BuildingSlotMesh } from "../../src/engine/procgen/building/buildingKit.ts";
import { generateStreetProp, type StreetPropRecipe } from "../../src/engine/procgen/props/streetProp.ts";
import { PROP_ROLE } from "../../src/engine/procgen/recipeOutputs.ts";
import { generateBuilding, slotMaterials } from "../../src/engine/procgen/building/buildingGenerator.ts";
import { buildingRole, buildingVariants, type BuildingRecipeDocument, type BuildingStyle } from "../../src/engine/procgen/building/buildingRecipe.ts";
import { writeGlb } from "../../src/engine/procgen/glb.ts";
import { binaryWithMeta, GENERATED_MODEL_OPTIMIZE, GENERATOR_VERSIONS, outputId, type Output } from "./outputs.ts";

const SLOT_NAMES = ["Wall", "Roof", "Trim"] as const;

function slotsGlb(name: string, slots: readonly BuildingSlotMesh[], extras: JsonObject, generator: string): Uint8Array {
  return writeGlb({
    nodes: [{
      name,
      primitives: slots.map(({ mesh, uvs, parts, rooms, tint, edges, wear }, material) => ({
        mesh, uvs, material, attributes: {
          _PART: { data: parts, size: 2 as const },
          ...(rooms ? { _ROOM: { data: rooms, size: 4 as const } } : {}),
          ...(tint ? { _TINT: { data: tint, size: 1 as const } } : {}),
          ...(edges ? { _EDGE: { data: edges, size: 4 as const } } : {}),
          ...(wear ? { _WEAR: { data: wear, size: 4 as const } } : {}),
        },
      })),
      extras,
    }],
    materials: slots.map(({ slot }) => ({ name: SLOT_NAMES[slot], baseColor: [0.6, 0.58, 0.55, 1] as const, roughness: 0.9 })),
    generator,
  });
}

export function propOutputs(recipeId: string, data: StreetPropRecipe, style: BuildingStyle, folder: string, stem: string, stats: string[]): Output[] {
  const version = GENERATOR_VERSIONS.prop, outputs: Output[] = [], { slots, triangles, vertices, collision } = generateStreetProp(style, data);
  const bytes = slotsGlb(stem, slots, { forgeGenerated: { recipe: recipeId, role: PROP_ROLE, prop: { kind: data.kind } } }, `Forge procgen prop ${version}`);
  binaryWithMeta(outputs, `${folder}/${stem}.glb`, outputId(recipeId, PROP_ROLE), "forge.model@2", bytes, {
    materials: slotMaterials(style, slots), optimize: GENERATED_MODEL_OPTIMIZE,
    collision: { primitives: collision as unknown as JsonObject[] },
  }, { recipe: recipeId, generator: "prop", generatorVersion: version });
  stats.push(`${stem}.glb: ${data.kind}, ${vertices} vertices, ${triangles} triangles`);
  return outputs;
}

export function buildingOutputs(recipeId: string, data: BuildingRecipeDocument & { readonly collision?: string }, style: BuildingStyle, folder: string, stem: string, stats: string[], warnings: string[]): Output[] {
  const version = GENERATOR_VERSIONS.building, outputs: Output[] = [], fronts: number[] = [];
  const variants = buildingVariants(data as unknown as JsonObject);
  if (variants.length === 0) throw new Error("the recipe lists no prototype");
  for (const variant of variants) {
    const building = generateBuilding(data, style, variant), name = `${stem}_${building.key}`;
    const { width, depth, height, storeys, roof, entrances } = building;
    const bytes = slotsGlb(name, building.slots, { forgeGenerated: { recipe: recipeId, role: buildingRole(building.key), building: { width, depth, height, storeys, roof } } }, `Forge procgen building ${version}`);
    binaryWithMeta(outputs, `${folder}/${name}.glb`, outputId(recipeId, buildingRole(building.key)), "forge.model@2", bytes, {
      materials: slotMaterials(style, building.slots),
      optimize: GENERATED_MODEL_OPTIMIZE,
      collision: { primitives: data.collision === "none" ? [] : building.collision as unknown as JsonObject[] },
      entrances: entrances as unknown as JsonObject[],
    }, { recipe: recipeId, generator: "building", generatorVersion: version });
    fronts.push(width);
    stats.push(`${name}.glb: ${width} × ${depth} m, ${height} m high, ${storeys} storeys, ${roof} roof, door at ${entrances[0]!.position[0]} m, ${building.vertices} vertices, ${building.triangles} triangles`);
    warnings.push(...building.warnings.map((warning) => `${name}: ${warning}`));
  }
  stats.push(`lots: fronts from ${Math.min(...fronts)} m to ${Math.max(...fronts)} m`);
  return outputs;
}
