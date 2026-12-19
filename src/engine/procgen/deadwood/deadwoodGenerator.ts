// Procedural deadwood generator (vegetation plan PG6, §4, §6.5, §7.2):
// produces stumps, fallen logs, and broken branches from branching skeleton
// curves, with closed sawn or splintered end caps, root buttress lobes,
// broken branch stubs, bark UVs, heartwood cap UVs, LODs, and convex hull
// colliders. Optionally derives proportions and bark traits from a linked
// `forge.treeRecipe`.

import { convexHullCollider, type ConvexCollider } from "../convexCollider.ts";
import { MeshBuilder, meshBounds, type ProcMesh } from "../mesh.ts";
import { createStream } from "../random.ts";
import { meshStats, type MeshStats } from "../stats.ts";
import { normalizeCrownParams } from "../tree/crown/crownParams.ts";
import { addScaled, arcLengths, createStemSampler, perpendicular, type TreeStem } from "../tree/stems.ts";
import { cross, dot, unit, type Vec3 } from "../vector.ts";

export type DeadwoodKind = "stump" | "log" | "branch";
export type DeadwoodCutStyle = "sawn" | "broken";

import { generatedOutputId } from "../recipeOutput.ts";

/** A blank heartwood slot and an explicit reference to its generated material resolve identically. */
export function defaultDeadwoodHeartwoodMaterial(recipeId: string, heartwood: unknown) {
  const id = generatedOutputId(recipeId, "deadwood/heartwoodMaterial");
  if (heartwood != null && heartwood !== id) return null;
  return {
    schema: "forge.material/1",
    id,
    baseColor: "#ffffff",
    baseColorTexture: generatedOutputId(recipeId, "deadwood/heartwoodBaseColor"),
    normalTexture: generatedOutputId(recipeId, "deadwood/heartwoodNormal"),
    ormTexture: generatedOutputId(recipeId, "deadwood/heartwoodOrm"),
    roughness: 1,
    flipY: false,
  };
}

export interface DeadwoodLodParams {
  radialSegments: number;
  ringsPerMeter: number;
}

export interface DeadwoodParams {
  seed: number;
  kind: DeadwoodKind;
  length: number;
  radius: number;
  taper: number;
  flare: number;
  bend: number;
  branches: number;
  cutStyle: DeadwoodCutStyle;
  embedDepth: number;
  linkedScale: number;
  lods: DeadwoodLodParams[];
}

export interface DeadwoodMesh extends ProcMesh {
  uvs: Float32Array;
}

export interface DeadwoodLodMesh {
  bark: DeadwoodMesh;
  heartwood: DeadwoodMesh | null;
}

export type DeadwoodResult =
  | {
      ok: true;
      lods: DeadwoodLodMesh[];
      collider: ConvexCollider | null;
      stats: { bark: MeshStats; heartwood: MeshStats | null; triangles: number }[];
      bounds: { min: Vec3; max: Vec3 };
      contacts: number[];
    }
  | { ok: false; report: { code: "budget" | "collider-failed"; message: string } };

const TAU = Math.PI * 2;
export const DEADWOOD_TRIANGLE_CAPS = [3000, 600, 150, 150] as const;

const DEFAULT_LODS: readonly DeadwoodLodParams[] = [
  { radialSegments: 14, ringsPerMeter: 3 },
  { radialSegments: 8, ringsPerMeter: 1.5 },
  { radialSegments: 5, ringsPerMeter: 0.8 },
];

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const finite = (value: unknown, fallback: number, min: number, max: number): number =>
  typeof value === "number" && Number.isFinite(value) ? clamp(value, min, max) : fallback;

