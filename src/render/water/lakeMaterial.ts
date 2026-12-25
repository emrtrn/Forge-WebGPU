import { DataTexture, RedFormat, UnsignedByteType, type Texture } from "three/webgpu";
import * as TSL from "three/tsl";
import { LAKE_WAVE_COMPONENTS, type LakeWaveParameters } from "../../engine/water/lakeWaves.ts";
import type { LakeGeometry } from "../../engine/water/terrainLakeWater.ts";
import { waterMicroSlope, waterNoise, type InlandWaterLook } from "./inlandWater.ts";
import { iceVertexGain, type LakeIce, type LakeIceTextures } from "./lakeIce.ts";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { attribute, clamp, cos, dot, float, floor, Fn, fract, min, mix, positionGeometry,
  select, sin, smoothstep, texture, varying, vec2, vec3 } = TSL;

export interface LakeMaterialOptions extends InlandWaterLook {
  readonly normal: Texture | null;
  readonly iceState: LakeIce;
  readonly iceTextures: LakeIceTextures | null;
  readonly waves: LakeWaveParameters;
  readonly rippleSpeed: number;
  readonly foamWidth: number;
  readonly foamScale: number;
  readonly foamSpeed: number;
  readonly coverage: ReturnType<typeof createLakeCoverage>;
}

/** The two source faces per cell are distinct, even at a dry island or a disconnected cut. */
export function createLakeCoverage({ min: origin, nx, nz, spacing, triangles }: NonNullable<LakeGeometry["coverage"]>) {
  const atlas = new DataTexture(triangles, nx * 2, nz, RedFormat, UnsignedByteType);
  atlas.name = "lake connected faces";
  atlas.needsUpdate = true;
  const mask = texture(atlas);
  return {
    contains(point: ShaderNode): ShaderNode {
      const grid: ShaderNode = point.sub(vec2(...origin)).div(spacing).toVar();
      const ij: ShaderNode = floor(grid).toVar();
      const local: ShaderNode = fract(grid).toVar();
      const second = float(local.x.add(local.y).greaterThan(1));
      const uv = vec2(ij.x.mul(2).add(second), ij.y).add(0.5).div(vec2(nx * 2, nz));
      return ij.x.greaterThanEqual(0).and(ij.x.lessThan(nx)).and(ij.y.greaterThanEqual(0)).and(ij.y.lessThan(nz))
        .and(mask.sample(uv).r.greaterThan(0));
    },
    dispose: () => atlas.dispose(),
  };
}

export function createLakeWaveNodes(params: LakeWaveParameters, time: ShaderNode, ice: LakeIce) {
  const depth = attribute("waterDepth", "float");
  const wave = Fn(() => {
    const t = clamp(depth.div(params.shoreDepth), 0, 1);
    const fade = t.mul(t).mul(t.mul(-2).add(3));
    const limit = min(params.height, depth.mul(0.25));
    const gain = limit.mul(fade);
    const gainSlope = select(depth.mul(0.25).lessThan(params.height), float(0.25), float(0)).mul(fade)
      .add(limit.mul(t).mul(float(1).sub(t)).mul(6 / params.shoreDepth));
    const height = float(0).toVar();
    const slope = vec2(0).toVar();
    for (const [i, [kx, kz, speed, phase]] of params.components.entries()) {
      const k = vec2(kx, kz);
      const angle = dot(positionGeometry.xz, k).sub(time.mul(speed)).add(phase).toVar();
      const weight = LAKE_WAVE_COMPONENTS[i]![4];
      height.addAssign(sin(angle).mul(weight));
      slope.addAssign(k.mul(cos(angle)).mul(weight));
    }
    return vec3(height.mul(gain), slope.mul(gain).add(attribute("waterDepthSlope", "vec2").mul(height).mul(gainSlope)));
  })();
  return params.height > 0
    ? { position: positionGeometry.add(vec3(0, wave.x.mul(iceVertexGain(ice)) as ShaderNode, 0)), slope: varying(wave.yz) }
    : { position: positionGeometry, slope: vec2(0) };
}

/** The shared fine ripples under gusts that cross the lake with its waves. */
export function lakeMicroSlope(xz: ShaderNode, time: ShaderNode, options: LakeMaterialOptions): ShaderNode {
  return waterMicroSlope(xz, time.mul(options.rippleSpeed), options, () => {
    const [kx, kz] = options.waves.components[0]!;
    const wind = vec2(kx, kz).mul(0.35 / Math.hypot(kx, kz)).mul(time);
    const gust = smoothstep(0.3, 0.75, waterNoise(xz.sub(wind).mul(0.035)).mul(0.65)
      .add(waterNoise(xz.sub(wind.mul(1.7)).mul(0.09).add(vec2(5.3, 1.7))).mul(0.35)));
    return mix(0.4, 1.3, gust);
  });
}
