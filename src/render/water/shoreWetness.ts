import type { Node } from "three/webgpu";
import * as TSL from "three/tsl";
import type { RiverSurfaceQuery } from "../../engine/water/riverSurface.ts";
import type { LakeGeometry } from "../../engine/water/terrainLakeWater.ts";
import type { CooperativeWork } from "../../engine/work/cooperativeWork.ts";
import { SWASH_BAND_HEIGHT, SWASH_OUTSIDE } from "../../engine/water/shoreSwash.ts";
import { packedWaterScalars, waterScalar, type TerrainWaterAtlas } from "./terrainWaterAtlas.ts";

type Bounds = readonly [number, number, number, number];
type Segment = readonly [number, number, number, number, number, number];
/** x wetness, y the swash band coordinate (engine/water/shoreSwash.ts). */
type ShoreSample = (position: Node<"vec3">) => Node<"vec2">;

export interface ShoreWetnessOptions {
  readonly shoreWetness: boolean;
  readonly shoreWetnessWidth: number;
  readonly shoreWetnessStrength: number;
}

export function* lakeShoreSegments(shore: ArrayLike<number>): Generator<Segment> {
  for (let i = 0; i < shore.length; i += 4) yield [shore[i]!, shore[i + 1]!, 0, shore[i + 2]!, shore[i + 3]!, 0];
}

/** Only terrain crossings form banks. The ribbon's open ends and tile gaps do not. */
export function* riverShoreSegments({ data }: RiverSurfaceQuery): Generator<Segment | null> {
  const { indices, positions, bedDepths } = data;
  for (let i = 0; i < indices.length; i += 3) {
    const crossings: number[] = [];
    for (let j = 0; j < 3; j++) {
      const a = indices[i + j]!, b = indices[i + (j + 1) % 3]!;
      const da = bedDepths[a]!, db = bedDepths[b]!;
      if ((da > 0) === (db > 0)) continue;
      const t = da / (da - db);
      for (const axis of [0, 2, 1]) {
        const p = positions[a * 3 + axis]!, q = positions[b * 3 + axis]!;
        crossings.push(p + (q - p) * t);
      }
    }
    yield crossings.length === 6 ? crossings as unknown as Segment : null;
  }
}

/**
 * Stamp Euclidean distance to the actual contour at texel centres. Keep a
 * margin of local levels so the interpolated value stays valid at the falloff.
 */
export function* shoreFieldSteps(bounds: Bounds, width: number, segments: Iterable<Segment | null>, levelBase: number, levelRange: number,
  isWet: (x: number, z: number) => boolean) {
  const spanX = bounds[2] - bounds[0] + 2 * width, spanZ = bounds[3] - bounds[1] + 2 * width;
  const spacing = Math.max(width / 8, spanX / 2048, spanZ / 2048, Math.sqrt(spanX * spanZ / 1_000_000));
  const minX = bounds[0] - width, minZ = bounds[1] - width;
  const nx = Math.ceil(spanX / spacing), nz = Math.ceil(spanZ / spacing);
  const sx = spanX / nx, sz = spanZ / nz;
  const margin = width + Math.hypot(sx, sz);
  const nearest = new Float32Array(nx * nz).fill(margin * margin);
  const pixels = new Uint8Array(nx * nz * 4);
  for (let i = 0; i < nearest.length; i++) pixels[i * 4] = 255;
  let count = 0;
  for (const segment of segments) {
    if (++count % 128 === 0) yield;
    if (!segment) continue;
    const [ax, az, ay, bx, bz, by] = segment;
    const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - margin - minX) / sx));
    const z0 = Math.max(0, Math.floor((Math.min(az, bz) - margin - minZ) / sz));
    const x1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx) + margin - minX) / sx));
    const z1 = Math.min(nz - 1, Math.floor((Math.max(az, bz) + margin - minZ) / sz));
    const dx = bx - ax, dz = bz - az, length2 = dx * dx + dz * dz || 1;
    for (let z = z0; z <= z1; z++) {
      const qz = minZ + (z + 0.5) * sz - az;
      for (let x = x0; x <= x1; x++) {
        const qx = minX + (x + 0.5) * sx - ax;
        const t = Math.max(0, Math.min(1, (qx * dx + qz * dz) / length2));
        const squared = (qx - t * dx) ** 2 + (qz - t * dz) ** 2, i = z * nx + x;
        if (squared >= nearest[i]!) continue;
        nearest[i] = squared;
        const level = Math.round(65535 * Math.max(0, Math.min(1, (ay + (by - ay) * t - levelBase) / levelRange)));
        pixels[4 * i + 1] = level >> 8;
        pixels[4 * i + 2] = level & 255;
      }
      yield;
    }
  }
  // A signed field interpolates through zero at a diagonal crossing instead
  // of averaging positive distances from the two sides of the water line.
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      const i = z * nx + x;
      if (nearest[i]! >= margin * margin) continue;
      const sign = isWet(minX + (x + 0.5) * sx, minZ + (z + 0.5) * sz) ? -1 : 1;
      pixels[4 * i] = Math.round(127.5 * (1 + sign * Math.min(1, Math.sqrt(nearest[i]!) / width)));
    }
    yield;
  }
  return { pixels, nx, nz, minX, minZ, spanX, spanZ };
}

