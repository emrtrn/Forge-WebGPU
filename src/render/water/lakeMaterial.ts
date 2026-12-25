import { DataTexture, RedFormat, UnsignedByteType, type Texture } from "three/webgpu";
import * as TSL from "three/tsl";
import { LAKE_WAVE_COMPONENTS, type LakeWaveParameters } from "../../engine/water/lakeWaves.ts";
import { LAKE_RIPPLE_LAYERS } from "../../engine/water/riverRipples.ts";
import type { LakeGeometry } from "../../engine/water/terrainLakeWater.ts";
import type { InlandWaterLook } from "./inlandWater.ts";
import { iceVertexGain, type LakeIce, type LakeIceTextures } from "./lakeIce.ts";
import { createRiverRipples } from "./riverRippleNodes.ts";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { attribute, clamp, cos, dot, float, floor, Fn, fract, min, positionGeometry,
  select, sin, smoothstep, texture, varying, vec2, vec3 } = TSL;

export interface LakeMaterialOptions extends InlandWaterLook {
  /** createRiverRippleTile. */
  readonly ripples: Texture;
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

/** Slope of the ripples in world X/Z and what a pixel averaged away of it; `broad` is what bends the view of the bed. */
const Ripples = TSL.struct({ slope: "vec2", broad: "vec2", variance: "float" });

/** The ripples the wind raises: gusts cross the lake and leave slick water between them. */
export function createLakeRipples(options: LakeMaterialOptions, foamTexture: Texture, xz: ShaderNode, edge: ShaderNode) {
  const [kx, kz] = options.waves.components[0]!, size = Math.hypot(kx, kz), wind = [kx / size, kz / size] as const;
  const at = vec2(dot(xz, vec2(...wind)), dot(xz, vec2(-wind[1], wind[0]))).toVar();
  const ripples = createRiverRipples(options.ripples, options.rippleSpeed / 2, options.normalScale, at);
  const drift = TSL.uniform(0);
  /** A smooth field, about five noise cells a tile: the foam texture's small mips, far cheaper than noise. */
  const field = (p: ShaderNode) => texture(foamTexture, p).level(float(4)).r;
  const look: ShaderNode = (Fn as ShaderNode)(() => {
    const moved = vec2(at.x.sub(drift), at.y);
    const gusts = field(moved.mul(vec2(0.0047, 0.0083))).toVar(), lanes = field(moved.mul(vec2(0.0121, 0.0173)).add(vec2(0.37, 0.19))).toVar();
    // They bend the tiles out of line, too.
    const p = at.add(vec2(gusts, lanes).sub(0.5).mul(1.6)).toVar(), pixel = ripples.footprint().toVar();
    const strength = smoothstep(0.36, 0.64, gusts.mul(0.62).add(lanes.mul(0.38))).mul(1.05).add(0.35).mul(0.5 * options.surfaceStrength).mul(edge).toVar();
    const total = vec2(0).toVar(), broad = vec2(0).toVar(), lost = float(0).toVar();
    LAKE_RIPPLE_LAYERS.forEach((layer, i) => {
      const ripple = ripples.sample(layer, p, pixel);
      total.addAssign(ripple.slope);
      lost.addAssign(ripple.lost);
      if (i === 1) broad.assign(total);
    });
    const turned = (slope: ShaderNode) => vec2(...wind).mul(slope.x).add(vec2(-wind[1], wind[0]).mul(slope.y)).mul(strength);
    return Ripples(turned(total), turned(broad), lost.mul(strength).mul(strength));
  })().toVar();
  return { slope: look.get("slope"), broad: look.get("broad"), variance: look.get("variance"),
    update(seconds: number) { drift.value = seconds * 1.6 % 1e5; ripples.update(seconds); } };
}
