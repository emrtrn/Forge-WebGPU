// Dents on real geometry (plan phase 8g; Forge WebGL's deformableMeshSync.ts,
// its three.js half: the dent math is the engine's `DentTarget`).
//
// An actor's model is a clone of the shared template: its meshes share the
// template's geometry. When the actor can dent, each mesh that dents gets its
// own geometry at once, with plain float positions and normals (an optimized
// GLB's are quantized or interleaved) and, with paint wear, the wear attribute
// at zero; the worn materials go on at the same time. So the actor's programs
// compile when it is set up, never in a crash. A mesh whose surface moved since
// the last look is rewritten whole from the engine's surface (`dentMeshData`),
// so a model set up after the dents (a vehicle rebuilt, a save loaded) shows
// them all. A mesh that left with a part is hidden here; the part draws it.
// `show(false)` keeps the model in the passes with nothing drawn (every mesh
// at zero instances: three builds the pipeline, then skips the draw), so a
// dented static mesh has its main and shadow pipelines from load until its
// first dent shows it.
// `dispose` gives the shared geometry and materials back.

import { BufferAttribute, type BufferGeometry, type Material, type Matrix4, type Mesh, type Object3D } from "three/webgpu";
import type { DamageDentView } from "../../engine/physics/damageService.ts";
import type { DentMesh } from "../../engine/physics/deformable/dentTarget.ts";
import { dentMeshData, type DentMeshData } from "../../engine/physics/deformable/dentMeshData.ts";
import { damageMeshObjects, meshToRootMatrix } from "../resources/damageGeometry.ts";
import { DENT_WEAR_ATTRIBUTE, type DentWear } from "../materials/dentWear.ts";

/** What a dented model is drawn from: an actor's live dents, or a torn-off part's. */
export interface DentSource {
  /** The meshes that dent, by model mesh index. */
  surfaces(): readonly DentMesh[];
  /** Changes whenever a surface moves or a mesh leaves. */
  revision(): number;
  sourceRevision(source: number): number;
  /** Mesh indices no longer drawn on this model. */
  gone(): ReadonlySet<number>;
  /** The actor's scale the surfaces carry. */
  readonly scale: readonly [number, number, number];
  readonly wear: { readonly depth: number; readonly color: readonly [number, number, number]; readonly roughness: number; readonly materials: readonly string[] } | null;
}

interface OwnedMesh {
  readonly mesh: Mesh;
  readonly source: number;
  readonly surface: DentMesh["surface"];
  readonly original: BufferGeometry;
  readonly originalMaterial: Material | Material[];
  readonly geometry: BufferGeometry;
  readonly restLocal: Float32Array;
  readonly out: DentMeshData;
  readonly meshToRoot: Matrix4;
  revision: number;
}

export interface DentedModel {
  /** Rewrites the meshes whose surface moved and hides the ones that left; cheap when nothing changed. */
  update(): void;
  /** False: in every pass but nothing drawn (pipelines kept warm); true (the start): drawn. */
  show(drawn: boolean): void;
  /** Gives the shared geometry and materials back. */
  dispose(): void;
}

function plainFloats(geometry: BufferGeometry, name: "position" | "normal"): Float32Array {
  const attribute = geometry.getAttribute(name);
  const values = new Float32Array(attribute.count * 3);
  for (let i = 0; i < attribute.count; i += 1) {
    values[i * 3] = attribute.getX(i);
    values[i * 3 + 1] = attribute.getY(i);
    values[i * 3 + 2] = attribute.getZ(i);
  }
  return values;
}

