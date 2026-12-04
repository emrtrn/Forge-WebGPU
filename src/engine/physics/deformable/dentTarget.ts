import { cross, invertQuat, normalize, rotate, sub } from "../../math/affine.ts";
import type { DamageMeshSource } from "../damageGeometry.ts";
import {
  applyDent, createDentSurface, locateDent, planDent, resolveDentPart,
  type Dent, type DentParams, type DentPart, type DentSurface, type DentVec3,
} from "./impactDeform.ts";

export type DentOutcome = "dented" | "skipped" | "missed";

export interface DentTargetOptions {
  /** The actor's scale; dent space = model-root space × scale. Default [1, 1, 1]. */
  readonly scale?: DentVec3;
  /** Meshes left rigid, such as wheels, selected by their node path. */
  readonly exclude?: (nodes: readonly string[]) => boolean;
  readonly parts?: readonly DentPart[] | undefined;
}

export interface DentMesh {
  /** Index in the sources given to the constructor. */
  readonly source: number;
  /** Its part; null = the body. */
  readonly part: string | null;
  /** Dent-space surface with live positions and normals. */
  readonly surface: DentSurface;
}

export interface DetachedPart {
  readonly part: string;
  /** This part and its riders, in sidecar order. */
  readonly parts: readonly string[];
  /** Source indices of the leaving meshes, in source order. */
  readonly meshes: readonly number[];
  /** Centre of the leaving meshes' live box, in dent space. */
  readonly centre: DentVec3;
  /** Corners relative to centre, ordered by x, then y, then z. */
  readonly hull: readonly DentVec3[];
  /** Unit direction towards centre in the XZ plane, or zero at the origin. */
  readonly outward: DentVec3;
  /** Dents carried away by the leaving parts. */
  readonly dents: readonly Dent[];
  /** The leaving meshes' live surfaces, dents and all (the renderer draws the piece with them). */
  readonly surfaces: readonly DentMesh[];
}

type Point = [number, number, number];
type Bounds = { min: DentVec3; max: DentVec3 };
const UNIT_SCALE: DentVec3 = [1, 1, 1];
const AXES = [0, 1, 2] as const;

/** Inverse actor pose in metres, with scale left in the result. */
export function worldToDent(
  position: DentVec3,
  rotation: readonly [number, number, number, number],
  point: DentVec3,
  direction: DentVec3,
): { point: DentVec3; direction: DentVec3 } {
  const inverse = invertQuat(rotation);
  return { point: rotate(inverse, sub(point, position)), direction: rotate(inverse, direction) };
}

/** Model-root bounds of the meshes at or below any of the named nodes. */
export function nodeBounds(sources: readonly DamageMeshSource[], names: readonly string[]): Bounds | null {
  return boundsOf(sources.filter(({ nodes }) => nodes.some((node) => names.includes(node))).map(({ positions }) => positions));
}

function boundsOf(buffers: readonly Float32Array[]): Bounds | null {
  const min: Point = [Infinity, Infinity, Infinity];
  const max: Point = [-Infinity, -Infinity, -Infinity];
  for (const positions of buffers) {
    for (let offset = 0; offset + 2 < positions.length; offset += 3) {
      for (const axis of AXES) {
        const value = positions[offset + axis]!;
        min[axis] = Math.min(min[axis], value);
        max[axis] = Math.max(max[axis], value);
      }
    }
  }
  return min[0] <= max[0] ? { min, max } : null;
}

function faceAveragedNormals({ positions, indices }: DamageMeshSource): Float32Array {
  const normals = new Float32Array(positions.length);
  const corners = indices?.length ?? Math.floor(positions.length / 3);
  for (let corner = 0; corner + 2 < corners; corner += 3) {
    const a = (indices ? indices[corner]! : corner) * 3;
    const b = (indices ? indices[corner + 1]! : corner + 1) * 3;
    const c = (indices ? indices[corner + 2]! : corner + 2) * 3;
    const ab: DentVec3 = [positions[b]! - positions[a]!, positions[b + 1]! - positions[a + 1]!, positions[b + 2]! - positions[a + 2]!];
    const ac: DentVec3 = [positions[c]! - positions[a]!, positions[c + 1]! - positions[a + 1]!, positions[c + 2]! - positions[a + 2]!];
    // The unnormalised cross product weights each face by its area.
    const [x, y, z] = cross(ab, ac);
    for (const offset of [a, b, c]) {
      normals[offset]! += x;
      normals[offset + 1]! += y;
      normals[offset + 2]! += z;
    }
  }
  return normals;
}

