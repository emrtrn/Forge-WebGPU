// Submerged plants of a lake's bed (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-05): two forms of
// `forge.grassRecipe/1` rooted on the bed (y = 0) and rising through the water. Thin stems carry whorls of fine
// leaves, so the silhouette is feathery; the render sways them slowly in the water (render/foliage/
// submergedFoliage.ts, not the wind) and presses a plant taller than its water down under the surface.
//
// - `hornwort` (Ceratophyllum): a few stems per plant with whorls of forked needle leaves, the whorls closing up
//   toward the tip into a dense brush, the leaves there pointing up.
// - `milfoil` (Myriophyllum): fewer, longer stems with whorls of four feather leaves (a rib with pairs of thread
//   leaflets) spread almost flat; the top whorls take the recipe's Head Color (reddish tips).
//
// LOD 1 keeps a third of the whorls with fewer, broader leaves and no stems: a leaf a pixel wide at distance
// would flicker under TRAA. Colours are vertex colours from the recipe (lush / tone / dry, head = tips); no
// textures. Pure and deterministic; Node-loadable.
import { color } from "./grassHerbs.ts";
import { MeshBuilder, type ProcMesh } from "./mesh.ts";
import { createStream, type RandomStream } from "./random.ts";
import { cross, unit, type Vec3 } from "./vector.ts";

export type SubmergedForm = "hornwort" | "milfoil";
export const SUBMERGED_FORMS: readonly SubmergedForm[] = ["hornwort", "milfoil"];
export const isSubmergedForm = (form: string | undefined): form is SubmergedForm => form === "hornwort" || form === "milfoil";

export interface SubmergedShape {
  /** A stem's nominal length, metres. */
  readonly height: number;
  /** A leaf's nominal length, metres. */
  readonly width: number;
  /** The stems' lean and curve: 0 upright .. 1 strongly leaning. */
  readonly bend: number;
  /** Stems per plant (2..8). */
  readonly shoots?: number;
  /** Plants per mesh (1..12). */
  readonly patchPlants?: number;
  /** How far the plants of one mesh spread, metres. */
  readonly footprint?: number;
  /** Share of short young stems. */
  readonly youngShoots?: number;
  /** Share of browned leaves. */
  readonly dryBlades?: number;
  readonly lushColor?: string;
  readonly toneColor?: string;
  readonly dryColor?: string;
  /** Milfoil: the tips' colour. */
  readonly headColor?: string;
}

const TAU = 2 * Math.PI;
const STEM_STEPS = 12;

interface FormLook {
  /** Whorl spacing over leaf length, and the most whorls a stem carries in LOD 0. */
  readonly internode: number;
  readonly maxWhorls: number;
  /** Whorls bunch toward the tip: t = 1 − (1 − u)^crowd. */
  readonly crowd: number;
  /** Leaves per whorl in LOD 0 and LOD 1. */
  readonly leaves: readonly [number, number];
  /** A leaf's elevation over the stem's normal plane (radians) at the base and added by the tip. */
  readonly rise: readonly [number, number];
  readonly stemWidth: number;
}

const LOOK: Record<SubmergedForm, FormLook> = {
  hornwort: { internode: 1.1, maxWhorls: 24, crowd: 1.5, leaves: [7, 4], rise: [0.35, 0.75], stemWidth: 0.004 },
  milfoil: { internode: 1.2, maxWhorls: 22, crowd: 1.15, leaves: [4, 3], rise: [0.08, 0.45], stemWidth: 0.003 },
};

const clampUnit = (value: number) => Math.max(0, Math.min(1, value));
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const add = (a: Vec3, b: Vec3, s = 1): Vec3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const along = (a: Vec3, b: Vec3, s: number, c: Vec3, r: number): Vec3 => [a[0] + b[0] * s + c[0] * r, a[1] + b[1] * s + c[1] * r, a[2] + b[2] * s + c[2] * r];

