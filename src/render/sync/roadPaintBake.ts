import { roadCorridor } from "../../engine/terrain/roadRegions.ts";
import type { EditableTerrain } from "../../engine/terrain/terrainEditing.ts";
import { surfacePageBounds, surfacePageSize, type SurfacePageAddress } from "../../engine/terrain/terrainSurfacePages.ts";
import { tileKey } from "../../engine/terrain/terrainTypes.ts";

/** Bake a selected World Builder spline in bounded batches. Include the halo and
 * intersecting junctions at every active detail level. The baker samples the
 * entire network in each page, exactly as it does for the camera. */
export async function bakeSplinePaint(
  terrain: EditableTerrain, id: string, spans: readonly number[], signal: AbortSignal,
  progress: (done: number, total: number) => void,
  read: (page: SurfacePageAddress) => "ready" | "pending" | "empty",
): Promise<number> {
  const { def } = terrain.session.world;
  const road = def.splines?.find(s => s.id === id);
  if (road?.coordinateSpace !== "world" || !terrain.session.generatedSurface().roadSurface?.ground.order.includes(id)) throw new Error("Üretilmiş yol bulunamadı.");
  const boxes = roadCorridor({ ...road, coordinateSpace: "world" }, Math.SQRT2 * def.spacing).boxes;
  const pages = new Map<string, SurfacePageAddress>();
  for (const level of spans.keys()) {
    const size = surfacePageSize(level, spans);
    for (const box of boxes) {
      for (let x = Math.ceil(box.minX / size) - 1; x <= Math.floor(box.maxX / size); x++) {
        for (let z = Math.ceil(box.minZ / size) - 1; z <= Math.floor(box.maxZ / size); z++) {
          pages.set(level + ":" + x + ":" + z, { level, x, z });
        }
      }
    }
  }
  const size = def.tileQuads * def.spacing, [ox, , oz] = def.origin;
  const all = [...pages.values()];
  let written = 0;
  for (let start = 0; start < all.length; start += 24) {
    signal.throwIfAborted();
    const batch = all.slice(start, start + 24);
    const keys = new Set<string>();
    for (const page of batch) {
      const box = surfacePageBounds(page, spans);
      for (let x = Math.ceil((box.minX - ox) / size) - 1; x <= Math.floor((box.maxX - ox) / size); x++) {
        for (let z = Math.ceil((box.minZ - oz) / size) - 1; z <= Math.floor((box.maxZ - oz) / size); z++) keys.add(tileKey(x, z));
      }
    }
    try {
      await terrain.demand(keys);
      let pending = batch;
      while (pending.length) {
        signal.throwIfAborted();
        pending = pending.filter(page => {
          const status = read(page);
          if (status === "ready") written++;
          return status === "pending";
        });
        progress(start + batch.length - pending.length, all.length);
        if (pending.length) await new Promise(resolve => setTimeout(resolve, 20));
      }
    } finally { terrain.release(keys); }
  }
  return written;
}