function readSurface(source: DamageMeshSource, [sx, sy, sz]: DentVec3): DentSurface {
  const positions = source.positions.slice();
  const normals = source.normals?.slice() ?? faceAveragedNormals(source);
  const nx = sx === 0 ? 0 : 1 / sx;
  const ny = sy === 0 ? 0 : 1 / sy;
  const nz = sz === 0 ? 0 : 1 / sz;
  for (let offset = 0; offset < positions.length; offset += 3) {
    positions[offset]! *= sx;
    positions[offset + 1]! *= sy;
    positions[offset + 2]! *= sz;
    const normal = normalize([normals[offset]! * nx, normals[offset + 1]! * ny, normals[offset + 2]! * nz]);
    normals.set(normal, offset);
  }
  return createDentSurface({ positions, normals, indices: source.indices });
}

/** The dent state and live surfaces of one actor. */
export class DentTarget {
  private readonly sources: readonly DamageMeshSource[];
  private readonly options: DentTargetOptions;
  private liveMeshes: DentMesh[] | undefined;
  private matchedNodes = new Map<string, Set<string>>();
  private readonly dents: Dent[] = [];
  private readonly detachedParts = new Set<string>();
  private readonly changed = new Map<number, Set<number>>();
  /** Source → times its surface moved; the renderer rewrites a mesh whose count changed. */
  private readonly revisions = new Map<number, number>();
  /** Sources that left with a part. */
  private readonly goneSources = new Set<number>();
  private totalRevision = 0;
  private moved = 0;
  private landedOn: string | null = null;

  constructor(sources: readonly DamageMeshSource[], options: DentTargetOptions = {}) {
    this.sources = sources;
    this.options = options;
  }

  get dentList(): readonly Dent[] {
    return this.dents;
  }

  get lastMoved(): number {
    return this.moved;
  }

  get lastPart(): string | null {
    return this.landedOn;
  }

  get detached(): ReadonlySet<string> {
    return this.detachedParts;
  }

  /** Changes whenever a surface moves or a part leaves. */
  get revision(): number {
    return this.totalRevision;
  }

  /** Times a source's surface moved (0: as the model has it). */
  sourceRevision(source: number): number {
    return this.revisions.get(source) ?? 0;
  }

  /** Sources that left with a part: the renderer stops drawing them on the actor. */
  get gone(): ReadonlySet<number> {
    return this.goneSources;
  }

  meshes(): readonly DentMesh[] {
    if (this.liveMeshes) return this.liveMeshes;
    const partsByNode = new Map<string, string>();
    for (const part of this.options.parts ?? []) {
      for (const node of part.nodes) {
        if (!partsByNode.has(node)) partsByNode.set(node, part.id);
      }
    }
    const meshes: DentMesh[] = [];
    const matchedNodes = new Map<string, Set<string>>();
    this.sources.forEach((input, source) => {
      if (this.options.exclude?.(input.nodes) || input.positions.length === 0) return;
      const node = input.nodes.find((name) => partsByNode.has(name));
      const part = node === undefined ? null : partsByNode.get(node) ?? null;
      if (node !== undefined && part !== null) {
        const matched = matchedNodes.get(part) ?? new Set<string>();
        matched.add(node);
        matchedNodes.set(part, matched);
      }
      meshes.push({ source, part, surface: readSurface(input, this.options.scale ?? UNIT_SCALE) });
    });
    this.matchedNodes = matchedNodes;
    this.liveMeshes = meshes;
    return meshes;
  }

  partAt(point: DentVec3, direction: DentVec3, radius: number): string | null {
    if (!this.options.parts?.length) return null;
    const surfacePoint = locateDent(this.meshes().map(({ surface }) => surface), point, direction, radius);
    return surfacePoint ? resolveDentPart(this.options.parts, surfacePoint) : null;
  }

  unmatchedParts(): string[] {
    this.meshes();
    return (this.options.parts ?? []).map(({ id }) => id)
      .filter((id) => !this.detachedParts.has(id) && !this.matchedNodes.has(id));
  }

  hit(point: DentVec3, direction: DentVec3, depth: number, params: DentParams): DentOutcome {
    this.moved = 0;
    this.landedOn = null;
    if (!(depth > 0)) return "skipped";

    const meshes = this.meshes();
    const locate = (part: string | null): DentVec3 | null => locateDent(
      meshes.filter((mesh) => mesh.part === part).map(({ surface }) => surface),
      point, direction, params.radius,
    );
    let part = this.partAt(point, direction, params.radius);
    let centre = locate(part);
    if (!centre && part !== null) {
      part = null;
      centre = locate(part);
    }
    if (!centre) return "missed";

    this.landedOn = part;
    const moved = this.place(part, centre, direction, depth, params);
    if (moved === null) return "skipped";
    this.moved = moved;
    const linked = this.options.parts?.find(({ id }) => id === part)?.alsoDents;
    for (const other of new Set(linked)) {
      if (other !== part && this.matchedNodes.has(other)) {
        this.moved += this.place(other, centre, direction, depth, params) ?? 0;
      }
    }
    return "dented";
  }

