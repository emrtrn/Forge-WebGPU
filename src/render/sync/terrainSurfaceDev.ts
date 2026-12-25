// TGE.2 capture: one live paint dab through an edit session or a streamed view.

import { applyTerrainBrush } from "../../engine/terrain/terrainEdit.ts";
import { terrainBrushTileKeys } from "../../engine/terrain/terrainEditorStreaming.ts";
import type { EditableTerrain } from "../../engine/terrain/terrainEditing.ts";
import { parseTileKey, type TerrainTileData } from "../../engine/terrain/terrainTypes.ts";
import type { TaggedTerrainView } from "./debugTags.ts";
import { surfaceEditBounds, surfaceTileBounds } from "./terrainSurfaceLayout.ts";

export async function paintSurfaceDab(tagged: TaggedTerrainView, edit: EditableTerrain | undefined, x: number, z: number, layerId: string) {
  const { def, view } = tagged;
  const layer = def.layers.findIndex(({ id }) => id === layerId);
  if (layer < 0) throw new Error(`Unknown terrain paint layer: ${layerId}`);
  const radius = def.spacing * 1.5;
  const keys = terrainBrushTileKeys(def, x, z, radius);
  const tiles = new Map<string, TerrainTileData>();
  try {
    if (edit) await edit.demand(keys);
    for (const key of keys) {
      const coord = parseTileKey(key)!;
      const tile = view.source.tile(coord.x, coord.z);
      if (!tile) throw new Error(`Paint dab tile ${key} is not resident`);
      tiles.set(key, tile);
    }
    const { dirty, patches } = applyTerrainBrush(edit?.session.world ?? { def, tiles, tile: (tx, tz) => view.source.tile(tx, tz) },
      { x, z, radius, strength: 1, falloff: 1, mode: "paint", layer });
    if (!dirty.size) throw new Error(`Paint dab changed no vertices at ${x}, ${z}`);
    if (edit) {
      edit.session.markTiles(dirty.keys(), { patches, side: "after" });
      edit.changed(dirty);
    } else {
      for (const [key, rect] of dirty) view.updateTile(key, rect);
    }
    return {
      path: edit ? "edit session" : "view.updateTile", radius, layer: layerId,
      tiles: [...dirty].map(([key, rect]) => {
        const coord = parseTileKey(key)!;
        const tile = surfaceTileBounds(coord.x, coord.z, def.tileQuads * def.spacing, def.origin[0], def.origin[2]);
        // The normal upload reaches one vertex beyond the changed paint.
        const upload = { x0: rect.x0 - 1, z0: rect.z0 - 1, x1: rect.x1 + 1, z1: rect.z1 + 1 };
        return { key, rect, bounds: surfaceEditBounds(tile, upload, def.spacing) };
      }),
    };
  } finally {
    edit?.release(keys);
  }
}
