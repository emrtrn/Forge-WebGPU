/** A strip controls the vertices it contains. The last terrain triangle across a
 * rotated edge can still stick through, particularly at the foot of a flight. */
import type { Vec3 } from "../../../core/index.ts";
import type { LayoutPlacement } from "../../forgeImport/placementSource.ts";
import { buildPaving, PAVING_SIZE } from "../../procgen/structures/paving.ts";
import { createTerrainRegionPatches, type TerrainEditWorld } from "../../terrain/terrainEdit.ts";
import { terrainHeightAt } from "../../terrain/terrainHeightQuery.ts";
import type { GeneratedPad } from "../recipe.ts";
import { isPassage } from "../shopRow.ts";
import { squareFrames } from "../squareLayout.ts";
import type { StageLayout } from "../stage.ts";

type Weight = { key: string; weight: number };
type Probe = (x: number, z: number, y: number) => void;

// The difference of two triangles is linear. It reaches its extreme either at
// a vertex of one inside the other, or where their edges cross (including x+z diagonals).
function triangle(a: Vec3, b: Vec3, c: Vec3, probe: Probe) {
  const edge = ([x, y, z]: Vec3, [u, h, v]: Vec3) => {
    probe(x, z, y);
    for (const [start, end] of [[x, u], [z, v], [x + z, u + v]] as const) {
      for (let i = Math.floor(Math.min(start, end)) + 1; i < Math.max(start, end); i++) {
        const t = (i - start) / (end - start);
        probe(x + (u - x) * t, z + (v - z) * t, y + (h - y) * t);
      }
    }
  };
  edge(a, b);
  edge(b, c);
  edge(c, a);
  const dx = b[0] - a[0], dz = b[2] - a[2], ux = c[0] - a[0], uz = c[2] - a[2];
  const det = dx * uz - dz * ux;
  for (let x = Math.ceil(Math.min(a[0], b[0], c[0])); x <= Math.max(a[0], b[0], c[0]); x++) {
    for (let z = Math.ceil(Math.min(a[2], b[2], c[2])); z <= Math.max(a[2], b[2], c[2]); z++) {
      const s = ((x - a[0]) * uz - (z - a[2]) * ux) / det, t = ((z - a[2]) * dx - (x - a[0]) * dz) / det;
      if (s >= 0 && t >= 0 && s + t <= 1) probe(x, z, a[1] + s * (b[1] - a[1]) + t * (c[1] - a[1]));
    }
  }
}

function surface({ position, rotation, points }: LayoutPlacement, world: TerrainEditWorld, probe: Probe) {
  const { origin, spacing } = world.def;
  const mesh = buildPaving(points ?? [], PAVING_SIZE[1], PAVING_SIZE[2]).parts[0];
  if (!mesh) return;
  const yaw = (rotation?.[1] ?? 0) * Math.PI / 180, c = Math.cos(yaw), s = Math.sin(yaw);
  const vertex = (i: number): Vec3 => {
    const j = mesh.indices[i]! * 3, x = mesh.positions[j]!, z = mesh.positions[j + 2]!;
    return [(position[0] + x * c + z * s - origin[0]) / spacing, position[1] + mesh.positions[j + 1]!,
      (position[2] + z * c - x * s - origin[2]) / spacing];
  };
  for (let i = 0; i < mesh.indices.length; i += 3) triangle(vertex(i), vertex(i + 1), vertex(i + 2), probe);
}

export function squareCuts(world: TerrainEditWorld, pads: GeneratedPad[], layout: StageLayout, hold?: (x: number, z: number) => number) {
  const { origin, spacing } = world.def;
  // The paving of a passage between two shops is as narrow as a terrain cell or two (PSL.13).
  return [...squareFrames(pads), ...pads.filter(({ id }) => isPassage(id))].flatMap(({ id }) => {
    const cuts = new Map<string, number>();
    // The outer row of an apron shares terrain triangles with the drawn sidewalk.
    // Prefer landward vertices. Where the street holds most of the triangle,
    // concentrate no large correction on a single, barely contributing corner.
    const fixed = new Map<string, boolean>();
    const limits: Array<{ offset: number; plane: boolean; weights: Weight[]; movable: Weight[] }> = [];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const wx = (i: number) => origin[0] + spacing * i, wz = (i: number) => origin[2] + spacing * i;
    const probe = (plane: boolean): Probe => (x, z, y) => {
      const h = terrainHeightAt(world.def, world, wx(x), wz(z));
      if (h === null) return;
      const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j;
      const corners = u + v <= 1 ? [[i, j, 1 - u - v], [i + 1, j, u], [i, j + 1, v]] as const
        : [[i + 1, j + 1, u + v - 1], [i, j + 1, 1 - u], [i + 1, j, 1 - v]] as const;
      const candidates = corners.filter(p => p[2] > 0).map(([a, b, weight]) => {
        const key = `${a},${b}`;
        if (!fixed.has(key)) fixed.set(key, hold?.(wx(a), wz(b)) === 1);
        minX = Math.min(minX, wx(a)); maxX = Math.max(maxX, wx(a));
        minZ = Math.min(minZ, wz(b)); maxZ = Math.max(maxZ, wz(b));
        return { key, weight };
      });
      const free = candidates.filter(p => !fixed.get(p.key));
      const movable = free.reduce((sum, p) => sum + p.weight, 0) >= 0.5 ? free : candidates;
      limits.push({ offset: h - y, plane, weights: candidates, movable });
    };
    for (const group of layout.instances) if (group.assetId.startsWith("structure:paving")) {
      for (const p of group.placements) if (p.id === id || p.id?.startsWith(id + "-")) surface(p, world, probe(p.id === id));
    }
    // Project each offending point onto its clearance limit with the smallest
    // squared vertex movement. The last sweep only cuts: a vertical riser may
    // make close support impossible, but no later correction can expose soil.
    const sweeps = limits.some(p => p.plane && p.offset < -0.115) ? 24 : 4;
    for (let pass = 0; pass <= sweeps; pass++) for (const { offset, plane, weights, movable } of limits) {
      const gap = weights.reduce((sum, p) => sum + p.weight * (cuts.get(p.key) ?? 0), -offset);
      const change = gap < 0.01 ? 0.01 - gap : plane && pass < sweeps && gap > 0.115 ? 0.115 - gap : 0;
      if (!change) continue;
      const amount = change / movable.reduce((sum, p) => sum + p.weight ** 2, 0);
      for (const { key, weight } of movable) cuts.set(key, (cuts.get(key) ?? 0) + weight * amount);
    }
    if (!cuts.size) return [];
    const cut = (x: number, z: number) => cuts.get(`${Math.round((x - origin[0]) / spacing)},${Math.round((z - origin[2]) / spacing)}`) ?? 0;
    return createTerrainRegionPatches(world, { minX, maxX, minZ, maxZ }, {
      affects: (x, z) => Math.abs(cut(x, z)) > 1e-6,
      sample: (x, z, h) => ({ height: h - cut(x, z) }),
    });
  });
}