async function prepareShoreField(bounds: Bounds, options: ShoreWetnessOptions, segments: Iterable<Segment | null>,
  origin: readonly [number, number, number], levels: readonly [number, number],
  isWet: (x: number, z: number) => boolean,
  submerged: (point: Node<"vec3">) => Node<"bool">, atlas: TerrainWaterAtlas, work: CooperativeWork): Promise<ShoreSample> {
  const range = Math.max(0.0001, levels[1] - levels[0]);
  const { pixels, nx, nz, minX, minZ, spanX, spanZ } = await work.run("shore-wetness",
    shoreFieldSteps(bounds, options.shoreWetnessWidth, segments, levels[0], range, isWet));
  const packed = packedWaterScalars(nx * nz);
  function* pack() {
    for (let i = 0; i < nx * nz; i++) {
      packed[i] = pixels[i * 4]! | (pixels[i * 4 + 1]! << 16) | (pixels[i * 4 + 2]! << 8);
      if ((i & 8191) === 0) yield;
    }
  }
  await work.run("shore-wetness-pack", pack());
  const read = atlas.add(packed);
  // Decode each neighbour first, then interpolate both distance and level.
  const bankAt = (pixel: Node<"int">, row: Node<"int">) => {
    const value = TSL.int(waterScalar(read, row.add(pixel))).toVar();
    return TSL.vec2(TSL.float(value.bitAnd(255)).div(255), TSL.float(value.shiftRight(8)).div(65535));
  };
  return TSL.Fn(([point]: [Node<"vec3">]) => {
    const uv = point.xz.sub(TSL.vec2(origin[0] + minX, origin[2] + minZ)).div(TSL.vec2(spanX, spanZ)).toVar();
    const wet = TSL.float(0).toVar();
    const band = TSL.float(SWASH_OUTSIDE).toVar();
    TSL.If(submerged(point), () => {
      wet.assign(options.shoreWetnessStrength);
      band.assign(point.y.sub(origin[1] + levels[0]));
    }).ElseIf(uv.x.greaterThanEqual(0).and(uv.x.lessThanEqual(1)).and(uv.y.greaterThanEqual(0)).and(uv.y.lessThanEqual(1)), () => {
      const at = uv.mul(TSL.vec2(nx, nz)).sub(0.5).clamp(TSL.vec2(0), TSL.vec2(nx - 1, nz - 1)).toVar();
      const lo = TSL.ivec2(TSL.floor(at)).toVar();
      const hi = TSL.ivec2(TSL.min(TSL.vec2(lo).add(1), TSL.vec2(nx - 1, nz - 1))).toVar();
      const f = TSL.fract(at).toVar();
      const row = lo.y.mul(nx).toVar(), nextRow = hi.y.mul(nx).toVar();
      const bank = TSL.mix(TSL.mix(bankAt(lo.x, row), bankAt(hi.x, row), f.x),
        TSL.mix(bankAt(lo.x, nextRow), bankAt(hi.x, nextRow), f.x), f.y).toVar();
      const level = bank.y.mul(range).add(origin[1] + levels[0]);
      const above = point.y.sub(level).toVar();
      TSL.If(above.greaterThanEqual(0), () => {
        wet.assign(TSL.float(1).sub(TSL.smoothstep(0, 1, bank.x.mul(2).sub(1)))
          .mul(TSL.float(1).sub(TSL.smoothstep(0.08, SWASH_BAND_HEIGHT, above))).mul(options.shoreWetnessStrength));
        // The distance texture saturates at the band's outer edge. Treat the saturated region as outside
        // so the swash front's soft foam edge cannot show across flat ground beyond the authored width.
        const shore = TSL.max(TSL.max(bank.x.mul(2).sub(1), 0), above.div(SWASH_BAND_HEIGHT)).toVar();
        band.assign(TSL.select(shore.lessThan(1), shore, TSL.float(SWASH_OUTSIDE)));
      });
    });
    return TSL.vec2(wet, band);
  });
}

