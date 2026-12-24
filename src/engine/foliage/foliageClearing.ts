// Ground no plant stands on: what a game built or laid there (terrain/terrainGround.ts).
import { edgeDistance, insidePolygon } from "../terrain/terrainPads.ts";
import type { GroundPatch } from "../terrain/terrainGround.ts";

export interface FoliageClearing {
  readonly outline: GroundPatch["outline"];
  /** Metres outside the outline that stay clear too. */
  readonly clear: number;
}

const CELL = 16;

export const foliageClearings = (patches: readonly GroundPatch[]): FoliageClearing[] =>
  patches.flatMap(({ outline, clear }) => (clear === undefined ? [] : [{ outline, clear }]));

/** Whether a plant may not stand at a point; undefined with nothing to keep clear. */
export function foliageClearingQuery(clearings: readonly FoliageClearing[]): ((x: number, z: number) => boolean) | undefined {
  if (clearings.length === 0) return undefined;
  const cells = new Map<string, FoliageClearing[]>();
  for (const clearing of clearings) {
    const [x0, z0, x1, z1] = clearingBox(clearing).map((value) => Math.floor(value / CELL)) as [number, number, number, number];
    for (let z = z0; z <= z1; z += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const key = `${x}_${z}`, list = cells.get(key);
        if (list) list.push(clearing);
        else cells.set(key, [clearing]);
      }
    }
  }
  return (x, z) => cells.get(`${Math.floor(x / CELL)}_${Math.floor(z / CELL)}`)?.some(({ outline, clear }) =>
    insidePolygon(x, z, outline) || edgeDistance(x, z, outline) < clear) ?? false;
}

/** Min X, min Z, max X, max Z. */
export function clearingBox({ outline, clear }: FoliageClearing): [number, number, number, number] {
  const xs = outline.map(([x]) => x), zs = outline.map(([, z]) => z);
  return [Math.min(...xs) - clear, Math.min(...zs) - clear, Math.max(...xs) + clear, Math.max(...zs) + clear];
}
