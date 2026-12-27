import type { Vec3 } from "../vector.ts";
import { at, box, emptyMesh, solid, Surface, variation } from "./geometry.ts";
import type { Ring } from "./geometry.ts";
import type { GroundAt, StructureMesh } from "./structureMesh.ts";

export function buildSteps(flight: { from: Vec3; to: Vec3; width: number },
  options: { style: "stone" | "timber"; ground: GroundAt; seed: number;
    /** Metres free before the foot for more treads. */ room?: number }): StructureMesh & { treads: number } {
  const { from, to, width } = flight;
  const [low, high] = from[1] <= to[1] ? [from, to] : [to, from];
  const dx = high[0] - low[0], dz = high[2] - low[2];
  const run = Math.hypot(dx, dz), rise = high[1] - low[1];
  const mesh = emptyMesh();
  if (run < 1e-5 || width <= 0) return { ...mesh, treads: 0 };
  const risers = stepRisers(rise);
  const treads = risers + 1, depth = run / treads;
  const frame = { position: low, out: [dz / run, -dx / run] as const };
  const block = new Surface(options.style, treads * 6);
  const fill = new Surface("fill", treads * 6);
  const timber = options.style === "timber";
  // A late riser lets the ramp show through. Keep even the shortest tread walkable.
  const jitter = Math.max(0, Math.min(0.0275, depth - 0.24));
  // Where the path falls away before the flight, steeper treads go down until one lies in the ground.
  const drop = Math.max(rise / Math.max(1, risers), 0.19), tread = Math.min(depth, 0.26);
  const height = (i: number) => i < 0 ? low[1] + drop * i : low[1] + rise * i / Math.max(1, risers);
  let below = 0;
  for (const most = Math.floor((options.room ?? 0) / tread); below < most; below++) {
    const [x, y, z] = at(frame, 0, height(-below), -below * tread);
    if ((options.ground(x, z) ?? y) > y - 0.12) break;
  }
  const edge = (i: number) => i <= 0 ? i * tread : i === treads || timber ? i * depth
    : i * depth - variation(options.seed, i) * jitter;
  for (let i = -below; i < treads; i++) {
    const y = height(i);
    const half = width * (0.49 + variation(options.seed + 37, i) * 0.02);
    const front = edge(i), back = edge(i + 1);
    const ring = (z: number, w: number): Ring => {
      const a = at(frame, -w, y, z), b = at(frame, w, y, z);
      const foot = (p: Vec3) => Math.min(y - 0.24, (options.ground(p[0], p[2]) ?? y) - 0.18);
      return [at(frame, -w, foot(a), z), a, b, at(frame, w, foot(b), z)];
    };
    const a = ring(front, half), b = ring(back, half);
    if (timber) {
      const split = front + Math.min(0.115, depth * 0.4);
      const joint = ring(split, half);
      // Sweep the sleeper across the path so the visible grain runs along its length.
      box(block, [joint[0], joint[1], a[1], a[0]], [joint[3], joint[2], a[2], a[3]],
        false, true, true, 0, 2 * half, true);
      box(fill, joint, b, false, false, true, split, back, false, 0.8);
    } else box(block, a, b);
    solid(mesh, a, b);
  }
  mesh.parts.push(block.finish());
  if (timber) mesh.parts.push(fill.finish());
  return { ...mesh, treads: treads + below };
}

/** Both landings are treads. Short rises may admit no integer in the preferred range. */
export function stepRisers(rise: number): number {
  const min = Math.ceil(rise / 0.19 - 1e-8), max = Math.floor(rise / 0.14 + 1e-8);
  return rise === 0 ? 0 : min > max ? Math.max(1, Math.round(rise / 0.165))
    : Math.max(min, Math.min(max, Math.round(rise / 0.165)));
}
