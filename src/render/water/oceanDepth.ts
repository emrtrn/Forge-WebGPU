import { Vector4, type Node } from "three/webgpu";
import * as TSL from "three/tsl";
import { OCEAN_OFFSHORE_TRANSITION, type OceanCoverage, type OceanInlet } from "../../engine/water/oceanCoverage.ts";
import type { OceanShoreField } from "../../engine/water/oceanShore.ts";
import { waterScalar, type WaterDataPool } from "./terrainWaterAtlas.ts";

/**
 * The CPU and GPU read the same native triangles and packed connectivity bits. Both the coverage and the coastal
 * field live in the world's water data pool (one binding for the terrain beside every water body).
 */
export function createOceanDepth(coverage: OceanCoverage, shore: OceanShoreField, pool: WaterDataPool) {
  const { body, nx, nz, spacing, storage } = coverage;
  // Native heights then the packed triangle words, one float each, in storage order.
  const atlasStart = TSL.uniform(0, "int");
  const releaseAtlas = pool.allocate(storage.data, atlasStart);
  const atlas = pool.read(atlasStart);
  const scalar = (index: Node<"int">) => waterScalar(atlas, index);
  // Per cell: the shallow wave travel time, then metres from the water line (PLE-11, the shore wave's run-up).
  const pairs = new Float32Array(shore.travel.length * 2);
  for (let i = 0; i < shore.travel.length; i++) {
    pairs[i * 2] = shore.travel[i]!;
    pairs[i * 2 + 1] = shore.reach[i]!;
  }
  const coastalStart = TSL.uniform(0, "int");
  const releaseCoastal = pool.allocate(pairs, coastalStart);
  const coastal = pool.read(coastalStart);

  const reaches = Array.from({ length: 3 }, () => new Vector4());
  const widths = Array.from({ length: 3 }, () => TSL.uniform(0));
  const lines = reaches.map((reach) => TSL.uniform(reach));
  function setInlets(inlets: readonly OceanInlet[]) {
    for (let i = 0; i < reaches.length; i++) {
      const inlet = inlets[i];
      widths[i]!.value = inlet && inlet.active !== false ? inlet.width : 0;
      if (inlet) reaches[i]!.set(...inlet.start, inlet.end[0] - inlet.start[0], inlet.end[1] - inlet.start[1]);
    }
    coverage.inlets = inlets;
  }
  setInlets(coverage.inlets ?? []);

  // Bilinear between texel centres, clamped at the edges (as the half-float texture's linear filter was).
  const { width: cw, height: ch } = shore;
  const pairAt = (x: Node<"int">, z: Node<"int">) => {
    const cell = z.mul(cw).add(x).toVar();
    const texel = coastal(cell.shiftRight(1)).toVar();
    return TSL.select(cell.bitAnd(1).equal(0), texel.xy, texel.zw);
  };
  const coastalSize = TSL.vec2(body.bounds.max[0] - body.bounds.min[0], body.bounds.max[1] - body.bounds.min[1]);
  const coastalCellScale = TSL.vec2(cw, ch).div(coastalSize);
  const coastalFootprint = (point: Node<"vec2">) => {
    const uv = point.sub(TSL.vec2(...body.bounds.min))
      .div(coastalSize);
    const at = uv.mul(TSL.vec2(cw, ch)).sub(0.5).clamp(TSL.vec2(0), TSL.vec2(cw - 1, ch - 1)).toVar();
    const lo = TSL.ivec2(TSL.floor(at)).toVar();
    const hi = TSL.ivec2(TSL.min(TSL.vec2(lo).add(1), TSL.vec2(cw - 1, ch - 1))).toVar();
    const f = TSL.fract(at).toVar();
    return { f, a: pairAt(lo.x, lo.y), b: pairAt(hi.x, lo.y), c: pairAt(lo.x, hi.y), d: pairAt(hi.x, hi.y) };
  };
  const coastalAt = TSL.Fn(([point]: [Node<"vec2">]) => {
    const { f, a, b, c, d } = coastalFootprint(point);
    return TSL.mix(TSL.mix(a, b, f.x), TSL.mix(c, d, f.x), f.y);
  });
  // Differentiate the same bilinear travel sample without additional atlas reads.
  const shoreTiming = TSL.Fn(([point]: [Node<"vec2">]) => {
    const { f, a, b, c, d } = coastalFootprint(point);
    const low = TSL.mix(a.x, b.x, f.x).toVar();
    const high = TSL.mix(c.x, d.x, f.x).toVar();
    const slope = TSL.vec2(TSL.mix(b.x.sub(a.x), d.x.sub(c.x), f.y), high.sub(low)).mul(coastalCellScale);
    return TSL.vec3(TSL.mix(low, high, f.y), slope);
  });
  const shoreTravel = (point: Node<"vec2">) => coastalAt(point).x;
  const shoreReach = (point: Node<"vec2">) => coastalAt(point).y;

  const mouthFade = TSL.Fn(([world]: [Node<"vec2">]) => {
    const fade = TSL.float(1).toVar();
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      TSL.If(widths[i]!.greaterThan(0), () => {
        const relative = world.sub(line.xy);
        const along = TSL.dot(relative, line.zw).div(TSL.max(1, TSL.dot(line.zw, line.zw))).toVar();
        const endDistance = TSL.abs(along.sub(along.clamp(0, 1))).mul(TSL.length(line.zw));
        const sideDistance = TSL.max(0, TSL.length(relative.sub(line.zw.mul(along))).sub(widths[i]!));
        fade.assign(TSL.min(fade, TSL.smoothstep(0, 8, TSL.length(TSL.vec2(endDistance, sideDistance)))));
      });
    }
    return fade;
  });

  const bedSample = TSL.Fn(([world]: [Node<"vec2">]) => {
    const xy = world.sub(TSL.vec2(...body.bounds.min)).div(spacing).toVar();
    const boundary = TSL.clamp(xy, TSL.vec2(0), TSL.vec2(nx, nz)).toVar();
    const exterior = TSL.length(xy.sub(boundary)).mul(spacing).toVar();
    const cell = TSL.ivec2(TSL.min(TSL.floor(boundary), TSL.vec2(nx - 1, nz - 1))).toVar();
    const frac = boundary.sub(TSL.vec2(cell)).toVar();
    const first = frac.x.add(frac.y).lessThanEqual(1);
    const bed = (dx: number, dz: number) => scalar(cell.y.add(dz).mul(storage.width).add(cell.x.add(dx)));
    const a = bed(0, 0).toVar(), b = bed(1, 0).toVar(), c = bed(0, 1).toVar(), d = bed(1, 1).toVar();
    const height = TSL.select(first,
      a.mul(TSL.float(1).sub(frac.x).sub(frac.y)).add(b.mul(frac.x)).add(c.mul(frac.y)),
      d.mul(frac.x.add(frac.y).sub(1)).add(b.mul(TSL.float(1).sub(frac.y))).add(c.mul(TSL.float(1).sub(frac.x))),
    ).toVar();
    const linear = cell.y.mul(nx).add(cell.x).toVar();
    const word = linear.shiftRight(3).add(storage.vertices).toVar();
    const packed = TSL.uint(scalar(word));
    const flag = TSL.select(first, TSL.uint(1), TSL.uint(2)).shiftLeft(TSL.uint(linear.bitAnd(7).mul(2)));
    const depth = TSL.float(body.surfaceLevel).sub(height).toVar();
    const connected = packed.bitAnd(flag).notEqual(0).and(depth.greaterThan(0)).toVar();
    const wet = TSL.bool(connected).toVar();
    const outside = exterior.greaterThan(0);
    if (body.offshorePolicy === "all") wet.assign(wet.or(outside));
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const relative = world.sub(line.xy).toVar();
      const squared = TSL.max(TSL.dot(line.zw, line.zw), 1);
      const along = TSL.dot(relative, line.zw).div(squared).toVar();
      const distance = TSL.length(relative.sub(line.zw.mul(along)));
      const inRiver = widths[i]!.greaterThan(0).and(along.greaterThanEqual(0)).and(along.lessThanEqual(1)).and(distance.lessThanEqual(widths[i]!));
      wet.assign(wet.and(outside.or(inRiver.not())));
    }
    const offshore = TSL.mix(TSL.max(depth, 0), body.offshoreDepth, TSL.smoothstep(0, OCEAN_OFFSHORE_TRANSITION, exterior));
    const slope = TSL.select(first, TSL.vec2(b.sub(a), c.sub(a)), TSL.vec2(d.sub(c), d.sub(b))).div(spacing);
    return TSL.vec4(TSL.select(outside, offshore, depth), TSL.float(wet), TSL.select(outside, TSL.vec2(0), slope));
  });
  const depthAndWet = (point: Node<"vec2">) => bedSample(point).xy;

  return { bedSample, depthAndWet, mouthFade, shoreTravel, shoreReach, shoreTiming, setInlets, dispose() { releaseAtlas(); releaseCoastal(); } };
}
