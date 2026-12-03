import { COLLIDER_COMPONENT, TRANSFORM_COMPONENT, type ColliderComponent } from "./components.ts";
import type { Entity, EntityComponentData } from "./entity.ts";
import { parseTileKey } from "../../../src/engine/terrain/terrainTypes.ts";
import { terrainTileHeightfield, worldTerrainColliderEntityId } from "../../../src/engine/terrain/worldTerrainActor.ts";
import type { WorldTerrainDocument } from "../../../src/engine/terrain/terrainLoader.ts";
import type { LayoutLandscape } from "./terrainPlacement.ts";

/**
 * Static collider entities for a collidable World Terrain actor, one per
 * existing tile (holes get none). Callers pass the actor's resolved collision
 * flag, the toggle the Details panel edits.
 */
export function worldTerrainColliderEntities(
  actor: Pick<LayoutLandscape, "id"> & { name: string; collision: boolean },
  { def, tiles }: WorldTerrainDocument,
): Entity[] {
  if (!actor.collision) return [];
  const entities: Entity[] = [];
  for (const { key } of def.tiles) {
    const tile = tiles.get(key);
    if (!tile || !parseTileKey(key)) continue;
    const { translation, primitive } = terrainTileHeightfield(def, tile);
    const collider: ColliderComponent = {
      shape: "box",
      size: [...primitive.size],
      center: primitive.center,
      isStatic: true,
      isSensor: false,
      navigationRole: "walkable",
      primitives: [primitive],
    };
    entities.push({
      id: worldTerrainColliderEntityId(actor.id, key),
      name: `${actor.name} Collider ${key}`,
      components: {
        [TRANSFORM_COMPONENT]: { position: translation, rotation: [0, 0, 0], scale: [1, 1, 1] },
        [COLLIDER_COMPONENT]: collider as unknown as EntityComponentData,
      },
    });
  }
  return entities;
}
