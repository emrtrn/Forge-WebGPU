import type { Vec3 } from "../vector.ts";
import { at, box, emptyMesh, solid, Surface } from "./geometry.ts";
import type { Ring } from "./geometry.ts";
import type { GroundAt, LinePoint, StructureMesh } from "./structureMesh.ts";

export function buildCulvertMouth(mouth: { position: Vec3; out: readonly [number, number] },
  options: { width: number; height: number; depth: number; ground: GroundAt; seed: number }): StructureMesh {
  const mesh = emptyMesh();
  const { width, height, depth, ground } = options;
  if (Math.min(width, height, depth) <= 0) return mesh;
  const frame = { position: mouth.position, out: [mouth.out[1], -mouth.out[0]] as const };
  const concrete = new Surface("concrete", 64), dark = new Surface("dark");
  const y = mouth.position[1], half = width / 2;
  const thickness = Math.min(0.32, 0.16 + 0.055 * width);
  const outer = half + thickness, roof = y + height;
  const apron = Math.min(1.1, width * 0.45);
  const foot = (p: Vec3) => Math.min(y - thickness, (ground(p[0], p[2]) ?? y) - 0.18);

  function slab(origin: Pick<LinePoint, "position" | "out">, left: number, right: number,
    z: number, top: number, bottom?: number): Ring {
    const a = at(origin, left, top, z), b = at(origin, right, top, z);
    return [at(origin, left, bottom ?? foot(a), z), a, b, at(origin, right, bottom ?? foot(b), z)];
  }
  function cast(a: Ring, b: Ring): void {
    box(concrete, a, b);
    solid(mesh, a, b);
  }

  // The whole recess projects out of the bank. A solid dark plug overlaps the lining behind its end.
  const rear = -depth - 0.08;
  cast(slab(frame, -outer, outer, rear, y), slab(frame, -outer, outer, apron, y));
  cast(slab(frame, -outer, outer, rear, roof + thickness, roof),
    slab(frame, -outer, outer, 0, roof + thickness, roof));
  const plug = (z: number) => slab(frame, -half - 0.025, half + 0.025, z, roof + 0.025, y - 0.025);
  const stop = plug(-depth);
  box(dark, plug(rear + 0.01), stop);
  solid(mesh, plug(rear + 0.01), stop);

  for (const side of [-1, 1]) {
    const left = side < 0 ? -outer : half;
    cast(slab(frame, left, left + thickness, rear, roof, y), slab(frame, left, left + thickness, 0, roof, y));
    const angle = side * 35 * Math.PI / 180;
    const x = Math.cos(angle), z = Math.sin(angle);
    const wing = {
      position: at(frame, side * (half + thickness / 2), y, 0),
      out: [x * frame.out[0] - z * mouth.out[0], x * frame.out[1] - z * mouth.out[1]] as const,
    };
    const length = Math.max(1.1, height * 1.35);
    const tip = at(wing, 0, y, length);
    const top = Math.max(y + 0.16, Math.min(roof, (ground(tip[0], tip[2]) ?? y) + 0.25));
    const w = thickness * 0.43;
    cast(slab(wing, -w, w, -thickness * 0.4, roof + thickness * 0.8), slab(wing, -w, w, length, top));
  }
  mesh.parts.push(concrete.finish(), dark.finish());
  return mesh;
}
