import { DepthTexture, FloatType, RenderTarget, UnsignedIntType, ViewportDepthTextureNode } from "three/webgpu";
import * as TSL from "three/tsl";

const { cameraProjectionMatrixInverse, cameraViewMatrix, cameraWorldMatrix, float, length, min, positionView,
  screenUV, smoothstep, texture, uniform, vec2, vec3, vec4 } = TSL;
// Mixed TSL scalar/vector expressions do not retain the result's exact type.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;

/** On a planar capture's depth texture (`puddleReflections.ts`): water drawn in that nested, smaller pass leaves the view's snapshot alone. */
export const PLANAR_CAPTURE_DEPTH = "forgePlanarCapture";

/** A world-owned opaque depth snapshot shared by lakes and oceans. */
export function createWaterSceneDepth(reversedDepth: boolean) {
  const depth = new DepthTexture(1, 1, reversedDepth ? FloatType : UnsignedIntType);
  depth.name = "water scene depth";
  // Keep the shader and bind group single-sampled even if first used in a direct MSAA pass.
  const snapshot = new RenderTarget(1, 1, { count: 0, depthTexture: depth, samples: 0 });
  const capture = new ViewportDepthTextureNode(screenUV, null, depth);
  const available = uniform(false);
  capture.getTextureForReference = () => depth;
  const copy = capture.updateBefore.bind(capture);
  capture.updateBefore = (frame) => {
    if (frame.renderId === 0) return false; // Material warmup has no active framebuffer.
    const target = frame.renderer?.getRenderTarget();
    // A direct MSAA attachment cannot be copied as a single-sample depth texture.
    available.value = target?.samples === 0 && target.depthTexture?.type === depth.type && target.depthTexture.format === depth.format
      && target.depthTexture.userData[PLANAR_CAPTURE_DEPTH] !== true;
    return available.value ? copy(frame) : undefined;
  };
  return { capture, sample: texture(depth), available, dispose: () => snapshot.dispose() };
}

export function readWaterSceneDepth(uv: ShaderNode, depthSample: ShaderNode) {
  const z = depthSample.toVar();
  const point = TSL.getViewPosition(uv, z, cameraProjectionMatrixInverse).toVar();
  const world = cameraWorldMatrix.mul(vec4(point, 1)).xyz.toVar();
  const behind = TSL.isBackgroundDepth(z).not().and(point.z.lessThan(positionView.z.sub(0.001)));
  return { point, world, behind };
}

/** Return a guarded colour UV and the length of the visible water column. */
export function oceanRefraction(scene: ReturnType<typeof createWaterSceneDepth>, slope: ShaderNode, bedDepth: ShaderNode,
  level: ShaderNode, fallbackPath: ShaderNode): ShaderNode {
  return TSL.Fn(() => {
    const uv = vec2(screenUV).toVar();
    const path = float(fallbackPath).toVar();
    TSL.If(scene.available.and(bedDepth.lessThan(6)), () => {
      const base = readWaterSceneDepth(screenUV, scene.capture.x);
      TSL.If(base.behind, () => {
        const pathLimit = fallbackPath.mul(1.55).add(0.22);
        path.assign(min(pathLimit, length(base.point.sub(positionView))));
        const bend = cameraViewMatrix.mul(vec4(slope.x.negate(), 0, slope.y.negate(), 0)).xy.mul(vec2(1, -1));
        const border: ShaderNode = TSL.min(screenUV, screenUV.oneMinus());
        const edgeFade = smoothstep(0.002, 0.032, TSL.min(border.x, border.y));
        const shifted = screenUV.add(bend.mul(smoothstep(0, 0.7, bedDepth)).mul(edgeFade).mul(0.014)).toVar();
        TSL.If(shifted.x.greaterThan(0.001).and(shifted.x.lessThan(0.999))
          .and(shifted.y.greaterThan(0.001)).and(shifted.y.lessThan(0.999)), () => {
          const next = readWaterSceneDepth(shifted, scene.sample.sample(shifted).x);
          // Reject shifted rays that cross an opaque edge or emerge above water.
          const sameColumn = next.point.z.sub(base.point.z).abs().lessThan(bedDepth.mul(0.4).add(0.15));
          TSL.If(next.behind.and(next.world.y.lessThan(level.add(0.003))).and(sameColumn), () => {
            uv.assign(shifted);
            path.assign(min(pathLimit, length(next.point.sub(positionView))));
          });
        });
      });
    });
    return vec3(uv, path);
  })().toVar();
}