  private place(part: string | null, centre: DentVec3, direction: DentVec3, depth: number, params: DentParams): number | null {
    const plan = planDent(this.dents, centre, direction, depth, params, part);
    if (plan.kind === "skip") return null;
    if (plan.kind === "add") {
      this.dents.push(plan.dent);
      return this.push(plan.dent, params);
    }
    const existing = this.dents[plan.index]!;
    this.dents[plan.index] = { ...existing, depth: existing.depth + plan.extra };
    return this.push({ ...existing, depth: plan.extra }, params);
  }

  private push(dent: Dent, params: DentParams): number {
    const meshes = this.meshes();
    const part = dent.part !== undefined && this.matchedNodes.has(dent.part) ? dent.part : null;
    let moved = 0;
    for (const mesh of meshes) {
      if (mesh.part !== part) continue;
      const change = applyDent(mesh.surface, dent, params);
      moved += change.moved;
      if (change.changed.length === 0) continue;
      const vertices = this.changed.get(mesh.source) ?? new Set<number>();
      for (const vertex of change.changed) vertices.add(vertex);
      this.changed.set(mesh.source, vertices);
      this.revisions.set(mesh.source, this.sourceRevision(mesh.source) + 1);
      this.totalRevision += 1;
    }
    return moved;
  }

  restore(dents: readonly Dent[], params: DentParams): void {
    const present = dents.filter(({ part }) => part === undefined || !this.detachedParts.has(part));
    for (const dent of present.slice(0, Math.max(0, params.maxDents - this.dents.length))) {
      this.dents.push(dent);
      this.push(dent, params);
    }
  }

  detachPart(id: string): DetachedPart | null {
    const meshes = this.meshes();
    if (!this.matchedNodes.has(id)) return null;
    const parts = this.leavingParts(id, meshes);
    const leaving = meshes.filter(({ part }) => part !== null && parts.has(part));
    const { min, max } = boundsOf(leaving.map(({ surface }) => surface.positions))!;
    const centre: DentVec3 = [(min[0] + max[0]) * 0.5, (min[1] + max[1]) * 0.5, (min[2] + max[2]) * 0.5];
    const [hx, hy, hz] = sub(max, centre);
    const hull: DentVec3[] = [];
    for (const x of [-hx, hx]) {
      for (const y of [-hy, hy]) {
        for (const z of [-hz, hz]) hull.push([x, y, z]);
      }
    }
    const dents = this.dents.filter(({ part }) => part !== undefined && parts.has(part));
    this.forgetParts(parts, meshes);
    return {
      part: id,
      parts: (this.options.parts ?? []).map(({ id }) => id).filter((part) => parts.has(part)),
      meshes: leaving.map(({ source }) => source),
      centre, hull,
      outward: normalize([centre[0], 0, centre[2]]),
      dents,
      surfaces: leaving,
    };
  }

  removePart(id: string): void {
    const meshes = this.meshes();
    this.forgetParts(this.leavingParts(id, meshes), meshes);
  }

  private leavingParts(id: string, meshes: readonly DentMesh[]): Set<string> {
    const parts = new Set([id]);
    const nodes = this.matchedNodes.get(id);
    if (nodes) {
      for (const { source, part } of meshes) {
        if (part !== null && this.sources[source]!.nodes.some((name) => nodes.has(name))) parts.add(part);
      }
    }
    return parts;
  }

  private forgetParts(parts: ReadonlySet<string>, meshes: readonly DentMesh[]): void {
    this.liveMeshes = meshes.filter(({ source, part }) => {
      if (part === null || !parts.has(part)) return true;
      this.changed.delete(source);
      this.goneSources.add(source);
      this.totalRevision += 1;
      return false;
    });
    for (const part of parts) {
      this.detachedParts.add(part);
      this.matchedNodes.delete(part);
    }
    for (let index = this.dents.length - 1; index >= 0; index -= 1) {
      const { part } = this.dents[index]!;
      if (part !== undefined && parts.has(part)) this.dents.splice(index, 1);
    }
  }

  takeChanged(): Map<number, Uint32Array> {
    const changed = new Map<number, Uint32Array>();
    for (const [source, vertices] of this.changed) changed.set(source, Uint32Array.from(vertices).sort());
    this.changed.clear();
    return changed;
  }
}
