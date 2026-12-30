import type { Vec3 } from "../../core/index.ts";
import type { RoadSection } from "../procgen/road/roadSection.ts";
import { createStream } from "../procgen/random.ts";
import type { LandscapeSplineMeshChain } from "./landscape.ts";
import { add, distance, dot, frameAt, rightOf, unit, type SampledPath, type Vec2 } from "./roadPath.ts";
import { defaultTraffic, snowUseProfile, TRAFFIC_AMOUNT, wheelLines, type SnowUseProfile } from "./snowUse.ts";

interface Frame { point: Vec2; tangent: Vec2 }
interface Approach {
  readonly profile: SnowUseProfile;
  readonly traffic: number;
  readonly along: number;
  /** Zero for the through road, otherwise sign of increasing distance away from the port. */
  readonly sign: number;
  readonly frames: readonly Frame[];
}
interface SnowCorner {
  readonly centre: Vec2;
  readonly radius: number;
  /** The arc's angle, and the metres of side road between its end and the port. */
  readonly sweep: number;
  readonly straight: number;
  /** How far the kerb stands out into the road at the through road and at the port (parking bays). */
  readonly out: Vec2;
}
export interface SnowMouth {
  readonly main: string;
  readonly side: string;
  readonly at: Vec3;
  readonly angle: number;
  readonly bank: number;
  /** The opening in through-road metres. Half includes any parking bay. */
  readonly from: number;
  readonly to: number;
  readonly half: number;
  readonly corners: readonly SnowCorner[];
  readonly through: Approach;
  readonly approach: Approach;
}

/** Cache ten local frames instead of retaining either spline or a callback into the road builder. */
export function snowApproach(path: SampledPath, chain: LandscapeSplineMeshChain, section: RoadSection,
  along: number, sign: number): Approach {
  const override = (chain.segments.find(s => along <= s.distanceEnd) ?? chain.segments.at(-1))?.traffic;
  const frames = (sign ? [0, 2, 3.5, 5] : [-10, -12, -14, 10, 12, 14]).map(offset => {
    const { point, tangent } = frameAt(path, along + offset * (sign || 1));
    return { point, tangent };
  });
  return { profile: snowUseProfile(section), traffic: override ? TRAFFIC_AMOUNT[override] : defaultTraffic(section), along, sign, frames };
}

interface LaneEnd extends Frame { gauge: number }
export interface SnowTurn {
  readonly start: LaneEnd;
  readonly end: LaneEnd;
  readonly points: readonly Vec2[];
  readonly traffic: number;
  readonly strength: number;
  readonly light: boolean;
  readonly phase: number;
  readonly movement: "near" | "far" | "straight";
}

// Across is positive along rightOf(tangent), including when the road was built in reverse.
function lane(road: Approach, index: number, side: number, direction: number): LaneEnd {
  const { profile, frames } = road;
  const { point, tangent } = frames[index]!;
  const [left, right] = wheelLines(profile, side > 0 ? profile.lanes - 1 : 0);
  return { point: add(point, rightOf(tangent), (left + right) / 2), gauge: (right - left) / 2,
    tangent: [tangent[0] * direction, tangent[1] * direction] };
}

interface Curve { start: LaneEnd; end: LaneEnd; a: Vec2; b: Vec2 }

/** Reject tight curvature anywhere, including the ends. The corner circles reserve room for
 * the inside tyre and its shoulder. Lengthening a handle pulls the turn away from that corner. */
function fits({ start, end, a, b }: Curve, mouth: SnowMouth): boolean {
  const [x, z] = start.point, [ex, ez] = end.point;
  const ax = a[0] - x, az = a[1] - z, bx = b[0] - a[0], bz = b[1] - a[1], cx = ex - b[0], cz = ez - b[1];
  for (let i = 0; i <= 32; i++) {
    const t = i / 32, u = 1 - t;
    const dx = u * u * ax + 2 * t * u * bx + t * t * cx, dz = u * u * az + 2 * t * u * bz + t * t * cz;
    const ddx = u * (bx - ax) + t * (cx - bx), ddz = u * (bz - az) + t * (cz - bz);
    const speed2 = dx * dx + dz * dz;
    if (speed2 < .01 || speed2 * speed2 * speed2 < (2 * 4.64 / 3 * (dx * ddz - dz * ddx)) ** 2) return false;
    const px = u ** 3 * x + 3 * u * t * (u * a[0] + t * b[0]) + t ** 3 * ex;
    const pz = u ** 3 * z + 3 * u * t * (u * a[1] + t * b[1]) + t ** 3 * ez;
    for (const corner of mouth.corners) {
      if (kerbRoom(mouth, corner, px, pz) < (mouth.approach.profile.centre ? .97 : 1.1)) return false;
    }
  }
  return true;
}