export function normalizeDeadwoodParams(
  input: Readonly<Record<string, unknown>> = {},
  linkedTree?: Readonly<Record<string, unknown>> | null,
): DeadwoodParams {
  const kind: DeadwoodKind = input.kind === "log" || input.kind === "branch" ? input.kind : "stump";
  const cutStyle: DeadwoodCutStyle = input.cutStyle === "sawn" ? "sawn" : "broken";
  const linkedScale = finite(input.linkedScale, 1, 0.2, 2);
  const rawLods = Array.isArray(input.lods) ? input.lods.filter(isRecord).slice(0, 4) : [];
  const lods = (rawLods.length > 0 ? rawLods : DEFAULT_LODS).map((lod, index): DeadwoodLodParams => {
    const fallback = DEFAULT_LODS[Math.min(index, DEFAULT_LODS.length - 1)]!;
    return {
      radialSegments: Math.floor(finite(lod.radialSegments, fallback.radialSegments, 3, 28)),
      ringsPerMeter: finite(lod.ringsPerMeter, fallback.ringsPerMeter, 0.2, 16),
    };
  });

  let radius = finite(input.radius, kind === "branch" ? 0.055 : 0.28, 0.01, 3);
  let flare = finite(input.flare, kind === "branch" ? 0.1 : 0.65, 0, 2);
  let taper = finite(input.taper, kind === "stump" ? 0.28 : kind === "log" ? 0.22 : 0.68, 0, 0.95);
  const defaultLength = kind === "stump" ? 1.05 : kind === "log" ? 4.8 : 1.75;
  let length = finite(input.length, defaultLength, 0.2, 30);

  if (linkedTree) {
    const crown = normalizeCrownParams(linkedTree);
    if (kind === "stump") {
      radius = clamp(crown.trunkRadius * linkedScale, 0.02, 3);
      flare = crown.flare;
      taper = clamp(0.2 + crown.taper * 0.8, 0.05, 0.85);
    } else if (kind === "log") {
      radius = clamp(crown.trunkRadius * 0.88 * linkedScale, 0.02, 3);
      flare = crown.flare * 0.55;
      taper = clamp(0.18 + crown.taper * 0.6, 0.05, 0.8);
      if (input.length === undefined) length = clamp(crown.height * 0.42 * linkedScale, 1.5, 16);
    } else {
      radius = clamp(crown.trunkRadius * 0.22 * linkedScale, 0.018, 0.12);
      flare = 0.08;
      taper = 0.68;
      if (input.length === undefined) length = clamp(crown.height * 0.15 * linkedScale, 0.6, 4);
    }
  }

  return {
    seed: Math.trunc(finite(input.seed, 1, -2147483648, 4294967295)) >>> 0,
    kind,
    length,
    radius,
    taper,
    flare,
    bend: finite(input.bend, kind === "stump" ? 0.12 : kind === "log" ? 0.22 : 0.45, 0, 1),
    branches: Math.floor(finite(input.branches, kind === "stump" ? 0 : kind === "log" ? 2 : 2, 0, 8)),
    cutStyle,
    embedDepth: finite(input.embedDepth, kind === "branch" ? 0.02 : 0.06, 0, 1),
    linkedScale,
    lods,
  };
}

class DeadwoodMeshBuilder {
  readonly geometry = new MeshBuilder();
  readonly uvs: number[] = [];

  addVertex(position: Vec3, normal: Vec3, u: number, v: number): number {
    this.uvs.push(u, v);
    return this.geometry.addVertex(position, normal);
  }

  build(): DeadwoodMesh {
    const base = this.geometry.build();
    return { ...base, uvs: new Float32Array(this.uvs) };
  }
}

function transport(normal: Vec3, from: Vec3, to: Vec3): Vec3 {
  const cosine = dot(from, to);
  const axis = cross(from, to);
  if (cosine > -0.999999) {
    const first = cross(axis, normal);
    normal = addScaled(addScaled(normal, first, 1), cross(axis, first), 1 / (1 + cosine));
  }
  return unit(addScaled(normal, to, -dot(normal, to)));
}

interface DeadwoodPiece {
  readonly stem: TreeStem;
  readonly main: boolean;
  readonly capStart: "ground" | "sawn" | "broken";
  readonly capEnd: "sawn" | "broken";
  readonly buttress: number;
  readonly lobeCount: number;
  readonly lobePhase: number;
  readonly splinterScale: number;
}

