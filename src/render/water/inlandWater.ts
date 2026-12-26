import * as TSL from "three/tsl";
import type { PuddleReflection } from "../materials/puddle.ts";
import { planarReflectionUv } from "../materials/planarUv.ts";
import { hash12Node } from "../materials/waterRipples.ts";
import type { createWaterSceneColor } from "./waterSceneColor.ts";
import { readWaterSceneDepth, type createWaterSceneDepth } from "./waterSceneDepth.ts";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { abs, cameraPosition, cameraViewMatrix, clamp, dFdx, dFdy, dot, exp, float, floor, Fn, fract, length, max, min, mix, normalize,
  positionView, positionViewDirection, positionWorld, pow, screenUV, select, smoothstep, vec2, vec3, vec4 } = TSL;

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

export const waterNoise = Fn(([p]: ShaderNode[]) => {
  const cell = floor(p).toVar();
  const f: ShaderNode = fract(p).toVar();
  const u = f.mul(f).mul(f.mul(-2).add(3));
  return float(mix(mix(hash12Node(cell), hash12Node(cell.add(vec2(1, 0))), u.x),
    mix(hash12Node(cell.add(vec2(0, 1))), hash12Node(cell.add(1)), u.x), u.y));
});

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
  return { edge, seen: visibleDepth, body };
}

/** Metres to what the sky's image stands for. */
const SKY_DISTANCE = 400;

/** The rough Fresnel lobe mixes captured radiance into the water body; `frozen` (0–1) is the share that is ice. */
export function waterPlanarColor(body: ShaderNode, planar: PuddleReflection, slope: ShaderNode,
  finalNormal: ShaderNode, roughness: ShaderNode, edge: ShaderNode, strength: ShaderNode, frozen: ShaderNode): ShaderNode {
  return (Fn as ShaderNode)(() => {
    const water = body.toVar(), uv = planarReflectionUv(planar).toVar();
    const inside = (at: ShaderNode) => clamp(at, 0.001, 0.999);
    if (planar.depth && planar.unprojection) {
      // The ray a wave turns away meets the scene about as far off as the one from flat water does: a tree's foot at the
      // shore hardly moves, its top and the sky sway far. Seen flat along the water, waves draw the image out upright.
      const depth = planar.depth.sample(inside(uv)).x;
      const flat = positionWorld.sub(cameraPosition).toVar();
      const sky = TSL.isBackgroundDepth(depth);
      const hit = TSL.getViewPosition(inside(uv), depth, planar.unprojection);
      const reach = min(select(sky, float(SKY_DISTANCE), length(hit.sub(positionWorld))), SKY_DISTANCE);
      const ray = TSL.reflect(normalize(flat), normalize(vec3(slope.x.negate(), 1, slope.y.negate()))).toVar();
      // One turned down into the next wave sees that wave, not the shore: no lower than half the flat ray's rise.
      ray.y.assign(max(ray.y, flat.y.negate().div(length(flat)).mul(0.5)));
      uv.assign(planarReflectionUv(planar, positionWorld.add(normalize(ray).mul(reach))));
    } else uv.addAssign(cameraViewMatrix.mul(vec4(slope.x.negate(), 0, slope.y.negate(), 0)).xy.mul(vec2(-1, -1)).mul(0.04));
    // The pixel sees as much of the image as the waves in it spread out, and no less than the rough surface blurs.
    const texel = roughness.mul(4).add(frozen.mul(1.2)).mul(planar.texel).toVar();
    const spread = (step: ShaderNode, axis: ShaderNode) => clamp(step.mul(0.45), -0.02, 0.02).add(axis.mul(texel)).toVar();
    const across = spread(dFdx(uv), vec2(1, 0)), down = spread(dFdy(uv), vec2(0, 1));
    const sample = (at: ShaderNode) => planar.node.sample(inside(at)).rgb;
    const image: ShaderNode = sample(uv).mul(0.28).add(sample(uv.add(across)).mul(0.18)).add(sample(uv.sub(across)).mul(0.18))
      .add(sample(uv.add(down)).mul(0.18)).add(sample(uv.sub(down)).mul(0.18)).toVar();
    // Ice holds back part of the bare sky, so its cracks and frost stay readable.
    if (planar.depth) TSL.If(frozen.greaterThan(0), () => {
      const open = (at: ShaderNode) => float(TSL.isBackgroundDepth(planar.depth!.sample(inside(at)).x));
      const sky = open(uv).mul(0.28).add(open(uv.add(across)).add(open(uv.sub(across))).add(open(uv.add(down))).add(open(uv.sub(down))).mul(0.18));
      image.assign(mix(image, water, sky.mul(frozen).mul(0.4)));
    });
    const cosine = clamp(abs(dot(finalNormal, positionViewDirection)), 0, 1);
    const fresnel = float(0.02).add(pow(float(1).sub(cosine), 5).mul(float(0.98).sub(roughness.mul(0.65))));
    return mix(water, image, clamp(fresnel.mul(strength).mul(smoothstep(0, 0.08, edge)), 0, 1));
  })();
}
