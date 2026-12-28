import { AXES, type BuildingKit, type Pair } from "../building/buildingKit.ts";
import type { Vec3 } from "../vector.ts";
import type { StreetPropRecipe } from "./streetProp.ts";

export const settlementBoardHeight = ({ height, width }: StreetPropRecipe): number => Math.min(height * 0.36, width * 0.44);
export const settlementPostOffset = (width: number): number => width * 0.34;

export function drawSettlementSign(kit: BuildingKit, recipe: StreetPropRecipe): void {
  const { height, width, surface, accent, second } = recipe;
  const board = settlementBoardHeight(recipe), center = height - board / 2, rim = Math.min(0.024, board * 0.09);
  for (const x of [-settlementPostOffset(width), settlementPostOffset(width)]) {
    kit.lathe(second, [x, 0, -0.03], [[0, 0], [0.032, 0], [0.032, center], [0, center]], 12);
  }
  kit.box(surface, [0, center, -0.003], AXES, [width, board, 0.038], "", 0.004);
  kit.box(accent, [0, center, 0.016], AXES, [width - rim, board - rim, 0.004], "c-");
  for (const end of [-1, 1]) {
    kit.box(surface, [0, center + end * (board / 2 - rim * 0.75), 0.017], AXES, [width - rim, rim, 0.012], "c-", 0.004);
    kit.box(surface, [end * (width / 2 - rim * 0.75), center, 0.017], AXES, [rim, board - rim * 2.5, 0.012], "c-", 0.004);
  }
}

/** The arrow outline is convex, so both faces can be emitted as a single polygon each. */
function arrow(kit: BuildingKit, surface: string, side: number, width: number, bottom: number, rise: number): void {
  const tip = width / 2, heel = 0.026, shoulder = tip - Math.min(rise * 0.48, (tip - heel) * 0.4);
  const outline: Pair[] = [[heel, bottom], [shoulder, bottom], [tip, bottom + rise / 2], [shoulder, bottom + rise], [heel, bottom + rise]];
  if (side < 0) outline.reverse();
  const face = (z: number): Vec3[] => outline.map(([x, y]) => [x * side, y, z]);
  const front = face(0.008), back = face(-0.008);
  const uv = ([x, y]: Vec3): Pair => [x + tip, y - bottom];
  kit.polygon(surface, front, uv);
  kit.polygon(surface, [...back].reverse(), uv);
  for (let i = 0; i < front.length; i += 1) {
    const j = (i + 1) % front.length;
    kit.polygon(surface, [front[j]!, front[i]!, back[i]!, back[j]!], uv);
  }
}

export function drawStreetSign(kit: BuildingKit, { height, width, surface, accent, second }: StreetPropRecipe): void {
  const radius = 0.038, plate = Math.min(height * 0.13, width * 0.19), top = height * 0.935;
  kit.lathe(second, [0, 0, 0], [
    [0, 0], [0.087, 0], [0.091, 0.004], [0.091, 0.013], [0.087, 0.017], [radius, 0.017],
    [radius, height - 0.029], [0.043, height - 0.029], [0.043, height - 0.016], [0.033, height - 0.005], [0, height],
  ], 12);
  for (const side of [-1, 1]) {
    kit.box(accent, [0, top - plate / 2, side * (radius + 0.003)], AXES, [width * 0.69, plate, 0.015], "", 0.004);
    arrow(kit, surface, side, width, top - plate * 1.75 - height * 0.055, plate * 0.75);
  }
}
