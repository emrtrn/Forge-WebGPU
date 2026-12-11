import { MAX_GEOLOGY_FORMATIONS, type GeologyFormation, type TerrainGeology } from "../terrain/terrainGeology.ts";
import type { BriefTerrain } from "./briefTerrain.ts";
import { benchBox, benchFootprint, createBenchPatch, type BenchFootprint } from "./geologyBench.ts";
import { createLandformBuckets, nearestGully } from "./geologyFootprints.ts";
import { DEG } from "./geologyLandformMath.ts";
import { createClearance } from "./geologyLandforms.ts";
import type { FormationModel, GeologyProfile } from "./geologyProfile.ts";
import { geologyHash } from "./noise.ts";
import type { WorldPoint } from "./normalize.ts";
import { briefWorldBounds, type WorldBrief } from "./worldBrief.ts";

export interface FormationModule {
  id: string;
  formation: string;
  kind: GeologyFormation["kind"];
  model: FormationModel;
  /** Top front centre, in world metres. */
  center: WorldPoint;
  yaw: number;
  length: number;
  depth: number;
  height: number;
  topLift?: number;
}

export type SeatedFormation = FormationModule & { y: number };
type SampleHeight = (x: number, z: number) => number | null;
type Site = { at: WorldPoint; yaw: number; relief: number };

const distance = (a: WorldPoint, b: WorldPoint): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const angleDelta = (a: number, b: number): number => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const downhill = (yaw: number): WorldPoint => [Math.sin(yaw), Math.cos(yaw)];
const along = ([x, z]: WorldPoint, [dx, dz]: WorldPoint, metres: number): WorldPoint => [x + dx * metres, z + dz * metres];
const strike = (yaw: number): WorldPoint => [Math.cos(yaw), -Math.sin(yaw)];
const roll = (seed: number, i: number, j: number, channel: number): number => geologyHash(seed, i, j, channel) / 2 ** 32;
export const FORMATION_FRONT = 0.5;
const EDGE_SAMPLES = [-1, -0.5, 0, 0.5, 1];
/** How far a run's last piece sinks towards the hillside, deepest that fits. */
const END_DROPS = [1.1, 0.7];

export function formationPoint({ center: [x, z], yaw }: Pick<FormationModule, "center" | "yaw">, u: number, v: number): WorldPoint {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [x + c * u + s * v, z - s * u + c * v];
}

function exposure(
  module: Pick<FormationModule, "center" | "yaw" | "length" | "depth" | "kind">,
  height: (x: number, z: number) => number,
): { back: number; low: number; high: number } {
  const row = (v: number) => EDGE_SAMPLES.map((u) => height(...formationPoint(module, u * module.length / 2, v)));
  const front = row(FORMATION_FRONT), mid = Math.max(...row(-module.depth / 2)), back = row(-module.depth);
  const cliff = module.kind === "cliff";
  return {
    back: Math.min(...back),
    low: Math.max(Math.max(...front) + (cliff ? 1.5 : 1.2), mid + (cliff ? -0.35 : 0.1),
      cliff ? Math.max(...back) - 2 : -Infinity),
    high: Math.min(...front) + (cliff ? 7 : 3.2),
  };
}

/** Local Z spans the buried back and the protruding face. */
export function formationFootprint(module: FormationModule): GeologyFormation {
  return { kind: module.kind, center: formationPoint(module, 0, (FORMATION_FRONT - module.depth) / 2),
    halfExtents: [module.length / 2, (module.depth + FORMATION_FRONT) / 2], yaw: module.yaw };
}

export function formationCorners(module: FormationModule): WorldPoint[] {
  const hx = module.length / 2;
  return [formationPoint(module, -hx, -module.depth), formationPoint(module, hx, -module.depth),
    formationPoint(module, hx, FORMATION_FRONT), formationPoint(module, -hx, FORMATION_FRONT)];
}

function insideBench({ bench, c, s }: BenchFootprint, [x, z]: WorldPoint, [ox, oz]: WorldPoint): boolean {
  const u = x - ox - bench.center[0], v = z - oz - bench.center[1];
  return ((c * v - s * u) / bench.radii[0]) ** 2 + ((c * u + s * v) / bench.radii[1]) ** 2 <= 1;
}