function buildSkeleton(params: DeadwoodParams): DeadwoodPiece[] {
  const rng = createStream(params.seed, `deadwood/${params.kind}`);
  const pieces: DeadwoodPiece[] = [];
  const mainSteps = Math.max(4, Math.round(params.length * 4));
  const points: Vec3[] = [];
  const radii: number[] = [];

  if (params.kind === "stump") {
    const leanAngle = rng.range(0, TAU);
    const leanAmount = params.bend * params.length * 0.16;
    const height = params.length + params.embedDepth;
    for (let i = 0; i <= mainSteps; i++) {
      const t = i / mainSteps;
      const y = -params.embedDepth + height * t;
      const sway = leanAmount * t * t;
      points.push([Math.cos(leanAngle) * sway, y, Math.sin(leanAngle) * sway]);
      const flareFactor = 1 + params.flare * Math.max(0, 1 - t / 0.48) ** 2;
      radii.push(Math.max(0.008, params.radius * (1 - params.taper * t) * flareFactor));
    }
    pieces.push({
      stem: { id: "main", level: 0, parent: -1, attach: 0, points, radii, length: height },
      main: true,
      capStart: "ground",
      capEnd: params.cutStyle,
      buttress: params.flare > 0.05 ? clamp(params.flare * 0.28, 0, 0.4) : 0,
      lobeCount: rng.int(4, 6),
      lobePhase: rng.range(0, TAU),
      splinterScale: rng.range(0.18, 0.38),
    });
  } else {
    // Fallen log or broken branch lying horizontally along +X, curved gently.
    const curveZ = params.bend * params.length * rng.range(0.06, 0.16) * (rng.next() < 0.5 ? -1 : 1);
    const archY = params.bend * params.length * rng.range(0.02, 0.08);
    const yaw = rng.range(-0.25, 0.25);
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    for (let i = 0; i <= mainSteps; i++) {
      const t = i / mainSteps;
      const lx = (t - 0.5) * params.length;
      const lz = Math.sin(t * Math.PI) * curveZ;
      const ly = Math.sin(t * Math.PI) * archY;
      points.push([lx * cosY - lz * sinY, ly, lx * sinY + lz * cosY]);
      const flareFactor = 1 + params.flare * Math.max(0, 1 - t / 0.25) ** 2;
      radii.push(Math.max(0.008, params.radius * (1 - params.taper * t) * flareFactor));
    }
    const mainLength = points.reduce((sum, p, i) => (i === 0 ? 0 : sum + Math.hypot(p[0] - points[i - 1]![0], p[1] - points[i - 1]![1], p[2] - points[i - 1]![2])), 0);
    const mainStem: TreeStem = { id: "main", level: 0, parent: -1, attach: 0, points, radii, length: mainLength };
    pieces.push({
      stem: mainStem,
      main: true,
      capStart: params.cutStyle,
      capEnd: params.cutStyle,
      buttress: params.kind === "log" && params.flare > 0.05 ? clamp(params.flare * 0.2, 0, 0.28) : 0,
      lobeCount: rng.int(4, 6),
      lobePhase: rng.range(0, TAU),
      splinterScale: params.kind === "branch" ? 0.35 : 0.24,
    });

    // Optional broken stubs / forked side twigs angled sideways and slightly upward.
    const sampler = createStemSampler(mainStem);
    for (let b = 0; b < params.branches; b++) {
      const branchRng = rng.fork(`stub/${b}`);
      const at = clamp(0.24 + (b + branchRng.range(0.15, 0.85)) / Math.max(1, params.branches) * 0.62, 0.18, 0.88);
      const { point, tangent, radius } = sampler(at);
      const side = b % 2 === 0 ? 1 : -1;
      const horizontal = unit(cross([0, 1, 0], tangent));
      const upWeight = branchRng.range(0.32, 0.82);
      const sideWeight = side * branchRng.range(0.45, 0.9);
      const forwardWeight = branchRng.range(0.35, 0.8);
      const dir = unit(addScaled(addScaled(addScaled([0, 0, 0], tangent, forwardWeight), horizontal, sideWeight), [0, 1, 0], upWeight));
      const stubLength = params.kind === "log"
        ? clamp(params.radius * branchRng.range(1.2, 2.8), 0.18, params.length * 0.32)
        : clamp(params.length * branchRng.range(0.25, 0.48), 0.14, 0.9);
      const stubR0 = clamp(radius * branchRng.range(0.42, 0.65), 0.008, radius * 0.85);
      const stubSteps = 4;
      const stubPoints: Vec3[] = [];
      const stubRadii: number[] = [];
      for (let s = 0; s <= stubSteps; s++) {
        const u = s / stubSteps;
        const p = addScaled(point, dir, stubLength * u);
        // Curve slightly outward/upward so stubs don't poke below the main trunk.
        stubPoints.push([p[0], p[1] + 0.04 * stubLength * u * u, p[2]]);
        stubRadii.push(Math.max(0.006, stubR0 * (1 - 0.52 * u)));
      }
      pieces.push({
        stem: { id: `stub_${b}`, level: 1, parent: 0, attach: at, points: stubPoints, radii: stubRadii, length: stubLength },
        main: false,
        capStart: "ground",
        capEnd: "broken",
        buttress: 0,
        lobeCount: 0,
        lobePhase: 0,
        splinterScale: 0.42,
      });
    }
  }

  return pieces;
}

