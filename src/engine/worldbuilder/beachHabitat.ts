// The reviewed Coast and Island deposition field. Generate in world space before
// partitioning. Sampling uses the final triangles, before splitting the sand mask.
import { createStream } from "../procgen/random.ts";
import { createCoastSampler } from "../terrain/coastSampler.ts";
import { terrainHeightAt, terrainLayerWeightsAt, terrainFaceNormalAt } from "../terrain/terrainHeightQuery.ts";
import type { WorldTerrainDef, TerrainTileData } from "../terrain/terrainTypes.ts";
import { gradientNoise } from "./noise.ts";
import type { BeachType } from "./beachAssets.ts";

const { sin, cos } = Math, tau = 2 * Math.PI;
const shells = ["scallop", "snail", "cockle", "chips"] as const;
const radii: Partial<Record<BeachType, number>> = { minerals: .12, washed: .12, twigs: .13, wood: .28, wrack: .094, leaves: .076 };
interface BeachItem {
  name: BeachType; x: number; z: number; scale: number; yaw: number; seed: number; zone: number;
  ridge?: number; sand?: number; rock?: number;
}
export const clamp = (v: number) => Math.max(0, Math.min(1, v));
export function ramp(a: number, b: number, v: number) {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}
export type BeachHabitat = ReturnType<typeof beachHabitat>;
export function beachHabitat(def: WorldTerrainDef, tiles: ReadonlyMap<string, TerrainTileData>, seed: number,
  sea: number, blocked: (x: number, z: number) => boolean) {
  const sand = def.layers.findIndex(l => l.id === "seabed"), rock = def.layers.findIndex(l => l.id === "rock");
  if (sand < 0 || rock < 0) throw Error("Missing shore paint layers");
  const lookup = { tile: (i: number, j: number) => tiles.get(i + '_' + j) };
  const h = (x: number, z: number) => terrainHeightAt(def, lookup, x, z);
  const normal = (x: number, z: number) => terrainFaceNormalAt(def, lookup, x, z)!;
  const c = def.geology?.coast;
  const coast = c && createCoastSampler(c.shoreSeed, c, def.geology?.offset);
  const n = (x: number, z: number, s: number, k = 0) => gradientNoise(x / s + .32, z / s + .76, seed + k);
  // Island: nearest still-water contour in eight directions, interpolated between 2 m samples.
  function radial(x: number, z: number, y: number): [number, number] {
    let best = 92, water = 0;
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, dx = Math.cos(a), dz = Math.sin(a);
      if ((h(x + dx * 24, z + dz * 24) ?? sea) < sea) water++;
      let old = y;
      for (let s = 2; s < best + 2; s += 2) {
        const elevation = h(x + dx * s, z + dz * s);
        if (elevation === null) break;
        const v = elevation - sea;
        if ((v < 0) !== (y < 0)) {
          best = Math.min(best, s - 2 * v / (v - old));
          break;
        }
        old = v;
      }
    }
    return [y < 0 ? -best : best, clamp(water / 5)];
  }
  function sample(x: number, z: number) {
    const height = h(x, z);
    if (height === null) return;
    const y = height - sea;
    if (y < -3 || y > 11) return;
    const w = terrainLayerWeightsAt(def, lookup, x, z);
    if (!w || w[sand]! < .015 || w[rock]! > .42 || blocked(x, z)) return;
    let d, exposure;
    if (coast) {
      const s = coast.frame.along(x, z), p = coast.at(s);
      d = coast.distance(x, z);
      const curve = 2 * p.shift - coast.at(s - 22).shift - coast.at(s + 22).shift;
      exposure = clamp((p.kind === 'cove' ? .32 : .82) - curve * .018 + n(x, z, 52) * .38);
    } else {
      [d, exposure] = radial(x, z, y);
    }
    const up = normal(x, z), grade = Math.hypot(up[0], up[2]) / up[1];
    const reach = .26 + .28 * exposure + .16 * n(x, z, 21, 3) + .09 * n(x, z, 6, 7);
    const edge = Math.max(y - reach, (d - 5 - 5 * exposure) * .06);
    const wet = 1 - ramp(-.19, .17, edge);
    const wash = 1 - ramp(.04, .30, Math.abs(edge));
    const pockets = clamp(.43 + n(x, z, 13, 8) * 1.25 + n(x, z, 3, 1) * .7 + .17 * (1 - exposure));
    const ridge = height - ((h(x - 6, z) ?? height) + (h(x + 6, z) ?? height) + (h(x, z - 6) ?? height) + (h(x, z + 6) ?? height)) * .25;
    const zone = y < 0 ? 0 : y < .15 ? 1 : edge < -.1 ? 2 : edge < .21 ? 3 : d < 15 ? 4 : d < 30 ? 5 : w[sand]! > .42 ? 6 : 7;
    return { x, z, y, up, d, exposure, wet, edge, wash, pockets, ridge, zone, grade, sand: w[sand]!, rock: w[rock]! };
  }
  return {
    h, normal, coast, n, sample, seed, sea,
    left: Math.ceil(def.origin[0]), top: Math.ceil(def.origin[2]),
    right: Math.floor(def.origin[0] + def.spacing * def.tileQuads * def.tilesX),
    bottom: Math.floor(def.origin[2] + def.spacing * def.tileQuads * def.tilesZ)
  };

}

