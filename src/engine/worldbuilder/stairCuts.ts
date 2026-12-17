/**
 * The ground under and beside a flight of steps, cut down to the flight where the land bulges above it (roads plan
 * PRI.7): a lot's steps run straight from its entrance to its level, the ground between them does not. Only lowers,
 * so a flight over a hollow keeps its solid blocks. Apply the patches as one step; nothing is written here.
 */
import { createTerrainRegionPatches, splitTerrainRegion, type TerrainEditWorld, type TerrainUndoPatch, type TerrainVertexEdit } from "../terrain/terrainEdit.ts";
import type { PadStair } from "./terraces.ts";

export function createStairCutPatches(world: TerrainEditWorld, stairs: readonly PadStair[],
  options: { hold?: (x: number, z: number) => number } = {}): TerrainUndoPatch[] {
  const { spacing, origin } = world.def;
  // Every grid cell the flight touches has its corners within a cell's diagonal; the cut's side eases off past that.
  const clear = spacing * Math.SQRT2, fade = spacing;
  const flights = stairs.flatMap((stair) => {
    const dx = stair.head[0] - stair.foot[0], dz = stair.head[1] - stair.foot[1], run = Math.hypot(dx, dz);
    const reach = stair.width / 2 + clear + fade;
    return run < 1e-6 || stair.high <= stair.low ? [] : [{ ...stair, run, along: [dx / run, dz / run] as const,
      minX: Math.min(stair.foot[0], stair.head[0]) - reach, maxX: Math.max(stair.foot[0], stair.head[0]) + reach,
      minZ: Math.min(stair.foot[1], stair.head[1]) - reach, maxZ: Math.max(stair.foot[1], stair.head[1]) + reach }];
  });
  if (flights.length === 0) return [];
  const cut = (x: number, z: number, ground: number): number => {
    let next = ground;
    for (const { foot, low, high, width, run, along, minX, maxX, minZ, maxZ } of flights) {
      if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
      const [px, pz] = [x - foot[0], z - foot[1]];
      const s = px * along[0] + pz * along[1], across = Math.abs(px * along[1] - pz * along[0]);
      const past = Math.max(across - width / 2, -s, s - run) - clear;
      if (past >= fade) continue;
      // The first step's front at the foot, the last tread at the head: every tread lies above this line.
      const line = low + (high - low) * Math.max(0, Math.min(1, s / run));
      const t = past <= 0 ? 1 : 1 - past / fade;
      if (ground > line) next = Math.min(next, ground + (line - ground) * t * t * (3 - 2 * t));
    }
    // A road keeps its level ground and eases off fast: most of its bank gives way to the steps.
    return ground + (next - ground) * Math.min(1, 3 * (1 - (options.hold?.(x, z) ?? 0)));
  };
  const edit: TerrainVertexEdit = {
    affects: (x, z) => flights.some(({ minX, maxX, minZ, maxZ }) => x >= minX && x <= maxX && z >= minZ && z <= maxZ),
    sample: (x, z, height) => {
      const next = Number((cut(x, z, height + origin[1]) - origin[1]).toFixed(4));
      return next < height - 1e-4 ? { height: next } : {};
    },
  };
  const bounds = {
    minX: Math.min(...flights.map(({ minX }) => minX)), maxX: Math.max(...flights.map(({ maxX }) => maxX)),
    minZ: Math.min(...flights.map(({ minZ }) => minZ)), maxZ: Math.max(...flights.map(({ maxZ }) => maxZ)),
  };
  return splitTerrainRegion(world.def, bounds).flatMap((piece) => createTerrainRegionPatches(world, piece, edit));
}
