// PRI.10g. Paints the banks a road cuts into the hill or fills below itself: rock in a cut, earth and grass on a fill.
// Paint only, and only between the cover's natural layers.
import { roadBankReach, roadSideReach } from "../terrain/roadDitch.ts";
import type { TerrainSpline, TerrainTileData, WorldTerrainDef } from "../terrain/terrainTypes.ts";
import { naturalPaintLayers } from "./erosionPaint.ts";
import { smoothstep } from "./geologyLandformMath.ts";
import type { GroundCover } from "./groundCover.ts";
import { fbm } from "./noise.ts";
import type { WorldPoint } from "./normalize.ts";
import type { DitchRequest } from "./roadDitches.ts";
import { roadsideLimits, roadStations, structureClasses, type RoadStation } from "./roadStructures.ts";

/** Bank height where paint starts and where it is full, metres: half at 1.5 m. */
const DEPTH = [1, 2] as const;
/** Bank slope over the same, degrees. */
const STEEP = [15, 30] as const;
/** The paint is gone this far past the bank, give or take the wander, metres. */
const FADE = 2, WANDER = 1.2;
/** Soil over the rock, metres: thin on a hillside, deep on gentle ground, where a cut stays in the earth. */
const MANTLE = [1, 5] as const;
/** Natural slope between those two, degrees; measured over this many metres each way. */
const HILLSIDE = [10, 25] as const, HILLSIDE_REACH = 8;

const degrees = (rise: number, run: number): number => Math.atan2(rise, run) * 180 / Math.PI;
const ramp = (value: number, [from, to]: readonly [number, number]): number => smoothstep((value - from) / (to - from));

/** Where the bank beside a station ends, from the road's middle: a wall and a barrier push it out. */
const bankAt = (at: RoadStation, side: -1 | 1): number => at.half + roadBankReach(at.segment, side, (at.from + at.to) / 2, at.bank - at.half);

interface Bank { readonly cut: number; readonly strength: number; readonly rock: number }

interface Slope { readonly tile: TerrainTileData; readonly vertex: number; readonly amount: number; readonly main: number; readonly cut: boolean }

/**
 * Reads the ground before the roads are baked and returns the painter. It runs twice: before the bake, so the roads'
 * own paint and the ground a moved road leaves behind lie over it, and once the natural cover has painted the hills
 * anew. The second time it leaves what the road painted and what nothing has changed since.
 */
