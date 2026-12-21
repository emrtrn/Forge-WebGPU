// The instances of one GPU-driven batch (phase 5c step 5.1): world matrices
// and per-instance extras in storage buffers the culling compute pass and the
// vertex stage read, with stable handles over a packed array.
//
// - `add` returns a handle that stays valid until `remove`; slots stay packed
//   (a removal moves the last slot into the hole), so the compute pass reads
//   `0 … count - 1` without gaps.
// - Writes go to the CPU arrays; `flush()` uploads only the slot range that
//   changed since the last flush.
// - The buffers grow by doubling; a growth replaces them and bumps
//   `generation`, so whatever bound the old buffers (compute and material
//   nodes) rebuilds. Nothing else replaces them: a bundle recorded on them
//   stays valid while the capacity holds (5.3).
// - Extras are a vec4 per instance: x the instance's own fade (1 drawn fully;
//   streaming and the editor fade through it later), y the seed's u32 bits
//   (wind phase, tint variation), z the instance's zone slot and group member
//   as a float value (zone 0 always draws, ungrouped batches use member 0; a
//   value, not bits: small integers' bits are denormal floats), w the distance-fade rank (when used).
// - `tiles`: where the instances are, coarsely (instanceTiles.ts), kept as they come, move and go; a view's
//   draws of LODs no instance can reach are skipped without the GPU.

import { StorageBufferAttribute, type WebGPURenderer } from "three/webgpu";
import { addToTile, removeFromTile, type InstanceTile, type InstanceTiles } from "./instanceTiles.ts";

export const MATRIX_FLOATS = 16;
export const EXTRA_FLOATS = 4;
/** The masks store the main view's zone bits, then the shadow views' bits. */
export const ZONE_MASK_WORDS = 64;
/** Zone slots the masks can tell apart; zones past it get slot 0 (always drawn). */
export const MAX_ZONE_SLOTS = ZONE_MASK_WORDS * 32;
export const ZONE_SLOT_BITS = Math.log2(MAX_ZONE_SLOTS);
const MIN_CAPACITY = 64;

export interface GpuInstances {
  readonly count: number;
  readonly capacity: number;
  /** Bumps when the buffers are replaced. */
  readonly generation: number;
  readonly matrixBuffer: StorageBufferAttribute;
  readonly extraBuffer: StorageBufferAttribute;
  /** The instances' tiles (instanceTiles.ts): each holds the origins and scales of its instances. */
  tiles(): Iterable<InstanceTile>;
  /** Distance-fade rank of a packed slot, in [0, 1). */
  fadeRank(slot: number): number;
  /** Adds an instance from 16 column-major floats at `offset`; returns its handle. */
  add(matrix: ArrayLike<number>, offset?: number, seed?: number, member?: number): number;
  /** Adds `count` instances from `matrices` (16 floats each); returns their handles in order. */
  addMany(matrices: ArrayLike<number>, count: number, seeds?: ArrayLike<number>, member?: number): number[];
  move(handle: number, matrix: ArrayLike<number>, offset?: number): void;
  setFade(handle: number, fade: number): void;
  /** The instance's zone slot (plan 5c R9b; 0: none). */
  setZone(handle: number, zone: number): void;
  remove(handle: number): void;
  has(handle: number): boolean;
  clear(): void;
  /** The packed matrices `0 … count - 1` (a view, valid until the next change). */
  matrices(): Float32Array;
  /** Uploads what changed since the last flush. */
  flush(renderer?: WebGPURenderer): void;
  dispose(): void;
}

/** Packed storage behind the batch and grouped member APIs. */
export interface GpuInstanceStore extends GpuInstances {
  slotFor(handle: number): number;
}

/**
 * Marks slots `low..high` for upload, keeping the ranges an earlier flush left: three drops a range only when it
 * uploads the buffer, and a flush with no draw or cull between (a view that dispatched nothing) must not lose them.
 */
function widenUpdate(buffer: StorageBufferAttribute, floats: number, low: number, high: number): void {
  for (const { start, count } of buffer.updateRanges) {
    low = Math.min(low, Math.floor(start / floats));
    high = Math.max(high, Math.ceil((start + count) / floats) - 1);
  }
  buffer.clearUpdateRanges();
  buffer.addUpdateRange(low * floats, (high - low + 1) * floats);
  buffer.needsUpdate = true;
}

