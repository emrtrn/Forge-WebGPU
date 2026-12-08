import { herbWind } from "./grassHerbPatch.ts";
import { MeshBuilder, type ProcMesh } from "./mesh.ts";
import { createStream } from "./random.ts";
import { srgbTriple } from "./recipeOutput.ts";
import type { Vec3 } from "./vector.ts";

export interface FrondShape {
  readonly height: number;
  readonly length: number;
  readonly width: number;
  readonly fronds: number;
  readonly leafletPairs: number;
  readonly leafColor: string | null;
}

interface FrondLod {
  readonly mesh: ProcMesh;
  readonly wind: Float32Array;
}

const TAU = 2 * Math.PI;
const LEAF_START = 0.19;
const LEAF_END = 0.93;

export const frondSway = (height: number) => ({ amplitude: height * 0.16, frequency: 0.72 });

/** A radial crown with a tapered rachis and swept, paired leaflets. Both LODs retain every frond and its curve. */
export function generateFronds(shape: FrondShape, seed: number): readonly [FrondLod, FrondLod] {
  const stream = createStream(seed, "frond");
  const heading = stream.range(0, TAU);
  const phase = stream.next();
  const color = srgbTriple(shape.leafColor ?? "#66893e").map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const count = Math.round(shape.fronds);
  const pairs = Math.round(shape.leafletPairs);
  const fronds = Array.from({ length: count }, (_, i) => {
    const rng = stream.fork(String(i));
    const angle = heading + (i + rng.range(-0.28, 0.28)) * TAU / count;
    return {
      forward: Math.cos(angle), side: Math.sin(angle),
      length: shape.length * rng.range(0.79, 1.11), height: shape.height * rng.range(0.72, 1.12),
      droop: rng.range(0.28, 0.65), tone: rng.range(0.8, 1.16),
    };
  });

  function build(pairCount: number, detailed: boolean): FrondLod {
    const builder = new MeshBuilder();
    const wind: number[] = [];
    const step = (LEAF_END - LEAF_START) / pairCount;
    for (const frond of fronds) {
      const point = (t: number, across: number, lift: number): Vec3 => {
        const reach = frond.length * (0.78 * t + 0.22 * t * t);
        const y = frond.height * (Math.sin(Math.PI * t * 0.73) - frond.droop * t ** 3) + lift;
        return [reach * frond.forward - across * frond.side, y, reach * frond.side + across * frond.forward];
      };
      const vertex = (t: number, across: number, lift: number, value: number): number => {
        const p = point(t, across, lift);
        const tone = value * frond.tone;
        wind.push(...herbWind(p[1], shape.height, phase));
        return builder.addVertex(p, undefined, [Math.min(1, color[0]! * tone), Math.min(1, color[1]! * tone), Math.min(1, color[2]! * tone), 1]);
      };
      const stem = (t: number): [number, number] => {
        const halfWidth = frond.length * 0.012 * (1 - 0.88 * t);
        return [vertex(t, halfWidth, 0, 0.85), vertex(t, -halfWidth, 0, 0.85)];
      };
      let [left, right] = stem(0);
      const advanceStem = (t: number): void => {
        const [nextLeft, nextRight] = stem(t);
        builder.addTriangle(left, nextLeft, right);
        builder.addTriangle(nextLeft, nextRight, right);
        [left, right] = [nextLeft, nextRight];
      };
      advanceStem(LEAF_START);
      for (let pair = 0; pair < pairCount; pair++) {
        const t = LEAF_START + pair * step;
        const envelope = Math.sin(Math.PI * t ** 0.71) * (1 - 0.36 * t);
        const spread = frond.length * shape.width * envelope;
        // A very wide, low frond still holds its leaflets above the root plane.
        const relief = Math.min(spread, frond.height * 0.45);
        const sweep = Math.min(0.13 + 0.25 * step, (1 - t) * 0.85);
        for (const side of [-1, 1]) {
          const base = side > 0 ? left : right;
          const leading = vertex(t + sweep * 0.17, side * spread * 0.52, 0, 0.95);
          const tip = vertex(t + sweep, side * spread, -relief * 0.13, 1.12);
          const trailing = vertex(t + sweep * 0.57 + step * 0.36, side * spread * 0.53, -relief * 0.04, 0.81);
          const triangle = (a: number, b: number, c: number): void => {
            if (side > 0) builder.addTriangle(a, b, c);
            else builder.addTriangle(a, c, b);
          };
          if (detailed) {
            const ridge = vertex(t + sweep * 0.41 + step * 0.13, side * spread * 0.51, relief * 0.13, 1.2);
            triangle(base, leading, ridge);
            triangle(leading, tip, ridge);
            triangle(tip, trailing, ridge);
            triangle(trailing, base, ridge);
          } else {
            triangle(base, leading, tip);
            triangle(base, tip, trailing);
          }
        }
        advanceStem(LEAF_START + (pair + 1) * step);
      }
      builder.addTriangle(left, vertex(1, 0, 0, 1.1), right);
    }
    return { mesh: builder.build(), wind: Float32Array.from(wind) };
  }

  return [build(pairs, true), build(Math.ceil(pairs / 2), false)];
}
