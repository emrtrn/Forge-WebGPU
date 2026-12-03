import type { Vec3, Vec4 } from "../../src/core/index.ts";
import {
  composeMat4, dot, IDENTITY_MAT4, IDENTITY_QUAT, invertMat4, multiplyMat4, normalize, transformPoint, type Mat4,
} from "../../src/engine/math/affine.ts";
import type { DamageMeshSource } from "../../src/engine/physics/damageGeometry.ts";
import { readGlb } from "../../src/engine/procgen/glb.ts";
import { gltfMaterialSlots } from "../import-forge-webgl/glbMaterials.ts";
import { mirrored } from "../world/hlodMath.ts";

interface Primitive {
  attributes: { POSITION?: number; NORMAL?: number; TEXCOORD_0?: number };
  indices?: number;
  material?: number;
  mode?: number;
  extensions?: { KHR_draco_mesh_compression?: unknown };
}

interface GlbDocument {
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: {
    name?: string;
    children?: number[];
    mesh?: number;
    skin?: number;
    matrix?: Mat4;
    translation?: Vec3;
    rotation?: Vec4;
    scale?: Vec3;
  }[];
  meshes?: { primitives: Primitive[] }[];
  materials?: { name?: string }[];
  accessors?: {
    type: string;
    count: number;
    componentType: number;
    bufferView?: number;
    byteOffset?: number;
    normalized?: boolean;
    sparse?: unknown;
  }[];
  bufferViews?: {
    buffer: number;
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
    extensions?: { EXT_meshopt_compression?: unknown; KHR_meshopt_compression?: unknown };
  }[];
  buffers: { byteLength: number }[];
}

const COMPONENT_TYPES = new Map([
  [5120, { size: 1, read: DataView.prototype.getInt8, normalizedMax: 127 }],
  [5121, { size: 1, read: DataView.prototype.getUint8, normalizedMax: 255 }],
  [5122, { size: 2, read: DataView.prototype.getInt16, normalizedMax: 32767 }],
  [5123, { size: 2, read: DataView.prototype.getUint16, normalizedMax: 65535 }],
  [5125, { size: 4, read: DataView.prototype.getUint32, normalizedMax: 4294967295 }],
  [5126, { size: 4, read: DataView.prototype.getFloat32, normalizedMax: 1 }],
]);
const COMPONENT_COUNTS = { SCALAR: 1, VEC2: 2, VEC3: 3 } as const;
const UNSIGNED_TYPES = [5121, 5123, 5125];

function readAccessor(doc: GlbDocument, bin: DataView, index: number, type: keyof typeof COMPONENT_COUNTS) {
  const accessor = doc.accessors?.[index];
  const label = `GLB accessor ${index}`;
  if (!accessor || accessor.type !== type || !Number.isSafeInteger(accessor.count) || accessor.count < 1) {
    throw new Error(`${label}: invalid ${type} accessor`);
  }
  if (accessor.sparse !== undefined) throw new Error(`${label}: sparse accessors are unsupported`);
  const { count, componentType, normalized, byteOffset = 0 } = accessor;
  const component = COMPONENT_TYPES.get(componentType);
  if (!component || (type === "SCALAR" && (normalized || !UNSIGNED_TYPES.includes(componentType)))) {
    throw new Error(`${label}: unsupported component type ${componentType}`);
  }

  if (accessor.bufferView === undefined) return { count, value: () => 0 };
  const view = doc.bufferViews?.[accessor.bufferView];
  if (view?.buffer !== 0 || view.extensions?.EXT_meshopt_compression || view.extensions?.KHR_meshopt_compression) {
    throw new Error(`${label}: expected an uncompressed view of the embedded buffer`);
  }
  const elementSize = COMPONENT_COUNTS[type] * component.size;
  const { byteOffset: start = 0, byteLength, byteStride: stride = elementSize } = view;
  if (![start, byteOffset, byteLength, stride].every(Number.isSafeInteger) ||
    start < 0 || byteOffset < 0 || stride < elementSize ||
    start + byteLength > bin.byteLength || byteOffset + (count - 1) * stride + elementSize > byteLength) {
    throw new Error(`${label}: data exceeds its buffer view or has invalid bounds`);
  }
  return {
    count,
    value(vertex: number, axis: number): number {
      const value = component.read.call(bin, start + byteOffset + vertex * stride + axis * component.size, true);
      return normalized ? Math.max(-1, value / component.normalizedMax) : value;
    },
  };
}

function readVectors(
  accessor: ReturnType<typeof readAccessor>, components: number, transform?: (vector: Vec3) => Vec3,
): Float32Array {
  const { count, value } = accessor;
  const out = new Float32Array(count * components);
  for (let i = 0; i < count; i += 1) {
    if (transform) {
      out.set(transform([value(i, 0), value(i, 1), value(i, 2)]), i * components);
    } else {
      for (let axis = 0; axis < components; axis += 1) out[i * components + axis] = value(i, axis);
    }
  }
  return out;
}