function buildLod(params: DeadwoodParams, pieces: readonly DeadwoodPiece[], lod: DeadwoodLodParams): DeadwoodLodMesh {
  const bark = new DeadwoodMeshBuilder();
  const heartwood = new DeadwoodMeshBuilder();
  const rng = createStream(params.seed, "deadwood/mesh");

  for (const piece of pieces) {
    const { stem } = piece;
    const segments = piece.main ? lod.radialSegments : Math.max(3, Math.round(lod.radialSegments * 0.65));
    const spans = Math.max(2, Math.min(24, Math.ceil(stem.length * lod.ringsPerMeter)));
    const sampler = createStemSampler(stem);
    const circumference = TAU * stem.radii[0]!;
    let { point, tangent, radius } = sampler(0);
    let normal = perpendicular(tangent);
    const rings: { positions: Vec3[]; ringIndices: number[] }[] = [];

    const splinterOffsets = (seedTag: string): number[] => {
      const sRng = rng.fork(seedTag);
      return Array.from({ length: segments }, () => sRng.range(0, 1));
    };
    const startSplinters = piece.capStart === "broken" ? splinterOffsets(`${stem.id}/start`) : null;
    const endSplinters = piece.capEnd === "broken" ? splinterOffsets(`${stem.id}/end`) : null;

    for (let i = 0; i <= spans; i++) {
      const t = i / spans;
      if (i > 0) {
        const next = sampler(t);
        normal = transport(normal, tangent, next.tangent);
        ({ point, tangent, radius } = next);
      }
      const binormal = cross(tangent, normal);
      const lobeDecay = t < 0.45 ? (1 - t / 0.45) ** 2 : 0;
      const ringIndices: number[] = [];
      const ringPositions: Vec3[] = [];
      for (let j = 0; j <= segments; j++) {
        const sector = j % segments;
        const angle = (TAU * sector) / segments;
        const radial = unit(addScaled(addScaled([0, 0, 0], normal, Math.cos(angle)), binormal, Math.sin(angle)));
        const lobe = piece.buttress > 0 ? 1 + piece.buttress * Math.sin(piece.lobeCount * angle + piece.lobePhase) * lobeDecay : 1;
        let r = Math.max(0.004, radius * lobe);
        let p = addScaled(point, radial, r);
        if (i === 0 && startSplinters) {
          p = addScaled(p, tangent, -r * piece.splinterScale * (0.3 + 0.9 * startSplinters[sector]!));
        } else if (i === spans && endSplinters) {
          p = addScaled(p, tangent, r * piece.splinterScale * (0.3 + 0.9 * endSplinters[sector]!));
        } else if (i === spans && piece.capEnd === "sawn") {
          // Slight bevel/saw-slope on cut top.
          p = addScaled(p, tangent, r * 0.06 * Math.cos(angle + piece.lobePhase));
        }
        ringPositions.push(p);
        ringIndices.push(bark.addVertex(p, radial, j / segments, (t * stem.length) / Math.max(0.05, circumference)));
      }
      if (i > 0) {
        const prev = rings[i - 1]!.ringIndices;
        for (let j = 0; j < segments; j++) {
          bark.geometry.addTriangle(prev[j]!, prev[j + 1]!, ringIndices[j]!);
          bark.geometry.addTriangle(prev[j + 1]!, ringIndices[j + 1]!, ringIndices[j]!);
        }
      }
      rings.push({ positions: ringPositions, ringIndices });
    }

    const addEndCap = (
      ringPositions: readonly Vec3[],
      outwardTangent: Vec3,
      capKind: "ground" | "sawn" | "broken",
      flipWinding: boolean,
    ): void => {
      if (capKind === "ground" && !piece.main) return;
      const target = capKind === "ground" ? bark : heartwood;
      const center: Vec3 = [0, 0, 0];
      for (let j = 0; j < segments; j++) {
        const p = ringPositions[j]!;
        center[0] += p[0] / segments;
        center[1] += p[1] / segments;
        center[2] += p[2] / segments;
      }
      const centerOffset = capKind === "broken" ? stem.radii[flipWinding ? 0 : stem.radii.length - 1]! * piece.splinterScale * 0.45 : 0;
      const capCenter = addScaled(center, outwardTangent, centerOffset);
      const centerIdx = target.addVertex(capCenter, outwardTangent, 0.5, 0.5);
      const rimIndices: number[] = [];
      for (let j = 0; j < segments; j++) {
        const angle = (TAU * j) / segments;
        const p = ringPositions[j]!;
        const n = capKind === "broken"
          ? unit(addScaled(outwardTangent, unit([p[0] - center[0], p[1] - center[1], p[2] - center[2]]), 0.35))
          : outwardTangent;
        rimIndices.push(target.addVertex(p, n, 0.5 + 0.46 * Math.cos(angle), 0.5 + 0.46 * Math.sin(angle)));
      }
      for (let j = 0; j < segments; j++) {
        const next = (j + 1) % segments;
        if (flipWinding) target.geometry.addTriangle(centerIdx, rimIndices[next]!, rimIndices[j]!);
        else target.geometry.addTriangle(centerIdx, rimIndices[j]!, rimIndices[next]!);
      }
    };

    const firstSample = sampler(0), lastSample = sampler(1);
    addEndCap(rings[0]!.positions, [-firstSample.tangent[0], -firstSample.tangent[1], -firstSample.tangent[2]], piece.capStart, true);
    addEndCap(rings.at(-1)!.positions, lastSample.tangent, piece.capEnd, false);
  }

  const barkMesh = bark.build();
  const heartMesh = heartwood.geometry.build().positions.length > 0 ? heartwood.build() : null;
  return { bark: barkMesh, heartwood: heartMesh };
}

