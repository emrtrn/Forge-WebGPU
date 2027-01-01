import { MeshBuilder, type ProcMesh } from "./mesh.ts";
import { generateGrassClump, type GrassClumpShape } from "./grassClump.ts";
import { generateHerbPatch, herbWind } from "./grassHerbPatch.ts";
import { bellflowerMesh, cloverMesh, cropSeedHeadMesh, rosetteMesh, strawHeadMesh, umbelMesh, yellowFlowerMesh, type CropStage } from "./grassHerbs.ts";
import {
  butterburMesh, cattailMesh, horsetailMesh, irisMesh, marshMarigoldMesh, reedMesh, rushMesh, sedgeMesh,
  waterMintMesh, type WetlandShape,
} from "./grassWetland.ts";
import { floatingMeshes, isFloatingForm, waterLilyMesh, type FloatingForm } from "./grassFloating.ts";
import { gardenLods, isGardenForm, type GardenForm } from "./grassGarden.ts";
import { isSubmergedForm, submergedMeshes, type SubmergedForm } from "./grassSubmerged.ts";
import { createStream } from "./random.ts";
import { streamForms } from "./grassStream.ts";
import type { Vec3 } from "./vector.ts";

type HerbForm = keyof typeof HERBS;
type HerbClumpForm = `${HerbForm}-clump`;

export interface GrassShape extends GrassClumpShape {
  readonly form?: "ribbon" | "ground-mat" | "clump" | HerbForm | HerbClumpForm | FloatingForm | SubmergedForm | GardenForm;
  readonly height: number;
  readonly width: number;
  readonly bend: number;
  readonly bladeCount: number;
  readonly shoots?: number;
  readonly patchPlants?: number;
  readonly cropStage?: "none" | CropStage;
  /** A herb clump's leafy base: its height as a share of `height`. */
  readonly baseHeight?: number;
  /** Wetland forms (PLE-02): head / flower colour, sRGB `#rrggbb`, and the share of young shoots without one. */
  readonly headColor?: string;
  readonly youngShoots?: number;
}

/** One LOD: the plants, and under a herb clump its leafy base (one-sided, both windings, as a grass clump). */
export interface GrassLod {
  readonly mesh: ProcMesh;
  readonly wind: Float32Array;
  readonly base?: { readonly mesh: ProcMesh; readonly wind: Float32Array };
}

const FULL_SECTIONS = [0, 0.22, 0.46, 0.68, 0.85];
const COARSE_SECTIONS = [0, 0.57];
const MAT_SECTIONS = [0, 0.43, 0.77];
const HERBS = {
  ...streamForms,
  clover: cloverMesh, wildflower: yellowFlowerMesh, "seed-head": strawHeadMesh,
  rosette: rosetteMesh, bellflower: bellflowerMesh, umbel: umbelMesh,
  // Lake shore and shallow water (PLE-02): one rhizome node each, grown as a stand with Plants per Patch.
  reed: reedMesh, cattail: cattailMesh, sedge: sedgeMesh, rush: rushMesh, iris: irisMesh, "marsh-marigold": marshMarigoldMesh,
  horsetail: horsetailMesh, butterbur: butterburMesh, "water-mint": waterMintMesh,
};
const SWAY = {
  ribbon: 0.38, clump: 0.3, "ground-mat": 0.24, clover: 0.18, wildflower: 0.23, "seed-head": 0.21,
  rosette: 0.13, bellflower: 0.22, umbel: 0.26,
  reed: 0.1, cattail: 0.07, sedge: 0.18, rush: 0.12, iris: 0.08, "marsh-marigold": 0.12,
  horsetail: 0.09, butterbur: 0.10, "water-mint": 0.14,
  // Floating plants (PLE-04) do not sway: they ride the lake's waves.
  "water-lily": 0, duckweed: 0,
  // Submerged plants (PLE-05) do not sway in the wind: the water moves them (render/foliage/submergedFoliage.ts).
  hornwort: 0, milfoil: 0,
  crowfoot: 0, watercress: 0, starwort: 0, pondweed: 0, eelgrass: 0, "water-moss": 0,
  // Vegetable beds (PSL.14c).
  "bed-cabbage": 0.02, "bed-beans": 0.02, "bed-leeks": 0.1,
};
/** Wetland forms whose instances sway each at their own phase (a reed bed does not swing in step). */
const WETLAND = new Set<string>(["reed", "cattail", "sedge", "rush", "iris", "marsh-marigold", "horsetail", "butterbur", "water-mint"]);

export const grassIsWetland = (form: GrassShape["form"]): boolean => WETLAND.has(grassHerbForm(form)?.herb ?? "");

/** The herb a form grows, and whether it grows it as a clump (PG8.5f); null for grass forms. */
export function grassHerbForm(form: GrassShape["form"]): { herb: HerbForm; clump: boolean } | null {
  if (form === undefined || form === "ribbon" || form === "ground-mat" || form === "clump" || isFloatingForm(form) || isSubmergedForm(form) || isGardenForm(form)) return null;
  const clump = form.endsWith("-clump");
  return { herb: (clump ? form.slice(0, -"-clump".length) : form) as HerbForm, clump };
}

