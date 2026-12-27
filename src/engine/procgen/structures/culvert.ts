import type { Vec3 } from "../vector.ts";
import { at, box, emptyMesh, solid, Surface } from "./geometry.ts";
import type { Ring } from "./geometry.ts";
import type { GroundAt, StructureMesh } from "./structureMesh.ts";

export interface CulvertMouth { position: Vec3; out: readonly [number, number] }
interface CulvertOptions { width: number; height: number; depth: number; ground: GroundAt; seed: number }

/** Earth over the pipe's roof where it goes under the bank, metres. */
export const CULVERT_COVER = 0.12;
/** The bank swallows a pipe within this of its mouth, metres; the earth over it goes no further (`roadStructureClearance.ts`). */
const REACH = 4.25;
/** Fall of the earth heaped over the pipe, to its sides. */
const HEAP = 0.8;
/** Length of the heap's quads, for the ground's colour at their corners, metres. */
const GRID = 1;

/** Thickness of a pipe's concrete. */
export const culvertShell = (width: number): number => Math.min(0.32, 0.16 + 0.055 * width);
/** Local X along the headwall, local Z out of the bank. */
const frameOf = ({ position, out }: CulvertMouth) => ({ position, out: [out[1], -out[0]] as const });

/** How far behind its opening the level pipe is under the bank over its whole width, at least past its dark stop, metres. */
export function culvertReach(mouth: CulvertMouth, { width, height, depth, ground }: Omit<CulvertOptions, "seed">): number {
  const frame = frameOf(mouth), thickness = culvertShell(width), side = width / 2 + thickness, roof = mouth.position[1] + height + thickness + CULVERT_COVER;
  for (let back = depth + 0.1; back < REACH; back += 0.25) {
    if ([-side, 0, side].every((x) => { const p = at(frame, x, 0, -back); return (ground(p[0], p[2]) ?? -Infinity) >= roof; })) return back;
  }
  return REACH;
}

/**
 * One end of a pipe under a road: the pipe level from its opening to `culvertReach`, on to `link` (the floor where the
 * other end's half meets it), the bank's earth over what stands out of the slope and a headwall that holds it.
 */
