// Floating plants of a lake's surface (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-04): two forms of
// `forge.grassRecipe/1` whose meshes lie on the water plane (y = 0 is the lake's level; the foliage rule's
// `surface` anchor puts the instance there and the render follows the lake's waves).
//
// - `water-lily` (Nymphaea): rhizomes (Plants per Patch) each with Leaves per Plant floating pads, round with a
//   narrow sinus to the petiole, a slightly raised rim and a few sizes, and a cupped flower of three whorls
//   over a yellow centre on the plants that are not young (1 − Young Shoots of them flower). Pads in one mesh
//   step up a millimetre each (eight steps) so overlapping pads never share a depth.
// - `duckweed` (Lemna): one patch (Clump Radius × Clump Stretch) with a ragged outline: a flat mat under many
//   small fronds (Width is a frond's length), a few loose fronds past the edge. LOD 1 is the mat alone in the
//   patch's blended tone: no fronds to shimmer at distance.
//
// Colours are vertex colours from the recipe (lush / tone / dry, head = flower); no textures.
import { color, FlowerMeshBuilder } from "./grassHerbs.ts";
import { MeshBuilder, type ProcMesh } from "./mesh.ts";
import { createStream, type RandomStream } from "./random.ts";
import type { Vec3 } from "./vector.ts";

export type FloatingForm = "water-lily" | "duckweed";
export const FLOATING_FORMS: readonly FloatingForm[] = ["water-lily", "duckweed"];
export const isFloatingForm = (form: string | undefined): form is FloatingForm => form === "water-lily" || form === "duckweed";

export interface FloatingShape {
  /** Water lily: a pad's nominal radius; duckweed: a frond's nominal length (metres). */
  readonly width: number;
  /** Lily pads' rim lift and flower cup: 0 flat .. 1 strongly raised. */
  readonly bend: number;
  /** Water lily: the rhizomes' spread; duckweed: the patch radius (metres). */
  readonly footprint?: number;
  /** Duckweed: the patch's long axis over its short one. */
  readonly aspect?: number;
  /** Water lily: pads per rhizome (5..13). */
  readonly bladeCount?: number;
  /** Water lily: rhizomes per mesh (1..12). */
  readonly patchPlants?: number;
  /** Water lily: share of rhizomes without a flower. */
  readonly youngShoots?: number;
  /** Share of yellowed pads / fronds. */
  readonly dryBlades?: number;
  readonly lushColor?: string;
  readonly toneColor?: string;
  readonly dryColor?: string;
  /** Water lily: the petals' colour. */
  readonly headColor?: string;
}

const TAU = 2 * Math.PI;
/** Lowest pad / frond above the level; pads step up by PAD_STEP over PAD_LAYERS layers. */
const PAD_BASE = 0.003;
const PAD_STEP = 0.0012;
const PAD_LAYERS = 8;
/** Duckweed: the mat's height and the fronds' band over it. */
const MAT_LIFT = 0.0015;
const FROND_LIFT = 0.0035;
/** Duckweed: share of the patch the fronds cover in LOD 0, and the most fronds one mesh holds. */
const FROND_COVER = 0.6;
const MAX_FRONDS = 1200;
const STAMENS: Vec3 = [0.8, 0.45, 0.02];
const MARGIN_RED: Vec3 = [0.25, 0.06, 0.04];

const clampUnit = (value: number) => Math.max(0, Math.min(1, value));

