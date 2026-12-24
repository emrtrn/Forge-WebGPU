import { defineSubsystem } from "../../core/index.ts";
import { resolveWorldWind } from "../../engine/environment/worldWind.ts";
import { TerrainGroundKey } from "../../engine/terrain/terrainGround.ts";
import { createTerrainResidency, TerrainResidencyKey } from "../../engine/terrain/terrainResidency.ts";

export const TerrainResidencySubsystem = defineSubsystem({
  id: "forge.terrain.residency",
  inEditor: true,
  create(world) {
    const residency = createTerrainResidency(world.services, () => resolveWorldWind(world));
    world.services.provide(TerrainResidencyKey, residency);
    return {
      actorsRemoved(removed) {
        for (const actor of removed) residency.removeActor(actor.id);
      },
      actorsChanged() {
        // The render attachment replaces the placement only when terrain data changes.
      },
      dispose: residency.dispose,
    };
  },
});

/** Ground a game changes: only in a playing world, the editor's terrain is the document being edited. */
export const TerrainGroundSubsystem = defineSubsystem({
  id: "forge.terrain.ground",
  create(world) {
    const residency = world.services.require(TerrainResidencyKey);
    world.services.provide(TerrainGroundKey, {
      heightAt: residency.terrainHeightAt,
      change(actor, patches) {
        // An actor that is not in the World would leave its ground behind.
        if (patches.length === 0 || world.actor(actor)) residency.ground.change(actor, patches);
      },
    });
    return {
      actorsRemoved(removed) {
        for (const { id } of removed) residency.ground.change(id, []);
      },
      actorsChanged() {},
    };
  },
});