/** Split a single byte of the existing beach mask. Leave rounding residue on the dry layer. */
export function sandWeights(env: BeachHabitat, x: number, z: number, height: number, weight: number,
  withWet: boolean, withDrift: boolean) {
  const p = env.sample(x, z);
  const wet = withWet ? Math.round(weight * (p?.wet ?? (height < env.sea ? 1 : 0))) : 0;
  const fraction = withDrift && weight > wet
    ? clamp(.24 + .78 * env.n(x, z, 11, 29) + .42 * env.n(x, z, 4, 16) + .29 * (p?.ridge ?? 0)) : 0;
  return { wet, drift: Math.round((weight - wet) * fraction) };
}

export function deposits(env: BeachHabitat, density = 1) {
  const { sample, seed, coast, h, sea, left, right, top, bottom } = env, items: BeachItem[] = [];
  // A jittered metre grid with satellites mostly along the contour. No camera input.
  for (let z = top + 3; z < bottom - 3; z++) for (let x = left + 3; x < right - 3; x++) {
    if (coast) {
      const d = coast.distance(x, z);
      if (d < -5 || d > 51) continue;
    } else if (h(x, z)! < sea - .45 || h(x, z)! > sea + 3.1) continue;
    const rng = createStream(seed, 'shore/' + x + '/' + z);
    const p = sample(x + rng.next(), z + rng.next());
    if (!p || p.sand < .42 || p.grade > .31 || p.y < -.26 || p.d > 46 || p.d < -4) continue;
    const load = (.015 + .82 * p.wash + .12 * (1 - ramp(2, 17, p.d)) + .035 * ramp(12, 26, p.d)) *
      (.045 + p.pockets ** 2) * (p.y < 0 ? .35 : 1);
    if (rng.next() > density * load) continue;
    const count = 1 + Math.floor(rng.next() ** 2 * 7);
    const tangent = Math.atan2(-p.up[2], p.up[0]);
    for (let i = 0; i < count; i++) {
      const t = i ? rng.range(-.76, .76) : 0, k = i ? rng.range(-.23, .23) : 0;
      const v = i ? sample(p.x + Math.sin(tangent) * t + Math.cos(tangent) * k, p.z + Math.cos(tangent) * t - Math.sin(tangent) * k) : p;
      if (!v || v.sand < .4 || v.grade > .32 || v.y < -.27) continue;
      const r = rng.next(), debris = v.y > .18 && r < .62 * v.wash;
      const name: BeachType = debris ? (r < .003 ? 'wood' : r < .062 ? 'fibre' : r < .17 ? 'twigs' : r < .25 ? 'leaves' : 'wrack') :
        rng.next() < .52 ? (v.wet > .55 ? 'washed' : rng.next() < .6 ? 'oval' : 'minerals') : shells[rng.int(0, 3)]!;
      const yaw = name === 'wood' ? tangent + rng.range(-.55, .55) : tau * rng.next();
      items.push({ name, x: v.x, z: v.z, zone: v.zone, scale: rng.range(.51, 1.09), yaw, seed: rng.int(1, 2147483647) });
    }
  }
  // Reject overlaps in world space before splitting into families or cells.
  const occupied = new Map<string, { x: number; z: number; radius: number }[]>();
  return items.filter(({ x, z, name, scale }) => {
    const i = Math.floor(x), j = Math.floor(z);
    const radius = (radii[name] ?? .04) * scale;
    for (let u = i - 1; u <= i + 1; u++) for (let v = j - 1; v <= j + 1; v++) {
      for (const p of occupied.get(u + ',' + v) ?? []) if (Math.hypot(x - p.x, z - p.z) < radius + p.radius) return false;
    }
    const key = i + ',' + j;
    if (!occupied.has(key)) occupied.set(key, []);
    occupied.get(key)!.push({ x, z, radius });
    return true;
  });
}

