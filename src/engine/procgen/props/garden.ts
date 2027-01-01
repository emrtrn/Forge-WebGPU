// Garden pieces (PSL.14c): the timber arbour a vine covers and a small stack of slatted crates.
import { AXES, type BuildingKit } from "../building/buildingKit.ts";
import { TRELLIS_DEPTH } from "../tree/crown/trellisSkeleton.ts";
import type { Vec3 } from "../vector.ts";
import type { StreetPropRecipe } from "./streetProp.ts";

/** Posts go this far into the ground, which may slope under the arbour. */
const ARBOUR_FOOT = 0.35;
export const ARBOUR_POST = 0.11;
export const arbourDepth = (width: number): number => width * TRELLIS_DEPTH;
/** The posts stand in from the ends of the beams. */
export const arbourPosts = (width: number): readonly [number, number] => [width / 2 - 0.2, arbourDepth(width) / 2 - 0.2];

export function drawArbour(kit: BuildingKit, { height, width, surface, accent }: StreetPropRecipe): void {
  const depth = arbourDepth(width), [x, z] = arbourPosts(width);
  const lath = height - 0.0175, rafter = height - 0.035 - 0.045, beam = height - 0.125 - 0.065, head = beam - 0.065;
  kit.as("frame", () => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      kit.box(surface, [sx * x, (head - ARBOUR_FOOT) / 2, sz * z], [AXES[1], AXES[2], AXES[0]], [head + ARBOUR_FOOT, ARBOUR_POST, ARBOUR_POST], "a- a+", 0.008);
      // A brace from post to beam.
      kit.beam(surface, [sx * (x - 0.03), head - 0.5, sz * z], [sx * (x - 0.5), head + 0.01, sz * z], 0.055, 0.07);
    }
    for (const side of [-1, 1]) kit.box(surface, [0, beam, side * z], AXES, [width, 0.13, 0.085], "", 0.006);
    const rafters = Math.max(3, Math.round(width / 0.55) + 1);
    for (let i = 0; i < rafters; i += 1) {
      kit.box(surface, [-width / 2 + 0.1 + (width - 0.2) * i / (rafters - 1), rafter, 0], [AXES[2], AXES[1], AXES[0]], [depth, 0.09, 0.055]);
    }
    for (let i = 0; i < 6; i += 1) kit.box(accent, [0, lath, -depth / 2 + 0.16 + (depth - 0.32) * i / 5], AXES, [width, 0.035, 0.05]);
  });
}

/** One slatted crate standing on `foot`, turned by `turn` about Y and leaning back by `tilt` about its own length. */
function crate(kit: BuildingKit, slat: string, foot: Vec3, [length, height, depth]: Vec3, turn: number, tilt = 0): void {
  const c = Math.cos(turn), s = Math.sin(turn), ct = Math.cos(tilt), st = Math.sin(tilt);
  const axes: typeof AXES = [[c, 0, -s], [s * st, ct, c * st], [s * ct, -st, c * ct]];
  const at = (x: number, y: number, z: number): Vec3 => [0, 1, 2].map((i) => foot[i]! + axes[0][i]! * x + axes[1][i]! * y + axes[2][i]! * z) as unknown as Vec3;
  const board = 0.014, rise = height / 3;
  for (const side of [-1, 1]) {
    for (let row = 0; row < 3; row += 1) {
      const tall = rise * 0.78, y = tall / 2 + row * (height - tall) / 2;
      kit.box(slat, at(0, y, side * (depth - board) / 2), axes, [length, tall, board]);
      if (row !== 1) kit.box(slat, at(side * (length - board) / 2, y, 0), [axes[2], axes[1], axes[0]], [depth - 2 * board, tall, board]);
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    kit.box(slat, at(sx * (length / 2 - board - 0.014), height / 2 - 0.002, sz * (depth / 2 - board - 0.014)), [axes[1], axes[2], axes[0]], [height - 0.01, 0.028, 0.028], "a-");
  }
  kit.box(slat, at(0, board / 2 + 0.01, 0), axes, [length - 2 * board, board, depth - 2 * board]);
}

/** Two crates side by side, one across them, and one leaning on the front. */
export const crateSize = ({ width, height }: Pick<StreetPropRecipe, "width" | "height">): Vec3 => [width * 0.47, height / 2, width * 0.34];

export function drawCrates(kit: BuildingKit, recipe: StreetPropRecipe): void {
  const size = crateSize(recipe), [length, tall, depth] = size, half = recipe.width / 2 - length / 2;
  kit.as("frame", () => {
    crate(kit, recipe.surface, [-half + 0.01, 0, 0], size, 0.05);
    crate(kit, recipe.accent, [half - 0.01, 0, 0.02], size, -0.04);
    crate(kit, recipe.surface, [-half * 0.35, tall, 0], size, 0.16);
    crate(kit, recipe.accent, [half * 0.8, 0.09, depth * 0.5 + 0.2], size, 0.12, -1.15);
  });
}
