import { createClearance } from "./geologyLandforms.ts";
import { briefWorldBounds } from "./worldBrief.ts";
import { smoothstep as ease, unit } from "./geologyLandformMath.ts";
import { angleDelta, formationSeat } from "./geologyFormationGeometry.ts";
import { gradientNoise } from "./noise.ts";
import { terrainTileLayerWeight as weight } from "../terrain/terrainTypes.ts";
import { shapeHills, type HillFeatures } from "./naturalSlope.ts";
import type { BriefTerrain } from "./briefTerrain.ts";
import type { WorldBrief } from "./worldBrief.ts";
import type { TerrainGeology } from "../terrain/terrainGeology.ts";
import type { TerrainTileData, WorldTerrainDef } from "../terrain/terrainTypes.ts";
import type { FormationModule, SampleHeight } from "./geologyFormationGeometry.ts";
import type { CoverPlantRule } from "./groundCover.ts";

type Field = (x: number, z: number) => number;
type Write = (tile: TerrainTileData, index: number, weights: number[]) => void;
type CoverLog = { rotated: number; sunk: number; forestBias: number };
export interface TerrainPass {
  shape(brief: WorldBrief, ground: BriefTerrain, geology: TerrainGeology): BriefTerrain;
  orient?(modules: FormationModule[], height: SampleHeight): void;
  paint?(def: WorldTerrainDef, tiles: ReadonlyMap<string, TerrainTileData>, write: Write): void;
  mix?(rules: CoverPlantRule[]): void;
}

function mix(rules: CoverPlantRule[]) {
  // The same candidate density and seeds in both arms. More, smaller thickets
  // along the ecotone. Young trees cross the margin before adults.
  for (const r of rules) {
    if (r.id.startsWith("grove-edge-bush-")) {
      r.density *= 1.65;
      r.minWeight = .07;
      r.edge = { fadeIn: .09, maxWeight: .45, fadeOut: .22 };
      r.cluster = { ...r.cluster, spacing: 18, radius: 5.3 };
    } else if (r.id.startsWith("grove-") && !r.id.includes("bush") && r.stand) {
      const young = r.id.includes("-young");
      r.minWeight = young ? .17 : .46;
      r.edge = { fadeIn: young ? .24 : .33, maxWeight: 1, fadeOut: 0 };
    } else if (r.id.startsWith("meadow-clump") || r.id.startsWith("meadow-grass")) {
      r.edgeScale = .8;
      r.cluster = { ...r.cluster, spacing: 15, radius: 5.6 };
    } else if (r.id.startsWith("meadow-base-grass") || r.id.startsWith("meadow-sward")) {
      r.minWeight = .085;
      r.edge = { fadeIn: .36, maxWeight: 1, fadeOut: 0 };
    }
  }
}

// Slope normal over 12 m and signed local relief over 24 m. The same fields
// choose an outcrop's strike and divide its surroundings between plant guilds.
function site(h: Field, x: number, z: number) {
  const dx = h(x - 6, z) - h(x + 6, z), dz = h(x, z - 6) - h(x, z + 6);
  const slope = Math.hypot(dx, dz) / 12;
  const convex = h(x, z) - (h(x - 12, z) + h(x + 12, z) + h(x, z - 12) + h(x, z + 12)) * .25;
  const shoulder = ease((convex + .12) / 1.25) * ease((slope - .06) / .27);
  const shelter = ease((.08 - convex) / 1.2) * (1 - ease((slope - .2) / .26));
  const rock = ease((slope - .21) / .31) * (.32 + .68 * shoulder);
  return { yaw: Math.atan2(dx, dz), rock, shoulder, shelter, slope };
}