function readTriangles(
  doc: GlbDocument, bin: DataView, primitive: Primitive, positionCount: number, flip: boolean,
): Uint32Array | null {
  const mode = primitive.mode ?? 4;
  const source = primitive.indices === undefined ? null : readAccessor(doc, bin, primitive.indices, "SCALAR");
  if (mode === 4 && !source && !flip) return null;
  const count = source?.count ?? positionCount;
  const at = (i: number): number => {
    const index = source?.value(i, 0) ?? i;
    if (index >= positionCount) throw new Error(`GLB index ${index} is outside POSITION`);
    return index;
  };
  const triangleCount = mode === 4 ? Math.floor(count / 3) : Math.max(0, count - 2);
  const indices = new Uint32Array(triangleCount * 3);
  for (let i = 0; i < triangleCount; i += 1) {
    const start = mode === 4 ? i * 3 : i;
    const oddStrip = mode === 5 && i % 2 === 1;
    const a = at(mode === 6 ? 0 : start);
    const b = at(start + 1);
    const c = at(start + 2);
    indices.set(flip !== oddStrip ? [a, c, b] : [a, b, c], i * 3);
  }
  return indices;
}

/** Damage-ready triangle primitives from a GLB's default scene, in scene-root space. */
export function readGlbDamageMeshes(bytes: Uint8Array): DamageMeshSource[] {
  const glb = readGlb(bytes);
  const doc = glb.json as GlbDocument;
  const bin = new DataView(glb.bin.buffer, glb.bin.byteOffset, doc.buffers[0]!.byteLength);
  const meshes: DamageMeshSource[] = [];
  const materialOrder = gltfMaterialSlots(doc).filter((key) => key !== "default");
  const slots = new Map(materialOrder.map((key, slot) => [Number(key), slot]));
  const ancestors = new Set<number>();

  function visit(index: number, parent: Mat4, parentPath: readonly string[]): void {
    const node = doc.nodes?.[index];
    if (!node || ancestors.has(index)) throw new Error(`Invalid GLB scene node ${index}`);
    const local = node.matrix ?? composeMat4(node.translation ?? [0, 0, 0], node.rotation ?? IDENTITY_QUAT, node.scale ?? [1, 1, 1]);
    const world = multiplyMat4(parent, local);
    const name = (node.name ?? "").replace(/\s/g, "_").replace(/[\[\].:/]/g, "");
    const nodes = [name, ...parentPath];

    if (node.mesh !== undefined && node.skin === undefined) {
      const mesh = doc.meshes?.[node.mesh];
      if (!mesh) throw new Error(`Missing GLB mesh ${node.mesh}`);
      const flip = mirrored(world);
      const inverse = invertMat4(world);
      const normalOf = (vector: Vec3): Vec3 => inverse ? normalize([
        dot([inverse[0]!, inverse[1]!, inverse[2]!], vector),
        dot([inverse[4]!, inverse[5]!, inverse[6]!], vector),
        dot([inverse[8]!, inverse[9]!, inverse[10]!], vector),
      ]) : [0, 0, 0];

      for (const primitive of mesh.primitives) {
        // GLTFLoader represents point and line primitives with non-Mesh objects.
        if ((primitive.mode ?? 4) < 4) continue;
        if ((primitive.mode ?? 4) > 6 || primitive.extensions?.KHR_draco_mesh_compression) {
          throw new Error(`Unsupported GLB primitive in mesh ${node.mesh}`);
        }
        const { POSITION, NORMAL, TEXCOORD_0 } = primitive.attributes;
        const material = primitive.material;
        if (POSITION === undefined) continue;
        const position = readAccessor(doc, bin, POSITION, "VEC3");
        const normal = NORMAL === undefined ? null : readAccessor(doc, bin, NORMAL, "VEC3");
        const uv = TEXCOORD_0 === undefined ? null : readAccessor(doc, bin, TEXCOORD_0, "VEC2");
        if ((normal && normal.count !== position.count) || (uv && uv.count !== position.count)) {
          throw new Error(`GLB mesh ${node.mesh}: attribute counts must match POSITION`);
        }
        meshes.push({
          nodes,
          positions: readVectors(position, 3, (point) => transformPoint(world, point)),
          normals: normal ? readVectors(normal, 3, normalOf) : null,
          uvs: uv ? readVectors(uv, 2) : null,
          indices: readTriangles(doc, bin, primitive, position.count, flip),
          slot: material === undefined ? 0 : slots.get(material)!,
          material: material === undefined ? "" : doc.materials?.[material]?.name ?? "",
        });
      }
    }

    ancestors.add(index);
    for (const child of node.children ?? []) visit(child, world, nodes);
    ancestors.delete(index);
  }

  for (const root of doc.scenes?.[doc.scene ?? 0]?.nodes ?? []) visit(root, IDENTITY_MAT4, []);
  return meshes;
}
