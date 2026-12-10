import { DataTexture, DepthTexture, FloatType, RedFormat, UnsignedByteType, UnsignedIntType, ViewportDepthTextureNode, type Texture } from "three/webgpu";
import * as TSL from "three/tsl";
import { LAKE_WAVE_COMPONENTS, type LakeWaveParameters } from "../../engine/water/lakeWaves.ts";
import { iceVertexGain, type LakeIce, type LakeIceTextures } from "./lakeIce.ts";
import type { LakeGeometry } from "../../engine/water/terrainLakeWater.ts";
import type { PuddleReflection } from "../materials/puddle.ts";
import { planarReflectionUv } from "../materials/planarUv.ts";
import { hash12Node } from "../materials/waterRipples.ts";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { abs, attribute, cameraProjectionMatrixInverse, cameraViewMatrix, cameraWorldMatrix, clamp, cos, dFdx, dFdy, dot, exp,
  float, floor, Fn, fract, length, max, min, mix, positionGeometry, positionView, positionViewDirection, pow, screenUV,
  select, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4, viewportSharedTexture } = TSL;

export interface LakeMaterialOptions {
  readonly iceState: LakeIce;
  readonly iceTextures: LakeIceTextures | null;
  readonly waves: LakeWaveParameters;
  readonly normal: Texture | null;
  readonly normalScale: number;
  readonly rippleSpeed: number;
  readonly surfaceStrength: number;
  readonly shoreBlendDepth: number;
  readonly opacity: number;
  readonly bedVisibility: number;
  readonly refractionStrength: number;
  readonly foamWidth: number;
  readonly foamScale: number;
  readonly foamSpeed: number;
  readonly coverage: ReturnType<typeof createLakeCoverage>;
  readonly sceneDepth: ReturnType<typeof createLakeSceneDepth>;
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

/** Reuse one opaque depth snapshot for the lakes in this view. Three's viewport
 * copy can read a single-sample attachment. Direct MSAA uses the geometry depth. */
export function createLakeSceneDepth(reversedDepth: boolean) {
  const depth = new DepthTexture(1, 1, reversedDepth ? FloatType : UnsignedIntType);
  depth.name = "lake scene depth";
  const capture = new ViewportDepthTextureNode(screenUV, null, depth);
  const available = uniform(false);
  // Keep the snapshot world-owned, including when the active post pipeline changes its target.
  capture.getTextureForReference = () => depth;
  const copy = capture.updateBefore.bind(capture);
  capture.updateBefore = (frame) => {
    const target = frame.renderer?.getRenderTarget();
    available.value = target?.samples === 0 && target.depthTexture?.type === depth.type && target.depthTexture.format === depth.format;
    return available.value ? copy(frame) : undefined;
  };
  // The shifted read shares the copy. Sampling the viewport node twice would
  // create two capture nodes and submit two copies of the same attachment.
  return { capture, sample: texture(depth), available, dispose: () => depth.dispose() };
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

const turn = (p: ShaderNode) => vec2(p.x.mul(0.8).sub(p.y.mul(0.6)), p.x.mul(0.6).add(p.y.mul(0.8)));
const unturn = (p: ShaderNode) => vec2(p.x.mul(0.8).add(p.y.mul(0.6)), p.y.mul(0.8).sub(p.x.mul(0.6)));

const noise = Fn(([p]: ShaderNode[]) => {
  const cell = floor(p).toVar();
  const f: ShaderNode = fract(p).toVar();
  const u = f.mul(f).mul(f.mul(-2).add(3));
  return float(mix(mix(hash12Node(cell), hash12Node(cell.add(vec2(1, 0))), u.x),
    mix(hash12Node(cell.add(vec2(0, 1))), hash12Node(cell.add(1)), u.x), u.y));
});

const gradient = Fn(([p]: ShaderNode[]) => {
  const cell = floor(p).toVar();
  const f: ShaderNode = fract(p).toVar();
  const u = f.mul(f).mul(f.mul(-2).add(3));
  const du = f.mul(float(1).sub(f)).mul(6);
  const a = hash12Node(cell), b = hash12Node(cell.add(vec2(1, 0)));
  const c = hash12Node(cell.add(vec2(0, 1))), d = hash12Node(cell.add(1));
  const dx: ShaderNode = mix(b.sub(a), d.sub(c), u.y).mul(du.x);
  const dz: ShaderNode = mix(c.sub(a), d.sub(b), u.x).mul(du.y);
  return vec2(dx, dz);
});

/** Rotated bands, warped coordinates and a derivative fade keep the fine ripples stable at distance. */
export function lakeMicroSlope(xz: ShaderNode, time: ShaderNode, options: LakeMaterialOptions) {
  return Fn(() => {
    const p = xz.mul(options.normalScale * 0.12).toVar();
    const t = time.mul(options.rippleSpeed);
    const footprint = max(length(dFdx(p)), length(dFdy(p))).toVar();
    const fine = float(1).sub(smoothstep(0.004, 0.02, footprint));
    const visible = float(1).sub(smoothstep(0.04, 0.16, footprint));
    const warp = vec2(noise(p.mul(1.7).add(vec2(0.021, -0.017).mul(t))),
      noise(p.mul(1.91).add(vec2(7.3, 11.7)).sub(vec2(0.013, 0.019).mul(t)))).sub(0.5);
    const q = p.add(warp.mul(0.18)).toVar();
    const b = turn(q).toVar();
    const waves = gradient(q.mul(6.3).add(vec2(0.11, -0.08).mul(t))).mul(0.24)
      .add(unturn(gradient(b.mul(12.7).sub(vec2(0.13, 0.17).mul(t)).add(vec2(8.3, 2.7)))).mul(0.13))
      .add(gradient(q.mul(43.7).add(vec2(-0.19, 0.23).mul(t)).add(vec2(3.1, 9.7))).mul(fine).mul(0.075));
    let slopes = waves;
    if (options.normal) {
      const sample = (uv: ShaderNode) => texture(options.normal!, vec2(uv.x, uv.y.oneMinus())).xy.mul(2).sub(1);
      slopes = waves.add(sample(q.add(vec2(0.035, 0.022).mul(t))).mul(0.42))
        .add(unturn(sample(b.mul(1.61).sub(vec2(0.021, 0.029).mul(t)).add(vec2(0.31, 0.17)))).mul(0.34))
        .add(sample(q.mul(9.31).add(vec2(-0.051, 0.037).mul(t)).add(vec2(0.73, 0.29))).mul(fine).mul(0.24));
    }
    const [kx, kz] = options.waves.components[0]!;
    const wind = vec2(kx, kz).mul(0.35 / Math.hypot(kx, kz)).mul(time);
    const gust = smoothstep(0.3, 0.75, noise(xz.sub(wind).mul(0.035)).mul(0.65)
      .add(noise(xz.sub(wind.mul(1.7)).mul(0.09).add(vec2(5.3, 1.7))).mul(0.35)));
    return slopes.mul(visible).mul(mix(0.4, 1.3, gust)).mul(-0.10 * options.surfaceStrength);
  })();
}

/** The column's light: what comes through from below, and what the water itself scatters. */
const Column = TSL.struct({ through: "vec3", scatter: "vec3" });

/** Read the visible bed and use the geometric water depth as the shoreline limit. */
export function lakeWaterColumn(options: LakeMaterialOptions, depth: ShaderNode, level: ShaderNode) {
  const { capture, sample, available } = options.sceneDepth;
  const read = (uv: ShaderNode, depthSample: ShaderNode) => {
    const z = depthSample.toVar();
    const point = TSL.getViewPosition(uv, z, cameraProjectionMatrixInverse).toVar();
    const world = cameraWorldMatrix.mul(vec4(point, 1)).xyz.toVar();
    const behind = TSL.isBackgroundDepth(z).not().and(point.z.lessThan(positionView.z.sub(0.001)));
    return { point, world, behind };
  };
  const base = read(screenUV, capture.x);
  const visibleDepth = select(available.and(base.behind), max(0, level.sub(base.world.y)), depth);
  const edge = min(depth, visibleDepth);
  const path = select(available.and(base.behind), length(base.point.sub(positionView)),
    depth.div(max(abs(dot(cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz, positionViewDirection)), 0.08)));
  const body = (slope: ShaderNode, shallow: ShaderNode, deep: ShaderNode, absorption: ShaderNode): ShaderNode => (Fn as ShaderNode)(() => {
    const uv = vec2(screenUV).toVar();
    const opticalPath = float(path).toVar();
    if (options.refractionStrength > 0) {
      const bend = cameraViewMatrix.mul(vec4(slope.x.negate(), 0, slope.y.negate(), 0)).xy.mul(vec2(1, -1));
      const shifted = screenUV.add(bend.mul(smoothstep(0, 0.35, edge)).mul(0.06 * options.refractionStrength)).toVar();
      TSL.If(available.and(shifted.x.greaterThan(0.001)).and(shifted.x.lessThan(0.999))
        .and(shifted.y.greaterThan(0.001)).and(shifted.y.lessThan(0.999)), () => {
        const next = read(shifted, sample.sample(shifted).x);
        TSL.If(next.behind.and(next.world.y.lessThan(level.sub(0.003))).and(options.coverage.contains(next.world.xz)), () => {
          uv.assign(shifted);
          opticalPath.assign(length(next.point.sub(positionView)));
        });
      });
    }
    const distance = min(opticalPath, 100);
    const tint = deep.div(max(max(deep.r, deep.g), max(deep.b, 0.00001)));
    const extinction = vec3(1).add(vec3(1).sub(tint).mul(2)).div(absorption);
    const optical = exp(extinction.mul(distance).negate()).toVar();
    const wet = smoothstep(0, 0.35, edge);
    const opacity = wet.mul(mix(0.3, 1, smoothstep(0, 3, edge))).mul(options.opacity);
    const transmitted = min(optical.mul(mix(1, options.bedVisibility, wet)), float(1).sub(opacity));
    const combined = extinction.add(float(1).div(absorption));
    const shallowWeight = extinction.div(combined).mul(vec3(1).sub(exp(combined.mul(distance).negate())))
      .div(max(vec3(1).sub(optical), 0.00001));
    const scattered = mix(deep, shallow, clamp(shallowWeight, 0, 1));
    return Column(viewportSharedTexture(uv).rgb.mul(transmitted), scattered.mul(vec3(1).sub(transmitted)));
  })().toVar() as ShaderNode;
  return { edge, body };
}

/** The rough Fresnel lobe mixes captured radiance into the water body; `frozen` (0–1) is the share that is ice. */
export function lakePlanarColor(body: ShaderNode, planar: PuddleReflection, slope: ShaderNode,
  finalNormal: ShaderNode, roughness: ShaderNode, edge: ShaderNode, strength: ShaderNode, frozen: ShaderNode): ShaderNode {
  const water = body.toVar();
  const distortion = cameraViewMatrix.mul(vec4(slope.x.negate(), 0, slope.y.negate(), 0)).xy.mul(vec2(-1, -1)).mul(0.04);
  const uv = planarReflectionUv(planar).add(distortion).toVar();
  const border = min(uv, vec2(1).sub(uv));
  // Ice barely bends the image, so its clamped edge shows less than a band without any.
  const coverage = mix(smoothstep(0, 0.025, min(border.x, border.y)), 1, frozen);
  const texel = roughness.mul(4).add(frozen.mul(1.2)).mul(planar.texel);
  const skyShare = mix(0.22, 0.6, frozen);
  const sample = (at: ShaderNode) => {
    const clamped = clamp(at, 0.001, 0.999);
    const rgb = planar.node.sample(clamped).rgb;
    if (!planar.depth) return rgb;
    // The capture's unoccluded sky is broader and dimmer than a silhouette.
    // Blend each tap so blur crosses the tree and shoreline silhouettes.
    const sky = TSL.isBackgroundDepth(planar.depth.sample(clamped).x);
    return mix(rgb, mix(water, rgb, skyShare), float(sky));
  };
  const image = sample(uv).mul(0.4)
    .add(sample(uv.add(vec2(texel, 0))).mul(0.15)).add(sample(uv.sub(vec2(texel, 0))).mul(0.15))
    .add(sample(uv.add(vec2(0, texel))).mul(0.15)).add(sample(uv.sub(vec2(0, texel))).mul(0.15));
  const cosine = clamp(abs(dot(finalNormal, positionViewDirection)), 0, 1);
  const fresnel = float(0.02).add(pow(float(1).sub(cosine), 5).mul(float(0.98).sub(roughness.mul(0.65))));
  return mix(water, image, clamp(fresnel.mul(strength).mul(coverage).mul(smoothstep(0, 0.08, edge)), 0, 1));
}
