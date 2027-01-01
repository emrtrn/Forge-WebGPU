import type { ForgeLandscapeSpline } from "./landscape.ts";
import { DECK_BLEND } from "./roadGround.ts";
import type { RoadTops } from "./roadTops.ts";
import { emptySnowUse } from "./snowUse.ts";

/** Road-local metres. The slab is below the asphalt, so always read the actual road triangles for Y. */
export interface SnowDeck {
  id: string;
  x: number; z: number;
  dx: number; dz: number;
  length: number; half: number;
}

export function snowDecks(splines: readonly ForgeLandscapeSpline[], owner: string): SnowDeck[] {
  const result: SnowDeck[] = [];
  for (const spline of splines) {
    if (spline.hidden || !spline.segments.some(s => s.deck)) continue;
    const points = new Map(spline.points.map(p => [p.id, p.position]));
    for (const { id, startPointId, endPointId, deck, mesh } of spline.segments) {
      if (!deck || !mesh?.enabled) continue;
      const a = points.get(startPointId), b = points.get(endPointId);
      if (!a || !b) continue;
      const dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz);
      if (!length) continue;
      result.push({ id: JSON.stringify([owner, spline.id, id]), x: a[0], z: a[2],
        dx: dx / length, dz: dz / length, length, half: deck.width / 2 });
    }
  }
  return result;
}

/** Include the strip where the asphalt eases back onto the terrain. */
export function deckAt(tops: RoadTops, x: number, z: number, extra = 0): SnowDeck | undefined {
  return tops.decks?.find(d => {
    const u = x - tops.originX - d.x, v = z - tops.originZ - d.z;
    const along = u * d.dx + v * d.dz;
    return along >= -DECK_BLEND - extra && along <= d.length + DECK_BLEND + extra && Math.abs(u * d.dz - v * d.dx) <= d.half;
  });
}

/** Same XZ lattice and diagonal as wornGroundSnow. Only a narrow row at a time, even on a long diagonal bridge. */
export function deckSnowGrid(d: SnowDeck, tops: RoadTops, originY: number, step: number) {
  const positions: number[] = [], frames: number[] = [], indices: number[] = [];
  const hit = { strip: false, ...emptySnowUse() };
  const swap = Math.abs(d.dz) > Math.abs(d.dx);
  const [a, b, da, db] = swap ? [d.z, d.x, d.dz, d.dx] : [d.x, d.z, d.dx, d.dz];
  const pad = DECK_BLEND + 2 * step, span = Math.abs(db) * d.half + pad;
  const first = Math.floor((a + Math.min(0, da * d.length) - span) / step);
  const last = Math.ceil((a + Math.max(0, da * d.length) + span) / step);
  const width = d.half / Math.abs(da);
  let previous = new Map<number, number>();
  let edges: number[] = [];
  for (let i = first; i <= last; i++) {
    const row = new Map<number, number>();
    const centre = b + (i * step - a) * db / da;
    for (let j = Math.ceil((centre - width) / step); j <= Math.floor((centre + width) / step); j++) {
      const x = (swap ? j : i) * step, z = (swap ? i : j) * step;
      const along = (x - d.x) * d.dx + (z - d.z) * d.dz;
      if (along < -pad || along > d.length + pad) continue;
      const y = tops.topAt(x + tops.originX, z + tops.originZ, hit);
      if (y === null) continue;
      const index = positions.length / 3;
      positions.push(x, y - originY, z);
      frames.push(hit.across, hit.along, hit.traffic, 2 * hit.profile + Number(hit.framed));
      row.set(j, index);
    }
    for (const [j, left] of row) {
      const up = previous.get(j + 1);
      if (up === undefined) continue;
      const low = previous.get(j), high = row.get(j + 1);
      const p = swap ? left : up, q = swap ? up : left;
      if (low !== undefined) indices.push(low, p, q);
      if (high !== undefined) indices.push(p, high, q);
    }
    // Close the two stepped sides against the kerb. Each row ends at the exact
    // deck edge; its final vertex stays on the slab as the snow rises.
    const next: number[] = [];
    if (row.size > 1) for (const side of [-1, 1]) {
      const j = side < 0 ? row.keys().next().value! : Math.max(...row.keys());
      const top = row.get(j)!, edge = centre + side * width;
      if (Math.abs(edge - j * step) > step + .6) continue;
      const foot = positions.length / 3;
      positions.push(swap ? edge : i * step, positions[3 * top + 1]! - .04, swap ? i * step : edge);
      const at = 4 * top;
      frames.push(frames[at]!, frames[at + 1]!, frames[at + 2]!, -1 - frames[at + 3]!);
      const slot = side < 0 ? 0 : 1;
      next[slot] = foot;
      const before = edges[slot];
      if (before === undefined) continue;
      const k = side < 0 ? previous.keys().next().value! : Math.max(...previous.keys());
      if (Math.abs(k - j) > 1) continue;
      const start = previous.get(k)!;
      const face = (a: number, b: number, c: number) => {
        if ((side < 0) === swap) indices.push(a, b, c);
        else indices.push(a, c, b);
      };
      // A decreasing column already shares the lattice diagonal.
      if (j > k) {
        const corner = side < 0 ? previous.get(j) : row.get(k);
        if (corner !== undefined) face(start, top, corner);
      }
      face(start, before, top);
      face(top, before, foot);
    }
    edges = next;
    previous = row;
  }
  return { positions: new Float32Array(positions), frames: new Float32Array(frames), indices: new Uint32Array(indices) };
}
