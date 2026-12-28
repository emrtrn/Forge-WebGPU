// Where a GPU-driven batch's instances are, coarsely (PLE-03 follow-up: the per-type frame cost). The GPU
// culls each instance, but three still processes every LOD mesh of every view on the CPU, also when the
// GPU will draw nothing in it (an indirect draw of 0 instances, ~16 µs each). Most of them are empty: a
// type's far LOD where all its instances are near, a shadow cascade or a reflection that sees none of them.
//
// - Tiles: the instances' origins by `INSTANCE_TILE` m squares of X/Z, each with the box of its origins and
//   the range of their scales. They only grow while instances come and go (a move or removal never shrinks
//   them) until the tile's last instance leaves, so a tile always contains its instances.
// - `occupiedLods`: the LODs one view can draw, a superset of what the GPU's cull keeps (the same frustum
//   test on a box of origins swept by the spheres' reach, the same distance bands on the range of
//   distances the box allows). A LOD outside the mask has no instance in that view: its draw is hidden
//   without waiting for the GPU, and nothing that the GPU would draw is ever hidden.

export const INSTANCE_TILE = 16;

export interface InstanceTile {
  count: number;
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
  minScale: number;
  maxScale: number;
}

/** Tiles by a numeric key of their X/Z indices. */
export type InstanceTiles = Map<number, InstanceTile>;

const KEY_SPAN = 2 ** 22;

export function instanceTileKey(x: number, z: number): number {
  const ix = Math.floor(x / INSTANCE_TILE), iz = Math.floor(z / INSTANCE_TILE);
  return (ix + KEY_SPAN) * 2 * KEY_SPAN + (iz + KEY_SPAN);
}

/** The instance's scale as the cull measures it: its matrix's longest column. */
export function matrixScale(m: ArrayLike<number>, at: number): number {
  return Math.max(Math.hypot(m[at]!, m[at + 1]!, m[at + 2]!), Math.hypot(m[at + 4]!, m[at + 5]!, m[at + 6]!), Math.hypot(m[at + 8]!, m[at + 9]!, m[at + 10]!));
}

/** Counts the instance whose matrix starts at `at` into its tile, growing the tile's box and scale range. */
export function addToTile(tiles: InstanceTiles, m: ArrayLike<number>, at: number): void {
  const x = m[at + 12]!, y = m[at + 13]!, z = m[at + 14]!, scale = matrixScale(m, at);
  const key = instanceTileKey(x, z);
  const tile = tiles.get(key);
  if (!tile) {
    tiles.set(key, { count: 1, minX: x, minY: y, minZ: z, maxX: x, maxY: y, maxZ: z, minScale: scale, maxScale: scale });
    return;
  }
  tile.count += 1;
  if (x < tile.minX) tile.minX = x; if (x > tile.maxX) tile.maxX = x;
  if (y < tile.minY) tile.minY = y; if (y > tile.maxY) tile.maxY = y;
  if (z < tile.minZ) tile.minZ = z; if (z > tile.maxZ) tile.maxZ = z;
  if (scale < tile.minScale) tile.minScale = scale; if (scale > tile.maxScale) tile.maxScale = scale;
}

/** Uncounts the instance whose matrix starts at `at`; its tile goes with its last instance. */
export function removeFromTile(tiles: InstanceTiles, m: ArrayLike<number>, at: number): void {
  const key = instanceTileKey(m[at + 12]!, m[at + 14]!);
  const tile = tiles.get(key);
  if (!tile) return;
  tile.count -= 1;
  if (tile.count <= 0) tiles.delete(key);
}

/** Slack against the GPU's float32 arithmetic, metres. */
const SLACK = 0.05;

/**
 * Bit k set: LOD k may have instances in the view (planes: six normalized `n·p + w ≥ 0` planes, 24 floats;
 * `origin`: where the view measures distances from). The batch's `bounds` (model-space sphere), its distance
 * mode, the view's LOD starts (ascending, `lodCount - 1`) and its cull end are the cull pass's own; so is
 * `minRadius`, the smallest bounding sphere a shadow cascade draws.
 */
