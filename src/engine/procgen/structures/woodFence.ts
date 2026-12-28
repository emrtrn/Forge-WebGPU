// Wooden fences (buildings plan PB4): three rails on heavy posts, or upright boards on two rails.
import { add, type Pair } from "../building/buildingKit.ts";
import type { Vec3 } from "../vector.ts";
import { FENCE_FOOT, UP, type FenceDraw, type Panel, type Post } from "./fenceLine.ts";

export function woodPost({ kits: { trim }, style: { infill, pillar }, height, far }: FenceDraw, post: Post): void {
  if (far) return;
  const { at, axes: [x, z] } = post, size = pillar.width * (post.pillar ? 1 : 0.8);
  const foot = at[1] - FENCE_FOOT, peak = at[1] + height + pillar.rise, shoulder = peak - Math.min(size / 4, 0.045);
  trim.box(infill.surface, [at[0], (foot + shoulder) / 2, at[2]], [UP, z, x], [shoulder - foot, size, size], "a+ a-", 0.006);
  // Match the ring left by the four vertical bevels at the shoulder.
  const h = size / 2, b = Math.min(0.006, size * 0.45);
  const ring: Pair[] = [[-h + b, h], [h - b, h], [h, h - b], [h, -h + b], [h - b, -h], [-h + b, -h], [-h, -h + b], [-h, h - b]];
  const atTop = ([s, d]: Pair): Vec3 => add(add([at[0], shoulder, at[2]], x, s), z, d);
  const tip: Vec3 = [at[0], peak, at[2]];
  ring.forEach((a, i) => {
    const next = ring[(i + 1) % ring.length]!;
    trim.polygon(infill.surface, [atTop(a), atTop(next), tip], (_, k) => [k * size / 2, k === 2 ? size / 2 : 0]);
  });
}

export function woodPanel({ kits: { trim }, style: { kind, infill }, height, far }: FenceDraw, { span, posts }: Panel): void {
  if (far) return;
  const { from, along, out, length, slope } = span, { surface } = infill;
  const p = (s: number, y: number, d = 0): Vec3 => [from[0] + along[0] * s + out[0] * d, from[1] + slope * s + y, from[2] + along[2] * s + out[2] * d];
  const start = posts[0] * 0.65, end = length - posts[1] * 0.65;
  const skip = `${posts[0] > 0 ? "a-" : ""} ${posts[1] > 0 ? "a+" : ""}`;
  const rail = (y: number, depth: number, tall: number, uneven = false): void => {
    if (end <= start) return;
    const wobble = (): number => uneven ? trim.random.range(-0.012, 0.012) : 0;
    trim.beam(surface, p(start, y + wobble(), depth), p(end, y + wobble(), depth), 0.045, tall, UP, skip);
  };
  if (kind === "rails") {
    const low = height * 0.23, high = height - 0.085;
    for (const y of [low, (low + high) / 2, high]) rail(y, 0, 0.13, true);
    return;
  }

  for (const y of [height * 0.24, height * 0.77]) rail(y, -0.03, 0.075);
  const clear = length - posts[0] - posts[1], pitch = infill.gap, width = Math.min(0.095, pitch * 0.92);
  const count = Math.floor((clear - width + 1e-6) / pitch) + 1;
  for (let i = 0; i < count; i += 1) {
    const s = posts[0] + clear / 2 + (i - (count - 1) / 2) * pitch;
    const top = height + trim.random.range(-0.012, 0.012), point = Math.min(width / 2, (top - 0.05) / 2), h = top - point;
    if (h <= 0.05) continue;
    trim.box(surface, p(s, (0.05 + h) / 2), [UP, out, along], [h - 0.05, 0.02, width], "a+");
    const atCap = (x: number, rise: number, d: number): Vec3 => add(add(p(s, h + rise), along, x * width / 2), out, d * 0.01);
    const [a, b, c, d, e, f] = [atCap(-1, 0, 1), atCap(1, 0, 1), atCap(0, point, 1), atCap(-1, 0, -1), atCap(1, 0, -1), atCap(0, point, -1)];
    for (const face of [[a, b, c], [e, d, f], [b, e, f, c], [d, a, c, f]]) {
      trim.polygon(surface, face, (v) => [v[1] - p(s, h)[1], width / 2]);
    }
  }
}
