// Snow over roads past the terrain's camera grid. The grid knows lanes and banks only nearby (`geometryRange`); without
// this map the terrain stood at the open ground's depth on every road beyond it, and the far road layer, which has to
// lie over the terrain, climbed up with it. Terrain and layer read the same height here.
import { DataTexture, LinearFilter, RGFormat, Vector3, Vector4 } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { SNOW_PLOUGH } from "../../engine/environment/snowPlough.ts";
import { CORRIDOR_REACH, type SnowCorridor } from "../../engine/terrain/snowCorridor.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
const { If, clamp, float, mix, smoothstep, texture, uniform } = TSLTyped as unknown as Record<string, Node>;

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
  /** Quad size, end of the finest level's range, 1 while the far layer is drawn. */
  readonly grid: { readonly value: Vector3 };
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
  return { blank, field: texture(blank), area: uniform(new Vector4()), grid: uniform(new Vector3(2, 256, 0)) };
}

/** Both surfaces aim at this depth. On terrain interpolate the two finished heights:
 * feeding the corridor's reduced depth back into the plough cuts a moving trench through the banks. */
export function openedSnow({ field, area, grid }: CorridorBindings, depth: Node, xz: Node, away: Node, amount: Node, fresh: Node,
  terrain?: { worn: Node; fade: Node }): Node {
  const a = area as unknown as Node, g = grid as unknown as Node;
  const out = (terrain?.worn ?? depth).toVar(), keep = mix(...SNOW_PLOUGH.keep, fresh).toVar();
  const active = g.z.greaterThan(0).and(amount.greaterThan(0)).and(away.lessThan(CORRIDOR_END[1])).and(depth.greaterThan(keep));
  If(terrain ? active.and(terrain.fade.lessThan(1)) : active, () => {
    const seen = field.sample(xz.sub(a.xy).mul(a.zw)).level(0).toVar();
    const beside = seen.r.mul(CORRIDOR_REACH).toVar();
    // Vertices slide onto the next level's grid from 0.7 of the range on.
    const quad = g.x.mul(smoothstep(.7, 1, away.div(g.y)).add(1));
    const open = clamp(float(1).sub(beside.sub(quad.mul(FLAT)).div(quad)), 0, 1).toVar();
    const share = seen.g.mul(smoothstep(0, SNOW_PLOUGH.amount, amount)).mul(smoothstep(...CORRIDOR_END, away).oneMinus());
    const target = depth.sub(depth.sub(keep).mul(share).mul(open));
    out.assign(terrain ? mix(target, terrain.worn, terrain.fade) : target);
  });
  return out;
}
