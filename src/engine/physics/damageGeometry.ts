// A model's geometry as damage reads it (plan phase 8f, step F5): every
// non-skinned mesh primitive of the model, in model-root space, with the node
// names it sits under. Dents (`deformable/dentTarget.ts`) and the fracture bake
// read it; the renderer reads the model and the boot hands it to the World
// (`DamageGeometryKey`), so the engine stays free of three.js.

import { createServiceKey } from "../../core/index.ts";

/** One mesh primitive of a model. */
export interface DamageMeshSource {
  /**
   * Node names from the mesh's own node up to, not including, the model root:
   * `nodes[0]` is the mesh's node, `nodes[1]` its parent, and so on. A part names
   * its nodes; a mesh belongs to the nearest one on this path.
   */
  readonly nodes: readonly string[];
  /** Positions in model-root space (node transforms applied, no actor scale), xyz per vertex. */
  readonly positions: Float32Array;
  /** Unit normals in model-root space; null when the GLB has none (computed from the faces). */
  readonly normals: Float32Array | null;
  /** UVs, uv per vertex; null when absent. */
  readonly uvs: Float32Array | null;
  /** Triangle indices; null: every three vertices are a triangle. A mirrored node's winding is already flipped. */
  readonly indices: Uint32Array | null;
  /** The model's material slot this primitive draws with. */
  readonly slot: number;
  /** The slot material's name in the model (dent wear names materials). */
  readonly material: string;
}

export interface DamageModelGeometry {
  readonly meshes: readonly DamageMeshSource[];
}

/** Reads a model's damage geometry by asset GUID; rejects when the model cannot load. */
export type DamageGeometrySource = (model: string) => Promise<DamageModelGeometry>;

export const DamageGeometryKey = createServiceKey<DamageGeometrySource>("forge.damage.geometry");
export const FractureBakeBytesKey = createServiceKey<(asset: string) => Promise<Uint8Array | null>>("forge.damage.fracture-bake");
