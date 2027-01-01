// Vegetable beds (PSL.14c): one mesh is the whole 4 × 2 m bed in a house garden, so a garden costs one
// plant. The rows run along local X; roots and canes go below the ground, which may lie a little under
// the bed's plane. A plant's leaves carry one opening threshold in COLOR_0.a, like a flower: the
// response's Blossom season empties the bed in winter and the bean canes stay.

import { add, color, strip, type HerbShape } from "./grassHerbs.ts";
import { herbWind } from "./grassHerbPatch.ts";
import { palette, type WetlandShape } from "./grassWetland.ts";
import { MeshBuilder, type ProcMesh } from "./mesh.ts";
import { createStream, type RandomStream } from "./random.ts";
import type { Vec3 } from "./vector.ts";

export const GARDEN_FORMS = ["bed-cabbage", "bed-beans", "bed-leeks"] as const;
export type GardenForm = (typeof GARDEN_FORMS)[number];
export const isGardenForm = (form: string | undefined): form is GardenForm =>
  (GARDEN_FORMS as readonly (string | undefined)[]).includes(form);

/** Length along local X and width along local Z, metres. */
export const GARDEN_BED_SIZE = [4, 2] as const;
/** How far roots and canes go below the bed's plane. */
const ROOT_DEPTH = 0.1;
const TAU = 2 * Math.PI;

type GardenShape = Omit<WetlandShape, keyof HerbShape | "tone"> & Pick<HerbShape, "height" | "width" | "bend">;
export interface GardenLod { readonly mesh: ProcMesh; readonly wind: Float32Array }

/** Writes the opening threshold of the plant being drawn and its wind weights. */
class GardenBuilder extends MeshBuilder {
  readonly wind: number[] = [];
  private readonly height: number;
  private phase = 0;
  private threshold = 1;

  constructor(height: number) {
    super();
    this.height = height;
  }

  plant(rng: RandomStream): void {
    this.phase = rng.fork("wind").next();
    this.threshold = rng.fork("season").range(0.1, 0.8);
  }

  /** Wood stands all year and never sways. */
  fixed(draw: () => void): void {
    const { phase, threshold } = this;
    this.phase = -1;
    this.threshold = 1;
    draw();
    this.phase = phase;
    this.threshold = threshold;
  }

  override addVertex(position: Vec3, normal?: Vec3, rgba?: readonly [number, number, number, number]): number {
    this.wind.push(...(this.phase < 0 ? [0, 0, 0, 0] : herbWind(position[1], this.height, this.phase)));
    const [r, g, b] = rgba ?? [1, 1, 1];
    return super.addVertex(position, normal, [r, g, b, this.threshold]);
  }
}

/** Row and column places over the bed, the same in both LODs. */
function rows(rowCount: number, across: number, spacing: number, rng: RandomStream, jitter: number) {
  const length = GARDEN_BED_SIZE[0] - 0.4, count = Math.floor(length / spacing);
  return Array.from({ length: rowCount }, (_, row) => Array.from({ length: count }, (_, index) => {
    const plant = rng.fork(`${row}/${index}`);
    const stagger = row % 2 === 0 ? 0.25 : 0.75;
    return {
      plant,
      x: ((index + stagger) / count - 0.5) * length + plant.range(-jitter, jitter),
      z: (row - (rowCount - 1) / 2) * across + plant.range(-jitter, jitter),
    };
  })).flat();
}

/** A broad cupped leaf: rises at `rise`, arches over by `curl` and lifts its edges. */
function cabbageLeaf(builder: MeshBuilder, root: Vec3, heading: number, length: number, halfWidth: number, rise: number,
  curl: number, cup: number, pigment: Vec3, rib: Vec3, detailed: boolean, ruffle: number) {
  const sections = detailed ? [0, 0.3, 0.62, 0.86, 1] : [0, 0.55, 1];
  strip(builder, sections.map((t, at) => {
    const center = add(root, heading, length * (Math.cos(rise) * t + 0.12 * curl * t * t), length * (Math.sin(rise) * t - curl * t ** 2.4));
    const half = halfWidth * (t === 0 ? 0.16 : t === 1 ? 0.5 : Math.sin(Math.PI * (0.12 + 0.72 * t)) ** 0.7);
    return (detailed ? [-1, 0, 1] : [-1, 1]).map((side) => builder.addVertex(
      add(center, heading + Math.PI / 2, side * half, Math.abs(side) * (cup * half + (at % 2 === 0 ? ruffle : -ruffle) * side)), undefined,
      color(side === 0 ? rib : pigment, side === 0 ? 0.72 + 0.3 * t : 0.5 + 0.55 * t)));
  }));
}