function linearHex(hex: string | undefined, fallback: string): Vec3 {
  const value = hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : fallback;
  const channel = (offset: number) => {
    const srgb = parseInt(value.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}

/** A stem: points from its root, rising and leaning (buoyant stems straighten toward the tip). */
function stemPath(root: Vec3, length: number, bend: number, rng: RandomStream): Vec3[] {
  const azimuth = rng.range(0, TAU);
  const lean = bend * rng.range(0.25, 0.75);
  const wobble = bend * rng.range(0.05, 0.2), phase = rng.range(0, TAU);
  const points: Vec3[] = [root];
  let at = root;
  for (let step = 0; step < STEM_STEPS; step++) {
    const t = (step + 0.5) / STEM_STEPS;
    const angle = lean * (1 - 0.6 * t) + wobble * Math.sin(phase + 4.5 * t);
    const turn = azimuth + 0.4 * bend * Math.sin(phase + 2 * t);
    at = add(at, [Math.sin(angle) * Math.cos(turn), Math.cos(angle), Math.sin(angle) * Math.sin(turn)], length / STEM_STEPS);
    points.push(at);
  }
  return points;
}

/** The stem's point and tangent at t (0 root .. 1 tip). */
function stemAt(points: readonly Vec3[], t: number): { at: Vec3; tangent: Vec3 } {
  const f = Math.min(STEM_STEPS - 1e-6, Math.max(0, t * STEM_STEPS));
  const i = Math.floor(f), a = points[i]!, b = points[i + 1]!;
  const tangent = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
  return { at: mix(a, b, f - i), tangent };
}

/** Two directions across the stem. */
function across(tangent: Vec3): [Vec3, Vec3] {
  const helper: Vec3 = Math.abs(tangent[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = unit(cross(tangent, helper));
  return [u, unit(cross(tangent, u))];
}

function stemRibbon(builder: MeshBuilder, points: readonly Vec3[], width: number, tint: Vec3) {
  const steps = 6;
  let previous: [number, number] | null = null;
  for (let step = 0; step <= steps; step++) {
    const t = step / steps;
    const { at, tangent } = stemAt(points, t);
    const [side] = across(tangent);
    const half = width * (1 - 0.5 * t) / 2;
    const shade = 0.5 + 0.35 * t;
    const pair: [number, number] = [
      builder.addVertex(add(at, side, -half), undefined, color(tint, shade)),
      builder.addVertex(add(at, side, half), undefined, color(tint, shade)),
    ];
    if (previous) {
      builder.addTriangle(previous[0], pair[0], previous[1]);
      builder.addTriangle(previous[1], pair[0], pair[1]);
    }
    previous = pair;
  }
}

/** A hornwort leaf: a needle forking into two tines past its middle (LOD 1: one broader needle). */
function hornwortLeaf(builder: MeshBuilder, base: Vec3, direction: Vec3, wide: Vec3, length: number, tint: Vec3, shade: number, detailed: boolean) {
  const c = (s: number) => color(tint, shade * s);
  if (!detailed) {
    const half = length * 0.16;
    builder.addTriangle(builder.addVertex(add(base, wide, -half), undefined, c(0.8)), builder.addVertex(add(base, wide, half), undefined, c(0.8)),
      builder.addVertex(add(base, direction, length), undefined, c(1)));
    return;
  }
  const half = length * 0.07;
  const fork = add(base, direction, length * 0.55);
  const baseL = builder.addVertex(add(base, wide, -half), undefined, c(0.8));
  const baseR = builder.addVertex(add(base, wide, half), undefined, c(0.8));
  const forkC = builder.addVertex(fork, undefined, c(0.92));
  builder.addTriangle(baseL, baseR, forkC);
  const forkL = builder.addVertex(add(fork, wide, -half * 0.8), undefined, c(0.92));
  const forkR = builder.addVertex(add(fork, wide, half * 0.8), undefined, c(0.92));
  for (const side of [-1, 1]) {
    const tip = builder.addVertex(along(fork, direction, length * 0.42, wide, side * length * 0.14), undefined, c(1));
    builder.addTriangle(forkL, forkR, tip);
  }
}

/** A milfoil leaf: a rib with pairs of thread leaflets in the leaf's plane (LOD 1: a broad diamond). */
function milfoilLeaf(builder: MeshBuilder, base: Vec3, direction: Vec3, wide: Vec3, length: number, tint: Vec3, shade: number, detailed: boolean) {
  const c = (s: number) => color(tint, shade * s);
  if (!detailed) {
    const tip = builder.addVertex(add(base, direction, length), undefined, c(1));
    const root = builder.addVertex(base, undefined, c(0.8));
    const mid = add(base, direction, length * 0.45);
    const left = builder.addVertex(add(mid, wide, -length * 0.22), undefined, c(0.9));
    const right = builder.addVertex(add(mid, wide, length * 0.22), undefined, c(0.9));
    builder.addTriangle(root, right, left);
    builder.addTriangle(left, right, tip);
    return;
  }
  const rib = length * 0.04;
  builder.addTriangle(builder.addVertex(add(base, wide, -rib), undefined, c(0.8)), builder.addVertex(add(base, wide, rib), undefined, c(0.8)),
    builder.addVertex(add(base, direction, length), undefined, c(1)));
  const pairs = 4;
  for (let pair = 0; pair < pairs; pair++) {
    const s = 0.22 + 0.7 * pair / pairs;
    const at = add(base, direction, length * s);
    const reach = length * 0.36 * (1 - 0.55 * s);
    for (const side of [-1, 1]) {
      const thread = reach * 0.1;
      builder.addTriangle(
        builder.addVertex(add(at, direction, -thread), undefined, c(0.85 + 0.1 * s)),
        builder.addVertex(add(at, direction, thread), undefined, c(0.85 + 0.1 * s)),
        builder.addVertex(along(at, direction, reach * 0.55, wide, side * reach), undefined, c(1)),
      );
    }
  }
}

export function submergedMesh(form: SubmergedForm, shape: SubmergedShape, seed: number, lod: number, tone = 0): ProcMesh {
  const builder = new MeshBuilder();
  const rng = createStream(seed, `ple/${form}`);
  const look = LOOK[form];
  const detailed = lod === 0;
  const lush = linearHex(shape.lushColor, "#2f4f1f"), toned = linearHex(shape.toneColor, "#4d6428");
  const dry = linearHex(shape.dryColor, "#6b5a32"), head = linearHex(shape.headColor, "#7a3a24");
  const plants = Math.max(1, Math.min(12, Math.round(shape.patchPlants ?? 1)));
  const stems = Math.max(2, Math.min(8, Math.round(shape.shoots ?? 4)));
  const spread = Math.max(0, shape.footprint ?? 0.2);
  const leafLength = Math.max(0.004, shape.width);
  const leaf = form === "hornwort" ? hornwortLeaf : milfoilLeaf;
  for (let index = 0; index < plants; index++) {
    const plant = rng.fork(`plant/${index}`);
    const heading = plant.range(0, TAU), reach = index === 0 ? 0 : spread * Math.sqrt(plant.next());
    const root: Vec3 = [Math.cos(heading) * reach, 0, Math.sin(heading) * reach];
    const green = mix(lush, toned, clampUnit(tone + plant.range(-0.1, 0.1)));
    for (let s = 0; s < stems; s++) {
      const stem = plant.fork(`stem/${s}`);
      const young = stem.next() < (shape.youngShoots ?? 0);
      const length = shape.height * (young ? stem.range(0.35, 0.55) : stem.range(0.7, 1.1));
      const out = stem.range(0, TAU), offset = stem.range(0, 0.025);
      const points = stemPath([root[0] + Math.cos(out) * offset, 0, root[2] + Math.sin(out) * offset], length, clampUnit(shape.bend), stem);
      if (detailed) stemRibbon(builder, points, look.stemWidth, green);
      const whorls = Math.max(2, Math.min(look.maxWhorls, Math.round(length / (leafLength * look.internode))));
      const kept = detailed ? whorls : Math.max(2, Math.round(whorls / 3));
      const count = look.leaves[detailed ? 0 : 1];
      // The stems' paths come first from each stem's stream, so both LODs grow the same stems.
      const turns = Array.from({ length: kept }, () => stem.range(0, TAU));
      for (let w = 0; w < kept; w++) {
        const u = (w + 0.7) / (kept + 0.2);
        const t = 1 - (1 - u) ** look.crowd;
        const { at, tangent } = stemAt(points, t);
        const [a, b] = across(tangent);
        // Shorter leaves at the base and toward the tip; LOD 1's fewer leaves are longer to keep the whorl's span.
        const size = leafLength * (t > 0.85 ? 1 - (t - 0.85) / 0.15 * 0.5 : 0.85 + 0.15 * t / 0.85) * (detailed ? 1 : 1.15);
        const rise = look.rise[0] + look.rise[1] * t;
        const shade = 0.55 + 0.45 * t;
        const tip = form === "milfoil" ? clampUnit((t - 0.75) / 0.25) * 0.75 : 0;
        for (let l = 0; l < count; l++) {
          const angle = turns[w]! + l * TAU / count;
          const radial = add(mix([0, 0, 0], a, Math.cos(angle)), b, Math.sin(angle));
          const direction = unit(add(add([0, 0, 0], radial, Math.cos(rise)), tangent, Math.sin(rise)));
          const side = unit(cross(direction, tangent));
          const normal = unit(cross(side, direction));
          const roll = (l + w) % 2 === 0 ? 0.35 : -0.35;
          const wide = unit(add(add([0, 0, 0], side, Math.cos(roll)), normal, Math.sin(roll)));
          const browned = stem.next() < (shape.dryBlades ?? 0);
          const tint = browned ? mix(green, dry, 0.65) : mix(green, head, tip);
          leaf(builder, add(at, radial, look.stemWidth / 2), direction, wide, size * stem.range(0.85, 1.1), tint, shade, detailed);
        }
      }
    }
  }
  return builder.build();
}

/** Both LODs of a submerged form; `tone` (0..1) places the prototype in its recipe's colour range. */
export function submergedMeshes(form: SubmergedForm, shape: SubmergedShape, seed: number, tone = 0): readonly [ProcMesh, ProcMesh] {
  return [submergedMesh(form, shape, seed, 0, tone), submergedMesh(form, shape, seed, 1, tone)] as const;
}
