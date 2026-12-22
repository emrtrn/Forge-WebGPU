// A grouped surface's geometry pool. Indexed draws keep each piece's indices
// local: the args select its index range and shift the vertex fetch by baseVertex.
// Generated models' quantized positions are decoded into template space so
// their per-piece transforms do not split surfaces. Other attributes keep
// their original GPU layout, including which interleaved views share a buffer.

import {
  Box3, BufferAttribute, BufferGeometry, DataUtils, Float16BufferAttribute, FloatType, InterleavedBuffer,
  InterleavedBufferAttribute, MathUtils, Matrix4, Sphere, Uint32BufferAttribute, type WebGPURenderer,
} from "three/webgpu";

type Attribute = BufferGeometry["attributes"][string];
type PoolBuffer = BufferAttribute | InterleavedBuffer;
type AttributeArray = BufferAttribute["array"];
const IDENTITY = new Matrix4();
const FLOAT_POSITION_LAYOUT = [3, false, "Float32Array", FloatType, false];

/** r187 rounds vertex formats up to whole words (e.g. snorm16x4 for an int16 vec3). */
function validLayout(attribute: Attribute, vertices: number): boolean {
  if (attribute.count !== vertices) return false;
  if (attribute instanceof InterleavedBufferAttribute) {
    const { array, stride } = attribute.data;
    const bytes = array.BYTES_PER_ELEMENT;
    const formatBytes = Math.ceil(attribute.itemSize * bytes / 4) * 4;
    const offset = attribute.offset * bytes;
    const strideBytes = stride * bytes;
    return !("isInstancedInterleavedBuffer" in attribute.data) && Number.isInteger(attribute.count)
      && strideBytes % 4 === 0 && offset >= 0 && offset % 4 === 0 && offset + formatBytes <= strideBytes;
  }
  return attribute instanceof BufferAttribute && !("isInstancedBufferAttribute" in attribute);
}

function simpleLocal(matrix: Matrix4): boolean {
  const m = matrix.elements;
  const scale = m[0];
  const tolerance = scale * 1e-6;
  return scale > 0 && m.every(Number.isFinite)
    && m[3] === 0 && m[7] === 0 && m[11] === 0 && m[15] === 1
    && Math.abs(m[5] - scale) <= tolerance && Math.abs(m[10] - scale) <= tolerance
    && [m[1], m[2], m[4], m[6], m[8], m[9]].every((value) => Math.abs(value) <= tolerance);
}

export interface GroupGeometryPiece {
  readonly geometry: BufferGeometry;
  /** The matrix the shaders see, after position baking. */
  readonly local: Matrix4;
  readonly bake: Matrix4 | undefined;
  readonly signature: string | null;
  /** The same geometry at two baked locals occupies two ranges in a pool. */
  readonly key: string;
}

export function describeGroupPiece(geometry: BufferGeometry, local: Matrix4): GroupGeometryPiece {
  const position = geometry.attributes.position!;
  const plain = position instanceof BufferAttribute && position.array instanceof Float32Array
    && !position.normalized && position.gpuType === FloatType;
  const bake = position.itemSize === 3 && validLayout(position, position.count) && simpleLocal(local)
    && (!plain || !local.equals(IDENTITY)) ? local : undefined;
  const entries = Object.entries(geometry.attributes);
  let signature: string | null = null;
  if (Object.keys(geometry.morphAttributes).length === 0 && entries.every(([, attr]) => validLayout(attr, position.count))) {
    const bindings = new Map<PoolBuffer, number>();
    let nextBinding = 0;
    signature = JSON.stringify(entries.sort(([a], [b]) => a.localeCompare(b)).map(([name, attribute]) => {
      if (name === "position" && bake) return [name, ...FLOAT_POSITION_LAYOUT, nextBinding++];
      const format = [name, attribute.itemSize, attribute.normalized, attribute.array.constructor.name];
      const buffer = attribute instanceof InterleavedBufferAttribute ? attribute.data : attribute;
      if (!bindings.has(buffer)) bindings.set(buffer, nextBinding++);
      const binding = bindings.get(buffer);
      if (attribute instanceof InterleavedBufferAttribute) {
        return [...format, attribute.data.stride, attribute.offset, binding];
      }
      return [...format, attribute.gpuType, attribute instanceof Float16BufferAttribute, binding];
    }));
  }
  return {
    geometry, local: bake ? IDENTITY : local, bake, signature,
    key: bake ? JSON.stringify([geometry.uuid, local.elements]) : geometry.uuid,
  };
}

