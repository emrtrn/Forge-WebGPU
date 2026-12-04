// The model geometry the engine's damage code reads (plan phase 8f, F5): every
// static mesh of a template in template-root space, with its node path, so the
// engine can dent and fracture without three. The engine copies what it keeps;
// the template is released at once.

import { Matrix3, Matrix4, Mesh, Vector3, type BufferAttribute, type InterleavedBufferAttribute, type Material, type Object3D } from "three/webgpu";
import type { DamageGeometrySource, DamageMeshSource } from "../../engine/physics/damageGeometry.ts";
import { resourceKey } from "./resourceCache.ts";
import type { ModelTemplate, WorldResources } from "./worldResources.ts";

type Attribute = BufferAttribute | InterleavedBufferAttribute;

/** Node path of a mesh: its own name first, then its ancestors up to (not including) the root. */
function nodePath(mesh: Object3D, root: Object3D): string[] {
  const nodes: string[] = [];
  for (let node: Object3D | null = mesh; node && node !== root; node = node.parent) nodes.push(node.name);
  return nodes;
}

/** Plain floats whatever the storage (quantized, interleaved), transformed by `apply`. */
function readVectors(attribute: Attribute, apply: (v: Vector3) => void): Float32Array {
  const out = new Float32Array(attribute.count * 3);
  const v = new Vector3();
  for (let i = 0; i < attribute.count; i += 1) {
    v.set(attribute.getX(i), attribute.getY(i), attribute.getZ(i));
    apply(v);
    out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  return out;
}

/**
 * The meshes damage reads, in its order: every non-skinned mesh with vertices, in
 * traversal order. Index i is `DamageMeshSource` i of the model, on the template
 * and on any clone of it (plan 8g: the renderer finds a dented mesh by it).
 */
export function damageMeshObjects(root: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  root.traverse((child) => {
    if (!(child instanceof Mesh) || (child as Mesh & { isSkinnedMesh?: boolean }).isSkinnedMesh === true) return;
    const position = child.geometry.attributes.position as Attribute | undefined;
    if (position && position.count > 0) meshes.push(child);
  });
  return meshes;
}

/** A mesh's vertex space → the model root's parent space (the root's own transform included), as damage reads it. */
export function meshToRootMatrix(mesh: Object3D, root: Object3D, target = new Matrix4()): Matrix4 {
  target.identity();
  for (let node: Object3D | null = mesh; node; node = node === root ? null : node.parent) {
    node.updateMatrix();
    target.premultiply(node.matrix);
  }
  return target;
}

export function damageMeshes(model: ModelTemplate): DamageMeshSource[] {
  const slotOf = new Map<Material, number>();
  model.slots.forEach((material, index) => slotOf.set(material, index));
  model.scene.updateMatrixWorld(true);
  const meshes: DamageMeshSource[] = [];
  const normalMatrix = new Matrix3();
  for (const mesh of damageMeshObjects(model.scene)) {
    const geometry = mesh.geometry;
    const position = geometry.attributes.position as Attribute;
    const matrix = mesh.matrixWorld;
    normalMatrix.getNormalMatrix(matrix);
    const normal = geometry.attributes.normal as Attribute | undefined;
    const uv = geometry.attributes.uv as Attribute | undefined;
    let indices: Uint32Array | null = null;
    if (geometry.index) {
      indices = new Uint32Array(geometry.index.count);
      for (let i = 0; i < indices.length; i += 1) indices[i] = geometry.index.getX(i);
    }
    if (matrix.determinant() < 0) {
      // A mirrored node keeps its triangles facing out.
      indices ??= Uint32Array.from({ length: position.count - (position.count % 3) }, (_, i) => i);
      for (let i = 0; i + 2 < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2]!, indices[i + 1]!];
    }
    let uvs: Float32Array | null = null;
    if (uv) {
      uvs = new Float32Array(uv.count * 2);
      for (let i = 0; i < uv.count; i += 1) { uvs[i * 2] = uv.getX(i); uvs[i * 2 + 1] = uv.getY(i); }
    }
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as Material | undefined;
    meshes.push({
      nodes: nodePath(mesh, model.scene),
      positions: readVectors(position, (v) => v.applyMatrix4(matrix)),
      normals: normal ? readVectors(normal, (v) => v.applyMatrix3(normalMatrix).normalize()) : null,
      uvs,
      indices,
      slot: material ? slotOf.get(material) ?? 0 : 0,
      material: material?.name ?? "",
    });
  }
  return meshes;
}

export function renderDamageGeometry(resourcesFor: () => WorldResources): DamageGeometrySource {
  return async (asset) => {
    const resources = resourcesFor();
    try {
      return { meshes: damageMeshes(await resources.model(asset)) };
    } finally {
      resources.release(resourceKey.model(asset));
    }
  };
}
