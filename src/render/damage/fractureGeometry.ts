import { BufferAttribute, BufferGeometry } from "three/webgpu";
import type { FractureChunk } from "../../engine/physics/fracture/fractureBake.ts";

export function fractureChunkGeometry(chunk: FractureChunk): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(chunk.geometry.positions, 3));
  geometry.setAttribute("normal", new BufferAttribute(chunk.geometry.normals, 3));
  geometry.setAttribute("uv", new BufferAttribute(chunk.geometry.uvs, 2));
  geometry.setIndex(new BufferAttribute(chunk.geometry.indices, 1));
  for (const group of chunk.geometry.groups) geometry.addGroup(group.start, group.count, group.materialIndex);
  geometry.computeBoundingSphere();
  return geometry;
}
