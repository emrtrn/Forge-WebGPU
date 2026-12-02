import { DataTexture, DataUtils, FloatType, HalfFloatType, LinearFilter, RedFormat, RGFormat, Vector4, type Node } from "three/webgpu";
import * as TSL from "three/tsl";
import { OCEAN_OFFSHORE_TRANSITION, type OceanCoverage, type OceanInlet } from "../../engine/water/oceanCoverage.ts";
import type { OceanShoreField } from "../../engine/water/oceanShore.ts";

/** The CPU and GPU read the same native triangles and packed connectivity bits. */
export function createOceanDepth(coverage: OceanCoverage, shore: OceanShoreField) {
  const { body, nx, nz, spacing, storage } = coverage;
  const atlas = new DataTexture(storage.data, storage.width, storage.height, RedFormat, FloatType);
  atlas.name = "ocean native terrain coverage";
  atlas.needsUpdate = true;
  // R: shallow wave travel time; G: metres from the water line (PLE-11, the shore wave's run-up on the beach).
  const packed = new Uint16Array(shore.travel.length * 2);
  for (let i = 0; i < shore.travel.length; i++) {
    packed[i * 2] = DataUtils.toHalfFloat(shore.travel[i]!);
    packed[i * 2 + 1] = DataUtils.toHalfFloat(shore.reach[i]!);
  }
  const coastal = new DataTexture(packed, shore.width, shore.height, RGFormat, HalfFloatType);
  coastal.magFilter = coastal.minFilter = LinearFilter;
  coastal.name = "ocean shallow wave travel time";
  coastal.needsUpdate = true;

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

  const coastalAt = (point: Node<"vec2">) => TSL.texture(coastal, point.sub(TSL.vec2(...body.bounds.min))
    .div(TSL.vec2(body.bounds.max[0] - body.bounds.min[0], body.bounds.max[1] - body.bounds.min[1]))).level(TSL.float(0));
  const shoreTravel = (point: Node<"vec2">) => coastalAt(point).r;
  const shoreReach = (point: Node<"vec2">) => coastalAt(point).g;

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

  const depthAndWet = TSL.Fn(([world]: [Node<"vec2">]) => {
    const xy = world.sub(TSL.vec2(...body.bounds.min)).div(spacing).toVar();
    const boundary = TSL.clamp(xy, TSL.vec2(0), TSL.vec2(nx, nz)).toVar();
    const exterior = TSL.length(xy.sub(boundary)).mul(spacing).toVar();
    const cell = TSL.ivec2(TSL.min(TSL.floor(boundary), TSL.vec2(nx - 1, nz - 1))).toVar();
    const frac = boundary.sub(TSL.vec2(cell)).toVar();
    const first = frac.x.add(frac.y).lessThanEqual(1);
    const bed = (dx: number, dz: number) => TSL.textureLoad(atlas, cell.add(TSL.ivec2(dx, dz))).r;
    const b = bed(1, 0), c = bed(0, 1);
    const height = TSL.select(first,
      bed(0, 0).mul(TSL.float(1).sub(frac.x).sub(frac.y)).add(b.mul(frac.x)).add(c.mul(frac.y)),
      bed(1, 1).mul(frac.x.add(frac.y).sub(1)).add(b.mul(TSL.float(1).sub(frac.y))).add(c.mul(TSL.float(1).sub(frac.x))),
    ).toVar();
    const linear = cell.y.mul(nx).add(cell.x).toVar();
    const word = linear.shiftRight(3).add(storage.vertices).toVar();
    const packed = TSL.uint(TSL.textureLoad(atlas, TSL.ivec2(word.mod(storage.width), word.div(storage.width))).r);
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
    return TSL.vec2(TSL.select(outside, offshore, depth), TSL.float(wet));
  });

  return { depthAndWet, mouthFade, shoreTravel, shoreReach, setInlets, dispose() { atlas.dispose(); coastal.dispose(); } };
}
