import type { DamageMeshSource } from "./damageGeometry.ts";
import type { Dent } from "./deformable/impactDeform.ts";
import { decodeChunkMask, encodeChunkMask } from "./fracture/fractureMask.ts";

/** FNV-1a over null-terminated UTF-8 node names, a path terminator (0xff), and little-endian geometry per mesh. */
export function damageModelHash(meshes: readonly DamageMeshSource[]): string {
  let hash = 0x811c9dc5;
  const utf8 = new TextEncoder();
  const appendByte = (byte: number): void => {
    hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  };
  const appendUint32 = (word: number): void => {
    for (let shift = 0; shift < 32; shift += 8) appendByte((word >>> shift) & 0xff);
  };

  for (const { nodes, positions, indices } of meshes) {
    for (const name of nodes) {
      for (const byte of utf8.encode(name)) appendByte(byte);
      appendByte(0);
    }
    appendByte(0xff);
    // Reinterpret the float bits so even NaN payloads are preserved.
    for (const bits of new Uint32Array(positions.buffer, positions.byteOffset, positions.length)) {
      appendUint32(bits);
    }
    const count = indices?.length ?? positions.length / 3;
    for (let index = 0; index < count; index += 1) {
      appendUint32(indices === null ? index : indices[index]!);
    }
  }
  return `fnv1a:${hash.toString(16).padStart(8, "0")}`;
}

export interface SavedDent {
  point: [number, number, number];
  direction: [number, number, number];
  depth: number;
  part: string;
}

export interface DeformableSaveState {
  dents: SavedDent[];
  detachedParts: string[];
  modelHash: string;
}

export function captureDeformableState(
  dents: readonly Dent[], detached: Iterable<string>, modelHash: string,
): DeformableSaveState {
  return {
    dents: dents.map(({ point, direction, depth, part }) => ({
      point: [...point], direction: [...direction], depth, part: part ?? "",
    })),
    detachedParts: [...detached].sort(),
    modelHash,
  };
}

export interface DeformableRestoreLimits {
  readonly modelHash: string;
  readonly maxDepth: number;
  readonly maxDents: number;
  /** IDs of parts whose detach behavior is still enabled. */
  readonly detachable: ReadonlySet<string>;
}

export type DeformableRestore =
  | { readonly status: "empty" }
  | { readonly status: "ok"; readonly dents: Dent[]; readonly detached: Set<string> }
  | { readonly status: "stale"; readonly reason: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function readVec3(value: unknown): [number, number, number] | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const [x, y, z] = value;
  return isFiniteNumber(x) && isFiniteNumber(y) && isFiniteNumber(z) ? [x, y, z] : null;
}

function readDent(value: unknown, maxDepth: number): Dent | null {
  if (!isRecord(value)) return null;
  const { depth, part } = value;
  const point = readVec3(value.point);
  const direction = readVec3(value.direction);
  if (!point || !direction || !isFiniteNumber(depth) || depth <= 0 || typeof part !== "string") return null;

  // Scale first to normalize even very large or very small finite directions.
  const [dx, dy, dz] = direction;
  const scale = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
  if (scale === 0) return null;
  const x = dx / scale;
  const y = dy / scale;
  const z = dz / scale;
  const length = Math.hypot(x, y, z);
  return {
    point,
    direction: [x / length, y / length, z / length],
    depth: Math.min(depth, maxDepth),
    ...(part === "" ? {} : { part }),
  };
}

export function restoreDeformableState(state: unknown, limits: DeformableRestoreLimits): DeformableRestore {
  if (!isRecord(state)) return { status: "empty" };
  const { dents: savedDents, detachedParts, modelHash } = state;
  if (!Array.isArray(savedDents) || !Array.isArray(detachedParts) || typeof modelHash !== "string") {
    return { status: "empty" };
  }
  if ((savedDents.length > 0 || detachedParts.length > 0) && modelHash !== "" && modelHash !== limits.modelHash) {
    return { status: "stale", reason: `Saved model hash ${modelHash} differs from ${limits.modelHash}` };
  }

  const dents: Dent[] = [];
  const maxDents = Math.floor(limits.maxDents);
  for (const entry of savedDents) {
    if (dents.length >= maxDents) break;
    const dent = readDent(entry, limits.maxDepth);
    if (dent) dents.push(dent);
  }
  const detached = new Set<string>();
  for (const part of detachedParts) {
    if (typeof part === "string" && limits.detachable.has(part)) detached.add(part);
  }
  return dents.length > 0 || detached.size > 0 ? { status: "ok", dents, detached } : { status: "empty" };
}

export interface FractureSaveState {
  fracture: "intact" | "damaged";
  damage: number;
  chunkCount: number;
  standing: string;
  anchored: string;
  modelHash: string;
}

export function captureFractureState(input: {
  readonly damage: number;
  readonly standing: readonly boolean[] | null;
  readonly anchored: readonly boolean[] | null;
  readonly modelHash: string;
}): FractureSaveState {
  const { damage, standing, anchored, modelHash } = input;
  if (standing === null || anchored === null) {
    return { fracture: "intact", damage, chunkCount: 0, standing: "", anchored: "", modelHash };
  }
  return {
    fracture: "damaged",
    damage,
    chunkCount: standing.length,
    standing: encodeChunkMask(standing),
    anchored: encodeChunkMask(anchored),
    modelHash,
  };
}

export type FractureRestore =
  | { readonly status: "intact"; readonly damage: number }
  | { readonly status: "damaged"; readonly damage: number; readonly standing: boolean[]; readonly anchored: boolean[] }
  | { readonly status: "broken"; readonly damage: number; readonly reason: string };

export function restoreFractureState(
  state: unknown, current: { readonly chunkCount: number; readonly modelHash: string },
): FractureRestore {
  if (!isRecord(state)) return { status: "intact", damage: 0 };
  const damage = isFiniteNumber(state.damage) && state.damage >= 0 ? state.damage : 0;
  if (state.fracture !== "damaged") return { status: "intact", damage };

  if (state.chunkCount !== current.chunkCount) {
    return { status: "broken", damage, reason: "Saved chunk count differs from the current bake" };
  }
  if (state.modelHash !== current.modelHash) {
    return { status: "broken", damage, reason: "Saved model hash differs from the current model" };
  }
  const standing = decodeChunkMask(state.standing, current.chunkCount);
  const anchored = decodeChunkMask(state.anchored, current.chunkCount);
  if (!standing || !anchored) return { status: "broken", damage, reason: "Invalid saved chunk masks" };
  return { status: "damaged", damage, standing, anchored };
}