function linearHex(hex: string | undefined, fallback: string): Vec3 {
  const value = hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : fallback;
  const channel = (offset: number) => {
    const srgb = parseInt(value.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}

const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];

function palette(shape: FloatingShape, tone: number) {
  const lush = linearHex(shape.lushColor, "#4f7a2c");
  const toned = linearHex(shape.toneColor, "#6d8a3a");
  const dry = linearHex(shape.dryColor, "#a8924e");
  const head = linearHex(shape.headColor, "#f2efe6");
  const green = (rng: RandomStream): Vec3 => mix(lush, toned, clampUnit(tone + rng.range(-0.1, 0.1)));
  return { lush, toned, dry, head, green };
}

/** A pad on the water: a fan round its centre, open over a narrow sinus; the rim rises with `bend`. */
function lilyPad(builder: MeshBuilder, centre: Vec3, radius: number, notch: number, gap: number, curl: number,
  pigment: Vec3, margin: Vec3, rng: RandomStream, detailed: boolean, ragged: boolean) {
  const count = detailed ? 20 : 9;
  const wobble = rng.range(0, TAU);
  const ring = (fraction: number, lift: number, tint: Vec3, shade: number) => Array.from({ length: count }, (_, index) => {
    const angle = notch + gap + (TAU - 2 * gap) * index / (count - 1);
    const torn = ragged && detailed ? rng.range(0.86, 1) : 1;
    const reach = radius * fraction * (1 + 0.03 * Math.sin(3 * angle + wobble)) * (fraction === 1 ? torn : 1);
    return builder.addVertex([centre[0] + Math.cos(angle) * reach, centre[1] + lift, centre[2] + Math.sin(angle) * reach], undefined, color(tint, shade));
  });
  const middle = builder.addVertex(centre, undefined, color(pigment, 0.86));
  const rim = ring(1, radius * curl, mix(pigment, margin, 0.18), 0.92);
  const inner = detailed ? ring(0.72, radius * curl * 0.18, pigment, 1) : rim;
  for (let index = 1; index < count; index++) builder.addTriangle(middle, inner[index]!, inner[index - 1]!);
  if (!detailed) return;
  for (let index = 1; index < count; index++) {
    builder.addTriangle(inner[index - 1]!, inner[index]!, rim[index - 1]!);
    builder.addTriangle(inner[index]!, rim[index]!, rim[index - 1]!);
  }
}

/** One cupped petal: from the flower's centre out at `angle`, rising by `lift` (0 flat .. 1 upright). */
function petal(builder: MeshBuilder, base: Vec3, angle: number, length: number, lift: number, width: number,
  pigment: Vec3, detailed: boolean) {
  const rise = lift * Math.PI / 2.3;
  const out: Vec3 = [Math.cos(angle) * Math.cos(rise), Math.sin(rise), Math.sin(angle) * Math.cos(rise)];
  const across: Vec3 = [-Math.sin(angle), 0, Math.cos(angle)];
  const point = (t: number, side: number): Vec3 => {
    const half = side * width * Math.sin(Math.PI * t) ** 0.7;
    return [
      base[0] + out[0] * length * t + across[0] * half,
      base[1] + out[1] * length * t + Math.abs(half) * 0.35,
      base[2] + out[2] * length * t + across[2] * half,
    ];
  };
  const rows = (detailed ? [0.35, 0.7] : [0.5]).map((t) => [1, -1].map((side) =>
    builder.addVertex(point(t, side), undefined, color(pigment, 0.8 + 0.2 * t))));
  const root = builder.addVertex(point(0, 0), undefined, color(pigment, 0.72));
  const tip = builder.addVertex(point(1, 0), undefined, color(pigment, 1));
  builder.addTriangle(root, rows[0]![0]!, rows[0]![1]!);
  for (let row = 1; row < rows.length; row++) {
    const [a, b] = rows[row - 1]!, [c, d] = rows[row]!;
    builder.addTriangle(a!, c!, b!);
    builder.addTriangle(b!, c!, d!);
  }
  const last = rows.at(-1)!;
  builder.addTriangle(last[0]!, tip, last[1]!);
}

function lilyFlower(builder: MeshBuilder, base: Vec3, size: number, cup: number, colours: ReturnType<typeof palette>,
  rng: RandomStream, detailed: boolean) {
  const turn = rng.range(0, TAU);
  const whorls = detailed
    ? [{ count: 4, lift: 0.18, length: 0.95, tint: mix(colours.lush, MARGIN_RED, 0.3), shade: 0.7 },
      { count: 8, lift: 0.3 + 0.25 * cup, length: 1, tint: colours.head, shade: 1 },
      { count: 8, lift: 0.5 + 0.3 * cup, length: 0.9, tint: colours.head, shade: 1 },
      { count: 6, lift: 0.7 + 0.25 * cup, length: 0.7, tint: colours.head, shade: 1 }]
    : [{ count: 6, lift: 0.4 + 0.3 * cup, length: 0.95, tint: colours.head, shade: 1 }];
  whorls.forEach((whorl, layer) => {
    for (let index = 0; index < whorl.count; index++) {
      const angle = turn + (index + layer * 0.5) * TAU / whorl.count + rng.range(-0.12, 0.12);
      petal(builder, base, angle, size * whorl.length, whorl.lift, size * 0.19, scale(whorl.tint, whorl.shade), detailed);
    }
  });
  // The stamens: a low yellow dome.
  const sides = detailed ? 8 : 5;
  const top = builder.addVertex([base[0], base[1] + size * 0.22, base[2]], undefined, color(STAMENS, 1));
  const rim = Array.from({ length: sides }, (_, index) => {
    const angle = index * TAU / sides;
    return builder.addVertex([base[0] + Math.cos(angle) * size * 0.2, base[1] + size * 0.12, base[2] + Math.sin(angle) * size * 0.2], undefined, color(STAMENS, 0.8));
  });
  for (let index = 0; index < sides; index++) builder.addTriangle(top, rim[(index + 1) % sides]!, rim[index]!);
}

/** Flat, coloured hexagon. The leaf keeps its centre and close to the area of the notched fan. */
function lilyPatchTile(builder: MeshBuilder, centre: Vec3, radius: number, turn: number, tint: Vec3) {
  const rim = Array.from({ length: 6 }, (_, index) => {
    const angle = turn + index * TAU / 6;
    return builder.addVertex(add2(centre, angle, radius), undefined, color(tint, 0.92));
  });
  for (let index = 1; index < 5; index++) builder.addTriangle(rim[0]!, rim[index + 1]!, rim[index]!);
}

export function waterLilyMesh(shape: FloatingShape, seed: number, lod: number, tone = 0): ProcMesh {
  const builder = new FlowerMeshBuilder();
  const rng = createStream(seed, "ple/water-lily");
  const colours = palette(shape, tone);
  const detailed = lod === 0;
  const patch = lod === 2;
  const plants = Math.max(1, Math.min(12, Math.round(shape.patchPlants ?? 1)));
  const leaves = Math.max(5, Math.min(13, Math.round(shape.bladeCount ?? 8)));
  const spread = Math.max(0, shape.footprint ?? 0.45);
  const curl = 0.015 + 0.07 * clampUnit(shape.bend);
  let pad = 0;
  for (let index = 0; index < plants; index++) {
    const plant = rng.fork(`plant/${index}`);
    const heading = plant.range(0, TAU);
    const reach = index === 0 ? 0 : spread * Math.sqrt(plant.next());
    const root: Vec3 = [Math.cos(heading) * reach, 0, Math.sin(heading) * reach];
    const phase = plant.range(0, TAU);
    for (let leaf = 0; leaf < leaves; leaf++) {
      const one = plant.fork(`leaf/${leaf}`);
      const radius = shape.width * one.range(0.55, 1.25);
      const bearing = phase + leaf * 2.39996 + one.range(-0.35, 0.35);
      const away = radius * one.range(0.5, 1.7);
      const lift = PAD_BASE + (pad++ % PAD_LAYERS) * PAD_STEP;
      const centre: Vec3 = [root[0] + Math.cos(bearing) * away, lift, root[2] + Math.sin(bearing) * away];
      const dry = one.next() < (shape.dryBlades ?? 0);
      const pigment = dry ? mix(colours.green(one), colours.dry, 0.75) : colours.green(one);
      // The sinus points roughly back at the rhizome, where the petiole comes from.
      const notch = bearing + Math.PI + one.range(-0.6, 0.6);
      const gap = one.range(0.1, 0.18);
      const tint = scale(pigment, one.range(0.9, 1.08));
      if (patch) lilyPatchTile(builder, [centre[0], lift + radius * curl * 0.5, centre[2]], radius * 1.04, notch, mix(tint, MARGIN_RED, 0.12));
      else lilyPad(builder, centre, radius, notch, gap, curl, tint, MARGIN_RED, one, detailed, dry);
    }
    if (plant.next() >= (shape.youngShoots ?? 0)) {
      const flower = plant.fork("flower");
      const at = add2(root, flower.range(0, TAU), shape.width * flower.range(0.2, 0.6));
      const size = shape.width * flower.range(0.5, 0.68);
      const base: Vec3 = [at[0], PAD_BASE + PAD_LAYERS * PAD_STEP, at[2]];
      builder.flower(flower, () => {
        if (patch) lilyPatchTile(builder, [base[0], base[1] + size * 0.25, base[2]], size * 0.6, flower.range(0, TAU), colours.head);
        else lilyFlower(builder, base, size, clampUnit(shape.bend), colours, flower, detailed);
      });
    }
  }
  return builder.build();
}

const add2 = (point: Vec3, angle: number, reach: number): Vec3 => [point[0] + Math.cos(angle) * reach, point[1], point[2] + Math.sin(angle) * reach];

/** The patch's outline radius (before stretch) at `angle`: three slow harmonics, 0.72..1 of the radius. */
function outline(rng: RandomStream) {
  const [a, b, c] = [rng.range(0, TAU), rng.range(0, TAU), rng.range(0, TAU)];
  return (angle: number) => 0.86 + 0.14 * (0.5 * Math.sin(2 * angle + a) + 0.3 * Math.sin(3 * angle + b) + 0.2 * Math.sin(5 * angle + c));
}

export function duckweedMesh(shape: FloatingShape, seed: number, lod: number, tone = 0): ProcMesh {
  const builder = new MeshBuilder();
  const rng = createStream(seed, "ple/duckweed");
  const colours = palette(shape, tone);
  const detailed = lod === 0;
  const radius = Math.max(0.05, shape.footprint ?? 0.45);
  const stretch = Math.sqrt(Math.max(1, shape.aspect ?? 1));
  const edge = outline(rng.fork("outline"));
  const turn = rng.range(0, TAU);
  const at = (angle: number, reach: number, y: number): Vec3 => {
    const x = Math.cos(angle) * reach * stretch, z = Math.sin(angle) * reach / stretch;
    return [x * Math.cos(turn) - z * Math.sin(turn), y, x * Math.sin(turn) + z * Math.cos(turn)];
  };
  // The fronds' mean colour sets the mat's: dark under the fronds up close, the blend of both from afar.
  const frond = colours.green(rng.fork("tone"));
  const dryShare = clampUnit(shape.dryBlades ?? 0);
  const mean = mix(frond, colours.dry, dryShare * 0.6);
  const mat = detailed ? scale(mean, 0.55) : scale(mean, 0.55 * (1 - FROND_COVER) + FROND_COVER);
  const sides = detailed ? 28 : 12;
  const middle = builder.addVertex([0, MAT_LIFT, 0], undefined, color(mat, 1));
  const rim = Array.from({ length: sides }, (_, index) => {
    const angle = index * TAU / sides;
    return builder.addVertex(at(angle, radius * edge(angle), MAT_LIFT), undefined, color(mat, 0.92));
  });
  for (let index = 0; index < sides; index++) builder.addTriangle(middle, rim[(index + 1) % sides]!, rim[index]!);
  if (!detailed) return builder.build();

  const length = Math.max(0.002, shape.width);
  const area = Math.PI * radius * radius * 0.75;
  const count = Math.min(MAX_FRONDS, Math.round(FROND_COVER * area / (Math.PI * length * length * 0.35 * 0.5)));
  const fronds = rng.fork("fronds");
  for (let index = 0; index < count; index++) {
    const angle = fronds.range(0, TAU);
    const loose = fronds.next() < 0.06;
    const reach = radius * edge(angle) * (loose ? fronds.range(1, 1.3) : Math.sqrt(fronds.next()) * 0.97);
    const centre = at(angle, reach, FROND_LIFT + fronds.next() * 0.0015);
    const size = length * fronds.range(0.75, 1.25);
    const heading = fronds.range(0, TAU);
    const dry = fronds.next() < dryShare;
    const tint = scale(dry ? mix(frond, colours.dry, 0.7) : colours.green(fronds), fronds.range(0.88, 1.15));
    const points = Array.from({ length: 6 }, (_, side) => {
      const theta = side * TAU / 6;
      const along = Math.cos(theta) * size * 0.5, across = Math.sin(theta) * size * 0.35;
      return builder.addVertex([
        centre[0] + Math.cos(heading) * along - Math.sin(heading) * across, centre[1],
        centre[2] + Math.sin(heading) * along + Math.cos(heading) * across,
      ], undefined, color(tint, side === 0 ? 1.05 : 0.95));
    });
    for (let side = 1; side < 5; side++) builder.addTriangle(points[0]!, points[side + 1]!, points[side]!);
  }
  return builder.build();
}

/** Both LODs of a floating form; `tone` (0..1) places the prototype in its recipe's colour range. */
export function floatingMeshes(form: FloatingForm, shape: FloatingShape, seed: number, tone = 0): readonly [ProcMesh, ProcMesh] {
  const make = form === "water-lily" ? waterLilyMesh : duckweedMesh;
  return [make(shape, seed, 0, tone), make(shape, seed, 1, tone)] as const;
}

/**
 * The area (m²) a mesh covers seen from above: its triangles rasterised on a `cell`-metre grid, a cell counted
 * once however many triangles cover it. A floating type's footprint radius is the circle of this area, and the
 * lake's open water share is measured with it.
 */
export function projectedCover(mesh: Pick<ProcMesh, "positions" | "indices">, cell = 0.01): number {
  const p = mesh.positions;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    minX = Math.min(minX, p[i]!); maxX = Math.max(maxX, p[i]!);
    minZ = Math.min(minZ, p[i + 2]!); maxZ = Math.max(maxZ, p[i + 2]!);
  }
  if (!(minX <= maxX)) return 0;
  const nx = Math.ceil((maxX - minX) / cell) + 1, nz = Math.ceil((maxZ - minZ) / cell) + 1;
  const covered = new Uint8Array(nx * nz);
  const idx = mesh.indices;
  for (let t = 0; t < idx.length; t += 3) {
    const ax = p[idx[t]! * 3]!, az = p[idx[t]! * 3 + 2]!;
    const bx = p[idx[t + 1]! * 3]!, bz = p[idx[t + 1]! * 3 + 2]!;
    const cx = p[idx[t + 2]! * 3]!, cz = p[idx[t + 2]! * 3 + 2]!;
    const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(area) < 1e-12) continue;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - minX) / cell)), i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx, cx) - minX) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - minZ) / cell)), j1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz, cz) - minZ) / cell));
    for (let j = j0; j <= j1; j++) {
      const z = minZ + (j + 0.5) * cell;
      for (let i = i0; i <= i1; i++) {
        const x = minX + (i + 0.5) * cell;
        const w0 = ((bx - x) * (cz - z) - (bz - z) * (cx - x)) / area;
        const w1 = ((cx - x) * (az - z) - (cz - z) * (ax - x)) / area;
        if (w0 >= 0 && w1 >= 0 && w0 + w1 <= 1) covered[j * nx + i] = 1;
      }
    }
  }
  let cells = 0;
  for (const value of covered) cells += value;
  return cells * cell * cell;
}
