import { MeshBuilder } from "./mesh.ts";
import { generateGrassClump, type GrassClumpShape } from "./grassClump.ts";
import { generateHerbPatch, herbWind } from "./grassHerbPatch.ts";
import { bellflowerMesh, cloverMesh, cropSeedHeadMesh, rosetteMesh, strawHeadMesh, umbelMesh, yellowFlowerMesh, type CropStage } from "./grassHerbs.ts";
import { createStream } from "./random.ts";
import type { Vec3 } from "./vector.ts";

export interface GrassShape extends GrassClumpShape {
  readonly form?: "ribbon" | "ground-mat" | "clump" | keyof typeof HERBS;
  readonly height: number;
  readonly width: number;
  readonly bend: number;
  readonly bladeCount: number;
  readonly shoots?: number;
  readonly patchPlants?: number;
  readonly cropStage?: "none" | CropStage;
}

const FULL_SECTIONS = [0, 0.22, 0.46, 0.68, 0.85];
const COARSE_SECTIONS = [0, 0.57];
const MAT_SECTIONS = [0, 0.43, 0.77];
const HERBS = {
  clover: cloverMesh, wildflower: yellowFlowerMesh, "seed-head": strawHeadMesh,
  rosette: rosetteMesh, bellflower: bellflowerMesh, umbel: umbelMesh,
};
const SWAY = {
  ribbon: 0.38, clump: 0.3, "ground-mat": 0.24, clover: 0.18, wildflower: 0.23, "seed-head": 0.21,
  rosette: 0.13, bellflower: 0.22, umbel: 0.26,
};

export const grassSwayAmplitude = ({ form, height }: Pick<GrassShape, "form" | "height">): number => height * SWAY[form ?? "ribbon"];

export function grassCropStage({ form, cropStage }: Pick<GrassShape, "form" | "cropStage">): CropStage | undefined {
  return form === "seed-head" && cropStage !== "none" ? cropStage : undefined;
}

function generateHerb(shape: GrassShape, seed: number, form: keyof typeof HERBS) {
  const inputs = { ...shape, shoots: Math.round(shape.shoots ?? 3) };
  const stage = grassCropStage(shape);
  const makeMesh: typeof HERBS[typeof form] = stage ? (inputs, seed, lod) => cropSeedHeadMesh(inputs, seed, lod, stage) : HERBS[form];
  const count = Math.min(12, Math.round(shape.patchPlants ?? 1));
  if (count > 1) return generateHerbPatch(inputs, seed, count, makeMesh, stage ? [1500, 200] : undefined);
  const phase = createStream(seed, "herb/wind").next();
  const lod = (index: number) => {
    const mesh = makeMesh(inputs, seed, index);
    const wind = new Float32Array(mesh.positions.length / 3 * 4);
    for (let vertex = 0; vertex < mesh.positions.length / 3; vertex++) {
      wind.set(herbWind(mesh.positions[3 * vertex + 1]!, shape.height, phase), vertex * 4);
    }
    return { mesh, wind };
  };
  return [lod(0), lod(1)] as const;
}

/**
 * Grass ribbons or flowering shoots sharing a root zone and a lower-detail silhouette; a clump spreads many
 * tufts over a footprint, `tone` (0..1, `clumpTone`) placing it in its recipe's colour range.
 */
export function generateGrass(shape: GrassShape, seed: number, tone = 0) {
  if (shape.form === "clump") return generateGrassClump(shape, seed, tone);
  if (shape.form && shape.form !== "ribbon" && shape.form !== "ground-mat") return generateHerb(shape, seed, shape.form);
  const mat = shape.form === "ground-mat";
  const stream = createStream(seed, "grass");
  const direction = stream.range(0, Math.PI * 2);
  const count = Math.round(shape.bladeCount);
  const blades = Array.from({ length: count }, (_, index) => {
    const rng = stream.fork(String(index));
    const angle = direction + (index + rng.range(-0.38, 0.38)) * (Math.PI * 2 / count);
    const height = shape.height * rng.range(0.62, 1.15);
    return {
      angle, height, width: shape.width * rng.range(0.69, 1.16),
      reach: shape.bend * height * rng.range(0.42, 1.35),
      root: mat ? shape.height * rng.range(0.2, 1.85) : shape.width * rng.range(0.05, 0.75),
      droop: shape.bend * rng.range(0.12, 0.52),
      phase: rng.next(), shade: rng.range(0.70, 1.23),
    };
  });

  const coarseCount = Math.min(count, mat ? 5 : 6);
  const coarse = Array.from({ length: coarseCount }, (_, i) => blades[Math.floor(i * count / coarseCount)]!);
  function build(selected: typeof blades, sections: number[]) {
    const builder = new MeshBuilder(), wind: number[] = [];
    // Coarse ribbons recover part of the area of the omitted blades.
    const widthScale = selected === blades ? 1 : Math.min(1.9, count / coarseCount * 1.08);
    for (const blade of selected) {
      const x = Math.cos(blade.angle), z = Math.sin(blade.angle);
      const vertex = (t: number, side: number) => {
        const radial = blade.root + blade.reach * t ** 1.8;
        const across = side * blade.width * widthScale * (0.38 + 1.35 * t) * (1 - t) ** 0.82 * 0.5;
        const y = blade.height * (t - blade.droop * t ** 3);
        const position: Vec3 = [x * radial - z * across, y, z * radial + x * across];
        const shade = blade.shade;
        wind.push(t * t, 0.32 * t * t, blade.phase, 0.15 * t ** 3);
        return builder.addVertex(position, undefined, [
          shade * (0.055 + 0.13 * t), shade * (0.097 + 0.21 * t), shade * (0.018 + 0.039 * t), 1,
        ]);
      };
      let left = vertex(0, -1), right = vertex(0, 1);
      for (const t of sections.slice(1)) {
        const nextLeft = vertex(t, -1), nextRight = vertex(t, 1);
        builder.addTriangle(left, nextLeft, right);
        builder.addTriangle(right, nextLeft, nextRight);
        left = nextLeft;
        right = nextRight;
      }
      builder.addTriangle(left, vertex(1, 0), right);
    }
    return { mesh: builder.build(), wind: new Float32Array(wind) };
  }
  return [build(blades, mat ? MAT_SECTIONS : FULL_SECTIONS), build(coarse, COARSE_SECTIONS)] as const;
}
