// A vine over a flat trellis (PSL.14c): one stem climbs a corner post, arms run along the top, side shoots
// cover it between them and hang over the eaves. The recipe's height is the trellis's, `growth.width` its
// length over that height; the trellis lies round the origin, longer along X (`props/garden.ts` draws it).

import { createStream } from "../../random.ts";
import { unit, type Vec3 } from "../../vector.ts";
import { createStemSampler } from "../stems.ts";
import type { CrownParams } from "./crownParams.ts";
import { stemOf, type CrownSkeleton, type CrownStem, type SpraySite } from "./crownSkeleton.ts";

/** Width of the trellis over its length. */
export const TRELLIS_DEPTH = 0.75;
/** The stem stands this far in from the corner: beside the post, not in it. */
const POST_INSET = { along: 0.34, across: 0.2 } as const;
const ARM_SPACING = 0.62, SHOOT_SPACING = 0.36;

export function trellisSkeleton(params: CrownParams): CrownSkeleton {
  const { seed, height: H, trunkRadius, irregularity } = params;
  const length = H * params.width, depth = length * TRELLIS_DEPTH, random = createStream(seed, "crown/trellis");
  const stems: CrownStem[] = [], sites: SpraySite[] = [];
  const add = (points: Vec3[], radii: number[], id: string, level: number, parent: number, attach: number, limb = stems.length): number => {
    stems.push(stemOf(points, radii, id, level, parent, attach, limb));
    return stems.length - 1;
  };
  const foot: Vec3 = [-length / 2 + POST_INSET.along, 0, depth / 2 - POST_INSET.across];
  const climb = Array.from({ length: 9 }, (_, i): Vec3 => {
    const wander = i === 0 ? 0 : 0.05 * irregularity;
    return [foot[0] + random.range(-wander, wander), (H + 0.03) * i / 8, foot[2] + random.range(-wander, wander)];
  });
  const head = climb[8]!;
  add(climb, climb.map((_, i) => trunkRadius * (1 - 0.45 * i / 8) * (1 + params.flare * Math.max(0, 1 - i) * 0.5)), "0", 0, -1, 0, 0);

  const site = (id: string, stem: number, t: number, base: Vec3, dir: Vec3, up: Vec3, scale: number): void => { sites.push({ id, stem, t, base, dir: unit(dir), up, scale }); };
  const arms = Math.max(2, Math.round((depth - 0.3) / ARM_SPACING) + 1);
  for (let arm = 0; arm < arms; arm++) {
    const own = random.fork(`arm/${arm}`), z = depth / 2 - 0.15 - (depth - 0.3) * arm / (arms - 1), steps = 10;
    // The arm leaves the stem's head, slants to its own line and follows it to the far end.
    const points = Array.from({ length: steps + 1 }, (_, i): Vec3 => {
      const t = i / steps, over = Math.min(1, t * 3.2);
      return [head[0] + (length / 2 - 0.1 - head[0]) * t, H + 0.03 + (i === 0 ? 0 : own.range(0, 0.05)), head[2] + (z - head[2]) * over + (i === 0 ? 0 : own.range(-0.08, 0.08) * irregularity)];
    });
    const index = add(points, points.map((_, i) => trunkRadius * 0.42 * (1 - 0.75 * i / steps)), `0/${arm}`, 1, 0, 1), sample = createStemSampler(stems[index]!);
    const shoots = Math.round(length / SHOOT_SPACING);
    for (let k = 0; k < shoots; k++) for (const side of [-1, 1]) {
      const id = `0/${arm}/${k}/${side}`, q = random.fork(id), t = Math.min(0.99, (k + 0.3 + 0.4 * q.next()) / shoots), { point, radius } = sample(t);
      const reach = ARM_SPACING * q.range(0.55, 0.95), skew = q.range(-0.5, 0.5), rise = q.range(0.03, 0.16);
      const edge = (side > 0 && arm === 0) || (side < 0 && arm === arms - 1);
      // An outer shoot turns down over the eaves, a few of them far.
      const fall = edge ? q.range(0.1, 0.3) + (q.next() < 0.3 ? 0.3 : 0) : 0;
      const path = [0, 0.35, 0.7, 1].map((u): Vec3 => [point[0] + skew * reach * u, point[1] + rise * Math.sin(Math.PI * u * 0.8) - fall * u ** 2.2, point[2] + side * reach * u * (edge ? 0.62 : 1)]);
      const shoot = add(path, path.map((_, i) => Math.min(radius, trunkRadius * 0.16) * (1 - 0.2 * i)), id, 2, index, t, index), along = createStemSampler(stems[shoot]!);
      for (let n = 0; n < 3; n++) {
        const at = along(0.25 + 0.33 * n), turn = n === 2 ? 0 : (n === 0 ? 1 : -1) * q.range(0.5, 1.1), [dx, dy, dz] = at.tangent;
        site(`${id}/${n}`, shoot, 0.25 + 0.33 * n, at.point, [dx * Math.cos(turn) - dz * Math.sin(turn), dy + q.range(-0.18, 0.28), dz * Math.cos(turn) + dx * Math.sin(turn)],
          [q.range(-0.35, 0.35), 1, q.range(-0.35, 0.35) + (edge ? side * 0.8 : 0)], q.range(0.8, 1.15));
      }
    }
  }
  // Both ends: shoots that hang past the last rafter.
  for (const end of [-1, 1]) for (let k = 0, count = Math.round(depth / 0.3); k < count; k++) {
    const id = `0/end${end}/${k}`, q = random.fork(id), z = ((k + 0.5) / count - 0.5) * (depth - 0.2), nearest = Math.round((depth / 2 - 0.15 - z) / (depth - 0.3) * (arms - 1));
    const parent = 1 + stems.slice(1).filter((stem) => stem.level === 1).findIndex((stem) => stem.id === `0/${nearest}`);
    const base: Vec3 = [end * (length / 2 - 0.25), H + 0.05, z], fall = q.range(0.12, 0.3) + (q.next() < 0.3 ? 0.25 : 0);
    const path = [0, 0.4, 0.75, 1].map((u): Vec3 => [base[0] + end * 0.42 * u, base[1] + 0.08 * Math.sin(Math.PI * u) - fall * u ** 2, z + q.range(-0.05, 0.05)]);
    const shoot = add(path, path.map((_, i) => trunkRadius * 0.14 * (1 - 0.2 * i)), id, 2, Math.max(0, parent), end < 0 ? 0 : 1), along = createStemSampler(stems[shoot]!);
    for (let n = 0; n < 3; n++) {
      const at = along(0.3 + 0.3 * n), [dx, dy, dz] = at.tangent, turn = q.range(-0.7, 0.7);
      site(`${id}/${n}`, shoot, 0.3 + 0.3 * n, at.point, [dx * Math.cos(turn) - dz * Math.sin(turn), dy, dz * Math.cos(turn) + dx * Math.sin(turn)], [end * 0.8, 1, q.range(-0.3, 0.3)], q.range(0.8, 1.1));
    }
  }
  return { stems, sites, center: [0, H, 0], radius: [length / 2 + 0.2, 0.4, depth / 2 + 0.2], referenceArea: length * depth, height: H + 0.2 };
}
