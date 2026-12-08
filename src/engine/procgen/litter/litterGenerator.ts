// Procedural ground litter generator (vegetation plan PG6, §4, §6.5, §7.2):
// produces small ground-debris meshes (fallen leaves, pinecones, broken twigs,
// and pebble clusters) derived from a linked `forge.treeRecipe` or
// `forge.rockRecipe`, with LODs and no colliders.

import { MeshBuilder, type ProcMesh } from "../mesh.ts";
import { createStream } from "../random.ts";
import { generatePebblePatch } from "../rock/pebblePatch.ts";
import { meshStats, type MeshStats } from "../stats.ts";
import { normalizeCrownParams, type LeafShape } from "../tree/crown/crownParams.ts";
import { cross, unit, type Vec3 } from "../vector.ts";

export type LitterKind = "leaves" | "cones" | "twigs" | "pebbles";

export interface LitterParams {
  seed: number;
  kind: LitterKind;
  count: number;
  spread: number;
  scale: number;
  leafShape: LeafShape;
  leafLength: number;
  leafWidth: number;
  primaryColor: string;
  secondaryColor: string;
  pebbleSizeMin: number;
  pebbleSizeMax: number;
  pebbleFlatness: number;
  pebbleEmbed: number;
  lods: number[];
}

export type LitterResult =
  | {
      ok: true;
      lods: ProcMesh[];
      stats: MeshStats[];
    }
  | { ok: false; report: { code: "budget"; message: string } };

const TAU = Math.PI * 2;
export const LITTER_TRIANGLE_CAPS = [1200, 350, 120] as const;

const clamp = (value: number, min = 0, max = 1): number => Math.max(min, Math.min(max, value));
const finite = (value: unknown, fallback: number, min: number, max: number): number =>
  typeof value === "number" && Number.isFinite(value) ? clamp(value, min, max) : fallback;
const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parseHex = (hex: unknown, fallback: readonly [number, number, number]): [number, number, number] => {
  if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex)) return [...fallback];
  const n = Number.parseInt(hex.slice(1), 16);
  const toLinear = (b: number) => {
    const c = b / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [toLinear((n >> 16) & 255), toLinear((n >> 8) & 255), toLinear(n & 255)];
};

const toHex = (rgb: readonly [number, number, number]): string => {
  const toByte = (v: number) => {
    const c = clamp(v);
    const s = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(255 * clamp(s)).toString(16).padStart(2, "0");
  };
  return `#${toByte(rgb[0])}${toByte(rgb[1])}${toByte(rgb[2])}`;
};

