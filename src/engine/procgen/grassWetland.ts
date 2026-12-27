import { add, color, FlowerMeshBuilder, stem, strip } from "./grassHerbs.ts";
import type { HerbShape } from "./grassHerbs.ts";
import { MeshBuilder } from "./mesh.ts";
import type { ProcMesh } from "./mesh.ts";
import { createStream } from "./random.ts";
import type { RandomStream } from "./random.ts";
import type { Vec3 } from "./vector.ts";

export interface WetlandShape extends HerbShape {
  /** sRGB `#rrggbb` leaf tip colours: lush end, the far end of the tone range, dried leaves. */
  readonly lushColor?: string;
  readonly toneColor?: string;
  readonly dryColor?: string;
  /** sRGB `#rrggbb`: reed plume, cattail spike, sedge spikelets, rush flower cluster, iris / marigold flower. */
  readonly headColor?: string;
  /** 0..1: where this prototype sits between lushColor and toneColor. */
  readonly tone?: number;
  /** 0..1 (recipes use ≤ 0.5): share of dried shoots / leaves (straw coloured, more drooping, ragged heads). */
  readonly dryBlades?: number;
  /** 0..1: share of young shoots: shorter (≈ 0.45–0.7 of the height), greener, never carry a head / flower. */
  readonly youngShoots?: number;
  /** Leaves per plant where a form counts leaves (cattail, sedge, rush stems, iris); 5..13. */
  readonly bladeCount?: number;
}

const TAU = 2 * Math.PI;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const ROOT: Vec3 = [0, -0.05, 0];
const LEAF_CREASE: Vec3 = [0, -0.24, 0];
const TWO_SECTIONS = [0, 0.5, 1];
const CARD_SECTIONS = [0, 1];
const THREE_SECTIONS = [0, 0.35, 0.7, 1];
const FOUR_SECTIONS = [0, 0.25, 0.5, 0.75, 1];
const FIVE_SECTIONS = [0, 0.2, 0.45, 0.68, 0.86, 1];
const SIX_SECTIONS = [0, 0.16, 0.34, 0.52, 0.7, 0.86, 1];

const clampUnit = (value: number) => Math.max(0, Math.min(1, value));