export function planRoadSlopes(
  def: WorldTerrainDef, tiles: ReadonlyMap<string, TerrainTileData>, input: DitchRequest, splines: readonly TerrainSpline[],
  cover: GroundCover | null, rocky: (x: number, z: number) => boolean, seed: number,
): () => void {
  const { soilLayer, rockLayer, openLayer, roadLayerId, sources, canDeposit, canWear, canGrow } = naturalPaintLayers(cover);
  if (soilLayer < 0 || !canDeposit || !sources.length) return () => {};
  const { origin, spacing, tileQuads } = def;
  const classOf = structureClasses(input), { natural } = input;
  // The road section each vertex belongs to: the one whose edge is nearest.
  const nearest = new Map<string, { away: number; at: RoadStation; out: number }>();
  for (const road of splines) {
    if (!classOf(road)) continue;
    for (const at of roadStations(road, natural)) {
      if (at.bridge) continue;
      const [x, z] = at.point(0), [ex, ez] = at.point(1), reach = at.half + roadSideReach(at.segment, at.bank - at.half) + FADE + WANDER;
      for (let j = Math.ceil((z - reach - origin[2]) / spacing); j <= (z + reach - origin[2]) / spacing; j += 1) {
        for (let i = Math.ceil((x - reach - origin[0]) / spacing); i <= (x + reach - origin[0]) / spacing; i += 1) {
          const dx = origin[0] + i * spacing - x, dz = origin[2] + j * spacing - z, away = Math.hypot(dx, dz) - at.half;
          if (away > reach - at.half) continue;
          const key = `${i}_${j}`, held = nearest.get(key);
          if (!held || away < held.away) nearest.set(key, { away, at, out: dx * (ex - x) + dz * (ez - z) });
        }
      }
    }
  }
  const banks = new Map<RoadStation, Partial<Record<-1 | 1, Bank | null>>>();
  const bankOf = (at: RoadStation, side: -1 | 1): Bank | null => {
    let both = banks.get(at);
    if (!both) banks.set(at, (both = {}));
    if (both[side] !== undefined) return both[side];
    const out = bankAt(at, side), top = at.ground(side * out), [x, z] = at.point(side * out);
    const sides = [natural(x - HILLSIDE_REACH, z), natural(x + HILLSIDE_REACH, z), natural(x, z - HILLSIDE_REACH), natural(x, z + HILLSIDE_REACH)];
    if (top === null) return (both[side] = null);
    const cut = top - at.level, depth = Math.abs(cut);
    const strength = ramp(depth, DEPTH) * ramp(degrees(depth, Math.max(0.5, out - at.half)), STEEP);
    if (strength === 0) return (both[side] = null);
    const [west, east, north, south] = sides.map((height) => height ?? top) as [number, number, number, number];
    const hillside = ramp(degrees(Math.hypot(east - west, south - north), 2 * HILLSIDE_REACH), HILLSIDE);
    const mantle = rocky(x, z) ? 0 : MANTLE[1] + (MANTLE[0] - MANTLE[1]) * hillside;
    return (both[side] = { cut, strength, rock: cut > 0 && rockLayer >= 0 && canWear ? smoothstep((depth - mantle) / 1.5) : 0 });
  };
  const { lots, protectedLand, water } = roadsideLimits(input);
  const grass = canGrow && openLayer >= 0;
  const slopes: Slope[] = [];
  for (const tile of tiles.values()) {
    for (let j = 0; j < tile.size; j += 1) {
      for (let i = 0; i < tile.size; i += 1) {
        const gi = tile.x * tileQuads + i, gj = tile.z * tileQuads + j, near = nearest.get(`${gi}_${gj}`);
        if (!near) continue;
        const { at, out, away } = near, side = out < 0 ? -1 : 1, bank = bankOf(at, side);
        if (!bank) continue;
        const x = origin[0] + gi * spacing, z = origin[2] + gj * spacing;
        // Two sizes of patch: the wide one moves the edge, the small one opens the middle.
        const wide = fbm(x / 9, z / 9, 2, seed), small = fbm(x / 4, z / 4, 2, seed + 7);
        const past = away - (bankAt(at, side) - at.half) + 2 * WANDER * wide;
        const amount = bank.strength * (1 - smoothstep(past / FADE)) * Math.min(1, 0.85 + small);
        const p: WorldPoint = [x, z];
        if (amount <= 0 || lots(p, 0) || protectedLand(p, 0) || water(p, 3)) continue;
        // A cut shows rock with earth in its hollows; a fill is earth that grass has half covered.
        const main = bank.cut > 0 ? bank.rock * Math.min(1, 0.9 + small) : grass ? Math.max(0, Math.min(1, 0.45 + 1.6 * wide)) : 0;
        slopes.push({ tile, vertex: (j * tile.size + i) * 4, amount, main, cut: bank.cut > 0 });
      }
    }
  }
  const roadLayer = def.layers.findIndex(({ id }) => id === roadLayerId), layers = def.layers.length;
  let painted: Uint8Array | null = null;
  return () => {
    const last = painted ?? new Uint8Array(slopes.length * layers);
    slopes.forEach(({ tile, vertex, amount, main, cut }, index) => {
      const slot = (layer: number): number => Math.floor(layer / 4) * tile.size * tile.size * 4 + layer % 4 + vertex;
      const bytes = def.layers.map((_, layer) => tile.weights[slot(layer)]!);
      if (painted && (bytes[roadLayer]! > 0 || bytes.every((byte, layer) => byte === last[index * layers + layer]))) return;
      let moved = 0;
      for (const layer of sources) {
        // Rock the hill already shows stays.
        if (layer === rockLayer && cut) continue;
        const taken = Math.round(bytes[layer]! * amount);
        bytes[layer] = bytes[layer]! - taken;
        moved += taken;
      }
      const target = cut ? rockLayer : openLayer, share = Math.round(moved * main);
      if (share) bytes[target] = bytes[target]! + share;
      bytes[soilLayer] = bytes[soilLayer]! + moved - share;
      bytes.forEach((byte, layer) => { tile.weights[slot(layer)] = last[index * layers + layer] = byte; });
    });
    painted = last;
  };
}