export const grassSwayAmplitude = ({ form, height }: Pick<GrassShape, "form" | "height">): number =>
  height * SWAY[grassHerbForm(form)?.herb ?? (form as "ribbon" | "ground-mat" | "clump" | FloatingForm | SubmergedForm | GardenForm | undefined) ?? "ribbon"];

export function grassCropStage({ form, cropStage }: Pick<GrassShape, "form" | "cropStage">): CropStage | undefined {
  return grassHerbForm(form)?.herb === "seed-head" && cropStage !== undefined && cropStage !== "none" ? cropStage : undefined;
}

/** Plants of a herb clump, and the salt of its base's seed. */
const HERB_CLUMP_PLANTS = { min: 2, max: 40, default: 16 };
const HERB_CLUMP_BASE_SALT = 0x3c6ef372;
const HERB_CLUMP_BASE_WIDTH = 0.018;

type GrassLods = readonly [GrassLod, GrassLod] | readonly [GrassLod, GrassLod, GrassLod];

function generateHerb(shape: GrassShape, seed: number, form: HerbForm, clump: boolean, tone: number): GrassLods {
  // `tone` places a wetland plant in its recipe's colour range (the meadow herbs ignore it).
  const inputs = { ...shape, shoots: Math.round(shape.shoots ?? 3), tone };
  const stage = grassCropStage(shape);
  const makeMesh: (inputs: WetlandShape, seed: number, lod: number) => ProcMesh = stage
    ? (inputs, seed, lod) => cropSeedHeadMesh(inputs, seed, lod, stage) : HERBS[form];
  if (clump) {
    // A clump: many plants rising from a leafy base that hides the ground (a grass clump at Base Height).
    const plants = Math.min(HERB_CLUMP_PLANTS.max, Math.max(HERB_CLUMP_PLANTS.min, Math.round(shape.patchPlants ?? HERB_CLUMP_PLANTS.default)));
    const herbs = generateHerbPatch(inputs, seed, plants, makeMesh, stage ? [1500, 200] : undefined);
    // A thin stem's width would leave the base open: its blades are at least a grass clump's.
    const base = generateGrassClump({ ...shape, height: shape.height * (shape.baseHeight ?? 0.45), width: Math.max(shape.width, HERB_CLUMP_BASE_WIDTH) },
      (seed ^ HERB_CLUMP_BASE_SALT) >>> 0, tone);
    return [{ ...herbs[0], base: base[0] }, { ...herbs[1], base: base[1] }];
  }
  const cards = form === "reed" || form === "cattail";
  const count = Math.min(12, Math.round(shape.patchPlants ?? 1));
  if (count > 1) return generateHerbPatch(inputs, seed, count, makeMesh, stage ? [1500, 200] : undefined, cards);
  const phase = createStream(seed, "herb/wind").next();
  const lod = (index: number) => {
    const mesh = makeMesh(inputs, seed, index);
    const wind = new Float32Array(mesh.positions.length / 3 * 4);
    for (let vertex = 0; vertex < mesh.positions.length / 3; vertex++) {
      wind.set(herbWind(mesh.positions[3 * vertex + 1]!, shape.height, phase), vertex * 4);
    }
    return { mesh, wind };
  };
  return cards ? [lod(0), lod(1), lod(2)] : [lod(0), lod(1)];
}

/**
 * Grass ribbons or flowering shoots sharing a root zone and a lower-detail silhouette; a clump spreads many
 * tufts over a footprint, `tone` (0..1, `clumpTone`) placing it in its recipe's colour range.
 */
export function generateGrass(shape: GrassShape, seed: number, tone = 0): GrassLods {
  if (shape.form === "clump") return generateGrassClump(shape, seed, tone);
  if (isFloatingForm(shape.form)) {
    // Still meshes: no wind weights (the lake's waves move them).
    const tint = Math.min(1, Math.max(0, tone));
    const [near, far] = floatingMeshes(shape.form, shape, seed, tint);
    const still = (mesh: GrassLod["mesh"]): GrassLod => ({ mesh, wind: new Float32Array(mesh.positions.length / 3 * 4) });
    return shape.form === "water-lily" ? [still(near), still(far), still(waterLilyMesh(shape, seed, 2, tint))] : [still(near), still(far)];
  }
  if (isSubmergedForm(shape.form)) {
    // No wind weights either: the render sways them in the water.
    const [near, far] = submergedMeshes(shape.form, shape, seed, Math.min(1, Math.max(0, tone)));
    const still = (mesh: GrassLod["mesh"]): GrassLod => ({ mesh, wind: new Float32Array(mesh.positions.length / 3 * 4) });
    return [still(near), still(far)] as const;
  }
  if (isGardenForm(shape.form)) return gardenLods(shape.form, shape, seed, Math.min(1, Math.max(0, tone)));
  const herb = grassHerbForm(shape.form);
  if (herb) return generateHerb(shape, seed, herb.herb, herb.clump, Math.min(1, Math.max(0, tone)));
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