export function buildCulvertMouth(mouth: CulvertMouth, options: CulvertOptions & { link?: Vec3 }): StructureMesh {
  const mesh = emptyMesh();
  const { width, height, depth, ground, link } = options;
  if (Math.min(width, height, depth) <= 0) return mesh;
  const frame = frameOf(mouth);
  const concrete = new Surface("concrete", 64), dark = new Surface("dark"), fill = new Surface("fill", 128);
  const y = mouth.position[1], half = width / 2, thickness = culvertShell(width), outer = half + thickness, roof = y + height, top = roof + thickness;
  const apron = Math.min(1.1, width * 0.45);
  const groundAt = (x: number, z: number): number => { const p = at(frame, x, y, z); return ground(p[0], p[2]) ?? y; };
  const slab = (left: number, right: number, z: number, upper: number, lower: number): Ring =>
    [at(frame, left, lower, z), at(frame, left, upper, z), at(frame, right, upper, z), at(frame, right, lower, z)];
  function cast(a: Ring, b: Ring): void {
    box(concrete, a, b);
    solid(mesh, a, b);
  }
  const foot = (x: number, z: number): number => Math.min(y - thickness, groundAt(x, z) - 0.18);

  // The opening's lining: floor with its apron, roof and sides, closed behind by darkness.
  const reach = culvertReach(mouth, options), rear = -reach;
  const base = Math.min(foot(-outer, apron), foot(outer, apron), foot(-outer, 0), foot(outer, 0));
  cast(slab(-outer, outer, rear, y, y - thickness), slab(-outer, outer, 0, y, y - thickness));
  cast(slab(-outer, outer, 0, y, base), slab(-outer, outer, apron, y, base));
  cast(slab(-outer, outer, rear, top, roof), slab(-outer, outer, 0, top, roof));
  for (const left of [-outer, half]) cast(slab(left, left + thickness, rear, roof, y), slab(left, left + thickness, 0, roof, y));
  const plug = (z: number) => slab(-half - 0.025, half + 0.025, z, roof + 0.025, y - 0.025);
  box(dark, plug(-depth - 0.07), plug(-depth));
  solid(mesh, plug(-depth - 0.07), plug(-depth));
  if (link) {
    // Under the road nothing sees or meets it: the outside alone.
    const end = [-outer, -outer, outer, outer].map((x, i) => at({ ...frame, position: link }, x, link[1] + (i % 3 ? height + thickness : -thickness))) as Ring;
    box(concrete, end, slab(-outer, outer, rear, top, y - thickness), false, false, false);
  }

  // The heap falls to both sides of the pipe; the headwall's shoulders follow it, a little higher, into the ground.
  const heap = (x: number): number => top + CULVERT_COVER / 2 - Math.max(0, Math.abs(x) - outer) * HEAP;
  let shoulder = outer + 0.4;
  while (shoulder < outer + 4 && Math.min(groundAt(shoulder, 0), groundAt(-shoulder, 0)) < heap(shoulder)) shoulder += 0.1;
  // A hair wider than the lining, so the two never share a face.
  const inner = half + 0.01;
  const lip = 0.14, front = 0.03, back = -Math.min(0.28, thickness + 0.04);
  for (const side of [-1, 1]) {
    // From the opening out: the pier beside it, then the falling shoulder. The first ring is the lower X, whichever side.
    const rings = [inner, outer, shoulder + 0.25].map((x) => {
      const upper = heap(x) + lip, lower = Math.min(foot(side * x, 0), upper - 0.3);
      return [at(frame, side * x, lower, front), at(frame, side * x, upper, front), at(frame, side * x, upper, back), at(frame, side * x, lower, back)] as Ring;
    });
    for (let i = 1; i < rings.length; i++) {
      const [a, b] = side < 0 ? [rings[i]!, rings[i - 1]!] : [rings[i - 1]!, rings[i]!];
      box(concrete, a, b, false, side < 0 ? i === rings.length - 1 : i === 1, side < 0 ? i === 1 : i === rings.length - 1);
      solid(mesh, a, b, false, false, false);
    }
  }
  const beam = (x: number): Ring => {
    const upper = heap(outer) + lip;
    return [at(frame, x, roof + 0.01, front), at(frame, x, upper, front), at(frame, x, upper, back), at(frame, x, roof + 0.01, back)];
  };
  box(concrete, beam(-inner), beam(inner), false, false, false);
  solid(mesh, beam(-inner), beam(inner), false, false, false);

  // The earth itself: a level top and two slopes that run on into the ground, which cuts them where they meet.
  const across = [-shoulder - 0.25, -(shoulder + outer) / 2, -outer, 0, outer, (shoulder + outer) / 2, shoulder + 0.25];
  const inward = reach + 0.5 + back, rows = Math.ceil(inward / GRID);
  const earth = (x: number, k: number): Vec3 => at(frame, x, heap(x), back + 0.05 - (inward + 0.05) * k / rows);
  for (let k = 0; k < rows; k++) for (let i = 1; i < across.length; i++) {
    const quad: Ring = [earth(across[i - 1]!, k), earth(across[i]!, k), earth(across[i]!, k + 1), earth(across[i - 1]!, k + 1)];
    fill.panel(...quad, false, 0, GRID, 0, GRID, 1, 1);
    const from = mesh.collision.points.length / 3;
    for (const p of quad) mesh.collision.points.push(...p);
    mesh.collision.indices.push(from, from + 1, from + 2, from, from + 2, from + 3);
  }
  mesh.parts.push(concrete.finish(), dark.finish(), fill.finish());
  return mesh;
}
