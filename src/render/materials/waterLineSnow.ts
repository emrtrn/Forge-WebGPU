// The wet band uses lake bounds. Snow needs the connected surface at each pixel,
// including the slope of a river and dry holes inside its bounds.
import { StorageBufferAttribute, type Node } from "three/webgpu";
import * as TSL from "three/tsl";
import { SNOW_ABOVE_WATER } from "../../engine/environment/surfaceResponse.ts";
import type { RiverSurfaceQuery } from "../../engine/water/riverSurface.ts";
import type { LakeGeometry, LakeSnapshot } from "../../engine/water/terrainLakeWater.ts";
import { WaterDataPool, waterScalar } from "../water/terrainWaterAtlas.ts";
import { NO_WATER_LEVEL } from "./waterLine.ts";

export interface SnowWaterLine {
  readonly origin: readonly [number, number];
  readonly width: number;
  readonly height: number;
  readonly spacing: number;
  readonly highest: number;
  readonly level: number;
  readonly data: Float32Array;
}

/** Keep the query's grid and triangle order. Offsets index scalar references,
 * references index vec4 corners (local XZ, world level, depth). */
export function* riverSnowLine(query: RiverSurfaceQuery): Generator<void, SnowWaterLine> {
  const { min, origin, nx, nz, spacing, offsets, triangles, data: { positions, indices, bedDepths } } = query;
  const first = Math.ceil((offsets.length + triangles.length) / 4);
  const data = new Float32Array((first + indices.length) * 4);
  for (let i = 0; i < offsets.length; i++) {
    data[i] = offsets.length + offsets[i]!;
    if ((i & 32767) === 32767) yield;
  }
  for (let i = 0; i < triangles.length; i++) {
    data[offsets.length + i] = first + triangles[i]! * 3;
    if ((i & 32767) === 32767) yield;
  }
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i]!, at = (first + i) * 4;
    data[at] = positions[v * 3]! - min[0];
    data[at + 1] = positions[v * 3 + 2]! - min[1];
    data[at + 2] = positions[v * 3 + 1]! + origin[1];
    data[at + 3] = bedDepths[v]!;
    if ((i & 4095) === 4095) yield;
  }
  return { origin: [min[0] + origin[0], min[1] + origin[2]], width: nx, height: nz, spacing,
    highest: query.levels[1] + origin[1], level: NO_WATER_LEVEL, data };
}

/** Signed depth at the four corners of each connected lake cell. A single
 * connected face means the shared diagonal is dry, so zero its far corner. */
export function* lakeSnowLine(grid: NonNullable<LakeGeometry["coverage"]>, snapshot: LakeSnapshot): Generator<void, SnowWaterLine> {
  const { nx, nz, spacing, triangles } = grid;
  const { lake, heights, def } = snapshot;
  const level = lake.surfaceLevel - def.origin[1];
  const data = new Float32Array(nx * nz * 4);
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      const cell = z * nx + x, a = cell + z;
      const first = triangles[cell * 2], second = triangles[cell * 2 + 1];
      if (!first && !second) continue;
      if (first) data[cell * 4] = level - heights[a]!;
      data[cell * 4 + 1] = level - heights[a + 1]!;
      data[cell * 4 + 2] = level - heights[a + nx + 1]!;
      if (second) data[cell * 4 + 3] = level - heights[a + nx + 2]!;
    }
    yield;
  }
  return { origin: grid.min, width: nx, height: nz, spacing, highest: lake.surfaceLevel, level: lake.surfaceLevel, data };
}

type Read = (index: Node<"int">) => Node<"vec4">;

function riverLevel(read: Read, cell: Node<"int">, point: Node<"vec2">, level: Node<"float">) {
  const { int, If, Loop, abs, min, Break } = TSL;
  const start = int(waterScalar(read, cell)).toVar();
  const end = int(waterScalar(read, cell.add(1))).toVar();
  Loop({ start, end, type: "int", condition: "<" }, ({ i }) => {
    const t = int(waterScalar(read, i)).toVar();
    const a = read(t).toVar(), b = read(t.add(1)).sub(a).toVar(), c = read(t.add(2)).sub(a).toVar();
    const det = b.x.mul(c.y).sub(b.y.mul(c.x)).toVar();
    If(abs(det).greaterThan(1e-12), () => {
      const d = point.sub(a.xy);
      const u = d.x.mul(c.y).sub(d.y.mul(c.x)).div(det).toVar();
      const v = b.x.mul(d.y).sub(b.y.mul(d.x)).div(det).toVar();
      const hit = a.zw.add(b.zw.mul(u)).add(c.zw.mul(v));
      If(min(u, v).greaterThanEqual(-1e-5).and(u.add(v).lessThanEqual(1.00001)).and(hit.y.greaterThan(1e-5)), () => {
        level.assign(TSL.max(level, hit.x));
        Break();
      });
    });
  });
}

