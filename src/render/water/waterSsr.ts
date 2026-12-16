// Screen space reflection inside a water material. The frame's SSR pass cannot serve water: it reads the depth
// buffer, where the transparent water leaves the bed's depth. Here the mirrored ray starts at the water itself and
// is followed across the opaque scene behind it (waterSceneDepth.ts, waterSceneColor.ts).
//
// What the ray meets on screen takes the place of the sky in the environment's specular light, so Fresnel, roughness
// and the sky elsewhere stay the material's own. Nothing off screen, behind the eye or hidden can be reflected.

import { EnvironmentNode, type Node, type NodeBuilder } from "three/webgpu";
import * as TSL from "three/tsl";
import type { createWaterSceneColor } from "./waterSceneColor.ts";
import type { createWaterSceneDepth } from "./waterSceneDepth.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { abs, cameraNear, cameraProjectionMatrix, cameraProjectionMatrixInverse, cameraViewMatrix, dot, float, int, max, min, mix, normalize, positionView,
  reflect, screenCoordinate, select, smoothstep, vec2, vec3, vec4 } = TSL as unknown as Record<string, ShaderNode>;

export type WaterSsrQuality = "low" | "medium" | "high";
const STEPS: Readonly<Record<WaterSsrQuality, number>> = { low: 14, medium: 26, high: 44 };
/** Metres a ray is followed: the far bank of a lake. */
const REACH = 400;
const REFINE = 5;

/** rgb the reflected scene, a the share of the reflection it covers. `normal` is in view space. */
export function waterScreenReflection(depth: ReturnType<typeof createWaterSceneDepth>,
  color: ReturnType<typeof createWaterSceneColor>["capture"], normal: ShaderNode, quality: WaterSsrQuality, enabled: ShaderNode): ShaderNode {
  return TSL.Fn(() => {
    const result: ShaderNode = vec4(0).toVar();
    // Reading the capture is what makes the frame copy its depth.
    const own = (depth.capture as ShaderNode).x.toVar();
    TSL.If((depth.available as ShaderNode).and(enabled).and(own.greaterThanEqual(0)), () => {
      const direction = reflect(normalize(positionView), normal).toVar();
      // A wave leaning away sends the ray under the water, where it would find the bed: the next wave turns it up again.
      const up = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz;
      direction.subAssign(up.mul(min(dot(direction, up), 0).mul(2)));
      // A ray towards the eye stops before the near plane.
      const reach = select(direction.z.greaterThan(0.001), min(REACH, positionView.z.add(cameraNear.mul(1.05)).negate().div(direction.z)), REACH).toVar();
      const from = cameraProjectionMatrix.mul(vec4(positionView, 1)).toVar();
      const to = cameraProjectionMatrix.mul(vec4(positionView.add(direction.mul(reach)), 1)).toVar();
      const screen = (clip: ShaderNode) => { const at = clip.xy.div(clip.w).mul(0.5).add(0.5); return vec2(at.x, at.y.oneMinus()); };
      const start = screen(from).toVar(), across = screen(to).sub(start).toVar();
      // Straight on screen; 1/w and z/w are what runs evenly along it.
      const inverse = vec2(float(1).div(from.w), float(1).div(to.w)).toVar();
      const scaled = vec2(positionView.z, positionView.z.add(direction.z.mul(reach))).mul(inverse).toVar();
      const rayZ = (t: ShaderNode) => mix(scaled.x, scaled.y, t).div(mix(inverse.x, inverse.y, t));
      const sceneZ = (uv: ShaderNode) => {
        const z = (depth.sample as ShaderNode).sample(uv).level(0).x.toVar();
        return select((TSL as ShaderNode).isBackgroundDepth(z), float(-1e6), (TSL as ShaderNode).getViewPosition(uv, z, cameraProjectionMatrixInverse).z);
      };
      // No steps past the screen's border.
      const room = (delta: ShaderNode, at: ShaderNode) => select(abs(delta).lessThan(1e-5), float(1), select(delta.greaterThan(0), at.oneMinus(), at.negate()).div(delta));
      const last = min(1, min(room(across.x, start.x), room(across.y, start.y))).toVar();
      const jitter = (TSL as ShaderNode).interleavedGradientNoise(screenCoordinate.xy).toVar();
      const before = float(0).toVar(), hit = float(-1).toVar(), previousZ = positionView.z.toVar();
      const steps = STEPS[quality];
      TSL.Loop({ start: int(0), end: int(steps), type: "int", condition: "<" }, ({ i }: ShaderNode) => {
        // Closer together near the water, where a pixel of bank is a small part of the ray.
        const t = last.mul(float(i).add(jitter.mul(0.9).add(0.1)).div(steps).pow(1.5)).toVar();
        const z = rayZ(t).toVar();
        const behind = sceneZ(start.add(across.mul(t))).sub(z).toVar();
        // The surface's back is unknown: it counts as deep as the ray moved in this step and a little more.
        TSL.If(behind.greaterThan(0.02).and(behind.lessThan(abs(z.sub(previousZ)).add(abs(z).mul(0.04)).add(0.5))), () => {
          hit.assign(t);
          TSL.Break();
        });
        before.assign(t);
        previousZ.assign(z);
      });
      TSL.If(hit.greaterThan(0), () => {
        TSL.Loop({ start: int(0), end: int(REFINE), type: "int", condition: "<" }, () => {
          const middle = before.add(hit).mul(0.5).toVar();
          const inside = sceneZ(start.add(across.mul(middle))).sub(rayZ(middle)).greaterThan(0);
          TSL.If(inside, () => { hit.assign(middle); }).Else(() => { before.assign(middle); });
        });
        const uv = start.add(across.mul(hit)).toVar();
        const border = min(uv, uv.oneMinus());
        const share = smoothstep(0, 0.08, min(border.x, border.y))
          // Rays back towards the eye meet only what the camera sees the wrong side of.
          .mul(smoothstep(0.1, 0.45, direction.z).oneMinus());
        result.assign(vec4(min((color as ShaderNode).sample(uv.clamp(0.001, 0.999)).level(0).rgb, vec3(64)), max(share, 0)));
      });
    });
    return result;
  })().toVar();
}

/** The scene's environment with `seen` (rgb, coverage) in place of its specular light; its diffuse light is untouched. */
export class ScreenReflectionEnvironmentNode extends EnvironmentNode {
  private readonly seen: Node<"vec4">;
  private readonly strength: ShaderNode;

  constructor(environment: Node, seen: Node<"vec4">, strength: ShaderNode) {
    super(environment);
    this.seen = seen;
    this.strength = strength;
  }

  override setup(builder: NodeBuilder): ReturnType<EnvironmentNode["setup"]> {
    const context = builder.context as { radiance: ShaderNode };
    const { radiance } = context;
    const sky = vec3(0).toVar();
    context.radiance = sky;
    const result = super.setup(builder);
    context.radiance = radiance;
    const seen: ShaderNode = this.seen;
    radiance.addAssign(mix(sky, seen.rgb, seen.a).mul(this.strength));
    return result;
  }
}
