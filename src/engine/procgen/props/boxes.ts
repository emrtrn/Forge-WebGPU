import { AXES, type BuildingKit, type Pair } from "../building/buildingKit.ts";
import type { Vec3 } from "../vector.ts";
import type { StreetPropRecipe } from "./streetProp.ts";

export const CABINET_DEPTH = 0.42;
export const litterBinBottom = (height: number): number => height * 0.4;

export function drawLitterBin(kit: BuildingKit, { height, width, surface, accent }: StreetPropRecipe): void {
  const bottom = litterBinBottom(height), radius = width / 2, inside = radius - 0.012;
  const post = radius * 0.22, foot = radius * 0.56;
  kit.lathe(surface, [0, 0, 0], [[0, 0], [foot, 0], [foot, 0.018], [post, 0.018], [post, bottom + 0.005]], 12);

  const shell: Pair[] = [[0, bottom], [radius - 0.004, bottom], [radius, bottom + 0.004],
    [radius, bottom + 0.034], [radius - 0.003, bottom + 0.038]];
  for (const fraction of [0.29, 0.5, 0.71]) {
    const y = bottom + (height - bottom) * fraction;
    shell.push([radius - 0.003, y - 0.004], [radius, y], [radius, y + 0.008], [radius - 0.003, y + 0.012]);
  }
  shell.push([radius - 0.003, height - 0.04], [radius, height - 0.036], [radius, height - 0.003],
    [radius - 0.003, height], [inside, height]);
  kit.lathe(surface, [0, 0, 0], shell, 16);
  kit.lathe(accent, [0, 0, 0], [[inside, height], [inside, bottom + 0.018], [0, bottom + 0.018]], 16);
}

/** A folded fascia with a single rear-high plane shedding water toward the doors. */
function cabinetLid(kit: BuildingKit, surface: string, height: number, width: number, eave: number): void {
  kit.box(surface, [0, eave - 0.012, 0], AXES, [width, 0.024, CABINET_DEPTH], "", 0.004);
  const x = width / 2 - 0.008, z = CABINET_DEPTH / 2 - 0.008, lo = eave - 0.002;
  const a: Vec3 = [-x, lo, z], b: Vec3 = [x, lo, z], c: Vec3 = [x, height, -z], d: Vec3 = [-x, height, -z];
  const left: Vec3 = [-x, lo, -z], right: Vec3 = [x, lo, -z];
  kit.polygon(surface, [a, b, c, d], ([px, , pz]) => [px + x, pz + z]);
  kit.polygon(surface, [a, d, left], ([, y, pz]) => [pz + z, y - lo]);
  kit.polygon(surface, [b, right, c], ([, y, pz]) => [z - pz, y - lo]);
  kit.polygon(surface, [right, left, d, c], ([px, y]) => [x - px, y - lo]);
}

export function drawCabinet(kit: BuildingKit, { height, width, surface, accent, second }: StreetPropRecipe): void {
  const plinth = height * 0.12, eave = height - 0.038, bodyTop = eave - 0.009, bodyWidth = width - 0.05;
  const doorY = (plinth + bodyTop) / 2, doorHeight = bodyTop - plinth - 0.065, doorWidth = (width - 0.102) / 2;
  kit.as("foundation", () => kit.box(second, [0, plinth / 2, 0], AXES, [width, plinth, CABINET_DEPTH], "", 0.004));
  kit.box(surface, [0, doorY, 0], AXES, [bodyWidth, bodyTop - plinth, 0.368], "", 0.004);
  cabinetLid(kit, surface, height, width, eave);
  kit.as("door", () => {
    for (const side of [-1, 1]) {
      kit.box(surface, [side * (doorWidth / 2 + 0.004), doorY, 0.188], AXES, [doorWidth, doorHeight, 0.022], "c-", 0.004);
      for (const y of [doorY - doorHeight * 0.36, doorY + doorHeight * 0.36]) {
        kit.box(surface, [side * (doorWidth + 0.004), y, 0.196], AXES, [0.023, 0.052, 0.021], "", 0.004);
      }
    }
    kit.box(accent, [0.043, doorY, 0.202], AXES, [0.032, 0.105, 0.016], "c-", 0.004);
  });
  const angle = Math.PI / 9, cos = Math.cos(angle), sin = Math.sin(angle);
  const axes: typeof AXES = [[cos, sin, 0], [-sin, cos, 0], AXES[2]];
  for (const fromTop of [0.14, 0.18, 0.22]) {
    kit.box(surface, [-bodyWidth / 2 - 0.003, bodyTop - height * fromTop, 0], axes, [0.014, 0.024, 0.16], "a+", 0.004);
  }
}