/** One binding per world. Only WebGL2 needs a texture. Changing the active
 * bodies replaces the data behind the node, never the program. */
export function createSnowWaterLines(webgpu: boolean) {
  const { float, int, If, Loop, floor, fract, select, max, positionWorld } = TSL;
  const buffer = webgpu ? TSL.storage(new StorageBufferAttribute(1, 4), "vec4", 0).toReadOnly() : null;
  const pool = webgpu ? null : new WaterDataPool();
  const read: Read = buffer ? index => buffer.element(index) : pool!.read(int(0));
  const count = TSL.uniform(0, "int");
  let release: (() => void) | undefined;

  function set(sources: readonly SnowWaterLine[]) {
    // Keep a large level from exceeding WebGPU's default storage binding size.
    let bytes = 0;
    const lines = sources.filter(line => {
      const size = 32 + line.data.byteLength;
      if (bytes + size > 128 * 1024 ** 2) return false;
      bytes += size;
      return true;
    });
    if (lines.length < sources.length) console.warn(`forge render: static snow water buffer full, skipped ${sources.length - lines.length} bodies`);
    // Two vec4s per body, then its grid. All addresses in the header are in vec4s.
    let at = lines.length * 2;
    const values = new Float32Array(Math.max(4, bytes / 4));
    for (const [i, line] of lines.entries()) {
      values.set([...line.origin, line.width, line.height], i * 8);
      values.set([line.highest, line.spacing, line.level, at], i * 8 + 4);
      values.set(line.data, at * 4);
      at += line.data.length / 4;
    }
    if (buffer) {
      buffer.value.dispose();
      buffer.value = new StorageBufferAttribute(values, 4);
    } else {
      release?.();
      release = pool!.allocate(values);
    }
    count.value = lines.length;
  }

  function mask() {
    const level = float(NO_WATER_LEVEL).toVar("forgeSnowWaterLevel");
    const xz = positionWorld.xz;
    Loop({ start: int(0), end: count, type: "int", condition: "<" }, ({ i }) => {
      const grid = read(i.mul(2).add(1)).toVar();
      If(positionWorld.y.greaterThanEqual(grid.x.add(SNOW_ABOVE_WATER[1])), () => { TSL.Continue(); });
      const box = read(i.mul(2)).toVar();
      const point = xz.sub(box.xy).toVar(), xy = point.div(grid.y).toVar();
      // Test the index coordinates themselves. A rounded edge must never address the next grid.
      If(xy.x.greaterThanEqual(0).and(xy.y.greaterThanEqual(0)).and(xy.x.lessThan(box.z)).and(xy.y.lessThan(box.w)), () => {
        const cell = int(floor(xy.y).mul(box.z).add(floor(xy.x))).toVar();
        const base = int(grid.w).toVar();
        const local: Read = index => read(base.add(index));
        If(grid.z.equal(NO_WATER_LEVEL), () => riverLevel(local, cell, point, level)).Else(() => {
          const h = local(cell).toVar(), f = fract(xy);
          const sum = f.x.add(f.y);
          const depth = select(sum.lessThanEqual(1),
            h.x.mul(sum.oneMinus()).add(h.y.mul(f.x)).add(h.z.mul(f.y)),
            h.w.mul(sum.sub(1)).add(h.y.mul(f.y.oneMinus())).add(h.z.mul(f.x.oneMinus())));
          If(depth.greaterThan(1e-5), () => { level.assign(max(level, grid.z)); });
        });
        If(positionWorld.y.lessThanEqual(level.add(SNOW_ABOVE_WATER[0])), () => { TSL.Break(); });
      });
    });
    return TSL.smoothstep(...SNOW_ABOVE_WATER, positionWorld.y.sub(level));
  }

  return { mask, set, dispose() { buffer?.value.dispose(); pool?.dispose(); } };
}