export function occupiedLods(
  tiles: Iterable<InstanceTile>, planes: ArrayLike<number>, origin: readonly [number, number, number],
  bounds: { readonly center: readonly [number, number, number]; readonly radius: number }, scaled: boolean,
  starts: readonly number[], end: number, lodCount: number, minRadius = 0,
): number {
  // The LODs a band can give at all (not empty, not past the end): once these are all found, the rest is moot.
  let full = 0;
  for (let lod = 0; lod < lodCount; lod += 1) {
    const from = lod === 0 ? 0 : starts[lod - 1]!, to = lod < lodCount - 1 ? starts[lod]! : Infinity;
    if (to > from && from < end + SLACK) full |= 1 << lod;
  }
  if (full === 0) return 0;
  // Project the offset one basis column at a time. Each column is at most
  // maxScale long, even with shear. The GPU adds the radius once per plane.
  const reach = Math.abs(bounds.center[0]) + Math.abs(bounds.center[1]) + Math.abs(bounds.center[2]) + bounds.radius;
  const [ox, oy, oz] = origin;
  let mask = 0;
  for (const tile of tiles) {
    // Too small for this cascade at the tile's largest scale (float32 slack): the GPU drops every one of them.
    if (bounds.radius * tile.maxScale * 1.0001 < minRadius) continue;
    // Support of the origin box along each plane normal, plus the reach once
    // along that normal. Expanding all three axes over-counts diagonal views.
    const grow = reach * tile.maxScale + SLACK;
    let inside = true;
    for (let p = 0; p < 6 && inside; p += 1) {
      const nx = planes[p * 4]!, ny = planes[p * 4 + 1]!, nz = planes[p * 4 + 2]!, w = planes[p * 4 + 3]!;
      const x = nx >= 0 ? tile.maxX : tile.minX;
      const y = ny >= 0 ? tile.maxY : tile.minY;
      const z = nz >= 0 ? tile.maxZ : tile.minZ;
      inside = nx * x + ny * y + nz * z + w >= -grow;
    }
    if (!inside) continue;
    // The distances of the origins from the view's origin lie in [near, far].
    const dx = Math.max(tile.minX - ox, 0, ox - tile.maxX);
    const dy = Math.max(tile.minY - oy, 0, oy - tile.maxY);
    const dz = Math.max(tile.minZ - oz, 0, oz - tile.maxZ);
    let near = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (scaled) near /= Math.max(tile.maxScale, 1e-6);
    near = Math.max(0, near - SLACK);
    if (near >= end) continue;
    // A band containing the near end of the distance interval needs no
    // far-end calculation. Only compute that end for a still missing band
    // farther away; the same hypot and slack determine its boundary.
    let far: number | undefined;
    for (let lod = 0; lod < lodCount; lod += 1) {
      const bit = 1 << lod;
      if ((full & bit) === 0 || (mask & bit) !== 0) continue;
      const from = lod === 0 ? 0 : starts[lod - 1]!, to = lod < lodCount - 1 ? starts[lod]! : Infinity;
      if (near >= to) continue;
      if (near >= from) {
        mask |= bit;
        continue;
      }
      if (far === undefined) {
        const fx = Math.max(ox - tile.minX, tile.maxX - ox);
        const fy = Math.max(oy - tile.minY, tile.maxY - oy);
        const fz = Math.max(oz - tile.minZ, tile.maxZ - oz);
        far = Math.sqrt(fx * fx + fy * fy + fz * fz);
        if (scaled) far /= Math.max(tile.minScale, 1e-6);
        far += SLACK;
      }
      if (far >= from) mask |= bit;
    }
    if ((mask & full) === full) break;
  }
  return mask & full;
}
