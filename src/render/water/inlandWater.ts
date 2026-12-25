import type { Texture } from "three/webgpu";
import * as TSL from "three/tsl";
import type { PuddleReflection } from "../materials/puddle.ts";
import { planarReflectionUv } from "../materials/planarUv.ts";
import { hash12Node } from "../materials/waterRipples.ts";
import type { createWaterSceneColor } from "./waterSceneColor.ts";
import { readWaterSceneDepth, type createWaterSceneDepth } from "./waterSceneDepth.ts";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { abs, cameraViewMatrix, clamp, dFdx, dFdy, dot, exp, float, floor, Fn, fract, length, max, min, mix,
  positionView, positionViewDirection, pow, screenUV, select, smoothstep, texture, vec2, vec3, vec4 } = TSL;

/** What a lake and a river share: the light in the water column and how strong the ripples on it are. */
export interface InlandWaterLook {
  readonly normalScale: number;
  readonly surfaceStrength: number;
  readonly shoreBlendDepth: number;
  readonly opacity: number;
  readonly bedVisibility: number;
  readonly refractionStrength: number;
  readonly sceneDepth: ReturnType<typeof createWaterSceneDepth>;
}

const turn = (p: ShaderNode) => vec2(p.x.mul(0.8).sub(p.y.mul(0.6)), p.x.mul(0.6).add(p.y.mul(0.8)));
const unturn = (p: ShaderNode) => vec2(p.x.mul(0.8).add(p.y.mul(0.6)), p.y.mul(0.8).sub(p.x.mul(0.6)));

export const waterNoise = Fn(([p]: ShaderNode[]) => {
  const cell = floor(p).toVar();
  const f: ShaderNode = fract(p).toVar();
  const u = f.mul(f).mul(f.mul(-2).add(3));
  return float(mix(mix(hash12Node(cell), hash12Node(cell.add(vec2(1, 0))), u.x),
    mix(hash12Node(cell.add(vec2(0, 1))), hash12Node(cell.add(1)), u.x), u.y));
});

export const waterGradient = Fn(([p]: ShaderNode[]) => {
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

/** Rotated bands, warped coordinates and a derivative fade keep the fine ripples stable at distance.
 * `at` is where the pattern lies, in metres; `gust` its strength there. */
export function waterMicroSlope(at: ShaderNode, time: ShaderNode, options: InlandWaterLook & { readonly normal: Texture | null }, gust: () => ShaderNode): ShaderNode {
  return Fn(() => {
    const p = at.mul(options.normalScale * 0.12).toVar();
    const t = time;
    const footprint = max(length(dFdx(p)), length(dFdy(p))).toVar();
    const fine = float(1).sub(smoothstep(0.004, 0.02, footprint));
    const visible = float(1).sub(smoothstep(0.04, 0.16, footprint));
    const warp = vec2(waterNoise(p.mul(1.7).add(vec2(0.021, -0.017).mul(t))),
      waterNoise(p.mul(1.91).add(vec2(7.3, 11.7)).sub(vec2(0.013, 0.019).mul(t)))).sub(0.5);
    const q = p.add(warp.mul(0.18)).toVar();
    const b = turn(q).toVar();
    const waves = waterGradient(q.mul(6.3).add(vec2(0.11, -0.08).mul(t))).mul(0.24)
      .add(unturn(waterGradient(b.mul(12.7).sub(vec2(0.13, 0.17).mul(t)).add(vec2(8.3, 2.7)))).mul(0.13))
      .add(waterGradient(q.mul(43.7).add(vec2(-0.19, 0.23).mul(t)).add(vec2(3.1, 9.7))).mul(fine).mul(0.075));
    let slopes = waves;
    if (options.normal) {
      const sample = (uv: ShaderNode) => texture(options.normal!, vec2(uv.x, uv.y.oneMinus())).xy.mul(2).sub(1);
      slopes = waves.add(sample(q.add(vec2(0.035, 0.022).mul(t))).mul(0.42))
        .add(unturn(sample(b.mul(1.61).sub(vec2(0.021, 0.029).mul(t)).add(vec2(0.31, 0.17)))).mul(0.34))
        .add(sample(q.mul(9.31).add(vec2(-0.051, 0.037).mul(t)).add(vec2(0.73, 0.29))).mul(fine).mul(0.24));
    }
    return slopes.mul(visible).mul(gust()).mul(-0.10 * options.surfaceStrength);
  })();
}

/** The column's light: what comes through from below, and what the water itself scatters. */
const Column = TSL.struct({ through: "vec3", scatter: "vec3" });

/** Read the visible bed and use the geometric water depth as the shoreline limit. */
export function waterColumn(options: InlandWaterLook, depth: ShaderNode, sceneColor: ReturnType<typeof createWaterSceneColor>["capture"], surface: {
  /** Metres a visible point lies under this water's surface. */
  readonly below: (scene: ReturnType<typeof readWaterSceneDepth>) => ShaderNode;
  /** Whether a point's X/Z is part of this water. */
  readonly covers?: (xz: ShaderNode) => ShaderNode;
}) {
  const { capture, sample, available } = options.sceneDepth;
  const base = readWaterSceneDepth(screenUV, capture.x);
  const visibleDepth = select(available.and(base.behind), max(0, surface.below(base)), depth);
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
        const next = readWaterSceneDepth(shifted, sample.sample(shifted).x);
        const under = next.behind.and(surface.below(next).greaterThan(0.003));
        TSL.If(surface.covers ? under.and(surface.covers(next.world.xz)) : under, () => {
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
    return Column(sceneColor.sample(uv).rgb.mul(transmitted), scattered.mul(vec3(1).sub(transmitted)));
  })().toVar() as ShaderNode;
  return { edge, body };
}

/** The rough Fresnel lobe mixes captured radiance into the water body; `frozen` (0–1) is the share that is ice. */
export function waterPlanarColor(body: ShaderNode, planar: PuddleReflection, slope: ShaderNode,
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