/** Metres from a point in the mouth to a corner's kerb. The kerb follows the arc, then the side road up to its port. */
export function kerbRoom(mouth: SnowMouth, { centre, radius, sweep, straight, out }: SnowCorner, x: number, z: number): number {
  const { tangent } = mouth.approach.frames[0]!;
  const dx = x - centre[0], dz = z - centre[1];
  const inward = -(dx * tangent[0] + dz * tangent[1]) * mouth.approach.sign;
  const lateral = Math.abs(dx * tangent[1] - dz * tangent[0]);
  // The last triangles of the mouth reach past the port.
  const beside = inward < 0 && inward >= -straight - 1;
  const reach = beside ? lateral : Math.sqrt(dx * dx + dz * dz);
  if (!out[0] && !out[1]) return reach - radius;
  // Metres back from the port, over the strips' whole length.
  const back = beside ? Math.max(0, straight + inward) : inward < 0 ? 0 : straight + Math.min(sweep, Math.atan2(inward, lateral)) * radius;
  const t = 1 - back / (straight + sweep * radius);
  return reach - radius - out[0] - (out[1] - out[0]) * t * t * (3 - 2 * t);
}

function curve(start: LaneEnd, end: LaneEnd, mouth: SnowMouth, shift: number, bias: number): Curve | undefined {
  const chord = distance(start.point, end.point);
  const cos = dot(start.tangent, end.tangent);
  // Circular-arc handle length, expressed as a fraction of the chord.
  const handle = chord * 2 / (3 * (1 + Math.sqrt((1 + Math.max(-1, cos)) / 2)));
  for (const adjust of [0, .1, -.1, .21, -.21, .32, .44, .58]) {
    for (const balance of [0, .13, -.13, .27, -.27]) {
      const h = handle * (1 + adjust) + shift, skew = bias + balance * handle;
      if (h - Math.abs(skew) < 1) continue;
      const candidate = { start, end, a: add(start.point, start.tangent, h + skew), b: add(end.point, end.tangent, skew - h) };
      if (fits(candidate, mouth)) return candidate;
    }
  }
  return undefined;
}

function sample({ start, end, a, b }: Curve, offset = 0): Vec2[] {
  const n = Math.ceil((distance(start.point, a) + distance(a, b) + distance(b, end.point)) / .45);
  const normal = rightOf(start.tangent);
  return Array.from({ length: n + 1 }, (_, i): Vec2 => {
    const t = i / n, u = 1 - t;
    // Aligned opposite arms would put every secondary pair on the exact same
    // line, regardless of handle length. Ease sideways and back with zero end slope.
    const drift = offset * 16 * t * t * u * u;
    return [
      u ** 3 * start.point[0] + 3 * t * u * (u * a[0] + t * b[0]) + t ** 3 * end.point[0] + normal[0] * drift,
      u ** 3 * start.point[1] + 3 * t * u * (u * a[1] + t * b[1]) + t ** 3 * end.point[1] + normal[1] * drift,
    ];
  });
}

// A single cubic can cut across a tight inside corner. Move its apex into
// the junction and fit the incoming and outgoing halves to a shared tangent.
function widened(start: LaneEnd, end: LaneEnd, mouth: SnowMouth, dir: number, offset: number) {
  const corner = mouth.corners[dir > 0 ? 1 : 0]!;
  const tangent = unit(add(start.tangent, end.tangent, 1));
  const sign = -dir * mouth.bank, radius = 4.8;
  const centre = add(corner.centre, rightOf(tangent), sign * (corner.radius + 1.25 + offset - radius));
  const arc = (angle: number) => {
    const c = Math.cos(angle), s = Math.sin(angle) * sign;
    const heading: Vec2 = [tangent[0] * c - tangent[1] * s, tangent[0] * s + tangent[1] * c];
    return { point: add(centre, rightOf(heading), radius * sign), tangent: heading, gauge: .75 };
  };
  for (const angle of [.68, .5, .83]) {
    const first = curve(start, arc(-angle), mouth, 0, 0);
    const last = first && curve(arc(angle), end, mouth, 0, 0);
    if (first && last) return [...sample(first), ...Array.from({ length: 19 }, (_, i) => arc((i - 9) * angle / 10).point), ...sample(last)];
  }
  return undefined;
}

