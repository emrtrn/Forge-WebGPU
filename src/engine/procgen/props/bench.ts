import { AXES, TRIM, type BuildingKit, type Pair } from "../building/buildingKit.ts";
import type { Vec3 } from "../vector.ts";

const RECLINE = 12 * Math.PI / 180;
const REAR: readonly Pair[] = [[0, -0.278], [0.08, -0.242], [0.26, -0.194], [0.445, -0.2], [0.845, -0.2 - 0.4 * Math.tan(RECLINE)]];
const FRONT: readonly Pair[] = [[0, 0.278], [0.08, 0.25], [0.257, 0.213], [0.445, 0.225], [0.555, 0.223], [0.617, 0.163], [0.637, 0.064], [0.637, -0.241]];
const ARCH: readonly Pair[] = [[0.225, -0.204], [0.287, -0.137], [0.307, 0], [0.284, 0.138], [0.225, 0.222]];

/** Shared mitres keep the cast sections flush at each bend. */
function casting(kit: BuildingKit, metal: string, x: number, path: readonly Pair[], feet = false, capTop = false): void {
  const tangents = path.slice(1).map(([y, z], i): Pair => {
    const [a, b] = path[i]!, dy = y - a, dz = z - b, length = Math.hypot(dy, dz);
    return [dy / length, dz / length];
  });
  const rings = path.map(([y, z], i) => {
    const [a, b] = (tangents[i - 1] ?? tangents[i])!, [c, d] = (tangents[i] ?? tangents[i - 1])!;
    const scale = 0.03 / (1 + a * c + b * d), foot = feet && i === 0;
    const dy = foot ? 0 : -(b + d) * scale, dz = foot ? 0.03 / c : (a + c) * scale;
    // A buried joint sits just inside the leg's cheeks to avoid coplanar faces.
    const half = (!feet && i === 0) || (!capTop && i === path.length - 1) ? 0.021 : 0.0225;
    return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Pair[]).map(([s, t]): Vec3 => [x + s * half, y + t * dy, z + t * dz]);
  });
  let along = 0;
  for (let i = 1; i < rings.length; i += 1) {
    const [a, b] = [rings[i - 1]!, rings[i]!], [y, z] = path[i]!, [lo, back] = path[i - 1]!;
    const next = along + Math.hypot(y - lo, z - back);
    for (let j = 0; j < 4; j += 1) {
      const k = (j + 1) % 4, width = j % 2 === 0 ? 0.045 : 0.06;
      kit.polygon(metal, [a[j]!, b[j]!, b[k]!, a[k]!], (_, n) => [n === 1 || n === 2 ? next : along, n >= 2 ? width : 0]);
    }
    along = next;
  }
  // The other ends are buried in the adjoining casting.
  if (feet) kit.polygon(metal, rings[0]!, () => [0, 0]);
  if (capTop) kit.polygon(metal, rings[rings.length - 1]!.reverse(), () => [along, 0]);
}

export function drawBench(kit: BuildingKit, { length = 1.8, metal, wood }: { length: number; metal: string; wood: string }): void {
  if (kit.surface(metal).slot !== TRIM || kit.surface(wood).slot !== TRIM) throw new Error("bench surfaces must be trim");
  // Keep the stance on longer benches; move the castings in if the seat is shorter.
  const halfStance = Math.min(0.8, length / 2 - 0.08);
  kit.as("frame", () => {
    for (const x of [-halfStance, halfStance]) {
      casting(kit, metal, x, REAR, true, true);
      casting(kit, metal, x, FRONT, true);
      casting(kit, metal, x, ARCH);
      kit.box(metal, [x, 0.387, 0.012], AXES, [0.042, 0.036, 0.416], "c- c+");
    }
  });

  for (let i = 0; i < 5; i += 1) {
    kit.box(wood, [0, 0.421, -0.148 + i * 0.081], AXES, [length, 0.038, 0.068], "", 0.004);
  }
  const axes: typeof AXES = [AXES[0], [0, Math.cos(RECLINE), -Math.sin(RECLINE)], [0, Math.sin(RECLINE), Math.cos(RECLINE)]];
  for (const y of [0.566, 0.682, 0.798]) {
    kit.box(wood, [0, y, -0.173 - (y - 0.445) * Math.tan(RECLINE)], axes, [length, 0.103, 0.032], "", 0.004);
  }
}