export function prepareLakeShoreWetness(shape: LakeGeometry & { coverage: NonNullable<LakeGeometry["coverage"]> },
  depthAt: (x: number, z: number) => number | null, options: ShoreWetnessOptions, atlas: TerrainWaterAtlas, work: CooperativeWork) {
  const { position: origin, coverage: { min, spacing, nx, nz, triangles } } = shape;
  const pixels = packedWaterScalars(triangles.length);
  pixels.set(triangles);
  const read = atlas.add(pixels);
  const submerged = TSL.Fn(([point]: [Node<"vec3">]) => {
    const grid = point.xz.sub(TSL.vec2(...min)).div(spacing).toVar();
    const cell = TSL.ivec2(TSL.floor(grid)).toVar();
    const wet = TSL.bool(false).toVar();
    TSL.If(point.y.lessThan(origin[1]).and(cell.x.greaterThanEqual(0)).and(cell.x.lessThan(nx))
      .and(cell.y.greaterThanEqual(0)).and(cell.y.lessThan(nz)), () => {
      const fraction = TSL.fract(grid).toVar();
      const face = TSL.int(fraction.x.add(fraction.y).greaterThan(1));
      wet.assign(waterScalar(read, cell.y.mul(nx).add(cell.x).mul(2).add(face)).greaterThan(0));
    });
    return wet;
  });
  const left = min[0] - origin[0], near = min[1] - origin[2];
  return prepareShoreField([left, near, left + nx * spacing, near + nz * spacing], options, lakeShoreSegments(shape.shore), origin, [0, 0],
    (x, z) => depthAt(x + origin[0], z + origin[2]) !== null, submerged, atlas, work);
}

/** Reuse the ribbon query's cell lists and exact triangles, with one atlas for
 * cell ranges, triangle references, vertex indices and (X, Z, level, depth). */