function capacityFor(count: number): number {
  let capacity = MIN_CAPACITY;
  while (capacity < count) capacity *= 2;
  return capacity;
}

export function createGpuInstances(initialCapacity = MIN_CAPACITY, staggeredFade = false, trackTiles = true): GpuInstanceStore {
  let capacity = capacityFor(initialCapacity);
  let matrixArray = new Float32Array(capacity * MATRIX_FLOATS);
  let matrixBits = new Uint32Array(matrixArray.buffer);
  let extraArray = new Float32Array(capacity * EXTRA_FLOATS);
  let seedView = new Uint32Array(extraArray.buffer);
  let matrixBuffer = new StorageBufferAttribute(matrixArray, MATRIX_FLOATS);
  let extraBuffer = new StorageBufferAttribute(extraArray, EXTRA_FLOATS);
  let generation = 0;
  let count = 0;
  /** handle -> slot (-1 free); slot -> handle. */
  let slotOf = new Int32Array(capacity).fill(-1);
  let handleOf = new Int32Array(capacity).fill(-1);
  const freeHandles: number[] = [];
  let nextHandle = 0;
  let dirtyLow = Infinity, dirtyHigh = -1;
  let replaced = false;
  const tiles: InstanceTiles = new Map();

  const touch = (slot: number): void => {
    if (slot < dirtyLow) dirtyLow = slot;
    if (slot > dirtyHigh) dirtyHigh = slot;
  };
  const grow = (needed: number): void => {
    if (needed <= capacity) return;
    const next = capacityFor(needed);
    const matrices = new Float32Array(next * MATRIX_FLOATS); matrices.set(matrixArray.subarray(0, count * MATRIX_FLOATS));
    const extras = new Float32Array(next * EXTRA_FLOATS); extras.set(extraArray.subarray(0, count * EXTRA_FLOATS));
    const slots = new Int32Array(next).fill(-1); slots.set(slotOf);
    const handles = new Int32Array(next).fill(-1); handles.set(handleOf);
    matrixBuffer.dispose(); extraBuffer.dispose();
    matrixArray = matrices; extraArray = extras; seedView = new Uint32Array(extras.buffer);
    matrixBits = new Uint32Array(matrices.buffer);
    slotOf = slots; handleOf = handles;
    matrixBuffer = new StorageBufferAttribute(matrixArray, MATRIX_FLOATS);
    extraBuffer = new StorageBufferAttribute(extraArray, EXTRA_FLOATS);
    capacity = next; generation += 1; replaced = true;
  };
  const slotFor = (handle: number): number => {
    const slot = handle >= 0 && handle < slotOf.length ? slotOf[handle]! : -1;
    if (slot < 0) throw new Error(`gpu instances: no instance ${handle}`);
    return slot;
  };
  const writeMatrix = (slot: number, matrix: ArrayLike<number>, offset: number): void => {
    for (let i = 0; i < MATRIX_FLOATS; i += 1) matrixArray[slot * MATRIX_FLOATS + i] = matrix[offset + i]!;
    touch(slot);
  };

  const instances: GpuInstanceStore = {
    slotFor,
    get count() { return count; },
    get capacity() { return capacity; },
    get generation() { return generation; },
    get matrixBuffer() { return matrixBuffer; },
    get extraBuffer() { return extraBuffer; },
    tiles() { return tiles.values(); },
    fadeRank(slot) { return extraArray[slot * EXTRA_FLOATS + 3]!; },
    add(matrix, offset = 0, seed = 0, member = 0) {
      // Handles index slotOf, which grows with the capacity: a handle never outnumbers it.
      grow(count + 1);
      const handle = freeHandles.pop() ?? nextHandle++;
      const slot = count++;
      slotOf[handle] = slot; handleOf[slot] = handle;
      writeMatrix(slot, matrix, offset);
      if (trackTiles) addToTile(tiles, matrixArray, slot * MATRIX_FLOATS);
      extraArray[slot * EXTRA_FLOATS] = 1;
      seedView[slot * EXTRA_FLOATS + 1] = seed >>> 0;
      extraArray[slot * EXTRA_FLOATS + 2] = member * MAX_ZONE_SLOTS;
      // Position also differentiates procedural placements whose seeds are all zero.
      let rank = 0;
      if (staggeredFade) {
        const at = slot * MATRIX_FLOATS;
        let hash = seed ^ Math.imul(matrixBits[at + 12]!, 0x9e3779b1) ^ Math.imul(matrixBits[at + 14]!, 0x85ebca6b);
        hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
        hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
        rank = ((hash ^ (hash >>> 16)) >>> 8) / 0x1000000;
      }
      extraArray[slot * EXTRA_FLOATS + 3] = rank;
      return handle;
    },
    addMany(matrices, total, seeds, member) {
      grow(count + total);
      const handles: number[] = [];
      for (let index = 0; index < total; index += 1) handles.push(instances.add(matrices, index * MATRIX_FLOATS, seeds?.[index] ?? 0, member));
      return handles;
    },
    move(handle, matrix, offset = 0) {
      const slot = slotFor(handle);
      if (trackTiles) removeFromTile(tiles, matrixArray, slot * MATRIX_FLOATS);
      writeMatrix(slot, matrix, offset);
      if (trackTiles) addToTile(tiles, matrixArray, slot * MATRIX_FLOATS);
    },
    setFade(handle, fade) {
      const slot = slotFor(handle);
      extraArray[slot * EXTRA_FLOATS] = fade;
      touch(slot);
    },
    setZone(handle, zone) {
      const slot = slotFor(handle);
      const at = slot * EXTRA_FLOATS + 2;
      const packed = (extraArray[at]! & ~(MAX_ZONE_SLOTS - 1)) + zone;
      if (extraArray[at] === packed) return;
      extraArray[at] = packed;
      touch(slot);
    },
    remove(handle) {
      const slot = slotFor(handle);
      if (trackTiles) removeFromTile(tiles, matrixArray, slot * MATRIX_FLOATS);
      const last = count - 1;
      if (slot !== last) {
        matrixArray.copyWithin(slot * MATRIX_FLOATS, last * MATRIX_FLOATS, (last + 1) * MATRIX_FLOATS);
        extraArray.copyWithin(slot * EXTRA_FLOATS, last * EXTRA_FLOATS, (last + 1) * EXTRA_FLOATS);
        const moved = handleOf[last]!;
        slotOf[moved] = slot; handleOf[slot] = moved;
        touch(slot);
      }
      handleOf[last] = -1; slotOf[handle] = -1;
      freeHandles.push(handle);
      count = last;
    },
    has(handle) {
      return handle >= 0 && handle < slotOf.length && slotOf[handle]! >= 0;
    },
    clear() {
      slotOf.fill(-1); handleOf.fill(-1); freeHandles.length = 0; nextHandle = 0; count = 0;
      tiles.clear();
    },
    matrices() {
      return matrixArray.subarray(0, count * MATRIX_FLOATS);
    },
    flush(renderer) {
      if (!replaced && dirtyHigh < dirtyLow) return;
      // WebGPU initializes new storage from the entire array via mappedAtCreation.
      // That path doesn't clear updateRanges. A queued initial range would be
      // uploaded again on the first edit, often long after camera warmup.
      const backend = renderer?.backend as { has?(attribute: StorageBufferAttribute): boolean } | undefined;
      const initial = matrixBuffer.version === 0 && backend?.has?.(matrixBuffer) === false &&
        backend.has?.(extraBuffer) === false;
      if (replaced || initial) {
        replaced = false;
        matrixBuffer.needsUpdate = true; extraBuffer.needsUpdate = true;
      } else {
        widenUpdate(matrixBuffer, MATRIX_FLOATS, dirtyLow, dirtyHigh);
        widenUpdate(extraBuffer, EXTRA_FLOATS, dirtyLow, dirtyHigh);
      }
      dirtyLow = Infinity; dirtyHigh = -1;
    },
    dispose() {
      matrixBuffer.dispose(); extraBuffer.dispose();
      instances.clear();
    },
  };
  return instances;
}