export function groupSurfaceKey(piece: GroupGeometryPiece, materialId: string, pieceId: string): string {
  return JSON.stringify([materialId, piece.local.elements, piece.signature ?? [pieceId, piece.key]]);
}

interface PieceOffsets {
  readonly firstIndex: number;
  readonly baseVertex: number;
}

export interface GroupGeometryPool {
  readonly attributes: BufferGeometry["attributes"];
  readonly index: BufferAttribute;
  readonly pieces: ReadonlyMap<string, PieceOffsets>;
  /** Around every piece. three sorts by it and would otherwise scan the pool's vertices again for each view's wrapper (Yuzey.7: 6-12 ms each). */
  readonly sphere: Sphere;
  /** Only buffers created by the group, once per interleaved binding. */
  readonly owned: readonly PoolBuffer[];
}

function copyPositions(piece: GroupGeometryPiece, target: Float32Array, vertex: number): void {
  const position = piece.geometry.attributes.position!;
  const { array, count } = position;
  const m = piece.bake?.elements;
  if (!m) {
    target.set(array, vertex * 3);
    return;
  }
  const interleaved = position instanceof InterleavedBufferAttribute;
  const stride = interleaved ? position.data.stride : 3;
  const offset = interleaved ? position.offset : 0;
  const normalization = position.normalized && !(array instanceof Float64Array) ? MathUtils.denormalize(1, array) : 1;
  const read = position instanceof Float16BufferAttribute ? DataUtils.fromHalfFloat
    : normalization === 1 ? (value: number) => value : (value: number) => Math.max(-1, Math.fround(value * normalization));
  for (let i = 0, at = offset, out = vertex * 3; i < count; i += 1, at += stride, out += 3) {
    const x = read(array[at]!), y = read(array[at + 1]!), z = read(array[at + 2]!);
    target[out] = m[0] * x + m[4] * y + m[8] * z + m[12];
    target[out + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    target[out + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
}

function arrayLike(array: AttributeArray, length: number): AttributeArray {
  const ArrayType = array.constructor as new (length: number) => AttributeArray;
  return new ArrayType(length);
}

/** The pieces' own boxes (a loaded model has them), so no vertex is read again. */
function poolSphere(pieces: readonly GroupGeometryPiece[]): Sphere {
  const bounds = new Box3(), box = new Box3();
  for (const { geometry, bake } of pieces) {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    box.copy(geometry.boundingBox!);
    bounds.union(bake ? box.applyMatrix4(bake) : box);
  }
  return bounds.getBoundingSphere(new Sphere());
}

export function buildGeometryPool(sources: readonly GroupGeometryPiece[]): GroupGeometryPool {
  const unique = [...new Map(sources.map((piece) => [piece.key, piece])).values()];
  const [first] = unique;
  const pieces = new Map<string, PieceOffsets>();
  const owned: PoolBuffer[] = [];
  const sphere = poolSphere(unique);
  if (unique.length === 1) {
    const source = first!.geometry;
    const attributes = { ...source.attributes };
    if (first!.bake) {
      const positions = new Float32Array(attributes.position!.count * 3);
      copyPositions(first!, positions, 0);
      const attribute = new BufferAttribute(positions, 3);
      attributes.position = attribute;
      owned.push(attribute);
    }
    const index = source.index ?? new Uint32BufferAttribute(Uint32Array.from({ length: source.attributes.position!.count }, (_, i) => i), 1);
    pieces.set(first!.key, { firstIndex: 0, baseVertex: 0 });
    if (!source.index) owned.push(index);
    return { attributes, index, pieces, sphere, owned };
  }

  let vertexCount = 0, indexCount = 0;
  for (const { geometry: source, key } of unique) {
    pieces.set(key, { firstIndex: indexCount, baseVertex: vertexCount });
    vertexCount += source.attributes.position!.count;
    indexCount += source.index?.count ?? source.attributes.position!.count;
  }
  const attributes: BufferGeometry["attributes"] = {};
  const interleaved = new Map<InterleavedBuffer, InterleavedBuffer>();
  const packed = new Map<BufferAttribute, BufferAttribute>();
  for (const [name, attribute] of Object.entries(first!.geometry.attributes)) {
    if (name === "position" && unique.some((piece) => piece.bake)) {
      const array = new Float32Array(vertexCount * 3);
      for (const piece of unique) copyPositions(piece, array, pieces.get(piece.key)!.baseVertex);
      const combined = new BufferAttribute(array, 3);
      attributes.position = combined;
      owned.push(combined);
      continue;
    }
    if (attribute instanceof InterleavedBufferAttribute) {
      const { stride, array } = attribute.data;
      let buffer = interleaved.get(attribute.data);
      if (!buffer) {
        const combined = arrayLike(array, vertexCount * stride);
        for (const piece of unique) combined.set(piece.geometry.attributes[name]!.array, pieces.get(piece.key)!.baseVertex * stride);
        buffer = new InterleavedBuffer(combined, stride);
        interleaved.set(attribute.data, buffer);
        owned.push(buffer);
      }
      attributes[name] = new InterleavedBufferAttribute(buffer, attribute.itemSize, attribute.offset, attribute.normalized);
      continue;
    }
    let combined = packed.get(attribute);
    if (!combined) {
      const array = arrayLike(attribute.array, vertexCount * attribute.itemSize);
      for (const piece of unique) array.set(piece.geometry.attributes[name]!.array, pieces.get(piece.key)!.baseVertex * attribute.itemSize);
      const Attribute = attribute instanceof Float16BufferAttribute ? Float16BufferAttribute : BufferAttribute;
      combined = new Attribute(array, attribute.itemSize, attribute.normalized);
      combined.gpuType = attribute.gpuType;
      packed.set(attribute, combined);
      owned.push(combined);
    }
    attributes[name] = combined;
  }
  // The size of the vertex pool is immaterial: no index has baseVertex baked into it.
  const indices = unique.every(({ geometry }) => geometry.index?.array instanceof Uint16Array) ? new Uint16Array(indexCount) : new Uint32Array(indexCount);
  for (const { geometry: source, key } of unique) {
    const { firstIndex } = pieces.get(key)!;
    if (source.index) indices.set(source.index.array, firstIndex);
    else for (let i = 0; i < source.attributes.position!.count; i += 1) indices[firstIndex + i] = i;
  }
  const index = new BufferAttribute(indices, 1);
  owned.push(index);
  return { attributes, index, pieces, sphere, owned };
}

export function disposeGeometryPool(renderer: WebGPURenderer, pool: GroupGeometryPool): void {
  const attributes = (renderer as unknown as { _attributes?: { delete(buffer: InterleavedBuffer): void } })._attributes;
  for (const buffer of pool.owned) {
    // r187 keys interleaved GPU buffers by their data object, which has no dispose event.
    if (buffer instanceof InterleavedBuffer) attributes?.delete(buffer);
    else buffer.dispose();
  }
}

export function geometryForPool(pool: GroupGeometryPool): BufferGeometry {
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(pool.attributes)) geometry.setAttribute(name, attribute);
  geometry.boundingSphere = pool.sphere;
  return geometry.setIndex(pool.index);
}

interface GeometryRegistry {
  has(geometry: BufferGeometry): boolean;
  get(geometry: BufferGeometry): { onDispose: () => void };
}

/** Retire a view's wrapper while keeping buffers owned by the pool or source. */
export function disposePoolGeometry(renderer: WebGPURenderer, geometry: BufferGeometry): void {
  const registry = (renderer as unknown as { _geometries?: GeometryRegistry })._geometries;
  const unregister = registry?.has(geometry) ? registry.get(geometry).onDispose : undefined;
  // In r187 the renderer's geometry listener deletes every attached buffer.
  // RenderObject's listener needs the attributes intact to distinguish them from node-owned buffers.
  if (unregister) geometry.removeEventListener("dispose", unregister);
  geometry.dispose();
  geometry.setIndex(null);
  geometry.attributes = {};
  unregister?.();
}