function cabbages(shape: GardenShape, seed: number, detailed: boolean, tone: number): GardenBuilder {
  const builder = new GardenBuilder(shape.height), stream = createStream(seed, "psl14/cabbage");
  const { leaf, head } = palette({ ...shape, shoots: 1, tone }, "#a9c78a");
  for (const { plant, x, z } of rows(3, 0.6, 0.45, stream, 0.035)) {
    builder.plant(plant);
    const size = shape.height * plant.range(0.82, 1.12), turn = plant.range(0, TAU);
    const pigment = leaf(plant, false, false), rib: Vec3 = [pigment[0] * 1.5, pigment[1] * 1.32, pigment[2] * 1.5];
    const inner: Vec3 = [(pigment[0] + head[0]) / 2, (pigment[1] + head[1]) / 2, (pigment[2] + head[2]) / 2];
    if (detailed) for (let side = 0; side < 3; side++) {
      const at = (k: number, y: number) => builder.addVertex(add([x, y, z], turn + k * TAU / 3, 0.022), undefined, color(head, 0.35));
      strip(builder, [[at(side + 1, -ROOT_DEPTH), at(side, -ROOT_DEPTH)], [at(side + 1, 0.06), at(side, 0.06)]]);
    }
    const outer = detailed ? 8 : 5;
    for (let index = 0; index < outer; index++) {
      const at = plant.fork(`outer/${index}`), heading = turn + (index + at.range(-0.2, 0.2)) * TAU / outer;
      cabbageLeaf(builder, [x, 0.03, z], heading, size * at.range(0.78, 0.98), size * at.range(0.34, 0.44) * (detailed ? 1 : 1.3),
        at.range(0.45, 0.8), at.range(0.25, 0.5), 0.35, pigment, rib, detailed, size * 0.03);
    }
    if (detailed) for (let index = 0; index < 5; index++) {
      const at = plant.fork(`inner/${index}`), heading = turn + 0.4 + index * TAU / 5;
      cabbageLeaf(builder, [x, 0.05, z], heading, size * at.range(0.68, 0.8), size * 0.34, at.range(1.02, 1.2), at.range(0.02, 0.1), 0.7, inner, rib, true, 0);
    }
    // The heart: a low dome of pale leaves.
    const radius = size * 0.3, sides = detailed ? 7 : 5, levels = detailed ? [0, 0.5, 0.9] : [0.15, 0.8];
    const top = builder.addVertex([x, 0.06 + radius * 1.9, z], undefined, color(head, 1));
    let below: number[] | undefined;
    for (const level of levels) {
      const ring = Array.from({ length: sides }, (_, k) => builder.addVertex(
        add([x, 0.06 + radius * (0.4 + 1.4 * level), z], turn + k * TAU / sides, radius * Math.sqrt(1 - (level * 0.92) ** 2)), undefined, color(head, 0.55 + 0.42 * level)));
      if (below) for (let k = 0; k < sides; k++) {
        const next = (k + 1) % sides;
        builder.addTriangle(below[k]!, ring[k]!, below[next]!);
        builder.addTriangle(below[next]!, ring[k]!, ring[next]!);
      }
      below = ring;
    }
    for (let k = 0; k < sides; k++) builder.addTriangle(below![k]!, top, below![(k + 1) % sides]!);
  }
  return builder;
}