async function prepareRiverCoverage(query: RiverSurfaceQuery, atlas: TerrainWaterAtlas, work: CooperativeWork) {
  const { offsets, triangles, data, nx, nz, min, spacing, origin } = query;
  const refsStart = nx * nz;
  const facesStart = refsStart + Math.ceil(triangles.length / 4);
  const verticesStart = facesStart + data.indices.length / 3;
  const pixels = new Float32Array(4 * (verticesStart + data.positions.length / 3));
  function* pack() {
    for (let cell = 0; cell < refsStart; cell++) {
      pixels[cell * 4] = offsets[cell]!;
      pixels[cell * 4 + 1] = offsets[cell + 1]!;
      if ((cell & 2047) === 0) yield;
    }
    pixels.set(triangles, refsStart * 4);
    for (let i = 0; i < data.indices.length; i += 3) {
      const j = (facesStart + i / 3) * 4;
      pixels[j] = data.indices[i]!; pixels[j + 1] = data.indices[i + 1]!; pixels[j + 2] = data.indices[i + 2]!;
      if (i % 6144 === 0) yield;
    }
    for (let i = 0; i < data.positions.length; i += 3) {
      const j = (verticesStart + i / 3) * 4;
      pixels[j] = data.positions[i]!; pixels[j + 1] = data.positions[i + 2]!;
      pixels[j + 2] = data.positions[i + 1]!; pixels[j + 3] = data.bedDepths[i / 3]!;
      if (i % 6144 === 0) yield;
    }
  }
  await work.run("river-wetness-coverage", pack());
  const fetch = atlas.add(pixels);
  const readRef = (index: Node<"int">) => fetch(index.add(refsStart));
  const cross = (a: Node<"vec2">, b: Node<"vec2">) => a.x.mul(b.y).sub(a.y.mul(b.x));
  return TSL.Fn(([point]: [Node<"vec3">]) => {
    const local = point.xz.sub(TSL.vec2(origin[0], origin[2])).toVar();
    const cell = TSL.ivec2(TSL.floor(local.sub(TSL.vec2(...min)).div(spacing))).toVar();
    const wet = TSL.bool(false).toVar();
    TSL.If(cell.x.greaterThanEqual(0).and(cell.x.lessThan(nx)).and(cell.y.greaterThanEqual(0)).and(cell.y.lessThan(nz)), () => {
      const range = fetch(cell.y.mul(nx).add(cell.x)).rg.toVar();
      TSL.Loop({ start: TSL.int(range.x), end: TSL.int(range.y), type: "int", condition: "<" }, ({ i }) => {
        const ref = waterScalar(readRef, i);
        const face = fetch(TSL.int(ref).add(facesStart)).rgb.toVar();
        const a = fetch(TSL.int(face.x).add(verticesStart)).toVar();
        const b = fetch(TSL.int(face.y).add(verticesStart)).toVar();
        const c = fetch(TSL.int(face.z).add(verticesStart)).toVar();
        const ab = b.xy.sub(a.xy).toVar(), ac = c.xy.sub(a.xy).toVar(), ap = local.sub(a.xy).toVar();
        const det = cross(ab, ac).toVar();
        TSL.If(TSL.abs(det).greaterThan(1e-12), () => {
          const u = cross(ap, ac).div(det).toVar(), v = cross(ab, ap).div(det).toVar();
          const w = TSL.float(1).sub(u).sub(v).toVar();
          const weights = TSL.vec3(w, u, v);
          TSL.If(w.greaterThanEqual(-1e-7).and(u.greaterThanEqual(-1e-7)).and(v.greaterThanEqual(-1e-7))
            .and(TSL.dot(weights, TSL.vec3(a.w, b.w, c.w)).greaterThan(1e-5))
            .and(point.y.lessThan(TSL.dot(weights, TSL.vec3(a.z, b.z, c.z)).add(origin[1]))), () => {
            wet.assign(true);
            TSL.Break();
          });
        });
      });
    });
    return wet;
  });
}

export async function prepareRiverShoreWetness(query: RiverSurfaceQuery, options: ShoreWetnessOptions, atlas: TerrainWaterAtlas, work: CooperativeWork) {
  const submerged = await prepareRiverCoverage(query, atlas, work);
  return prepareShoreField([...query.min, ...query.max], options, riverShoreSegments(query), query.origin, query.levels,
    (x, z) => query.depthAt(x + query.origin[0], z + query.origin[2]) !== null, submerged, atlas, work);
}