/** Paths are oriented out of the side street towards either end of the through road.
 * Facing mouths share one set of straight-through movements, owned by the positive bank. */
export function snowTurns(mouth: SnowMouth, mouths: readonly SnowMouth[]): SnowTurn[] {
  const steps = snowTurnSteps(mouth, mouths);
  let next = steps.next();
  while (!next.done) next = steps.next();
  return next.value;
}

export function* snowTurnSteps(mouth: SnowMouth, mouths: readonly SnowMouth[]): Generator<void, SnowTurn[]> {
  const { at, bank, through, approach } = mouth;
  const rng = createStream(0, "snow/" + at[0] + "/" + at[2] + "/" + bank);
  const turns: SnowTurn[] = [];
  const traffic = Math.min(approach.traffic, through.traffic);
  function* movement(kind: SnowTurn["movement"], dir: number, other?: Approach) {
    const near = kind === "near", straight = kind === "straight";
    const pathTraffic = other ? Math.min(approach.traffic, other.traffic) : traffic;
    if (!pathTraffic) return;
    const count = near ? rng.int(3, 4) : 3;
    for (let i = 0; i <= count; i++) {
      const shift = i ? rng.range(-1.8, 2.6) : near ? rng.range(1.2, 2.2) : rng.range(-.5, 1.5);
      const bias = i ? rng.range(-1.5, 1.5) : rng.range(-.55, .55);
      const first = i ? rng.int(0, 2) : 1, last = i ? rng.int(0, 2) : 1;
      let path: Pick<SnowTurn, "start" | "end" | "points"> | undefined;
      for (let k = 0; !path && k < 9; k++) {
        yield;
        const s = 1 + (first + k) % 3, e = (last + Math.floor(k / 3)) % 3;
        const side = (near || straight ? -1 : 1) * dir * bank;
        const start = lane(approach, s, side * approach.sign, -approach.sign);
        const end = other ? lane(other, 1 + e, -side * other.sign, other.sign)
          : lane(through, (dir > 0 ? 3 : 0) + e, near ? bank : -bank, dir);
        const arc = curve(start, end, mouth, shift, bias);
        const offset = straight && i && dot(start.tangent, end.tangent) > .99 ? bias * .22 : 0;
        const points = arc ? sample(arc, offset) : near && dot(start.tangent, end.tangent) < -.18
          ? widened(start, end, mouth, dir, i ? rng.range(0, .4) : 0) : undefined;
        if (points) path = { start, end, points };
      }
      if (!path) continue;
      turns.push({ ...path, movement: kind, traffic: pathTraffic,
        light: !!i, phase: rng.range(0, 64), strength: (near ? 1 : straight ? .85 : .7) * (i ? rng.range(.7, 1) : 1) });
    }
  }
  for (const dir of [-1, 1]) {
    yield* movement("near", dir);
    yield* movement("far", dir);
  }
  if (bank > 0) for (const other of mouths) {
    if (other.bank === bank || other.main !== mouth.main || Math.hypot(other.at[0] - at[0], other.at[2] - at[2]) > 6) continue;
    yield* movement("straight", 1, other.approach);
    if (approach.profile.lanes > 1 || other.approach.profile.lanes > 1) yield* movement("straight", -1, other.approach);
  }
  return turns;
}

export function turnNormal(turn: SnowTurn, i: number): Vec2 {
  const points = turn.points;
  if (!i) return rightOf(turn.start.tangent);
  if (i === points.length - 1) return rightOf(turn.end.tangent);
  const a = points[i - 1]!, b = points[i + 1]!;
  return rightOf(unit([b[0] - a[0], b[1] - a[1]]));
}