function linearHex(hex: string | undefined, fallback: string): Vec3 {
  const value = hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : fallback;
  const channel = (offset: number) => {
    const srgb = parseInt(value.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}

function mix(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function palette(shape: WetlandShape, defaultHead: string) {
  const lush = linearHex(shape.lushColor, "#5f7f3a");
  const tone = linearHex(shape.toneColor, "#7d8a45");
  const dry = linearHex(shape.dryColor, "#b9a274");
  const head = linearHex(shape.headColor, defaultHead);
  const leaf = (rng: RandomStream, dried: boolean, young: boolean): Vec3 => {
    const t = clampUnit((shape.tone ?? 0) + rng.range(-0.08, 0.08) - (young ? 0.35 : 0));
    if (dried) return dry;
    const green = mix(lush, tone, t);
    return young ? [green[0] * 0.88, green[1], green[2] * 0.86] : green;
  };
  return { leaf, dry, head };
}

const isYoung = (rng: RandomStream, shape: WetlandShape) => rng.next() < (shape.youngShoots ?? 0);

// Stagger the drying thresholds so a small plant can still show a mixture of ages.
const isDry = (shape: WetlandShape, phase: number, index: number, count: number) =>
  (phase + index / count) % 1 < (shape.dryBlades ?? 0);

const leafCount = (shape: WetlandShape, fallback: number) =>
  Math.max(5, Math.min(13, Math.round(shape.bladeCount ?? fallback)));

const stalkPoint = (root: Vec3, heading: number, reach: number, height: number, t: number) =>
  add(root, heading, reach * t ** 1.6, height * t);

interface RibbonRow {
  center: Vec3;
  halfWidth: number;
  twist?: number;
  tint?: Vec3;
  shade?: number;
}

/** A tapered ribbon, optionally folded along its midrib. A zero-width row is a single vertex. */
function ribbon(builder: MeshBuilder, sections: readonly number[], across: number, pigment: Vec3,
  sample: (t: number) => RibbonRow, crease?: Vec3) {
  strip(builder, sections.map(t => {
    const { center, halfWidth, twist = 0, tint = pigment, shade = 0.43 + 0.57 * t } = sample(t);
    const vertical = Math.sin(twist);
    const down = Math.abs(vertical) + Math.max(0, -(crease?.[1] ?? 0));
    // A short, broad leaf can otherwise twist or fold through its embedded root plane.
    const width = down > 0 ? Math.min(halfWidth, (center[1] - ROOT[1]) / down) : halfWidth;
    if (width === 0) return [builder.addVertex(center, undefined, color(tint, shade))];
    return (crease ? [-1, 0, 1] : [-1, 1]).map(side => {
      const offset = side * width;
      const edge = add(center, across, offset * Math.cos(twist), offset * vertical);
      const fold = Math.abs(offset);
      const point: Vec3 = crease ?
        [edge[0] + fold * crease[0], edge[1] + fold * crease[1], edge[2] + fold * crease[2]] : edge;
      return builder.addVertex(point, undefined, color(tint, shade));
    });
  }));
}

/** Sweep horizontal rings along a path. Single-vertex end rows close the tube. */
function tube(builder: MeshBuilder, sides: number, heading: number, sections: readonly number[],
  sample: (t: number) => { center: Vec3; radius: number; tint: Vec3; shade: number }) {
  const rows = sections.map(t => {
    const { center, radius, tint, shade } = sample(t);
    if (radius === 0) return [builder.addVertex(center, undefined, color(tint, shade))];
    return Array.from({ length: sides }, (_, side) => builder.addVertex(
      add(center, heading + side * TAU / sides, radius), undefined, color(tint, shade)));
  });
  for (let row = 1; row < rows.length; row++) {
    const bottom = rows[row - 1]!, top = rows[row]!;
    for (let side = 0; side < sides; side++) {
      const next = (side + 1) % sides;
      if (bottom.length === 1) builder.addTriangle(bottom[0]!, top[side]!, top[next]!);
      else if (top.length === 1) builder.addTriangle(bottom[side]!, top[0]!, bottom[next]!);
      else {
        builder.addTriangle(bottom[side]!, top[side]!, bottom[next]!);
        builder.addTriangle(bottom[next]!, top[side]!, top[next]!);
      }
    }
  }
}

function grain(builder: MeshBuilder, base: Vec3, heading: number, reach: number, rise: number,
  radius: number, pigment: Vec3, solid: boolean) {
  const center = (t: number) => add(base, heading, reach * t, rise * t);
  if (solid) {
    tube(builder, 3, heading, TWO_SECTIONS, t => ({
      center: center(t), radius: t === 0.5 ? radius : 0, tint: pigment, shade: 0.62 + 0.38 * t,
    }));
  } else {
    ribbon(builder, TWO_SECTIONS, heading + Math.PI / 2, pigment, t => ({
      center: center(t), halfWidth: t === 0.5 ? radius : 0, shade: 0.62 + 0.38 * t,
    }));
  }
}

/** The leading pair of crossed cards gives both LODs the same nodding panicle axis. */
function reedPlume(builder: MeshBuilder, top: Vec3, heading: number, length: number, dry: boolean,
  pigment: Vec3, rng: RandomStream, detailed: boolean) {
  const tilt = rng.range(Math.PI / 6, Math.PI / 3);
  const width = rng.range(0.025, 0.04) * 0.5;
  const cards = detailed ? (dry ? 5 : rng.int(5, 6)) : 2;
  const axis = (t: number) => add(top, heading, length * Math.sin(tilt) * t ** 1.3, length * Math.cos(tilt) * t);
  for (let index = 0; index < cards; index++) {
    const frond = rng.fork(String(index));
    const main = index < 2;
    const start = main ? 0 : frond.range(0.13, 0.4);
    const end = main ? 1 : frond.range(dry ? 0.55 : 0.69, 0.98);
    const spread = main ? 0 : width * frond.range(0.85, 2.2);
    const bearing = heading + index * GOLDEN_ANGLE;
    const across = index === 1 ? heading : bearing + Math.PI / 2;
    ribbon(builder, detailed ? [0, 0.4, 0.72, 1] : TWO_SECTIONS, across, pigment, t => ({
      center: add(axis(start + (end - start) * t), bearing, spread * t),
      halfWidth: t === 0 || t === 1 ? 0 : width * Math.sin(Math.PI * t) * (main ? 1 : 0.68),
      twist: index === 1 ? -tilt : 0,
      shade: 0.56 + 0.44 * t,
    }));
  }
}

export function reedMesh(shape: WetlandShape, seed: number, lod: number): ProcMesh {
  const builder = new MeshBuilder();
  const rng = createStream(seed, "ple/reed");
  const pigments = palette(shape, "#8c7458");
  const detailed = lod === 0;
  const cards = lod === 2;
  const phase = rng.range(0, TAU);
  const dryPhase = rng.next();
  for (let index = 0; index < shape.shoots; index++) {
    const shoot = rng.fork(String(index));
    const young = isYoung(shoot, shape);
    const dry = isDry(shape, dryPhase, index, shape.shoots);
    const pigment = pigments.leaf(shoot, dry, young);
    const heading = phase + index * GOLDEN_ANGLE + shoot.range(-0.3, 0.3);
    const root = add(ROOT, heading, shoot.range(0.008, 0.044));
    const height = shape.height * shoot.range(0.88, 1.08) * (young ? shoot.range(0.45, 0.7) : 1);
    const reach = height * (0.018 + 0.1 * shape.bend) * shoot.range(0.7, 1);
    const top = stem(builder, root, heading, reach, height, 0.0045, detailed, pigment, cards ? CARD_SECTIONS : undefined);

    const leaves = dry ? shoot.int(3, 5) : shoot.int(5, 7);
    const lastOpposite = leaves - (leaves % 2 === 0 ? 1 : 2);
    for (let index = 0; index < leaves; index++) {
      if (!detailed && index !== 0 && index !== lastOpposite) continue;
      const leaf = shoot.fork(`leaf/${index}`);
      const t = 0.17 + 0.54 * (index + leaf.range(-0.13, 0.13)) / (leaves - 1);
      const base = stalkPoint(root, heading, reach, height, t);
      const bearing = heading + index * Math.PI + leaf.range(-0.4, 0.4);
      const length = leaf.range(0.22, 0.4) * Math.sqrt(height / 2.5);
      const lift = leaf.range(35, 55) * Math.PI / 180;
      const droop = Math.sin(lift) * (0.73 + shape.bend * 0.11 + (dry ? 0.12 : 0));
      ribbon(builder, cards ? CARD_SECTIONS : detailed ? FOUR_SECTIONS : TWO_SECTIONS, bearing + Math.PI / 2, pigment, t => ({
        center: add(base, bearing, length * (Math.cos(lift) * t + 0.14 * t * t), length * t * (Math.sin(lift) - droop * t)),
        halfWidth: t === 1 ? 0 : shape.width * 0.5 * (cards ? 1 : (0.28 + 1.6 * t) * (1 - t) ** 0.65),
      }));
    }

    if (!young) {
      const plume = shoot.fork("plume");
      const length = plume.range(0.18, 0.3) * (height / 2.5);
      const tint = dry ? mix(pigments.head, pigments.dry, 0.27) : pigments.head;
      reedPlume(builder, top, heading, length, dry, tint, plume, detailed);
    }
  }
  return builder.build();
}

export function cattailMesh(shape: WetlandShape, seed: number, lod: number): ProcMesh {
  const builder = new MeshBuilder();
  const rng = createStream(seed, "ple/cattail").fork(String(shape.shoots));
  const pigments = palette(shape, "#4a301c");
  const detailed = lod === 0;
  const cards = lod === 2;
  const young = isYoung(rng, shape);
  const phase = rng.range(0, TAU);
  const dryPhase = rng.next();
  const leaves = leafCount(shape, 8);
  const brown = mix(pigments.dry, [0.19, 0.083, 0.027], 0.55);
  for (let index = 0; index < leaves; index++) {
    if (!detailed && index % 2 !== 0) continue;
    const leaf = rng.fork(`leaf/${index}`);
    const dry = isDry(shape, dryPhase, index, leaves);
    const pigment = pigments.leaf(leaf, dry, young);
    const heading = phase + index * GOLDEN_ANGLE + leaf.range(-0.3, 0.3);
    const root = add(ROOT, heading, leaf.range(0.008, 0.04));
    const height = shape.height * leaf.range(0.7, 1.05) * (young ? leaf.range(0.45, 0.7) : 1);
    const arch = height * (0.06 + 0.23 * shape.bend + (dry ? 0.12 : 0));
    const twist = leaf.range(-0.35, 0.35);
    ribbon(builder, cards ? CARD_SECTIONS : detailed ? FIVE_SECTIONS : [0, 0.68, 1], heading + Math.PI / 2, pigment, t => {
      const upper = Math.max(0, (t - 0.64) / 0.36);
      return {
        center: add(root, heading, height * 0.04 * t + arch * upper ** 1.5, height * t - arch * 0.24 * upper ** 2),
        halfWidth: t === 1 ? 0 : shape.width * 0.5 * (cards ? 1.35 : (0.74 + 0.26 * Math.sin(Math.PI * t)) * (1 - upper * 0.4)),
        twist: twist * t,
        tint: dry ? mix(pigment, brown, upper) : pigment,
      };
    });
  }

  if (!young) {
    const stalk = rng.fork("stalk");
    const height = shape.height * stalk.range(0.9, 1.15);
    const reach = height * (0.008 + 0.04 * shape.bend) * stalk.range(0.7, 1);
    const root = add(ROOT, phase, stalk.range(0.003, 0.016));
    const top = stem(builder, root, phase, reach, height, 0.004, detailed,
      pigments.leaf(stalk, dryPhase < (shape.dryBlades ?? 0), false), cards ? CARD_SECTIONS : undefined);
    const length = stalk.range(0.12, 0.22) * shape.height / 2;
    const radius = stalk.range(0.012, 0.018);
    const spikeBase = add(top, phase, -reach * length / height, -length);
    // A pair of crossed cards keeps the brown spike visible from any azimuth.
    if (cards) stem(builder, spikeBase, phase, reach * length / height, length, radius, false, pigments.head, CARD_SECTIONS);
    else tube(builder, detailed ? 8 : 4, phase, detailed ? [0, 0.09, 0.22, 0.84, 0.94, 1] : [0, 0.09, 0.94, 1], t => ({
      center: add(spikeBase, phase, reach * length / height * t, length * t),
      radius: t === 0 || t === 1 ? 0 : radius * (detailed && (t === 0.09 || t === 0.94) ? 0.72 : 1),
      tint: pigments.head,
      shade: 0.72 + 0.28 * Math.sin(Math.PI * t),
    }));
    const maleLength = stalk.range(0.08, 0.15);
    const straw = mix(pigments.dry, [0.35, 0.18, 0.06], 0.36);
    stem(builder, top, phase, maleLength * reach / height, maleLength, 0.0019, detailed, straw, cards ? CARD_SECTIONS : undefined);
  }
  return builder.build();
}

export function sedgeMesh(shape: WetlandShape, seed: number, lod: number): ProcMesh {
  const builder = new MeshBuilder();
  const rng = createStream(seed, "ple/sedge");
  const pigments = palette(shape, "#5a4630");
  const detailed = lod === 0;
  const phase = rng.range(0, TAU);
  const dryPhase = rng.next();
  const leaves = leafCount(shape, 9);
  for (let index = 0; index < leaves; index++) {
    if (!detailed && index % 2 !== 0) continue;
    const leaf = rng.fork(`leaf/${index}`);
    const young = isYoung(leaf, shape);
    const dry = isDry(shape, dryPhase, index, leaves);
    const pigment = pigments.leaf(leaf, dry, young);
    const heading = phase + index * GOLDEN_ANGLE + leaf.range(-0.3, 0.3);
    const root = add(ROOT, heading, leaf.range(0.009, 0.038));
    const length = shape.height * leaf.range(0.9, 1.4) * (young ? leaf.range(0.45, 0.7) : 1);
    const arch = 0.47 + 0.24 * shape.bend + (dry ? 0.1 : 0);
    const droop = 1.26 + 0.16 * shape.bend + (dry ? 0.11 : 0);
    ribbon(builder, detailed ? SIX_SECTIONS : THREE_SECTIONS, heading + Math.PI / 2, pigment, t => ({
      center: add(root, heading, length * arch * t ** 1.7, length * t * (1.94 - droop * t)),
      halfWidth: t === 0 || t === 1 ? 0 : shape.width * 0.5 * (1 - 0.65 * t),
    }), LEAF_CREASE);
  }

  for (let index = 0; index < shape.shoots; index++) {
    const culm = rng.fork(`culm/${index}`);
    if (isYoung(culm, shape)) continue;
    const dry = isDry(shape, dryPhase, index, shape.shoots);
    const heading = phase + index * GOLDEN_ANGLE + culm.range(-0.4, 0.4);
    const root = add(ROOT, heading, culm.range(0.009, 0.042));
    const height = shape.height * culm.range(0.95, 1.2);
    const reach = height * (0.04 + 0.19 * shape.bend) * culm.range(0.65, 1);
    stem(builder, root, heading, reach, height, shape.width * 0.19, detailed, pigments.leaf(culm, dry, false));
    const spikelets = culm.int(2, 4);
    for (let index = 0; index < (detailed ? spikelets : 1); index++) {
      const spikelet = culm.fork(`spikelet/${index}`);
      const base = stalkPoint(root, heading, reach, height, 1 - 0.057 * index);
      const direction = heading + (index % 2 === 0 ? 0.74 : -0.74) + spikelet.range(-0.22, 0.22);
      const size = shape.height * spikelet.range(0.035, 0.063);
      grain(builder, base, direction, size * 0.73, size * 0.47, shape.width * 0.47, pigments.head, true);
    }
  }
  return builder.build();
}

export function rushMesh(shape: WetlandShape, seed: number, lod: number): ProcMesh {
  const builder = new MeshBuilder();
  const rng = createStream(seed, "ple/rush");
  const pigments = palette(shape, "#7a5a34");
  const detailed = lod === 0;
  const phase = rng.range(0, TAU);
  const dryPhase = rng.next();
  const stems = leafCount(shape, 9);
  // Spread flowering stems across the tuft rather than selecting only its inner stems.
  const flowering = Math.min(shape.shoots, stems);
  const fertile = new Set(Array.from({ length: flowering }, (_, index) => Math.floor((index + 0.5) * stems / flowering)));
  for (let index = 0; index < stems; index++) {
    const shoot = rng.fork(String(index));
    const young = isYoung(shoot, shape);
    const dry = isDry(shape, dryPhase, index, stems);
    const pigment = pigments.leaf(shoot, dry, young);
    const outer = index / (stems - 1);
    const heading = phase + index * GOLDEN_ANGLE + shoot.range(-0.3, 0.3);
    const root = add(ROOT, heading, (0.006 + 0.039 * outer) * shoot.range(0.8, 1));
    const height = shape.height * shoot.range(0.75, 1.1) * (young ? shoot.range(0.45, 0.7) : 1);
    const reach = height * outer * (0.025 + 0.13 * shape.bend + (dry ? 0.025 : 0));
    const brownStart = shoot.range(0.8, 0.9);
    const center = (t: number) => add(root, heading, reach * t * t, height * t);
    const radius = (t: number) => t === 1 ? 0 : shape.width * 0.5 * (1 - 0.55 * t);
    const tint = (t: number) => mix(pigment, pigments.dry, Math.max(0, (t - brownStart) / (1 - brownStart)));
    if (detailed) {
      tube(builder, 4, heading, [0, 0.32, 0.62, brownStart, 1], t => ({
        center: center(t), radius: radius(t), tint: tint(t), shade: 0.43 + 0.57 * t,
      }));
    } else {
      for (const across of [heading, heading + Math.PI / 2]) {
        ribbon(builder, [0, brownStart, 1], across, pigment, t => ({
          center: center(t), halfWidth: radius(t), tint: tint(t),
        }));
      }
    }

    if (!young && fertile.has(index)) {
      const cluster = shoot.fork("cluster");
      const at = cluster.range(0.75, 0.85);
      const base = add(center(at), heading, radius(at) * 0.75);
      const grains = cluster.int(5, 9);
      const scale = shape.height / 0.9;
      for (let index = 0; index < (detailed ? grains : 1); index++) {
        const floret = cluster.fork(String(index));
        const direction = heading + (index === 0 ? 0 : floret.range(-1.25, 1.25));
        const reach = scale * (index === 0 ? 0.033 : floret.range(0.012, 0.026));
        const rise = scale * (index === 0 ? 0.012 : floret.range(0.004, 0.024));
        grain(builder, base, direction, reach, rise, scale * (detailed ? 0.003 : 0.008), pigments.head, detailed);
      }
    }
  }
  return builder.build();
}

export function irisMesh(shape: WetlandShape, seed: number, lod: number): ProcMesh {
  const builder = new FlowerMeshBuilder();
  const rng = createStream(seed, "ple/iris");
  const pigments = palette(shape, "#e0b81c");
  const detailed = lod === 0;
  const young = isYoung(rng, shape);
  const phase = rng.range(0, TAU);
  const dryPhase = rng.next();
  const leaves = leafCount(shape, 7);
  for (let index = 0; index < leaves; index++) {
    // Keep the central sword and the two outermost swords on opposite sides.
    if (!detailed && index !== 0 && index < leaves - 2) continue;
    const leaf = rng.fork(`leaf/${index}`);
    // Traverse the fan from one side to the other for the drying thresholds.
    const fanIndex = index % 2 === 0 ? index / 2 : leaves - 1 - (index - 1) / 2;
    const dry = isDry(shape, dryPhase, fanIndex, leaves);
    const pigment = pigments.leaf(leaf, dry, young);
    const heading = phase + index % 2 * Math.PI + leaf.range(-0.09, 0.09);
    const outer = index / (leaves - 1);
    const root = add(ROOT, heading, 0.004 + outer * 0.027);
    const height = shape.height * leaf.range(0.7, 1.05) * (young ? leaf.range(0.45, 0.7) : 1);
    const reach = height * (0.015 + outer * (0.28 + 0.38 * shape.bend + (dry ? 0.12 : 0)));
    const face = phase + Math.PI / 2;
    const crease: Vec3 = [0.14 * Math.cos(face), 0, 0.14 * Math.sin(face)];
    ribbon(builder, detailed ? SIX_SECTIONS : THREE_SECTIONS, heading, pigment, t => ({
      center: add(root, heading, reach * t ** 1.55, height * t),
      halfWidth: t === 1 ? 0 : shape.width * 0.5 * (0.46 + 1.55 * t) * (1 - t) ** 0.7,
      twist: -Math.atan2(1.55 * reach * t ** 0.55, height),
    }), crease);
  }

  if (!young) for (let index = 0; index < Math.min(2, shape.shoots); index++) {
    const shoot = rng.fork(`flower/${index}`);
    const heading = phase + Math.PI * index + shoot.range(-0.23, 0.23);
    const height = shape.height * shoot.range(0.85, 1.1);
    const root = add(ROOT, heading, shoot.range(0.01, 0.03));
    const top = stem(builder, root, heading, height * (0.025 + 0.075 * shape.bend), height,
      0.0038, detailed, pigments.leaf(shoot, false, false));
    const turn = shoot.range(0, TAU);
    builder.flower(shoot, () => {
      for (let index = 0; index < 3; index++) {
        const petal = shoot.fork(String(index));
        const angle = turn + index * TAU / 3;
        const length = petal.range(0.05, 0.07);
        ribbon(builder, detailed ? FOUR_SECTIONS : TWO_SECTIONS, angle + Math.PI / 2, pigments.head, t => ({
          center: add(top, angle, length * t, length * t * (0.43 - 0.85 * t)),
          halfWidth: t === 0 || t === 1 ? 0 : 0.015 * Math.sin(Math.PI * t) ** 0.65,
        }));
        if (detailed) {
          const facing = angle + Math.PI / 3;
          ribbon(builder, THREE_SECTIONS, facing + Math.PI / 2, pigments.head, t => ({
            center: add(top, facing, 0.013 * t * t, 0.029 * t),
            halfWidth: t === 0 || t === 1 ? 0 : 0.006 * Math.sin(Math.PI * t),
          }));
        }
      }
    });
  }
  return builder.build();
}

function marigoldLeaf(builder: MeshBuilder, top: Vec3, heading: number, radius: number,
  pigment: Vec3, detailed: boolean) {
  const notch = builder.addVertex(top, undefined, color(pigment, 0.45));
  const count = detailed ? 10 : 5;
  const rim = Array.from({ length: count }, (_, index) => {
    const angle = (2 * index / (count - 1) - 1) * Math.PI * 0.87;
    const reach = radius * (0.81 + 0.19 * Math.cos(angle * 2));
    return builder.addVertex(add(top, heading + angle, reach, radius * (0.14 - 0.13 * Math.cos(angle))),
      undefined, color(pigment, 0.77 + 0.17 * Math.cos(angle)));
  });
  for (let index = 1; index < count; index++) builder.addTriangle(notch, rim[index]!, rim[index - 1]!);
}

function marigoldFlower(builder: MeshBuilder, top: Vec3, heading: number, size: number,
  pigment: Vec3, detailed: boolean) {
  const tilt = Math.PI / 6;
  const point = (angle: number, radius: number, lift: number) => add(
    add(top, heading, Math.cos(angle) * radius * Math.cos(tilt) - lift * Math.sin(tilt),
      Math.cos(angle) * radius * Math.sin(tilt) + lift * Math.cos(tilt)),
    heading + Math.PI / 2, Math.sin(angle) * radius,
  );
  const angles = Array.from({ length: 5 }, (_, index) => index * TAU / 5);
  const petalTip = (angle: number) => point(angle, size, size * 0.31);
  if (!detailed) {
    const rim = angles.map(angle => builder.addVertex(petalTip(angle), undefined, color(pigment, 1)));
    for (let index = 1; index < 4; index++) builder.addTriangle(rim[0]!, rim[index + 1]!, rim[index]!);
    return;
  }
  for (const angle of angles) {
    const root = builder.addVertex(point(angle, size * 0.14, 0), undefined, color(pigment, 0.62));
    const rows = [[root]];
    for (const t of [0.49, 0.77]) {
      const spread = t === 0.49 ? 0.56 : 0.34;
      rows.push([-spread, spread].map(offset => builder.addVertex(
        point(angle + offset, size * t, size * t * t * 0.31), undefined, color(pigment, 0.75 + 0.25 * t))));
    }
    rows.push([builder.addVertex(petalTip(angle), undefined, color(pigment, 1))]);
    strip(builder, rows);
  }
  const centre = builder.addVertex(point(0, 0, size * 0.13), undefined, color([0.52, 0.29, 0.022], 1));
  const rim = angles.map(angle => builder.addVertex(
    point(angle, size * 0.23, size * 0.04), undefined, color([0.24, 0.24, 0.028], 1)));
  for (let index = 0; index < 5; index++) builder.addTriangle(centre, rim[(index + 1) % 5]!, rim[index]!);
}

export function horsetailMesh(shape: WetlandShape, seed: number, lod: number): ProcMesh {
  const builder = new MeshBuilder();
  const rng = createStream(seed, "pre/horsetail");
  const pigments = palette(shape, "#78714b");
  const detailed = lod === 0;
  const phase = rng.range(0, TAU);
  const dryPhase = rng.next();
  for (let index = 0; index < shape.shoots; index++) {
    const shoot = rng.fork(String(index));
    const heading = phase + index * GOLDEN_ANGLE;
    const young = isYoung(shoot, shape);
    const green = pigments.leaf(shoot, isDry(shape, dryPhase, index, shape.shoots), young);
    const root = add(ROOT, heading, shoot.range(0.01, 0.045));
    const height = shape.height * shoot.range(0.7, 1.08) * (young ? 0.65 : 1);
    const reach = height * shape.bend * shoot.range(0.24, 0.55);
    const radius = shape.width * shoot.range(0.34, 0.48);
    const nodes = [0.23, 0.37, 0.51, 0.65, 0.79];
    tube(builder, detailed ? 5 : 3, heading, [0, 0.12, ...nodes, 0.89, 1], t => ({
      center: stalkPoint(root, heading, reach, height, t), radius: t === 1 ? 0 : radius * (1 - 0.65 * t),
      tint: green, shade: 0.65 + 0.35 * t,
    }));
    for (const t of nodes) {
      const joint = stalkPoint(root, heading, reach, height, t);
      if (detailed) tube(builder, 5, heading, TWO_SECTIONS, u => ({
        center: add(joint, heading, 0, height * 0.028 * u), radius: radius * (1 - 0.65 * t) * (1.11 + 0.34 * u),
        tint: mix(green, pigments.head, 0.65), shade: 0.85,
      }));
      const branches = detailed ? 5 : 3;
      for (let branch = 0; branch < branches; branch++) {
        const angle = heading + branch * TAU / branches + t;
        const length = height * (1 - t) * shoot.range(0.17, 0.27);
        ribbon(builder, THREE_SECTIONS, angle + Math.PI / 2, green, u => ({
          center: add(joint, angle, length * u, length * (0.3 * u + 0.8 * u * u)),
          halfWidth: radius * (1 - u) * (detailed ? 0.55 : 0.8),
        }));
      }
    }
  }
  return builder.build();
}

export function butterburMesh(shape: WetlandShape, seed: number, lod: number): ProcMesh {
  const builder = new MeshBuilder();
  const rng = createStream(seed, "pre/butterbur");
  const pigments = palette(shape, "#698644");
  const detailed = lod === 0;
  const phase = rng.range(0, TAU);
  const dryPhase = rng.next();
  for (let index = 0; index < shape.shoots; index++) {
    const leaf = rng.fork(String(index));
    const heading = phase + index * GOLDEN_ANGLE;
    const young = isYoung(leaf, shape);
    const green = pigments.leaf(leaf, isDry(shape, dryPhase, index, shape.shoots), young);
    const height = shape.height * leaf.range(0.47, 1) * (young ? 0.7 : 1);
    const root = add(ROOT, heading, 0.016);
    const top = stem(builder, root, heading, height * (0.22 + 0.6 * shape.bend), height, 0.004, detailed, green);
    const radius = shape.width * leaf.range(1.5, 2.1) * (young ? 0.65 : 1);
    const centre = builder.addVertex(top, undefined, color(green, 0.62));
    const sections = detailed ? 16 : 8;
    let prior = centre;
    for (let point = 0; point <= sections; point++) {
      const angle = (point / sections - 0.5) * TAU * 0.87;
      const reach = radius * (0.75 + 0.25 * Math.cos(angle * 1.65)) * (point % 2 ? 1 : 0.91);
      const lift = radius * (0.12 - 0.22 * Math.cos(angle) + (point % 2 ? 0.07 : 0));
      const edge = builder.addVertex(add(top, heading + angle, reach, lift), undefined, color(green, 0.84 + 0.1 * Math.cos(angle)));
      if (point > 0) builder.addTriangle(centre, edge, prior);
      prior = edge;
    }
  }
  return builder.build();
}

export function waterMintMesh(shape: WetlandShape, seed: number, lod: number): ProcMesh {
  const builder = new FlowerMeshBuilder();
  const rng = createStream(seed, "pre/water-mint");
  const pigments = palette(shape, "#bc94c6");
  const detailed = lod === 0;
  const phase = rng.range(0, TAU);
  const dryPhase = rng.next();
  for (let index = 0; index < shape.shoots; index++) {
    const shoot = rng.fork(String(index));
    const heading = phase + index * GOLDEN_ANGLE;
    const young = isYoung(shoot, shape), dry = isDry(shape, dryPhase, index, shape.shoots);
    const green = pigments.leaf(shoot, dry, young);
    const root = add(ROOT, heading, 0.022);
    const height = shape.height * shoot.range(0.72, 1.05) * (young ? 0.65 : 1);
    const reach = height * (0.06 + 0.23 * shape.bend);
    const leafNodes = [0.31, 0.52, 0.73];
    const flowerNodes = [0.85, 1];
    stem(builder, root, heading, reach, height, 0.0029, detailed, green, [0, ...leafNodes, ...flowerNodes]);
    for (const t of leafNodes) for (const side of [0, Math.PI]) {
      const base = stalkPoint(root, heading, reach, height, t);
      const angle = heading + t * TAU + side;
      const length = shape.width * (2.7 - t);
      ribbon(builder, detailed ? FOUR_SECTIONS : TWO_SECTIONS, angle + Math.PI / 2, green, u => ({
        center: add(base, angle, length * u, length * u * (0.52 - 0.47 * u)),
        halfWidth: u === 1 ? 0 : length * 0.29 * Math.sin(Math.PI * u),
      }), detailed ? LEAF_CREASE : undefined);
    }
    if (young || dry) continue;
    for (const t of flowerNodes) builder.flower(shoot.fork(`head/${t}`), () => {
      const base = stalkPoint(root, heading, reach, height, t);
      const size = shape.width * (t === 1 ? 0.68 : 0.51);
      tube(builder, detailed ? 8 : 5, heading, FOUR_SECTIONS, u => ({
        center: add(base, heading, 0, size * (u - 0.36)), radius: u === 1 ? 0 : size * Math.sin(Math.PI * u),
        tint: pigments.head, shade: 0.6 + 0.4 * u,
      }));
      if (detailed) for (let floret = 0; floret < 8; floret++) {
        const angle = heading + floret * GOLDEN_ANGLE;
        const lift = size * shoot.range(-0.28, 0.4);
        grain(builder, add(base, angle, size * 0.48, lift), angle, size * 0.65, size * 0.38, size * 0.2, pigments.head, false);
      }
    });
  }
  return builder.build();
}

export function marshMarigoldMesh(shape: WetlandShape, seed: number, lod: number): ProcMesh {
  const builder = new FlowerMeshBuilder();
  const rng = createStream(seed, "ple/marsh-marigold");
  const pigments = palette(shape, "#f0c419");
  const detailed = lod === 0;
  const young = isYoung(rng, shape);
  const phase = rng.range(0, TAU);
  const dryPhase = rng.next();
  const leaves = shape.shoots * 2;
  for (let index = 0; index < leaves; index++) {
    const leaf = rng.fork(`leaf/${index}`);
    const dry = isDry(shape, dryPhase, index, leaves);
    const pigment = pigments.leaf(leaf, dry, young);
    const heading = phase + index * GOLDEN_ANGLE + leaf.range(-0.24, 0.24);
    const height = shape.height * leaf.range(0.35, 0.75) * (young ? leaf.range(0.45, 0.7) : 1);
    const root = add(ROOT, heading, leaf.range(0.005, 0.024));
    const reach = height * leaf.range(0.4, 0.7) * (0.8 + 0.4 * shape.bend + (dry ? 0.3 : 0));
    const top = stem(builder, root, heading, reach, height, 0.0018, detailed, pigment);
    const radius = shape.width * leaf.range(1.6, 2.4);
    marigoldLeaf(builder, top, heading, radius, pigment, detailed);
  }

  if (!young) for (let index = 0; index < shape.shoots; index++) {
    const shoot = rng.fork(`flower/${index}`);
    const heading = phase + index * TAU / shape.shoots + shoot.range(-0.29, 0.29);
    const root = add(ROOT, heading, shoot.range(0.004, 0.02));
    const height = shape.height * shoot.range(0.8, 1);
    const top = stem(builder, root, heading, height * (0.13 + 0.21 * shape.bend), height,
      0.0019, detailed, pigments.leaf(shoot, false, false));
    const size = shape.width * shoot.range(0.73, 1.06);
    builder.flower(shoot, () => marigoldFlower(builder, top, heading, size, pigments.head, detailed));
  }
  return builder.build();
}
