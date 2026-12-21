// A member owns its handles and tiles while the group owns packed GPU slots.
// The member table reserves four consecutive visible-list segments per member.

import { MAX_INSTANCE_LODS, NO_CULL_DISTANCE } from "../../engine/world/instanceCulling.ts";
import type { GpuBatchDistances, GpuDrivenBatchOptions } from "./gpuDrivenBatch.ts";
import { MATRIX_FLOATS, type GpuInstances, type GpuInstanceStore } from "./gpuInstances.ts";
import { addToTile, removeFromTile, type InstanceTiles } from "./instanceTiles.ts";

export const MAX_GROUP_MEMBERS = 16;
export const MAX_GROUP_ROWS = 256;
export const MEMBER_VECTORS = 4;

export function memberVisibleBases(counts: readonly number[]): number[] {
  let base = 0;
  return counts.map((count) => {
    const start = base;
    base += count * MAX_INSTANCE_LODS;
    return start;
  });
}

export interface MemberTableEntry {
  readonly options: Pick<GpuDrivenBatchOptions, "bounds" | "staggeredFade" | "groundTintHeight">;
  readonly distances: GpuBatchDistances;
  readonly instances: Pick<GpuInstances, "count">;
}

export function writeMemberTable(table: Float32Array, members: readonly (MemberTableEntry | undefined)[]): void {
  table.fill(0);
  const counts = members.map((member) => member?.instances.count ?? 0);
  const bases = memberVisibleBases(counts);
  members.forEach((member, id) => {
    if (!member) return;
    const { bounds, staggeredFade } = member.options;
    const { lodStarts, shadowLodStarts = lodStarts, cullEnd, fadeStart, fadeSpread } = member.distances;
    const end = Math.min(cullEnd, NO_CULL_DISTANCE);
    const start = (starts: readonly number[], at: number) => starts[at] ?? NO_CULL_DISTANCE;
    table.set([
      ...bounds.center, bounds.radius,
      start(lodStarts, 0), start(lodStarts, 1), start(lodStarts, 2), end,
      start(shadowLodStarts, 0), start(shadowLodStarts, 1), start(shadowLodStarts, 2), staggeredFade ? fadeSpread ?? 0 : 0,
      // The fade end already lives in the second vector's w.
      Math.min(fadeStart, end * 0.999999), member.options.groundTintHeight ?? 0, bases[id]!, counts[id]!,
    ], id * MEMBER_VECTORS * 4);
  });
}

export function createMemberInstances(shared: GpuInstanceStore, id: number): GpuInstances {
  const handles: number[] = [];
  const indices = new Map<number, number>();
  const tiles: InstanceTiles = new Map();
  const matrixOf = () => shared.matrixBuffer.array;
  const track = (handle: number): number => {
    addToTile(tiles, matrixOf(), shared.slotFor(handle) * MATRIX_FLOATS);
    indices.set(handle, handles.length);
    handles.push(handle);
    return handle;
  };
  const indexFor = (handle: number): number => {
    const index = indices.get(handle);
    if (index === undefined) throw new Error(`gpu group member: no instance ${handle}`);
    return index;
  };
  const untrackTile = (handle: number) => removeFromTile(tiles, matrixOf(), shared.slotFor(handle) * MATRIX_FLOATS);
  const instances: GpuInstances = {
    get count() { return handles.length; },
    get capacity() { return shared.capacity; },
    get generation() { return shared.generation; },
    get matrixBuffer() { return shared.matrixBuffer; },
    get extraBuffer() { return shared.extraBuffer; },
    tiles() { return tiles.values(); },
    fadeRank(slot) { return shared.fadeRank(shared.slotFor(handles[slot]!)); },
    add(matrix, offset, seed) { return track(shared.add(matrix, offset, seed, id)); },
    addMany(matrices, count, seeds) { return shared.addMany(matrices, count, seeds, id).map(track); },
    move(handle, matrix, offset) {
      indexFor(handle);
      untrackTile(handle);
      shared.move(handle, matrix, offset);
      addToTile(tiles, matrixOf(), shared.slotFor(handle) * MATRIX_FLOATS);
    },
    setFade(handle, fade) { indexFor(handle); shared.setFade(handle, fade); },
    setZone(handle, zone) { indexFor(handle); shared.setZone(handle, zone); },
    remove(handle) {
      const index = indexFor(handle);
      untrackTile(handle);
      shared.remove(handle);
      const last = handles.pop()!;
      if (index < handles.length) {
        handles[index] = last;
        indices.set(last, index);
      }
      indices.delete(handle);
    },
    has(handle) { return indices.has(handle); },
    clear() {
      for (const handle of handles) shared.remove(handle);
      handles.length = 0;
      indices.clear();
      tiles.clear();
    },
    matrices() {
      const source = shared.matrices();
      const copy = new Float32Array(handles.length * MATRIX_FLOATS);
      handles.forEach((handle, index) => {
        const start = shared.slotFor(handle) * MATRIX_FLOATS;
        copy.set(source.subarray(start, start + MATRIX_FLOATS), index * MATRIX_FLOATS);
      });
      return copy;
    },
    flush() { shared.flush(); },
    dispose() { instances.clear(); },
  };
  return instances;
}
