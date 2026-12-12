import type { CoastSegment, CoastSegmentKind, SeaSide, TerrainGeologyCoast } from "./terrainGeologyCoast.ts";

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const rocky = (kind: CoastSegmentKind): boolean => kind === "cliff" || kind === "platform";

function smoothstep(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

export function shorePhase(seed: number): number {
  let mixed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 4294967296 * Math.PI * 2;
}

/** The legacy Coast axes and wobble. `s` is along shore, `d` is positive inland. */
export function coastFrame(seed: number, seaSide: SeaSide, [cx, cz]: readonly [number, number]) {
  const ax = seaSide === "west" ? 1 : seaSide === "east" ? -1 : 0;
  const az = seaSide === "north" ? 1 : seaSide === "south" ? -1 : 0;
  const phase = shorePhase(seed);
  const along = (x: number, z: number) => -(x - cx) * az + (z - cz) * ax;
  const wave1 = (s: number) => 35 * Math.sin(s / 140 + phase);
  const wave2 = (s: number) => 20 * Math.sin(s / 310 - phase);
  return {
    along,
    distance(x: number, z: number): number {
      const inland = (x - cx) * ax + (z - cz) * az;
      const s = along(x, z);
      return inland - wave1(s) - wave2(s);
    },
    point(s: number, d = 0): [number, number] {
      const inland = d + wave1(s) + wave2(s);
      return [cx + ax * inland - az * s, cz + az * inland + ax * s];
    },
  };
}

export function bayWeight(s: number, from: number, to: number): number {
  return smoothstep(Math.min(s - from, to - s) / ((to - from) * 0.32));
}

/** Conservative cross-shore range for foliage jobs. Only rocky segments can exclude plants,
 * so an inward cove displacement cannot extend the band. */
export function coastBandNear(
  coast: TerrainGeologyCoast, x: number, z: number, radius: number,
): boolean {
  const frame = coastFrame(coast.shoreSeed, coast.seaSide, coast.origin);
  const s = frame.along(x, z);
  const d = frame.distance(x, z);
  // Bound the change in both sine waves across the job's square.
  const reach = radius * (1 + 35 / 140 + 20 / 310);
  const { cliff, platform, segments } = coast;
  const inland = Math.max(cliff.faceWidth + cliff.crestWidth, platform.width + platform.bluffWidth) + 4;
  const offshore = Math.max(cliff.apron, 3) + 4 + Math.max(...segments.map(({ horn }) => horn ?? 0));
  return d <= inland + reach && d >= -offshore - reach
    && segments.some(({ kind, from, to }) => rocky(kind) && from <= s + radius && to >= s - radius);
}

/** Resolve along-shore weights and shoreline shift in the same frame for terrain, paint and views. */
export function createCoastSampler(seed: number, coast: TerrainGeologyCoast, [ox, oz]: readonly [number, number] = [0, 0]) {
  const frame = coastFrame(seed, coast.seaSide, [coast.origin[0] + ox, coast.origin[1] + oz]);
  const { segments, blend, cliff, platform } = coast;
  const transitions = segments.slice(1).map((right, i) => {
    const left = segments[i]!;
    return Math.min(blend / 2, (left.to - left.from) / 2, (right.to - right.from) / 2);
  });
  const at = (s: number) => {
    let lo = 0, hi = segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (s < segments[mid]!.to) hi = mid;
      else lo = mid + 1;
    }
    const center = segments[lo]!;
    let cliff = Number(center.kind === "cliff"), platform = Number(center.kind === "platform");
    const mix = (neighbor: CoastSegment, share: number) => {
      cliff = lerp(cliff, Number(neighbor.kind === "cliff"), share);
      platform = lerp(platform, Number(neighbor.kind === "platform"), share);
    };
    const left = segments[lo - 1], right = segments[lo + 1];
    const leftBlend = transitions[lo - 1] ?? 0, rightBlend = transitions[lo] ?? 0;
    if (left && s - center.from < leftBlend) mix(left, smoothstep(0.5 - 0.5 * (s - center.from) / leftBlend));
    if (right && center.to - s < rightBlend) mix(right, smoothstep(0.5 - 0.5 * (center.to - s) / rightBlend));
    let shift = (center.indent ?? 0) * bayWeight(s, center.from, center.to);
    if (rocky(center.kind)) {
      const reach = Math.min(blend * 1.5, (center.to - center.from) / 2);
      const horn = (distance: number) => smoothstep(1 - Math.abs(2 * distance / reach - 1));
      shift -= (left?.horn ?? 0) * horn(s - center.from) + (right?.horn ?? 0) * horn(center.to - s);
    }
    return { kind: center.kind, cliff, platform, shift };
  };
  const rockMask = (x: number, z: number, s = at(frame.along(x, z))) => {
    if (!s.cliff && !s.platform) return 0;
    const d = frame.distance(x, z) - s.shift;
    return s.cliff * smoothstep((d + cliff.apron + 4) / 4) * smoothstep((cliff.faceWidth + cliff.crestWidth + 4 - d) / 4)
      + s.platform * smoothstep((d + 7) / 4) * smoothstep((platform.width + platform.bluffWidth + 4 - d) / 4);
  };
  return {
    frame, at, rockMask,
    sample(x: number, z: number) {
      const s = at(frame.along(x, z));
      return { kind: s.kind, rocky: rocky(s.kind) && rockMask(x, z, s) >= 0.5 };
    },
    distance(x: number, z: number): number {
      return frame.distance(x, z) - at(frame.along(x, z)).shift;
    },
    shore(s: number, inland = 0): [number, number] {
      return frame.point(s, at(s).shift + inland);
    },
  };
}