const mixRgb = (a: readonly [number, number, number], b: readonly [number, number, number], t: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export function normalizeLitterParams(
  input: Readonly<Record<string, unknown>> = {},
  options: {
    readonly linkedTree?: Readonly<Record<string, unknown>> | null;
    readonly linkedRock?: Readonly<Record<string, unknown>> | null;
  } = {},
): LitterParams {
  const kind: LitterKind = input.kind === "cones" || input.kind === "twigs" || input.kind === "pebbles" ? input.kind : "leaves";
  const defaultCount = kind === "leaves" ? 18 : kind === "cones" ? 3 : kind === "twigs" ? 5 : 10;
  let leafShape: LeafShape = input.leafShape === "lobed" || input.leafShape === "palmate" || input.leafShape === "needle" ? input.leafShape : "ovate";
  let leafLength = finite(input.leafLength, 0.095, 0.015, 0.5);
  let leafWidth = finite(input.leafWidth, 0.62, 0.05, 1.4);
  let primaryColor = typeof input.primaryColor === "string" && /^#[0-9a-f]{6}$/i.test(input.primaryColor) ? input.primaryColor : "#8b5e34";
  let secondaryColor = typeof input.secondaryColor === "string" && /^#[0-9a-f]{6}$/i.test(input.secondaryColor) ? input.secondaryColor : "#63452a";

  if (options.linkedTree) {
    const crown = normalizeCrownParams(options.linkedTree);
    leafShape = crown.spray.leafShape;
    leafLength = crown.spray.leafLength;
    leafWidth = crown.spray.leafWidth;
    if (kind === "leaves") {
      const response = isRecord(options.linkedTree.response) ? options.linkedTree.response : {};
      const autumn = isRecord(response.autumn) ? response.autumn : {};
      const base = parseHex(crown.spray.leafColor, [0.16, 0.25, 0.04]);
      const tint = parseHex(autumn.tint, [0.7, 0.35, 0.06]);
      const dried: [number, number, number] = [base[0] * tint[0] * 1.15 + 0.08, base[1] * tint[1] * 0.72 + 0.04, base[2] * tint[2] * 0.45 + 0.015];
      if (input.primaryColor == null) primaryColor = toHex(mixRgb(dried, [0.24, 0.14, 0.05], 0.35));
      if (input.secondaryColor == null) secondaryColor = toHex(mixRgb(dried, [0.11, 0.07, 0.03], 0.65));
    } else if (kind === "twigs" || kind === "cones") {
      if (input.primaryColor == null) primaryColor = crown.spray.twigColor;
      if (input.secondaryColor == null) secondaryColor = kind === "cones" ? "#3b2819" : crown.spray.leafColor;
    }
  }

  const rawLods = Array.isArray(input.lods)
    ? input.lods.filter((v): v is number => typeof v === "number" && Number.isFinite(v)).map((v) => Math.floor(clamp(v, 0, 3)))
    : [];

  return {
    seed: Math.trunc(finite(input.seed, 1, -2147483648, 4294967295)) >>> 0,
    kind,
    count: Math.floor(finite(input.count, defaultCount, 1, 64)),
    spread: finite(input.spread, 0.42, 0.05, 4),
    scale: finite(input.scale, 1, 0.2, 4),
    leafShape,
    leafLength,
    leafWidth,
    primaryColor,
    secondaryColor,
    pebbleSizeMin: finite(input.pebbleSizeMin, 0.03, 0.005, 1),
    pebbleSizeMax: finite(input.pebbleSizeMax, 0.09, 0.005, 1.5),
    pebbleFlatness: finite(input.pebbleFlatness, 0.48, 0, 0.85),
    pebbleEmbed: finite(input.pebbleEmbed, 0.32, 0, 0.9),
    lods: rawLods.length > 0 ? rawLods.slice(0, 3) : kind === "pebbles" ? [1, 0] : [0, 1],
  };
}

function addLeafPiece(
  mesh: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  yaw: number,
  length: number,
  width: number,
  curl: number,
  shape: LeafShape,
  color: readonly [number, number, number],
  detailed: boolean,
): void {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const pt = (along: number, across: number, lift: number): Vec3 => [
    cx + cos * along - sin * across,
    cy + lift,
    cz + sin * along + cos * across,
  ];
  const rgba = (k: number): readonly [number, number, number, number] => [color[0] * k, color[1] * k, color[2] * k, 1];

  if (shape === "needle") {
    // Pair/triplet of slender fallen needles.
    const hw = Math.max(0.0025, length * Math.max(0.04, width) * 0.45);
    const tipLift = curl * 0.008;
    const b = mesh.addVertex(pt(0, -hw, 0.002), [0, 1, 0], rgba(0.85));
    const c = mesh.addVertex(pt(0, hw, 0.002), [0, 1, 0], rgba(0.85));
    const t = mesh.addVertex(pt(length, 0, 0.003 + tipLift), [0, 1, 0], rgba(1.1));
    mesh.addTriangle(b, t, c);
    return;
  }

  const hw = length * clamp(width, 0.25, 1.2) * 0.5;
  const segments = detailed ? (shape === "lobed" ? 3 : 2) : 1;
  const rows: number[][] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const along = (u - 0.5) * length;
    const wProfile = i === 0 || i === segments ? 0.12 : shape === "lobed" ? 0.85 + 0.25 * Math.sin(u * Math.PI * 3) : Math.sin(Math.PI * u ** 0.75);
    const lift = curl * length * 0.18 * (u - 0.5) ** 2 + 0.004;
    if (!detailed && i === 0) {
      const a = mesh.addVertex(pt(-length * 0.5, 0, lift), [0, 1, 0], rgba(0.82));
      const b = mesh.addVertex(pt(0, hw * 0.85, lift + curl * 0.006), [0, 1, 0], rgba(1));
      const c = mesh.addVertex(pt(length * 0.5, 0, lift), [0, 1, 0], rgba(1.06));
      const d = mesh.addVertex(pt(0, -hw * 0.85, lift + curl * 0.006), [0, 1, 0], rgba(0.92));
      mesh.addTriangle(a, c, b);
      mesh.addTriangle(a, d, c);
      return;
    }
    const left = mesh.addVertex(pt(along, -hw * wProfile, lift + curl * hw * 0.25), [0, 1, 0], rgba(0.92 + 0.1 * u));
    const mid = mesh.addVertex(pt(along, 0, lift * 0.65), [0, 1, 0], rgba(0.85 + 0.12 * u));
    const right = mesh.addVertex(pt(along, hw * wProfile, lift + curl * hw * 0.25), [0, 1, 0], rgba(0.96 + 0.1 * u));
    rows.push([left, mid, right]);
  }
  for (let i = 0; i < rows.length - 1; i++) {
    const r0 = rows[i]!, r1 = rows[i + 1]!;
    mesh.addTriangle(r0[0]!, r1[0]!, r1[1]!);
    mesh.addTriangle(r0[0]!, r1[1]!, r0[1]!);
    mesh.addTriangle(r0[1]!, r1[1]!, r1[2]!);
    mesh.addTriangle(r0[1]!, r1[2]!, r0[2]!);
  }
}

