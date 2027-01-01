// Snow over roads past the terrain's camera grid. The grid knows lanes and banks only nearby (`geometryRange`); without
// this map the terrain stood at the open ground's depth on every road beyond it, and the far road layer, which has to
// lie over the terrain, climbed up with it. Terrain and layer read the same height here.
import { DataTexture, LinearFilter, RGFormat, Vector4 } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { SNOW_PLOUGH } from "../../engine/environment/snowPlough.ts";
import { CORRIDOR_REACH, type SnowCorridor } from "../../engine/terrain/snowCorridor.ts";
import { GRID_FADE } from "./terrainRegional.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
const { If, clamp, float, max, mix, smoothstep, texture, uniform } = TSLTyped as unknown as Record<string, Node>;

/** Shares of the grid's range: ploughed lanes are handed over before it fades, banks once the far layer draws them. */
const LANE_START = .6, BANK_START = .76, HANDOVER = .07;
/** Metres over which the open ground's depth comes back: a slope too slight to see, and quads grow wider than a road. */
export const CORRIDOR_END = [220, 350] as const;
/** In terrain quads beside the road: every triangle that touches it lies flat, and the next one climbs. */
const FLAT = 1.45;

export interface CorridorBindings {
  readonly field: Node;
  /** Bound while no road is. */
  readonly blank: DataTexture;
  /** World x and z, one over the size in metres. */
  readonly area: { readonly value: Vector4 };
  /** Quad size, end of the finest level's range, range of the camera grid, 1 while the far layer is drawn. */
  readonly grid: { readonly value: Vector4 };
}

export function corridorTexture({ data, width, height }: Pick<SnowCorridor, "data" | "width" | "height">): DataTexture {
  const field = new DataTexture(data, width, height, RGFormat);
  field.name = "snow-corridor";
  field.magFilter = field.minFilter = LinearFilter;
  field.needsUpdate = true;
  return field;
}

/** The graph needs a texture before the first road. */
export function corridorBindings(): CorridorBindings {
  const blank = corridorTexture({ data: new Uint8Array([255, 0]), width: 1, height: 1 });
  return { blank, field: texture(blank), area: uniform(new Vector4()), grid: uniform(new Vector4(2, 256, 48, 0)) };
}

/** `depth` with the roads' traffic taken out, `away` metres from the eye. `near`: the terrain, which still has its grid. */
export function openedSnow({ field, area, grid }: CorridorBindings, depth: Node, xz: Node, away: Node, amount: Node, fresh: Node, near: boolean): Node {
  const a = area as unknown as Node, g = grid as unknown as Node;
  const out = depth.toVar(), keep = mix(...SNOW_PLOUGH.keep, fresh).toVar();
  If(g.w.greaterThan(0).and(amount.greaterThan(0)).and(away.lessThan(CORRIDOR_END[1])).and(depth.greaterThan(keep))
    .and(away.greaterThan(g.z.mul(near ? LANE_START : 0))), () => {
    const seen = field.sample(xz.sub(a.xy).mul(a.zw)).level(0).toVar();
    const beside = seen.r.mul(CORRIDOR_REACH).toVar();
    // Vertices slide onto the next level's grid from 0.7 of the range on.
    const quad = g.x.mul(smoothstep(.7, 1, away.div(g.y)).add(1));
    const open = clamp(float(1).sub(beside.sub(quad.mul(FLAT)).div(quad)), 0, 1).toVar();
    if (near) {
      const from = g.z.mul(mix(LANE_START, BANK_START, smoothstep(0, .25, beside))).toVar();
      // Lanes that are only packed change over with the grid's own fade, or both would press them.
      open.mulAssign(mix(smoothstep(g.z.mul(GRID_FADE), g.z, away), smoothstep(from, from.add(g.z.mul(HANDOVER)), away), smoothstep(.6, .9, seen.g)));
    }
    const share = seen.g.mul(smoothstep(0, SNOW_PLOUGH.amount, amount)).mul(smoothstep(...CORRIDOR_END, away).oneMinus());
    out.subAssign(max(0, depth.sub(keep)).mul(share).mul(open));
  });
  return out;
}