/** Sets `root` (a clone of the dented model) up to show the source's dents. */
export function attachDents(root: Object3D, source: DentSource, wear: DentWear): DentedModel {
  const objects = damageMeshObjects(root);
  const wanted = new Set(source.wear?.materials ?? []);
  const look = source.wear;
  const wearOf = (material: Material): Material => (look && wanted.has(material.name) ? wear.worn(material, look) : material);
  const owned: OwnedMesh[] = [];
  for (const { source: index, surface } of source.surfaces()) {
    const mesh = objects[index];
    if (!mesh || mesh.geometry.getAttribute("position").count !== surface.vertexCount) continue;
    const original = mesh.geometry;
    const geometry = original.clone();
    // `clone()` shares userData with the source: never mark the shared model.
    geometry.userData = { ...original.userData };
    const restLocal = plainFloats(original, "position");
    if (!original.getAttribute("normal")) geometry.computeVertexNormals();
    const normals = plainFloats(geometry, "normal");
    const positions = new BufferAttribute(restLocal.slice(), 3);
    const normalAttribute = new BufferAttribute(normals, 3);
    geometry.setAttribute("position", positions);
    geometry.setAttribute("normal", normalAttribute);
    let wearAttribute: BufferAttribute | null = null;
    if (look) {
      wearAttribute = new BufferAttribute(new Float32Array(surface.vertexCount), 1);
      geometry.setAttribute(DENT_WEAR_ATTRIBUTE, wearAttribute);
    }
    const originalMaterial = mesh.material;
    mesh.geometry = geometry;
    mesh.material = Array.isArray(originalMaterial) ? originalMaterial.map(wearOf) : wearOf(originalMaterial);
    owned.push({
      mesh, source: index, surface, original, originalMaterial, geometry, restLocal,
      out: { positions: positions.array as Float32Array, normals: normalAttribute.array as Float32Array, wear: (wearAttribute?.array as Float32Array | undefined) ?? null },
      meshToRoot: meshToRootMatrix(mesh, root),
      revision: 0,
    });
  }
  const hidden = new Set<Mesh>();
  /** Each mesh's culling, while `show(false)` turns it off (out of view it would compile when first seen). */
  const culling = new Map<Mesh, boolean>();
  let shown = true;
  let seen = -1;

  const show = (drawn: boolean): void => {
    if (drawn === shown) return;
    shown = drawn;
    for (const mesh of objects) {
      if (!drawn) culling.set(mesh, mesh.frustumCulled);
      mesh.count = drawn ? 1 : 0;
      mesh.frustumCulled = drawn ? culling.get(mesh) ?? true : false;
    }
    if (drawn) culling.clear();
  };

  return {
    update(): void {
      const revision = source.revision();
      if (revision === seen) return;
      seen = revision;
      for (const item of owned) {
        const current = source.sourceRevision(item.source);
        if (current === item.revision) continue;
        item.revision = current;
        dentMeshData(item.surface, item.restLocal, { meshToRoot: item.meshToRoot.elements, scale: source.scale }, look ? look.depth : null, item.out);
        for (const name of ["position", "normal", DENT_WEAR_ATTRIBUTE]) {
          const attribute = item.geometry.getAttribute(name) as BufferAttribute | undefined;
          if (attribute) attribute.needsUpdate = true;
        }
        item.geometry.computeBoundingBox();
        item.geometry.computeBoundingSphere();
      }
      for (const index of source.gone()) {
        const mesh = objects[index];
        if (mesh && !hidden.has(mesh)) {
          hidden.add(mesh);
          mesh.visible = false;
        }
      }
    },
    show,
    dispose(): void {
      for (const item of owned) {
        item.mesh.geometry = item.original;
        item.mesh.material = item.originalMaterial;
        item.geometry.dispose();
      }
      show(true);
      for (const mesh of hidden) mesh.visible = true;
      owned.length = 0;
      hidden.clear();
    },
  };
}

/** An actor's live dents as a source. */
export function dentSourceOf(view: DamageDentView): DentSource {
  return {
    surfaces: () => view.target.meshes(),
    revision: () => view.target.revision,
    sourceRevision: (source) => view.target.sourceRevision(source),
    gone: () => view.target.gone,
    scale: [view.scale[0], view.scale[1], view.scale[2]],
    wear: view.wear,
  };
}
