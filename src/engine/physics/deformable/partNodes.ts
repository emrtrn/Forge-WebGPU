// Forge WebGL deformablePartNodes, three-free (plan phase 8g);
// the model editor (8h) names parts with it.

import type { DamageMeshSource } from "../damageGeometry.ts";

/** The parent wrapper if it holds only this mesh, otherwise the mesh's own node name. */
export function partNodeOfMesh(meshes: readonly DamageMeshSource[], index: number): string {
  const nodes = meshes[index]?.nodes ?? [];
  const [name = "", parent] = nodes;
  if (parent === undefined) return name;

  const parentPath = nodes.slice(1);
  const shared = meshes.some((mesh, otherIndex) => {
    if (otherIndex === index) return false;
    const offset = mesh.nodes.length - parentPath.length;
    return offset >= 0 && parentPath.every((node, depth) => node === mesh.nodes[offset + depth]);
  });
  return shared ? name : parent;
}

/** Every named part node, once, in mesh order. */
export function modelPartNodes(meshes: readonly DamageMeshSource[]): string[] {
  const names = new Set<string>();
  for (let index = 0; index < meshes.length; index += 1) {
    const name = partNodeOfMesh(meshes, index);
    if (name) names.add(name);
  }
  return [...names];
}