function leeks(shape: GardenShape, seed: number, detailed: boolean, tone: number): GardenBuilder {
  const builder = new GardenBuilder(shape.height), stream = createStream(seed, "psl14/leek");
  const { leaf, head, dry } = palette({ ...shape, shoots: 1, tone }, "#dfe6c8");
  for (const { plant, x, z } of rows(4, 0.44, 0.19, stream, 0.02)) {
    builder.plant(plant);
    const size = shape.height * plant.range(0.78, 1.12), turn = plant.range(-0.35, 0.35), pigment = leaf(plant, false, false);
    const shank = size * 0.24, radius = 0.014;
    if (detailed) for (let side = 0; side < 3; side++) {
      const at = (k: number, y: number, shade: number) => builder.addVertex(add([x, y, z], turn + k * TAU / 3, radius), undefined, color(head, shade));
      strip(builder, [[at(side + 1, -ROOT_DEPTH, 0.5), at(side, -ROOT_DEPTH, 0.5)], [at(side + 1, shank, 0.8), at(side, shank, 0.8)]]);
    }
    // Leaves leave the shank in two opposite ranks, across the row.
    const count = detailed ? 6 : 3;
    for (let index = 0; index < count; index++) {
      const at = plant.fork(String(index)), order = index / (count - 1);
      const heading = Math.PI / 2 + turn + (index % 2) * Math.PI + at.range(-0.25, 0.25);
      const tall = size * (0.62 + 0.38 * order) * at.range(0.92, 1.06) - shank, reach = size * shape.bend * (0.75 - 0.5 * order) * at.range(0.8, 1.2);
      const withered = index === 0 && at.next() < (shape.dryBlades ?? 0), tint = withered ? dry : pigment;
      const root: Vec3 = [x, shank * (0.8 + 0.2 * order), z], half = shape.width * 0.5 * (detailed ? 1 : 1.7) * at.range(0.85, 1.15);
      strip(builder, (detailed ? [0, 0.4, 0.75, 1] : [0, 0.6, 1]).map((t) => {
        const center = add(root, heading, reach * t ** 1.5, tall * (t - 0.34 * shape.bend * (1.3 - order) * t ** 3));
        const shade = 0.5 + 0.5 * t;
        if (t === 1) return [builder.addVertex(center, undefined, color(tint, shade))];
        return (detailed ? [-1, 0, 1] : [-1, 1]).map((side) => builder.addVertex(
          add(center, heading + Math.PI / 2, side * half * (1 - 0.35 * t), Math.abs(side) * half * 0.55), undefined, color(tint, side === 0 ? shade * 0.8 : shade)));
      }));
    }
  }
  return builder;
}