function endContacts(piece: DeadwoodPiece, shiftY: number): number[] {
  const { stem, buttress } = piece;
  const sampler = createStemSampler(stem);
  const a = sampler(0.06), b = sampler(0.94);
  const dx = b.point[0] - a.point[0], dz = b.point[2] - a.point[2];
  const length = Math.hypot(dx, dz);
  const distances = arcLengths(stem.points);
  let halfWidth = 0;
  for (let i = 0; i < stem.points.length; i++) {
    const [x, , z] = stem.points[i]!;
    // Across the line only: the tips past the contacts are length, not width.
    const distance = Math.abs((z - a.point[2]) * dx - (x - a.point[0]) * dz) / length;
    const lobeDecay = Math.max(0, 1 - distances[i]! / stem.length / 0.45) ** 2;
    halfWidth = Math.max(halfWidth, distance + stem.radii[i]! * (1 + buttress * lobeDecay));
  }
  return [
    a.point[0], a.point[1] - a.radius + shiftY, a.point[2],
    b.point[0], b.point[1] - b.radius + shiftY, b.point[2],
    halfWidth,
  ];
}

function groundAndMeasure(lods: DeadwoodLodMesh[], embedDepth: number, kind: DeadwoodKind): { bounds: MeshBounds; shiftY: number } {
  const combined = (lod: DeadwoodLodMesh): MeshBounds => {
    const b0 = meshBounds(lod.bark);
    if (!lod.heartwood) return b0;
    const b1 = meshBounds(lod.heartwood);
    return {
      min: [Math.min(b0.min[0], b1.min[0]), Math.min(b0.min[1], b1.min[1]), Math.min(b0.min[2], b1.min[2])],
      max: [Math.max(b0.max[0], b1.max[0]), Math.max(b0.max[1], b1.max[1]), Math.max(b0.max[2], b1.max[2])],
    };
  };
  let shiftY = 0;
  if (kind !== "stump") {
    const minY = combined(lods[0]!).min[1];
    shiftY = -embedDepth - minY;
    for (const lod of lods) {
      for (const mesh of [lod.bark, lod.heartwood]) {
        if (!mesh) continue;
        for (let i = 1; i < mesh.positions.length; i += 3) mesh.positions[i] = mesh.positions[i]! + shiftY;
      }
    }
  }
  return { bounds: combined(lods[0]!), shiftY };
}