export function vegetation(env: BeachHabitat, density = 1) {
  const { n, sample, coast, h, seed, sea, left, right, top, bottom } = env, items: BeachItem[] = [];
  // Recruit groups in lee pockets and on convex crests. A coarse break in
  // the along-shore field leaves natural bare passages across both flanks.
  for (let z = top + 5; z <= bottom - 5; z += 2) for (let x = left + 5; x <= right - 5; x += 2) {
    if (coast) {
      const d = coast.distance(x, z);
      if (d < 6 || d > 86) continue;
    } else if (h(x, z)! < sea + .4 || h(x, z)! > sea + 9) continue;
    const rng = createStream(seed, 'dune/' + x + '/' + z);
    const p = sample(x + rng.range(-1, 1), z + rng.range(-1, 1));
    if (!p || p.wet > .01 || p.grade > .51 || p.rock > .14 || p.y < .73 || p.d < 10 || p.sand < .036) continue;
    const along = coast ? coast.frame.along(x, z) : Math.atan2(z - (top + bottom) / 2, x - (left + right) / 2) * 180;
    const gap = ramp(-.36, -.06, n(along, 13, 19, 43) + .13 * n(x, z, 10, 12));
    const crest = ramp(.035, .39, p.ridge), lee = ramp(.91, .35, p.sand);
    const drift = clamp(.49 + 1.38 * n(x, z, 8, 76) + .62 * n(x, z, 3.8, 8));
    const habitat = ramp(9, 23, p.d) * ramp(.04, .27, p.sand) * (.072 + crest * .81 + lee * .54);
    if (rng.next() > gap * drift * habitat * density) continue;
    const total = rng.int(4, 13), size = rng.range(.69, 1.24);
    for (let j = 0; j < total; j++) {
      const a = 2.4 * j + rng.range(-.45, .45), r = Math.sqrt(j) * rng.range(.28, .57);
      const q = sample(p.x + r * cos(a), p.z + r * 1.29 * sin(a));
      if (!q || q.wet > .01 || q.grade > .52 || q.rock > .14 || q.d < 10 || q.y < .71 || q.sand < .027) continue;
      const name = rng.next() < .2 && !crest ? 'runner' : j > total * .73 || q.sand > .95 ? 'shoot' :
        rng.next() < .31 + .43 * q.exposure + .16 * crest ? 'straw' : 'marram';
      items.push({
        x: q.x, z: q.z, zone: q.zone, name, scale: size * rng.range(.64, 1.11),
        yaw: rng.range(-.61, .61), seed: rng.int(1, 2147483647), ridge: q.ridge, rock: q.rock, sand: q.sand
      });
    }
  }
  return items;
}

// Align +Y to the triangle normal, then yaw in the tangent plane.
export function rotation([x, y, z]: readonly [number, number, number], yaw: number): [number, number, number, number] {
  const a = Math.sqrt(2 * (1 + y)), c = Math.cos(yaw / 2), s = Math.sin(yaw / 2);
  return [(z * c + x * s) / a, a * .5 * s, (z * s - x * c) / a, a * .5 * c];
}
