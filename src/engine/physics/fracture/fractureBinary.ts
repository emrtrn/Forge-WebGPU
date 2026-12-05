import type { FractureBakeResult, FractureChunkGeometry } from "./fractureBake.ts";
import type { FractureVec3 } from "./voronoiFracture.ts";

const MAGIC = 0x31424646; // FFB1
const MAX_BYTES = 64 * 1024 * 1024;

/** A compact JSON header followed by aligned little-endian geometry buffers. */
export function encodeFractureBake(key: string, result: FractureBakeResult): Uint8Array {
  const buffers: (Float32Array | Uint32Array)[] = [];
  const chunks = result.chunks.map(({ geometry, ...chunk }) => {
    buffers.push(geometry.positions, geometry.normals, geometry.uvs, geometry.indices);
    return { ...chunk, vertices: geometry.positions.length / 3, corners: geometry.indices.length, groups: geometry.groups };
  });
  const header = new TextEncoder().encode(JSON.stringify({ ...result, key, chunks }));
  let offset = align4(8 + header.length);
  const length = buffers.reduce((sum, buffer) => sum + buffer.byteLength, offset);
  if (length > MAX_BYTES) throw new Error("Fracture bake exceeds 64 MiB.");
  const output = new Uint8Array(length);
  const view = new DataView(output.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, header.length, true);
  output.set(header, 8);
  for (const buffer of buffers) {
    const bits = new Uint32Array(buffer.buffer, buffer.byteOffset, buffer.length);
    for (const value of bits) { view.setUint32(offset, value, true); offset += 4; }
  }
  return output;
}

const align4 = (length: number): number => Math.ceil(length / 4) * 4;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonnegative = (value: unknown): value is number => finite(value) && value >= 0;
const integer = (value: unknown): value is number => nonnegative(value) && Number.isSafeInteger(value);
const triple = (value: unknown): value is FractureVec3 => Array.isArray(value) && value.length === 3 && value.every(finite);

export function decodeFractureBake(bytes: Uint8Array, key: string): FractureBakeResult | null {
  if (bytes.length < 8 || bytes.length > MAX_BYTES) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerEnd = 8 + view.getUint32(4, true);
  let offset = align4(headerEnd);
  if (view.getUint32(0, true) !== MAGIC || offset > bytes.length) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, headerEnd)));
    if (!header || header.key !== key || !Array.isArray(header.chunks) || !header.chunks.length || header.chunks.length > 64
      || !Array.isArray(header.seeds) || header.seeds.length !== header.chunks.length || !header.seeds.every(triple)
      || !nonnegative(header.sourceVolume) || !integer(header.mergedCells) || !Array.isArray(header.links)) return null;
    const count = header.chunks.length;
    if (!header.links.every((link: { a: unknown; b: unknown; area: unknown }) =>
      link && integer(link.a) && link.a < count && integer(link.b) && link.b < count && link.a !== link.b && nonnegative(link.area))) return null;
    const read = (length: number) => {
      if (offset + length * 4 > bytes.length) throw new Error("Truncated fracture geometry.");
      const result = new Uint32Array(length);
      for (let at = 0; at < length; at++) { result[at] = view.getUint32(offset, true); offset += 4; }
      return result;
    };
    const floats = (length: number) => {
      const result = new Float32Array(read(length).buffer);
      if (!result.every(finite)) throw new Error("Invalid fracture vertex attribute.");
      return result;
    };
    const chunks: FractureBakeResult["chunks"][number][] = [];
    for (const chunk of header.chunks) {
      if (!chunk || typeof chunk.id !== "string" || !triple(chunk.pivot) || !nonnegative(chunk.volume) || !nonnegative(chunk.mass)
        || !Array.isArray(chunk.hull) || !chunk.hull.every(triple) || !integer(chunk.vertices) || chunk.vertices < 3
        || !integer(chunk.corners) || chunk.corners < 3 || chunk.corners % 3 !== 0 || !Array.isArray(chunk.groups)) return null;
      let cursor = 0;
      const groups: FractureChunkGeometry["groups"][number][] = [];
      for (const group of chunk.groups) {
        if (!group || group.start !== cursor || !integer(group.count) || group.count % 3 !== 0
          || (group.materialIndex !== 0 && group.materialIndex !== 1)) return null;
        cursor += group.count;
        groups.push({ start: group.start, count: group.count, materialIndex: group.materialIndex });
      }
      if (cursor !== chunk.corners) return null;
      const positions = floats(chunk.vertices * 3), normals = floats(chunk.vertices * 3), uvs = floats(chunk.vertices * 2);
      const indices = read(chunk.corners);
      if (!indices.every(index => index < chunk.vertices)) return null;
      chunks.push({ id: chunk.id, pivot: chunk.pivot, volume: chunk.volume, mass: chunk.mass, hull: chunk.hull,
        geometry: { positions, normals, uvs, indices, groups } });
    }
    if (offset !== bytes.length) return null;
    return { chunks, links: header.links, seeds: header.seeds, sourceVolume: header.sourceVolume, mergedCells: header.mergedCells };
  } catch { return null; }
}
