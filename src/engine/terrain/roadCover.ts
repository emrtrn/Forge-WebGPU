// One road surface running out over another (roads plan PRI.8a): where gravel meets asphalt the stones lie strewn over
// it for a few metres and thin out. It is one opaque surface that shows one or the other: a vertex carries the loose
// surface's share, and it shows where the share passes a threshold made of noise in world space. The shader
// (render/materials/surfaceMaterial.ts, the `cover` layer driver) repeats the threshold; here it splits the collider,
// so a wheel grips what it sees.
import { valueNoise } from "../environment/surfaceResponse.ts";

/** How far a loose surface runs out over a hard one, metres. */
export const COVER_LENGTH = 3.5;
/** Vertex attribute: the covering surface's share, then its UV. */
export const ROAD_COVER_ATTRIBUTE = "roadcover";
/** Patch sizes of the threshold's noise in metres and their weights. */
export const COVER_NOISE = [[0.8, 0.42], [0.075, 0.58]] as const;
/** The noise is stretched through this window, then into the range the share is compared with. */
export const COVER_NOISE_EDGE = [0.2, 0.8] as const;
export const COVER_RANGE = [0.03, 0.88] as const;

/** The share at which the covering surface shows at a world point; `fine` false leaves the grains out. */
export function coverThreshold(x: number, z: number, fine = true): number {
  const noise = COVER_NOISE.reduce((sum, [size, weight], i) => sum + weight * (i === 0 || fine ? valueNoise(x / size, z / size) : 0.5), 0);
  const t = Math.min(1, Math.max(0, (noise - COVER_NOISE_EDGE[0]) / (COVER_NOISE_EDGE[1] - COVER_NOISE_EDGE[0])));
  return COVER_RANGE[0] + (COVER_RANGE[1] - COVER_RANGE[0]) * t * t * (3 - 2 * t);
}

/** A covered surface's triangles by which of the two a wheel meets there, read at each triangle's middle. */
export function splitByCover(positions: ArrayLike<number>, cover: ArrayLike<number>, indices: ArrayLike<number>, offset: readonly [number, number] = [0, 0]): { under: Uint32Array; over: Uint32Array } {
  const under: number[] = [], over: number[] = [];
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const corners = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
    const mean = (values: ArrayLike<number>, axis: number): number => corners.reduce((sum, corner) => sum + values[3 * corner + axis]!, 0) / 3;
    const shows = mean(cover, 0) > coverThreshold(mean(positions, 0) + offset[0], mean(positions, 2) + offset[1], false);
    (shows ? over : under).push(...corners);
  }
  return { under: Uint32Array.from(under), over: Uint32Array.from(over) };
}
