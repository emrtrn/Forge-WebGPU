// Ground a game changes for this run: a building's lot made level, a road the
// player lays, the soil under both. The level's terrain stays as authored; what
// a tile shows is always worked out from its authored vertices and every patch
// that reaches it, so taking one away gives the ground back exactly, and a tile
// that streams out and in again looks the same. Tiles are replaced, never
// written: a body, a worker or a batch may still hold the arrays of the last one.
import { createServiceKey, type ActorId } from "../../core/index.ts";
import { padBakeFalloff, padBounds, padLevels, padWeight } from "./terrainPads.ts";
import { mergeTerrainDirtyRects, quantizeTerrainWeights, type TerrainDirtyRect } from "./terrainEdit.ts";
import { terrainTileLayerWeight, type TerrainTileData, type TerrainWorldBounds, type WorldTerrainDef } from "./terrainTypes.ts";

export interface GroundPatch {
  /** On the XZ plane, world metres. */
  readonly outline: readonly (readonly [number, number])[];
  /** World height the ground inside goes to; without one it keeps its shape. */
  readonly height?: number;
  /** The terrain layer it is painted with, by id; a terrain without that layer keeps its paint. */
  readonly layer?: string;
  /** How much of the layer shows inside, 0 to 1 (1). */
  readonly strength?: number;
  /** Metres outside over which it goes back to the ground around it (0). A height takes at least two vertices of the terrain. */
  readonly falloff?: number;
  /** No plant of the terrain or of the level's painted foliage stands inside, or closer to it than this many metres. */
  readonly clear?: number;
}

export interface TerrainGround {
  /** Height of the terrain as it is now; null off every terrain, and while its tile is not loaded. */
  heightAt(x: number, z: number): number | null;
  /**
   * The ground this actor changes, in place of what it changed before; nothing gives it back. The drawing,
   * the collision, the navigation and the plants follow. It goes with the actor. Where patches overlap, the
   * paint of the later actor lies on top, and each height holds up to its own outline.
   */
  change(actor: ActorId, patches: readonly GroundPatch[]): void;
}

export const TerrainGroundKey = createServiceKey<TerrainGround>("forge.terrain.ground");

type PadLevels = ReturnType<typeof padLevels>;

/** Where a patch changes the terrain's vertices. */
export function groundPatchBounds(patch: GroundPatch, spacing: number): TerrainWorldBounds {
  return padBounds({ polygon: patch.outline, height: 0, falloff: groundFalloff(patch, spacing) }, 0);
}

const groundFalloff = (patch: GroundPatch, spacing: number): number =>
  patch.height === undefined ? patch.falloff ?? 0 : padBakeFalloff({ polygon: patch.outline, height: patch.height, falloff: patch.falloff ?? 0 }, spacing);

/** The tile's vertices inside `bounds`, or null. */
export function groundTileRect(def: WorldTerrainDef, x: number, z: number, bounds: TerrainWorldBounds): TerrainDirtyRect | null {
  const { spacing, origin, tileQuads } = def;
  const left = origin[0] + x * tileQuads * spacing, top = origin[2] + z * tileQuads * spacing;
  const rect = {
    x0: Math.max(0, Math.ceil((bounds.minX - left) / spacing)), x1: Math.min(tileQuads, Math.floor((bounds.maxX - left) / spacing)),
    z0: Math.max(0, Math.ceil((bounds.minZ - top) / spacing)), z1: Math.min(tileQuads, Math.floor((bounds.maxZ - top) / spacing)),
  };
  return rect.x0 <= rect.x1 && rect.z0 <= rect.z1 ? rect : null;
}

/** The authored tile with the patches on it, and the vertices they reach; null where none does. */
export function groundTile(def: WorldTerrainDef, tile: TerrainTileData, patches: readonly GroundPatch[]): { tile: TerrainTileData; rect: TerrainDirtyRect } | null {
  const { spacing, origin, tileQuads } = def;
  const near = patches.flatMap((patch) => {
    const rect = groundTileRect(def, tile.x, tile.z, groundPatchBounds(patch, spacing));
    return rect ? [{ patch, rect, layer: def.layers.findIndex(({ id }) => id === patch.layer) }] : [];
  });
  if (near.length === 0) return null;
  const left = origin[0] + tile.x * tileQuads * spacing, top = origin[2] + tile.z * tileQuads * spacing;
  const heights = tile.heights.slice(), weights = tile.weights.slice();
  const levels: PadLevels = padLevels(near.flatMap(({ patch }) =>
    patch.height === undefined ? [] : [{ polygon: patch.outline, height: patch.height, falloff: patch.falloff ?? 0 }]), spacing);
  const paints = near.filter(({ layer }) => layer >= 0);
  const count = tile.size * tile.size;
  const seen = new Set<number>();
  for (const { rect } of near) {
    for (let vz = rect.z0; vz <= rect.z1; vz += 1) {
      for (let vx = rect.x0; vx <= rect.x1; vx += 1) {
        const index = vz * tile.size + vx;
        if (seen.has(index)) continue;
        seen.add(index);
        const x = left + vx * spacing, z = top + vz * spacing;
        const level = levels(x, z, tile.heights[index]! + origin[1]);
        if (level !== null) heights[index] = level - origin[1];
        let mix: number[] | null = null;
        for (const { patch, layer } of paints) {
          const share = padWeight({ polygon: patch.outline, height: 0, falloff: patch.falloff ?? 0 }, x, z) * (patch.strength ?? 1);
          if (share <= 0) continue;
          mix ??= Array.from({ length: tile.layerCount }, (_, at) => terrainTileLayerWeight(tile, at, index));
          mix = mix.map((weight, at) => weight * (1 - share) + (at === layer ? share : 0));
        }
        if (mix) quantizeTerrainWeights(mix).forEach((value, at) => { weights[Math.floor(at / 4) * count * 4 + index * 4 + at % 4] = value; });
      }
    }
  }
  return { tile: { ...tile, heights, weights }, rect: near.map(({ rect }) => rect).reduce(mergeTerrainDirtyRects) };
}

/** Every actor's patches, in the order the actors first changed the ground. */
export class GroundPatches {
  private readonly owners = new Map<ActorId, readonly GroundPatch[]>();
  private readonly listeners = new Set<(changed: readonly GroundPatch[]) => void>();

  /** Tells the listeners about the patches that went and those that came. */
  change(actor: ActorId, patches: readonly GroundPatch[]): void {
    const before = this.owners.get(actor) ?? [];
    if (before.length === 0 && patches.length === 0) return;
    if (patches.length > 0) this.owners.set(actor, patches);
    else this.owners.delete(actor);
    for (const listener of this.listeners) listener([...before, ...patches]);
  }

  all(): GroundPatch[] {
    return [...this.owners.values()].flat();
  }

  onChange(listener: (changed: readonly GroundPatch[]) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
}