function orient(modules: FormationModule[], sample: SampleHeight, clear: Field, log: CoverLog) {
  const h: Field = (x, z) => sample(x, z) ?? NaN;
  log.rotated = 0;
  log.sunk = 0;
  // Pivot a whole pair together. Only accept turns whose face, middle and
  // back all fit the saved triangles. Existing platform chains keep their joins.
  const groups = new Map<string, FormationModule[]>();
  for (const m of modules) if (m.kind === "outcrop") {
    if (!groups.has(m.formation)) groups.set(m.formation, []);
    groups.get(m.formation)!.push(m);
  }
  for (const group of groups.values()) {
    const [x, z] = group[0]!.center;
    if (clear(x, z) < 20) continue;
    const { yaw, shoulder, rock } = site(h, x, z);
    const turn = Math.max(-.28, Math.min(.28, angleDelta(yaw, group[0]!.yaw))) * (.45 + .55 * shoulder);
    for (const t of [1, .5, 0]) {
      const c = Math.cos(turn * t), s = Math.sin(turn * t);
      const next = group.map((m, i) => {
        const [u, v] = m.center;
        const local: FormationModule = {
          ...m, center: [x + (u - x) * c + (v - z) * s, z + (v - z) * c - (u - x) * s],
          yaw: angleDelta(m.yaw + turn * t, 0)
        };
        const old = formationSeat(m, h), seat = formationSeat(local, h);
        if (!old?.fits(old.top) || !seat || !seat.ranges[0]) return null;
        const drop = (i === group.length - 1 ? .36 : .12) * (1 - .4 * rock);
        const top = Math.max(seat.ranges[0][0] + .005, Math.min(seat.ranges[0][1] - .005, seat.top - drop));
        return seat.fits(top) ? { ...local, topLift: top - seat.base } : null;
      });
      if (next.some(m => !m)) continue;
      group.forEach((m, i) => {
        if (Math.abs(m.yaw - next[i]!.yaw) > .001) log.rotated++;
        if ((m.topLift ?? 0) - next[i]!.topLift > .05) log.sunk++;
        Object.assign(m, next[i]);
      });
      break;
    }
  }
}

