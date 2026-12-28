import { AXES, type BuildingKit } from "../building/buildingKit.ts";
import type { Vec3 } from "../vector.ts";
import type { StreetPropRecipe } from "./streetProp.ts";

export const POLE_FOOT = -0.3;
export const poleBase = (width: number): number => Math.min(0.42, width * 0.32);
export const poleShaftTop = (height: number): number => height * 0.966;

export function drawPowerPole(kit: BuildingKit, { height, width, surface, accent, second }: StreetPropRecipe): void {
  const top = poleShaftTop(height), base = poleBase(width) / 2;
  const half = (y: number): number => base * (1 - 0.49 * (y - POLE_FOOT) / (top - POLE_FOOT));
  const concrete = kit.surface(surface), period = "row" in concrete ? Infinity : concrete.band.metres;
  const strip = (bottom: number, end: number, edge: (y: number) => readonly [Vec3, Vec3]): void => {
    for (let lo = bottom; lo < end - 1e-6;) {
      const from = period === Infinity ? bottom : POLE_FOOT + Math.floor((lo - POLE_FOOT) / period + 1e-6) * period;
      const hi = Math.min(end, from + period), [a, b] = edge(lo), [d, c] = edge(hi);
      kit.polygon(surface, [a, b, c, d], ([x, y, z]) => [Math.hypot(x - a[0], z - a[2]), y - from]);
      lo = hi;
    }
  };
  const face = (side: number, lo: number, hi: number, left = -Infinity, right = Infinity): void =>
    strip(lo, hi, y => {
      const r = half(y);
      return [[side * Math.max(-r, left), y, side * r], [side * Math.min(r, right), y, side * r]];
    });

  for (const side of [-1, 1]) strip(POLE_FOOT, top, y => {
    const r = side * half(y);
    return [[r, y, r], [r, y, -r]];
  });

  // Both faces open onto the same four reveals, with solid concrete between openings.
  const step = top * 0.84 / 9;
  let solid = POLE_FOOT;
  for (let i = 0; i < 9; i += 1) {
    const lo = top * 0.12 + step * i, hi = lo + step * 0.76, hole = half(hi) * 0.47;
    for (const side of [-1, 1]) {
      face(side, solid, lo);
      face(side, lo, hi, -Infinity, -hole);
      face(side, lo, hi, hole);
      strip(lo, hi, y => [[side * hole, y, -side * half(y)], [side * hole, y, side * half(y)]]);
    }
    kit.level(surface, [-hole, hole, -half(lo), half(lo)], lo, true);
    kit.level(surface, [-hole, hole, -half(hi), half(hi)], hi, false);
    solid = hi;
  }
  for (const side of [-1, 1]) face(side, solid, top);
  kit.level(surface, [-base, base, -base, base], POLE_FOOT, false);
  const tip = half(top);
  kit.level(surface, [-tip, tip, -tip, tip], top, true);

  const arm = height * 0.008, seat = top + arm / 2 - 0.002, pin = height - seat;
  kit.box(accent, [0, top, 0], AXES, [width, arm, 0.09], "", 0.004);
  const insulator = Math.min(width * 0.052, 0.075);
  for (const x of [-0.43, -0.15, 0.15, 0.43]) {
    kit.lathe(second, [x * width, seat, 0], [
      [insulator * 0.38, 0], [insulator, pin * 0.21], [insulator * 0.55, pin * 0.44],
      [insulator, pin * 0.55], [insulator * 0.56, pin * 0.75], [insulator * 0.32, pin * 0.92], [0, pin],
    ], 8);
  }
}

export function drawBollard(kit: BuildingKit, { height, width, surface, accent }: StreetPropRecipe): void {
  const flange = width / 2, shaft = width * 0.37, cap = width * 0.405;
  const band = shaft + 0.0015, low = height * 0.83, high = height * 0.876;
  kit.lathe(surface, [0, 0, 0], [
    [0, 0], [flange * 0.95, 0], [flange, height * 0.005], [flange, height * 0.023], [flange * 0.95, height * 0.029],
    [shaft, height * 0.029], [shaft, height * 0.916], [cap, height * 0.925], [cap, height * 0.944],
    [cap * 0.89, height * 0.971], [cap * 0.62, height * 0.991], [cap * 0.3, height], [0, height],
  ], 16);
  kit.lathe(accent, [0, 0, 0], [[shaft - 0.001, low], [band, low], [band, high], [shaft - 0.001, high]], 16);
}