type MeshBounds = ReturnType<typeof meshBounds>;

/**
 * Generates deterministic deadwood LOD meshes and optional convex hull collider.
 */
export function generateDeadwood(
  input: Readonly<Record<string, unknown>> = {},
  options: { readonly linkedTree?: Readonly<Record<string, unknown>> | null; readonly collision?: "none" | "hull"; readonly triangleCaps?: readonly number[] } = {},
): DeadwoodResult {
  const params = normalizeDeadwoodParams(input, options.linkedTree);
  const pieces = buildSkeleton(params);
  const lods = params.lods.map((lod) => buildLod(params, pieces, lod));
  const { bounds, shiftY } = groundAndMeasure(lods, params.embedDepth, params.kind);

  const stats = lods.map((lod, index) => {
    const bark = meshStats(lod.bark);
    const heartwood = lod.heartwood ? meshStats(lod.heartwood) : null;
    const triangles = bark.triangles + (heartwood?.triangles ?? 0);
    return { bark, heartwood, triangles, index };
  });

  for (const entry of stats) {
    const cap = options.triangleCaps?.[entry.index] ?? DEADWOOD_TRIANGLE_CAPS[Math.min(entry.index, DEADWOOD_TRIANGLE_CAPS.length - 1)]!;
    if (entry.triangles > cap) {
      return { ok: false, report: { code: "budget", message: `LOD${entry.index} requests ${entry.triangles} triangles; cap is ${cap}` } };
    }
  }

  let collider: ConvexCollider | null = null;
  if ((options.collision ?? input.collision) !== "none") {
    const lod0 = lods[0]!;
    const merged = lod0.heartwood
      ? new Float32Array([...lod0.bark.positions, ...lod0.heartwood.positions])
      : lod0.bark.positions;
    collider = convexHullCollider(merged, 32);
    if (!collider) {
      return { ok: false, report: { code: "collider-failed", message: "Could not construct deadwood convex collider" } };
    }
  }

  return {
    ok: true,
    lods,
    collider,
    stats: stats.map(({ bark, heartwood, triangles }) => ({ bark, heartwood, triangles })),
    bounds,
    contacts: params.kind === "stump" ? [] : endContacts(pieces[0]!, shiftY),
  };
}