function endModel(i: number, count: number): FormationModel {
  return i === 0 ? "cliffLeft" : i === count - 1 ? "cliffRight" : "cliff";
}

export function planFormations(brief: WorldBrief, ground: BriefTerrain, geology: TerrainGeology, profile: GeologyProfile): FormationModule[] {
  if (geology.selection.generatorVersion < 4 || !profile.formations) return [];
  const { cliff, outcrop } = profile.formations;
  const { seed, selection } = geology;
  const factors = profile.characters[selection.character].formations;
  const density = selection.density ?? 1;
  const bounds = briefWorldBounds(brief);
  const clearance = createClearance(brief, ground, bounds);
  const offset = geology.offset ?? [0, 0];
  const [ox, oz] = offset;
  const forms = geology.landforms ?? [];
  const benches = forms.filter((form) => form.kind === "bench").map(benchFootprint);
  const footprints = createLandformBuckets(bounds, benches, forms.filter((form) => form.kind === "gully"), ox, oz, 10);
  const h = ground.height;
  const relief = (p: WorldPoint, yaw: number): number => {
    const d = downhill(yaw);
    return h(...along(p, d, -5)) - h(...along(p, d, 2));
  };
  const nearby = (p: WorldPoint) => footprints?.(p[0] - ox, p[1] - oz) ?? [];
  const gullyDistance = (p: WorldPoint): number => {
    let distance = Infinity;
    for (const shape of nearby(p)) {
      if (!Array.isArray(shape)) continue;
      const { closest, width } = nearestGully(shape, p[0] - ox, p[1] - oz);
      distance = Math.min(distance, Math.sqrt(closest) - width);
    }
    return distance;
  };
  const result: FormationModule[] = [];
  const topLift = (n: number, i: number): number => 0.15 + 0.35 * roll(seed, n, i, 154);
  const make = (site: Site, kind: GeologyFormation["kind"], n: number, i: number, model: FormationModel): FormationModule => {
    const { length, depth, height } = kind === "cliff" ? cliff : outcrop;
    const formation = `${kind}-${n}`;
    return { id: `geo-${formation}-${i}`, formation, kind, model, center: site.at, yaw: site.yaw, length, depth, height,
      ...(kind === "outcrop" ? { topLift: topLift(n, i) } : {}) };
  };
  const cliffClearance = Math.hypot(cliff.length / 2, cliff.depth) + 2;
  const turn = cliff.turn * DEG;
  const contourDeltas = Array.from({ length: 25 }, (_, i) => (i - 12) / 12);
  const backLevel = (at: WorldPoint, yaw: number): number => h(...along(at, downhill(yaw), -cliff.depth));
  const cliffLevels: number[] = [];
  let chain = 0;
  for (const shape of benches) {
    const { bench } = shape;
    const capacity = Math.floor(2 * bench.radii[0] / (cliff.spacing * cliff.modules[1] + cliff.gap));
    const candidates = Math.min(capacity, Math.round(capacity * cliff.density * (factors?.cliff ?? 1) * density));
    if (!candidates) continue;
    const box = benchBox(shape);
    const patch = createBenchPatch(box, 8, (x, z) => h(x + ox, z + oz));
    const gradient = new Float64Array(3);
    const yawAt = (p: WorldPoint): number => {
      patch.sample(p[0] - ox, p[1] - oz, gradient);
      return Math.atan2(-gradient[1]!, -gradient[2]!);
    };
    const valid = (site: Site): boolean => {
      const p = site.at;
      if (clearance(...p) < cliffClearance || gullyDistance(p) < 5
        || !formationCorners(make(site, "cliff", 0, 0, "cliff")).every((corner) => insideBench(shape, corner, offset))) return false;
      const [tx, tz] = strike(site.yaw), [dx, dz] = downhill(site.yaw);
      return result.every(({ center: q }, i) => {
        const x = q[0] - p[0], z = q[1] - p[1];
        return Math.hypot(x, z) >= cliff.gap || (Math.hypot((x * tx + z * tz) / cliff.gap,
          (x * dx + z * dz) / Math.min(cliff.gap, 14)) >= 1 && Math.abs(h(...p) - cliffLevels[i]!) >= cliff.relief);
      });
    };
    const seeds: Site[] = [];
    for (let z = Math.ceil((box.top + oz) / 4) * 4; z <= box.bottom + oz; z += 4) {
      for (let x = Math.ceil((box.left + ox) / 4) * 4; x <= box.right + ox; x += 4) {
        const p: WorldPoint = [x, z];
        if (!insideBench(shape, p, offset) || clearance(...p) < cliffClearance) continue;
        const yaw = yawAt(p), d = downhill(yaw);
        let best: Site = { at: p, yaw, relief: relief(p, yaw) };
        for (const shift of [-6, -4, -2, 2, 4, 6]) {
          const at = along(p, d, shift);
          const r = relief(at, yaw);
          if (r > best.relief) best = { at, yaw, relief: r };
        }
        if (best.relief >= cliff.relief && best.relief <= cliff.maxRelief && valid(best)) seeds.push(best);
      }
    }
    seeds.sort((a, b) => b.relief - a.relief || a.at[0] - b.at[0] || a.at[1] - b.at[1]);
    const grow = (site: Site, side: number, turn: number): Site | undefined => {
      const heading = site.yaw;
      const level = backLevel(site.at, heading);
      const ahead = along(site.at, strike(heading), side * cliff.spacing);
      const preferred = angleDelta(yawAt(ahead), heading);
      const deltas = [Math.max(-turn, Math.min(turn, preferred)), ...contourDeltas.map((share) => share * turn)];
      let smallestChange = 0.5;
      let best: Site | undefined;
      for (const delta of deltas) {
        const yaw = heading + delta;
        const at = along(site.at, strike(yaw), side * cliff.spacing);
        const change = Math.abs(backLevel(at, yaw) - level);
        if (change > smallestChange) continue;
        const r = relief(at, yawAt(at));
        const next = { at, yaw, relief: r };
        if (change === smallestChange && best && r <= best.relief) continue;
        if (r >= 0.7 * cliff.relief && r <= cliff.maxRelief && valid(next)) {
          best = next;
          smallestChange = change;
        }
      }
      return best;
    };
    let accepted = 0;
    for (const start of seeds) {
      if (accepted >= candidates) break;
      if (!valid(start)) continue;
      const [minModules, maxModules] = cliff.modules;
      const share = roll(seed, start.at[0] * 16, start.at[1] * 16, 140);
      const limit = Math.min(maxModules, minModules + 1 + Math.floor((maxModules - minModules) * share));
      if (result.length + limit > MAX_GEOLOGY_FORMATIONS) continue;
      const paths = [[], []] as [Site[], Site[]];
      const active = [true, true];
      for (let n = 1; n < limit && active.some(Boolean);) {
        for (const i of [0, 1] as const) {
          if (!active[i] || n >= limit) continue;
          const last = paths[i].at(-1);
          // Both sides leave the first module, so they share its turn.
          const next = grow(last ?? start, i === 0 ? -1 : 1, last ? turn : turn / 2);
          active[i] = next !== undefined;
          if (next) { paths[i].push(next); n += 1; }
        }
      }
      const line = [...paths[0].reverse(), start, ...paths[1]];
      const sites = line.map((site, i): Site => {
        const a = line[Math.max(i - 1, 0)]!.at, b = line[Math.min(i + 1, line.length - 1)]!.at;
        return { ...site, yaw: Math.atan2(a[1] - b[1], b[0] - a[0]) };
      });
      if (sites.length < cliff.modules[0] || !sites.every(valid)) continue;
      accepted += 1;
      // One long run reads as a wall: leave a module out now and then, and let the hillside through.
      for (let first = 0; first < sites.length;) {
        chain += 1;
        const share = roll(seed, first, start.at[0] * 16 + start.at[1], 142);
        const end = first + 4 + Math.floor(3 * share);
        const run = sites.slice(first, sites.length - end < 4 ? undefined : end);
        cliffLevels.push(...run.map(({ at }) => h(...at)));
        result.push(...run.map((site, i) => make(site, "cliff", chain, i + 1, endModel(i, run.length))));
        first += run.length + 1;
      }
    }
  }

  const outcropClearance = Math.hypot(outcrop.length / 2, outcrop.depth) + 2;
  const outcropSite = (at: WorldPoint, lift: number, heading?: number): (Site & { score: number }) | undefined => {
    const shoulder = gullyDistance(at);
    if (clearance(...at) < outcropClearance || shoulder < 0
      || result.some((module) => distance(module.center, at) < (module.kind === "cliff" ? 18 : 25))) return undefined;
    const [x, z] = at;
    const dx = h(x - 4, z) - h(x + 4, z), dz = h(x, z - 4) - h(x, z + 4);
    const bench = nearby(at).find((shape) => !Array.isArray(shape) && insideBench(shape, at, offset));
    const yaw = heading ?? Math.atan2(dx, dz);
    const d = downhill(yaw);
    const back = h(...along(at, d, -outcrop.depth));
    const front = h(...along(at, d, FORMATION_FRONT));
    const r = back - front;
    if (r < outcrop.relief) return undefined;
    const mid = along(at, d, (FORMATION_FRONT - outcrop.depth) / 2);
    const crest = h(...mid) - (back + front) / 2;
    const riser = bench && crest >= 0.12;
    const steepCrest = crest >= 0.2 && r / (outcrop.depth + FORMATION_FRONT) >= Math.tan(18 * DEG);
    if (!riser && shoulder >= 5 && !steepCrest) return undefined;
    const opening = exposure({ ...outcrop, kind: "outcrop", center: at, yaw }, h);
    const top = opening.back + lift;
    const score = Math.min(top - opening.low, opening.high - top);
    if (score < 0) return undefined;
    return { at, yaw, relief: r, score };
  };
  const { cellSize: cell } = outcrop;
  let group = 0;
  for (let j = Math.floor(bounds.min[1] / cell); j < bounds.max[1] / cell; j += 1) {
    for (let i = Math.floor(bounds.min[0] / cell); i < bounds.max[0] / cell; i += 1) {
      if (result.length + 2 > MAX_GEOLOGY_FORMATIONS) return result;
      if (roll(seed, i, j, 141) >= outcrop.density * (factors?.outcrop ?? 1) * density) continue;
      let site: ReturnType<typeof outcropSite>;
      const lift = topLift(group + 1, 1);
      for (let k = 0; k < 20; k += 1) {
        const channel = 160 + k * 2;
        const candidate = outcropSite([(i + 0.12 + 0.76 * roll(seed, i, j, channel)) * cell,
          (j + 0.12 + 0.76 * roll(seed, i, j, channel + 1)) * cell], lift);
        if (candidate && (!site || candidate.score > site.score)) site = candidate;
      }
      if (!site) continue;
      group += 1;
      const spacing = 6 + 2 * roll(seed, i, j, 152);
      let companion: ReturnType<typeof outcropSite>;
      if (roll(seed, i, j, 153) < 0.8) {
        const lift = topLift(group, 2);
        for (const side of [-1, 1]) {
          const end = along(site.at, strike(site.yaw), spacing * side);
          for (const drift of [0, -0.6, 0.6]) {
            const next = outcropSite(along(end, downhill(site.yaw), drift), lift, site.yaw);
            if (next && (!companion || next.score > companion.score)) companion = next;
          }
        }
      }
      result.push(make(site, "outcrop", group, 1, "outcrop"));
      if (companion) result.push(make(companion, "outcrop", group, 2, "outcrop"));
    }
  }
  return result;
}