/** Canes in pairs that meet over the middle of the bed, a ridge cane on top, and a vine up each. */
function beans(shape: GardenShape, seed: number, detailed: boolean, tone: number): GardenBuilder {
  const builder = new GardenBuilder(shape.height), stream = createStream(seed, "psl14/beans");
  const { leaf, head } = palette({ ...shape, shoots: 1, tone }, "#8fae55");
  const pairs = 7, length = GARDEN_BED_SIZE[0] - 0.5, foot = 0.56, wood: Vec3 = [0.235, 0.165, 0.098];
  const cane = (from: Vec3, to: Vec3, radius: number, shade: number) => {
    const sides = detailed ? 4 : 3, along: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const level = Math.abs(along[0]) > Math.abs(along[1]);
    const ring = (at: Vec3) => Array.from({ length: sides }, (_, k) => {
      const a = k * TAU / sides, u = Math.cos(a) * radius, v = Math.sin(a) * radius;
      return builder.addVertex(level ? [at[0], at[1] + u, at[2] + v] : [at[0] + u, at[1], at[2] + v], undefined, color(wood, shade));
    });
    const bottom = ring(from), top = ring(to);
    for (let k = 0; k < sides; k++) {
      const next = (k + 1) % sides;
      builder.addTriangle(bottom[k]!, top[k]!, bottom[next]!);
      builder.addTriangle(bottom[next]!, top[k]!, top[next]!);
    }
  };
  const ridge = shape.height * 0.93;
  builder.fixed(() => cane([-length / 2 - 0.12, ridge, 0], [length / 2 + 0.12, ridge, 0], 0.013, 0.9));
  for (let pair = 0; pair < pairs; pair++) for (const side of [-1, 1]) {
    const plant = stream.fork(`${pair}/${side}`);
    const x = ((pair + 0.5) / pairs - 0.5) * length + plant.range(-0.05, 0.05), lean = plant.range(-0.07, 0.07);
    const point = (y: number): Vec3 => [x + lean * y / ridge, y, side * foot * (1 - y / ridge)];
    builder.fixed(() => cane(point(-ROOT_DEPTH - 0.05), point(shape.height), 0.012, plant.range(0.75, 1.1)));
    builder.plant(plant);
    const reach = ridge * plant.range(0.86, 1.04), count = detailed ? 60 : 20;
    const pigment = leaf(plant, false, false);
    for (let index = 0; index < count; index++) {
      const at = plant.fork(`leaf/${index}`), t = (index + at.next()) / count;
      const y = 0.08 + (reach - 0.08) * t ** 0.92, heading = index * 2.39996 + at.range(-0.4, 0.4);
      // The vine spreads along the row lower down and narrows to the tip.
      const spread = (0.22 - 0.1 * t) * Math.sqrt(at.next()) + 0.02, middle = point(y);
      const stalk: Vec3 = [middle[0] + Math.cos(heading) * spread * 1.35, y, middle[2] + Math.sin(heading) * spread * 0.8];
      const size = shape.width * at.range(0.8, 1.2) * (1.15 - 0.4 * t) * (detailed ? 1 : 2.3), shade = at.range(0.72, 1.12) * (0.72 + 0.28 * Math.min(1, spread / 0.14));
      for (let leaflet = 0; leaflet < (detailed ? 3 : 1); leaflet++) {
        const angle = heading + (detailed ? (leaflet - 1) * 1.5 : 0), drop = at.range(0.25, 0.75);
        const row = (along: number, half: number, lift: number) => [-1, 1].map((edge) => builder.addVertex(
          add(add(stalk, angle, size * along, -drop * size * along + lift), angle + Math.PI / 2, edge * half * size), undefined, color(pigment, shade * (edge < 0 ? 0.88 : 1.06))));
        strip(builder, [
          [builder.addVertex(stalk, undefined, color(pigment, shade * 0.8))], row(0.5, 0.52, 0.06 * size),
          [builder.addVertex(add(stalk, angle, size * 1.3, -drop * size * 1.45), undefined, color(pigment, shade * 1.05))],
        ]);
      }
    }
    if (detailed) for (let pod = 0; pod < 7; pod++) {
      const at = plant.fork(`pod/${pod}`), y = reach * at.range(0.25, 0.8), middle = point(y), angle = at.range(0, TAU), long = at.range(0.1, 0.15);
      const from = add([middle[0] + at.range(-0.12, 0.12), y, middle[2]], side * Math.PI / 2 + at.range(-0.8, 0.8), at.range(0.08, 0.16));
      strip(builder, [0, 0.5, 1].map((t) => t === 1 ? [builder.addVertex(add(from, angle, 0.02, -long), undefined, color(head, 0.8))]
        : [-1, 1].map((edge) => builder.addVertex(add(add(from, angle, 0.02 * t, -long * t), angle + Math.PI / 2, edge * 0.007), undefined, color(head, 0.95)))));
    }
  }
  return builder;
}

const PLANTS = { "bed-cabbage": cabbages, "bed-beans": beans, "bed-leeks": leeks };

/** The plant's full mesh and a coarse one, with the same plants in the same places. */
export function gardenLods(form: GardenForm, shape: GardenShape, seed: number, tone: number): readonly [GardenLod, GardenLod] {
  const lod = (detailed: boolean): GardenLod => {
    const builder = PLANTS[form](shape, seed, detailed, tone);
    return { mesh: builder.build(), wind: new Float32Array(builder.wind) };
  };
  return [lod(true), lod(false)];
}
