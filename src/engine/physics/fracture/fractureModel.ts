import type { DamageMeshSource } from "../damageGeometry.ts";
import { bakeFracture, type FractureBakeResult } from "./fractureBake.ts";
import { fractureGrain, fractureSourceHash, type AssetFractureDef } from "./fractureTypes.ts";
import { checkFractureSource, meshBounds, polyhedronFromMesh, polyhedronVolume, type FractureSourceMesh } from "./voronoiFracture.ts";

/** Every mesh of the model as one triangle list in its root space (the bake's input). */
export function fractureSourceMesh(meshes: readonly DamageMeshSource[]): FractureSourceMesh {
  let vertices = 0;
  let corners = 0;
  for (const mesh of meshes) {
    vertices += mesh.positions.length / 3;
    corners += mesh.indices?.length ?? mesh.positions.length / 3;
  }
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const uvs = new Float32Array(vertices * 2);
  const indices = new Uint32Array(corners);
  let base = 0;
  let corner = 0;
  for (const mesh of meshes) {
    const count = mesh.positions.length / 3;
    positions.set(mesh.positions, base * 3);
    if (mesh.uvs) uvs.set(mesh.uvs, base * 2);
    const local = mesh.indices ?? Uint32Array.from({ length: count }, (_, index) => index);
    for (let i = 0; i < local.length; i += 1) indices[corner + i] = base + local[i]!;
    if (mesh.normals) normals.set(mesh.normals, base * 3);
    else {
      // Face-averaged, area-weighted.
      for (let i = 0; i + 2 < local.length; i += 3) {
        const [a, b, c] = [local[i]!, local[i + 1]!, local[i + 2]!].map((v) => (base + v) * 3) as [number, number, number];
        const ab = [positions[b]! - positions[a]!, positions[b + 1]! - positions[a + 1]!, positions[b + 2]! - positions[a + 2]!];
        const ac = [positions[c]! - positions[a]!, positions[c + 1]! - positions[a + 1]!, positions[c + 2]! - positions[a + 2]!];
        const n = [ab[1]! * ac[2]! - ab[2]! * ac[1]!, ab[2]! * ac[0]! - ab[0]! * ac[2]!, ab[0]! * ac[1]! - ab[1]! * ac[0]!];
        for (const o of [a, b, c]) for (let axis = 0; axis < 3; axis += 1) normals[o + axis]! += n[axis]!;
      }
      for (let v = base; v < base + count; v += 1) {
        const l = Math.hypot(normals[v * 3]!, normals[v * 3 + 1]!, normals[v * 3 + 2]!) || 1;
        for (let axis = 0; axis < 3; axis += 1) normals[v * 3 + axis]! /= l;
      }
    }
    base += count;
    corner += local.length;
  }
  return { positions, normals, uvs, indices };
}

/** Bake settings shared by runtime, the model preview and the CLI. */
export function bakeFractureModel(meshes: readonly DamageMeshSource[], def: AssetFractureDef): FractureBakeResult {
  const mesh = fractureSourceMesh(meshes);
  validateFractureSourceForBake(mesh);
  return bakeFractureSource(mesh, def);
}

export function fractureBakeKey(mesh: FractureSourceMesh, def: AssetFractureDef): string {
  return JSON.stringify([fractureSourceHash(mesh), def.seed, def.cellCount, def.density, def.interiorUvScale, fractureGrain(def)]);
}

export function validateFractureSourceForBake(mesh: FractureSourceMesh): void {
  const bounds = meshBounds(mesh);
  const epsilon = 1e-6 * Math.hypot(...bounds.max.map((value, index) => value - bounds.min[index]!));
  const { closed, convex } = checkFractureSource(mesh, epsilon);
  if (!closed || !convex) throw new Error("Fracture bake requires a closed, convex mesh.");
}

export function bakeFractureSource(mesh: FractureSourceMesh, def: AssetFractureDef): FractureBakeResult {
  const volume = polyhedronVolume(polyhedronFromMesh(mesh));
  const grain = fractureGrain(def);
  return bakeFracture(mesh, {
    seed: def.seed, cellCount: def.cellCount, totalMass: volume * def.density, interiorUvScale: def.interiorUvScale,
    ...(grain ? { grain } : {}),
  });
}