/** Plan height and final height both sample the terrain lattice. Obstacles test the whole footprint. */
export function seatFormations(
  plan: readonly FormationModule[], sampleHeight: SampleHeight, planHeight: SampleHeight,
  obstacles: (module: FormationModule) => boolean,
): SeatedFormation[] {
  const prepared = (module: FormationModule) => {
    if (obstacles(module)) return null;
    const hx = module.length / 2, depth = module.depth + FORMATION_FRONT;
    const height = (x: number, z: number): number => sampleHeight(x, z) ?? NaN;
    const nx = Math.ceil(module.length), nz = Math.ceil(depth);
    let bottom = Infinity;
    for (let i = 0; i <= nx; i += 1) {
      for (let j = 0; j <= nz; j += 1) {
        const p = formationPoint(module, (2 * i / nx - 1) * hx, FORMATION_FRONT - depth * j / nz);
        const previous = planHeight(...p);
        const ground = sampleHeight(...p);
        if (previous === null || ground === null || Math.abs(ground - previous) >= 0.5) return null;
        bottom = Math.min(bottom, ground);
      }
    }
    const { back, low, high } = exposure(module, height);
    const foot = Math.min(...EDGE_SAMPLES.flatMap((u) => [0, 0.8, 1.6].map((v) => height(...formationPoint(module, u * hx, v)))));
    const fits = (y: number): boolean => y >= low && y <= high && foot > y - module.height + 0.5
      && (module.kind === "cliff" || y - module.height < bottom);
    return { module, back, fits };
  };
  type Prepared = NonNullable<ReturnType<typeof prepared>> & { top: number };
  const seated: SeatedFormation[] = [];
  const used = new Set<string>();
  let nextChain = Math.max(0, ...plan.flatMap((module) => module.kind === "cliff" ? [Number(module.formation.slice(6))] : []));
  const limitSteps = (entries: { y: number }[]): void => {
    for (let i = 1; i < entries.length; i += 1) entries[i]!.y = Math.min(entries[i]!.y, entries[i - 1]!.y + 0.3);
    for (let i = entries.length - 2; i >= 0; i -= 1) entries[i]!.y = Math.min(entries[i]!.y, entries[i + 1]!.y + 0.3);
  };
  const seatChain = (chain: Prepared[]): void => {
    if (chain.length < 2) return;
    const leveled = chain.map((entry) => ({ entry, y: entry.top }));
    limitSteps(leveled);
    const runs: { entries: Prepared[]; high: number; y: number }[] = [];
    for (const { entry, y } of leveled) {
      const run = runs.at(-1);
      if (run && Math.max(run.high, y) - Math.min(run.y, y) <= 0.15) {
        run.entries.push(entry);
        run.high = Math.max(run.high, y);
        run.y = Math.min(run.y, y);
      } else runs.push({ entries: [entry], high: y, y });
    }
    limitSteps(runs);
    const entries = runs.flatMap(({ entries, y }) => entries.map((entry) => ({ entry, y })));
    const cut = entries.findIndex(({ entry, y }) => !entry.fits(y));
    if (cut >= 0) {
      seatChain(chain.slice(0, cut));
      seatChain(chain.slice(cut + 1));
    } else {
      const original = chain[0]!.module.formation;
      const formation = used.has(original) ? `cliff-${++nextChain}` : original;
      used.add(original);
      for (const [i, { entry, y }] of entries.entries()) {
        const end = entries.length > 2 && (i === 0 || i === entries.length - 1);
        const drop = end && END_DROPS.find((drop) => entry.fits(y - drop)) || 0;
        seated.push({ ...entry.module, formation, model: endModel(i, entries.length), y: y - drop });
      }
    }
  };
  let chain: Prepared[] = [];
  let last = "";
  for (const module of plan) {
    if (module.formation !== last) {
      seatChain(chain);
      chain = [];
    }
    last = module.formation;
    const site = prepared(module);
    if (module.kind === "cliff") {
      const top = (site?.back ?? -Infinity) - 0.05;
      if (site?.fits(top)) chain.push({ ...site, top });
      else { seatChain(chain); chain = []; }
    } else if (site) {
      const y = site.back + (module.topLift ?? 0.15);
      if (site.fits(y)) seated.push({ ...module, y });
    }
  }
  seatChain(chain);
  return seated;
}
