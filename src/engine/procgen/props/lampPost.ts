import { AXES, TRIM, type BuildingKit, type Pair } from "../building/buildingKit.ts";
import { sub, type Vec3 } from "../vector.ts";

const HEX = Array.from({ length: 6 }, (_, i): Pair => [Math.cos(i * Math.PI / 3), Math.sin(i * Math.PI / 3)]);

/** Flat panes and folded sheet metal keep the six corners of the lantern. */
function lanternShell(kit: BuildingKit, name: string, profile: readonly Pair[]): void {
  const rings = profile.map(([r, y]) => HEX.map(([x, z]): Vec3 => [r * x, y, r * z]));
  const cap = (ring: Vec3[], r: number): void => kit.polygon(name, ring, ([x, , z]) => [x, z + r]);
  cap(rings[0]!, profile[0]![0]);
  for (let j = 1; j < rings.length; j += 1) for (let i = 0; i < HEX.length; i += 1) {
    const next = (i + 1) % HEX.length;
    const [a, b, c, d] = [rings[j - 1]![i]!, rings[j]![i]!, rings[j]![next]!, rings[j - 1]![next]!];
    const width = Math.hypot(...sub(d, a)), slope = Math.hypot(...sub(b, a));
    kit.polygon(name, [a, b, c, d], (_, k) => [k >= 2 ? width : 0, k === 1 || k === 2 ? slope : 0]);
  }
  cap(rings[rings.length - 1]!.reverse(), profile[profile.length - 1]![0]);
}

/** Height ends at the roof; the finial stands above it. */
export function drawLampPost(kit: BuildingKit, { height, metal, glass }: { height: number; metal: string; glass: string }): void {
  if (kit.surface(metal).slot !== TRIM || kit.surface(glass).slot !== TRIM) throw new Error("lamp surfaces must be trim");
  const bottom = height - 0.56, top = bottom + 0.42;
  kit.box(metal, [0, -0.0125, 0], AXES, [0.42, 0.075, 0.42]);
  for (const x of [-0.163, 0.163]) for (const z of [-0.163, 0.163]) {
    kit.box(metal, [x, 0.032, z], AXES, [0.028, 0.017, 0.028], "b-");
  }

  // The ends sit inside the plate and lantern socket.
  kit.lathe(metal, [0, 0, 0], [
    [0.144, 0.015], [0.144, 0.067], [0.124, 0.096], [0.079, 0.24], [0.074, 0.817],
    [0.101, 0.847], [0.101, 0.892], [0.065, 0.925], [0.077, 0.975], [0.064, 1],
    [0.041, bottom - 0.18], [0.055, bottom - 0.153], [0.055, bottom - 0.128], [0.04, bottom - 0.104], [0.044, bottom - 0.035],
  ], 16);
  lanternShell(kit, metal, [[0.049, bottom - 0.058], [0.128, bottom - 0.019], [0.128, bottom + 0.012]]);
  for (const [x, z] of HEX) {
    kit.beam(metal, [0.121 * x, bottom + 0.006, 0.121 * z], [0.191 * x, top - 0.005, 0.191 * z],
      0.015, 0.015, [x, 0, z], "a- a+");
  }
  lanternShell(kit, metal, [[0.199, top - 0.01], [0.223, top + 0.016], [0.223, top + 0.031], [0.043, height]]);
  kit.lathe(metal, [0, height, 0], [[0.035, -0.004], [0.024, 0.027], [0.034, 0.046], [0, 0.105]], 8);

  kit.as("glass", () => lanternShell(kit, glass, [[0.117, bottom], [0.187, top]]));
}