function buildLeaves(params: LitterParams, lod: number): ProcMesh {
  const rng = createStream(params.seed, "litter/leaves");
  const mesh = new MeshBuilder();
  const c0 = parseHex(params.primaryColor, [0.28, 0.14, 0.04]);
  const c1 = parseHex(params.secondaryColor, [0.13, 0.07, 0.03]);
  const count = lod === 0 ? params.count : Math.max(4, Math.round(params.count * 0.45));
  const widthGain = lod === 0 ? 1 : 1.3;

  for (let i = 0; i < count; i++) {
    const item = rng.fork(String(i));
    const dist = params.spread * Math.sqrt(item.next());
    const theta = item.range(0, TAU);
    const cx = Math.cos(theta) * dist;
    const cz = Math.sin(theta) * dist;
    const cy = 0.002 + (1 - dist / Math.max(0.05, params.spread)) * 0.012 + item.range(0, 0.006);
    const yaw = item.range(0, TAU);
    const len = params.leafLength * params.scale * item.range(0.75, 1.25) * widthGain;
    const curl = item.range(0.25, 0.9);
    const shade = item.range(0.78, 1.18);
    const color = mixRgb(c0, c1, item.next());
    addLeafPiece(mesh, cx, cy, cz, yaw, len, params.leafWidth, curl, params.leafShape, [color[0] * shade, color[1] * shade, color[2] * shade], lod === 0);
  }
  return mesh.build();
}