function paint(def: WorldTerrainDef, tiles: ReadonlyMap<string, TerrainTileData>, write: Write, clear: Field, features: HillFeatures, log: CoverLog, shared: boolean) {
  const { spacing, origin: [x0, , startZ], tileQuads: q, geology } = def;
  if (!geology) throw Error("Natural terrain requires geology");
  const seed = geology.seed, formations = geology.formations, landforms = geology.landforms;
  // Only the Meadow palette has the dedicated fringe channel. Other biomes
  // retain their own snow, field and waterside masks and use the same relief.
  const islandsLayer = def.layers.findIndex(l => l.id === "meadow-islands");
  if (!shared && (def.layers[0]?.id !== "meadow" || (islandsLayer < 0 && def.layers.length !== 6))) return;
  const w = def.tilesX * q + 1;
  // Large worlds use horizontal bands with the full 18 m neighbourhood on
  // either side. Preserve the input forest mask while writing earlier bands.
  const rows = w <= 2049 ? w : Math.floor(2049 ** 2 / w) - 20;
  const originalWood = rows < w ? new Uint8Array(w * w) : undefined;
  if (originalWood) for (const tile of tiles.values()) {
    for (let j = 0; j <= q; j++) for (let i = 0; i <= q; i++) {
      originalWood[(tile.z * q + j) * w + tile.x * q + i] = Math.round(255 * weight(tile, 1, j * tile.size + i));
    }
  }
  for (let first = 0; first < w; first += rows) paintBand(first, Math.min(first + rows, w));

  function paintBand(first: number, endRow: number) {
    const start = Math.max(0, first - 10), end = Math.min(w, endRow + 10);
    const z0 = startZ + start * spacing, n = (end - start) * w;
    const field = () => new Float32Array(n);
    const heights = field(), wood = field(), stone = field(), apron = field(), edge = field(), drain = field();
    const index = (x: number, z: number) => Math.round((z - z0) / spacing) * w + Math.round((x - x0) / spacing);
    const h: Field = (x, z) => heights[index(x, z)]!;
    function each(visit: (tile: TerrainTileData, index: number, k: number) => void) {
      for (const tile of tiles.values()) for (let j = Math.max(0, start - tile.z * q); j <= q && tile.z * q + j < end; j++) for (let i = 0; i <= q; i++)
        visit(tile, j * tile.size + i, (tile.z * q + j - start) * w + tile.x * q + i);
    }
    each((tile, i, k) => {
      heights[k] = tile.heights[i]!;
      wood[k] = originalWood ? originalWood[start * w + k]! / 255 : weight(tile, 1, i);
    });
    // Local forest fraction over an 18 m radius, read once before either copy
    // of a shared vertex is changed.
    const sums = new Float64Array(n);
    for (let k = 0; k < n; k++) sums[k] = wood[k]! + (k % w ? sums[k - 1]! : 0) + (k >= w ? sums[k - w]! : 0) - (k % w && k >= w ? sums[k - w - 1]! : 0);
    function near([x, z]: [number, number], radius: number, draw: (k: number, x: number, z: number) => void) {
      for (let j = Math.max(0, Math.ceil((z - radius - z0) / spacing)); j < end - start && z0 + j * spacing <= z + radius; j++)
        for (let i = Math.max(0, Math.ceil((x - radius - x0) / spacing)); i < w && x0 + i * spacing <= x + radius; i++)
          draw(j * w + i, x0 + i * spacing - x, z0 + j * spacing - z);
    }
    for (const { path } of features.branches) for (const point of path) near(point, 10, (k, u, v) => {
      drain[k] = Math.max(drain[k]!, ease(1 - Math.hypot(u, v) / 10));
    });
    for (const { points } of (landforms ?? []).filter(f => f.kind === "gully")) {
      const end = points.at(-1)!;
      if (!features.fans.some(([x, z]) => x === end.at[0] && z === end.at[1])) continue;
      const [x, z] = points.at(-5)!.at;
      const yaw = Math.atan2(end.at[0] - x, end.at[1] - z), c = Math.cos(yaw), s = Math.sin(yaw);
      near(end.at, 40, (k, u, v) => {
        const t = (s * u + c * v + 16) / 44;
        const across = Math.abs(c * u - s * v) / (end.halfWidth + 18 * unit(t));
        apron[k] = Math.max(apron[k]!, ease(t * 3) * ease((1 - t) * 2) * ease((1 - across) * 1.7));
      });
    }
    for (const { center, yaw, halfExtents: [a, b] } of formations ?? []) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      near(center, 30, (k, dx, dz) => {
        const u = c * dx - s * dz, v = s * dx + c * dz;
        const breakup = gradientNoise((center[0] + dx) / 7, (center[1] + dz) / 7, seed + 56);
        const end = Math.max(0, Math.abs(u) - a);
        const face = Math.max(0, Math.abs(v) - b);
        const reach = Math.hypot(end / (3 + 2 * breakup), face / (v < 0 ? 1.6 : 2.8));
        // The uphill back is mostly turf. Thin out the tips of the exposed lip.
        const tip = ease((Math.abs(u) / a - .48) * 1.8);
        const lip = ease((v / b + .9) * .75);
        const seam = unit(.19 + .47 * lip + .51 * breakup - .24 * tip);
        stone[k] = Math.max(stone[k]!, ease(1 - reach) * seam);
        const margin = Math.hypot(end / 16, face / (v > 0 ? 19 : 9));
        edge[k] = Math.max(edge[k]!, ease(1 - margin) * ease(reach) * unit(.6 + 1.4 * breakup));
      });
    }
    const exposure = field(), soil = field(), fringe = field(), shade = field(), eligible = new Uint8Array(n);
    let target = 0;
    for (let k = 0; k < n; k++) {
      const i = k % w, j = Math.floor(k / w), x = x0 + i * spacing, z = z0 + j * spacing;
      if (j + start < first || j + start >= endRow || Math.min(i, j, w - 1 - i, end - start - 1 - j) < 10 || clear(x, z) <= 0) continue;
      eligible[k] = 1;
      if (wood[k]! >= .5) target++;
      const { rock, shoulder, shelter, slope } = site(h, x, z);
      const patch = gradientNoise(x / 11, z / 11, seed + 84);
      const buffer = ease(clear(x, z) / 12);
      const mean = (sums[k + 9 * w + 9]! - sums[k + 9 * w - 10]! - sums[k - 10 * w + 9]! + sums[k - 10 * w - 10]!) / 361;
      const deposit = Math.max(apron[k]!, .55 * drain[k]!) * (1 - ease((slope - .23) / .27));
      const dry = unit(.85 * shoulder + .45 * rock);
      const seam = rock * ease((rock + .65 * patch - .45) / .65) * (.12 + .33 * edge[k]!);
      exposure[k] = buffer * unit(Math.max(stone[k]!, seam));
      soil[k] = buffer * unit((.07 * dry + .24 * deposit + .24 * stone[k]! + .09 * edge[k]!) * (1 + .75 * patch));
      const margin = 4 * mean * (1 - mean);
      const pocket = .78 * edge[k]! + .42 * shelter + .35 * deposit + .28 * margin;
      fringe[k] = buffer * ease((pocket * (1 + 1.3 * patch) - .085) / .48);
      shade[k] = wood[k]! * .1 + mean * .9 + buffer * (.28 * shelter - .26 * dry + .12 * deposit + .20 * patch);
    }
    // Keep the dominant forest area comparable by shifting a single transition,
    // without moving individual trees or consulting the walk or cameras.
    function forest(k: number, bias: number) {
      const cover = ease((shade[k]! + bias - .08) / .84);
      return Math.max(cover, .42 * fringe[k]!) * (1 - exposure[k]!) * (1 - soil[k]! * .55);
    }
    let lo = -.4, hi = .4;
    // Use a single neutral bias across bands instead of moving the forest
    // boundary independently in each strip.
    for (let pass = 0; !originalWood && pass < 12; pass++) {
      const bias = (lo + hi) / 2;
      let count = 0;
      for (let k = 0; k < n; k++) if (eligible[k] && forest(k, bias) >= .5) count++;
      if (count < target) lo = bias; else hi = bias;
    }
    log.forestBias = (lo + hi) / 2;
    each((tile, i, k) => {
      if (!eligible[k]) return;
      const original = def.layers.map((_, l) => weight(tile, l, i));
      const [, f = 0, r = 0, d = 0, bed, road] = original;
      const islands = original[islandsLayer] ?? 0;
      if (bed || road) return;
      // Keep snow, cultivated fields, oasis grass and the shore byte-for-byte.
      if (shared && original.some((v, layer) => layer >= 6 && layer !== islandsLayer && v > 0)) return;
      const rock = Math.max(exposure[k]!, r * (.08 + .86 * stone[k]!));
      const woods = Math.min(1 - rock, forest(k, log.forestBias));
      const dirt = Math.min(1 - rock - woods, Math.max(d, soil[k]! * (1 - rock)));
      const free = Math.max(0, 1 - rock - woods - dirt);
      const grass = free * unit(Math.max(islands / Math.max(.01, 1 - f - r - d), fringe[k]! * .92, stone[k]! * .95));
      original[0] = islandsLayer < 0 ? free : free - grass;
      original[1] = woods;
      original[2] = rock;
      original[3] = Math.max(0, dirt);
      if (islandsLayer >= 0) original[islandsLayer] = grass;
      write(tile, i, original);
    });
  }
}

/** Fresh transient fields per build. The mix-only arm is used by the comparison runner. */
export function createNaturalHills(linked = true, log: CoverLog = { rotated: 0, sunk: 0, forestBias: 0 }): TerrainPass {
  let clear: Field;
  let shared = false;
  const features: HillFeatures = { shoulders: 0, branches: [], fans: [] };
  return {
    shape(brief, ground, geology) {
      shared = brief.terrainVersion === 3;
      if (!shared && (brief.ocean || (brief.naturalHills !== 2 && (brief.water.length || brief.settlements.length || brief.roads.nodes.length || brief.landmarks.length))))
        throw Error("Natural Hills requires an open landscape without water, settlements, roads or landmarks");
      const shaped = shapeHills(brief, ground, geology, features);
      clear = createClearance(brief, shaped, briefWorldBounds(brief));
      // Leave scatter exclusions intact while suppressing unrelated paint ellipses.
      if (linked) for (const c of geology.candidates) c.rock = c.soil = 0;
      return shaped;
    },
    mix,
    ...(linked ? {
      orient: (modules, h) => orient(modules, h, clear, log),
      paint: (def, tiles, write) => paint(def, tiles, write, clear, features, log, shared),
    } : {}),
  };
}