function buildCones(params: LitterParams, lod: number): ProcMesh {
  const rng = createStream(params.seed, "litter/cones");
  const mesh = new MeshBuilder();
  const barkColor = parseHex(params.primaryColor, [0.16, 0.09, 0.05]);
  const scaleColor = parseHex(params.secondaryColor, [0.1, 0.06, 0.03]);
  const coneCount = lod === 0 ? Math.min(8, params.count) : Math.max(1, Math.min(4, Math.ceil(params.count * 0.5)));
  const rings = lod === 0 ? 5 : 3;
  const sides = lod === 0 ? 6 : 4;

  for (let c = 0; c < coneCount; c++) {
    const item = rng.fork(String(c));
    const dist = coneCount === 1 ? 0 : params.spread * 0.7 * Math.sqrt(item.next());
    const angle = item.range(0, TAU);
    const cx = Math.cos(angle) * dist;
    const cz = Math.sin(angle) * dist;
    const yaw = item.range(0, TAU);
    const length = 0.085 * params.scale * item.range(0.8, 1.25);
    const maxR = length * 0.34;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const baseY = maxR * 0.68;
    const ringIndices: number[][] = [];

    for (let r = 0; r <= rings; r++) {
      const t = r / rings;
      const along = (t - 0.5) * length;
      const profile = Math.sin(Math.PI * t ** 0.72);
      const radius = Math.max(0.004, maxR * profile * (r % 2 === 1 && lod === 0 ? 1.18 : 0.9));
      const shade = 0.75 + 0.45 * t;
      const col = mixRgb(scaleColor, barkColor, r % 2 === 1 ? 0.7 : 0.25);
      const row: number[] = [];
      for (let s = 0; s < sides; s++) {
        const a = (TAU * (s + (r % 2) * 0.5)) / sides;
        const localY = Math.sin(a) * radius;
        const localZ = Math.cos(a) * radius;
        const pos: Vec3 = [cx + cos * along - sin * localZ, baseY + localY, cz + sin * along + cos * localZ];
        const norm = unit([cos * (t - 0.5) * 0.3 - sin * Math.cos(a), Math.sin(a), sin * (t - 0.5) * 0.3 + cos * Math.cos(a)]);
        row.push(mesh.addVertex(pos, norm, [col[0] * shade, col[1] * shade, col[2] * shade, 1]));
      }
      ringIndices.push(row);
    }
    for (let r = 0; r < rings; r++) {
      const a = ringIndices[r]!, b = ringIndices[r + 1]!;
      for (let s = 0; s < sides; s++) {
        const next = (s + 1) % sides;
        mesh.addTriangle(a[s]!, b[s]!, a[next]!);
        mesh.addTriangle(a[next]!, b[s]!, b[next]!);
      }
    }
    const baseTip = mesh.addVertex([cx - cos * length * 0.54, baseY, cz - sin * length * 0.54], [-cos, 0, -sin], [scaleColor[0] * 0.7, scaleColor[1] * 0.7, scaleColor[2] * 0.7, 1]);
    const noseTip = mesh.addVertex([cx + cos * length * 0.54, baseY, cz + sin * length * 0.54], [cos, 0, sin], [barkColor[0], barkColor[1], barkColor[2], 1]);
    for (let s = 0; s < sides; s++) {
      const next = (s + 1) % sides;
      mesh.addTriangle(baseTip, ringIndices[0]![next]!, ringIndices[0]![s]!);
      mesh.addTriangle(noseTip, ringIndices[rings]![s]!, ringIndices[rings]![next]!);
    }
  }

  // Scatter a few fallen needles beside the cones.
  const needleCount = lod === 0 ? Math.min(18, coneCount * 4 + 4) : 4;
  const needleColor = parseHex(params.secondaryColor, [0.18, 0.14, 0.05]);
  for (let i = 0; i < needleCount; i++) {
    const nRng = rng.fork(`needle/${i}`);
    const d = params.spread * 0.9 * Math.sqrt(nRng.next());
    const a = nRng.range(0, TAU);
    addLeafPiece(mesh, Math.cos(a) * d, 0.002, Math.sin(a) * d, nRng.range(0, TAU), 0.05 * params.scale, 0.08, 0.4, "needle", needleColor, false);
  }
  return mesh.build();
}

function buildTwigs(params: LitterParams, lod: number): ProcMesh {
  const rng = createStream(params.seed, "litter/twigs");
  const mesh = new MeshBuilder();
  const barkColor = parseHex(params.primaryColor, [0.16, 0.1, 0.05]);
  const tipColor: readonly [number, number, number] = [0.32, 0.22, 0.13];
  const count = lod === 0 ? params.count : Math.max(2, Math.round(params.count * 0.55));
  const sides = lod === 0 ? 6 : 4;

  for (let t = 0; t < count; t++) {
    const item = rng.fork(String(t));
    const d = params.spread * 0.65 * Math.sqrt(item.next());
    const a = item.range(0, TAU);
    const cx = Math.cos(a) * d;
    const cz = Math.sin(a) * d;
    const yaw = item.range(0, TAU);
    const length = 0.28 * params.scale * item.range(0.65, 1.35);
    const radius = 0.011 * params.scale * item.range(0.7, 1.25);
    const bend = item.range(-0.22, 0.22) * length;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const steps = lod === 0 ? 4 : 2;
    const rings: number[][] = [];
    const pts: Vec3[] = [];
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const lx = (u - 0.5) * length;
      const lz = Math.sin(u * Math.PI) * bend;
      pts.push([cx + cos * lx - sin * lz, radius * (0.65 + 0.35 * Math.sin(u * Math.PI)), cz + sin * lx + cos * lz]);
    }
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const p = pts[i]!;
      const tangent = unit([
        pts[Math.min(i + 1, steps)]![0] - pts[Math.max(0, i - 1)]![0],
        pts[Math.min(i + 1, steps)]![1] - pts[Math.max(0, i - 1)]![1],
        pts[Math.min(i + 1, steps)]![2] - pts[Math.max(0, i - 1)]![2],
      ]);
      const side = unit(cross([0, 1, 0], tangent));
      const up = cross(tangent, side);
      const r = radius * (1 - 0.5 * u);
      const shade = item.range(0.85, 1.15);
      const ring: number[] = [];
      for (let s = 0; s < sides; s++) {
        const ang = (TAU * s) / sides;
        const n: Vec3 = [
          side[0] * Math.cos(ang) + up[0] * Math.sin(ang),
          side[1] * Math.cos(ang) + up[1] * Math.sin(ang),
          side[2] * Math.cos(ang) + up[2] * Math.sin(ang),
        ];
        ring.push(mesh.addVertex([p[0] + r * n[0], p[1] + r * n[1], p[2] + r * n[2]], n, [barkColor[0] * shade, barkColor[1] * shade, barkColor[2] * shade, 1]));
      }
      if (i > 0) {
        const prev = rings[i - 1]!;
        for (let s = 0; s < sides; s++) {
          const next = (s + 1) % sides;
          mesh.addTriangle(prev[s]!, prev[next]!, ring[s]!);
          mesh.addTriangle(prev[next]!, ring[next]!, ring[s]!);
        }
      }
      if (i === 0 || i === steps) {
        const cap = mesh.addVertex(p, i === 0 ? [-tangent[0], -tangent[1], -tangent[2]] : tangent, [tipColor[0], tipColor[1], tipColor[2], 1]);
        for (let s = 0; s < sides; s++) {
          const next = (s + 1) % sides;
          if (i === 0) mesh.addTriangle(ring[next]!, ring[s]!, cap);
          else mesh.addTriangle(ring[s]!, ring[next]!, cap);
        }
      }
      rings.push(ring);
    }
  }
  return mesh.build();
}

/**
 * Generates deterministic ground litter LOD meshes (leaves, cones, twigs, or pebble patches).
 */
export function generateLitter(
  input: Readonly<Record<string, unknown>> = {},
  options: {
    readonly linkedTree?: Readonly<Record<string, unknown>> | null;
    readonly linkedRock?: Readonly<Record<string, unknown>> | null;
  } = {},
): LitterResult {
  const params = normalizeLitterParams(input, options);
  let lods: ProcMesh[];
  if (params.kind === "pebbles") {
    const noise = isRecord(options.linkedRock?.noise) ? options.linkedRock.noise : {};
    const patch = generatePebblePatch({
      seed: params.seed,
      count: params.count,
      radius: params.spread,
      sizeMin: params.pebbleSizeMin * params.scale,
      sizeMax: params.pebbleSizeMax * params.scale,
      flatness: params.pebbleFlatness,
      embed: params.pebbleEmbed,
      noiseAmplitude: noise.amplitude,
      noiseScale: noise.scale,
      noiseOctaves: noise.octaves,
      lods: params.lods,
    });
    if (!patch.ok) return { ok: false, report: { code: "budget", message: patch.report.message } };
    lods = patch.lods;
  } else {
    lods = params.lods.map((_, lodIndex) => {
      if (params.kind === "cones") return buildCones(params, lodIndex);
      if (params.kind === "twigs") return buildTwigs(params, lodIndex);
      return buildLeaves(params, lodIndex);
    });
  }

  const stats = lods.map(meshStats);
  for (let i = 0; i < stats.length; i++) {
    const cap = LITTER_TRIANGLE_CAPS[Math.min(i, LITTER_TRIANGLE_CAPS.length - 1)]!;
    if (stats[i]!.triangles > cap) {
      return { ok: false, report: { code: "budget", message: `LOD${i} requests ${stats[i]!.triangles} triangles; cap is ${cap}` } };
    }
  }
  return { ok: true, lods, stats };
}
