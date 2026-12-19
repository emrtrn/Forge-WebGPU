import * as THREE from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { REGIONAL_PAINT_QUADS, REGIONAL_PAINT_SPANS } from "../../engine/terrain/regionalPaint.ts";
import { SURFACE_PAGES_PER_LEVEL, SURFACE_PAGE_SIDE, surfacePageSize } from "../../engine/terrain/terrainSurfacePages.ts";

// The node types omit several valid vector overloads in r187.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
const { Fn, If, abs, dot, floor, fract, int, max, min, mix, select, smoothstep, texture, uniform, vec2, vec4, mat4 } =
  TSLTyped as unknown as Record<string, AnyNode>;

export const REGIONAL_PAINT_VERTICES = REGIONAL_PAINT_QUADS + 1;
export const PAINT_READINESS_SIDE = SURFACE_PAGE_SIDE * 2;

export interface TerrainRegionalPaintInput {
  readonly deltas: THREE.DataArrayTexture;
  readonly readiness: THREE.DataTexture;
  readonly windows: readonly THREE.Vector2[];
  readonly camera: THREE.Vector2;
}

export function regionalPaintWeights(input: TerrainRegionalPaintInput, world: AnyNode, base0: AnyNode, base1: AnyNode) {
  const camera = uniform(input.camera);
  const windows = input.windows.map(window => uniform(window));
  const lanes = vec4(1);
  // Readiness is continuous across pages. Each shared corner uses the least ready
  // of its owners, so even an unfinished neighbour agrees at the border.
  const sample = Fn(([xz, w0, w1]: AnyNode[]) => {
    const delta0 = vec4(0).toVar(), delta1 = vec4(0).toVar();
    const offset = abs(xz.sub(camera));
    const distance = max(offset.x, offset.y).toVar();
    for (let level = REGIONAL_PAINT_SPANS.length - 1; level >= 0; level -= 1) {
      const span = REGIONAL_PAINT_SPANS[level]!;
      const window = windows[level]!;
      const relative = xz.sub(window);
      const inside = min(relative.x, relative.y).greaterThanEqual(0).and(max(relative.x, relative.y).lessThan(span));
      If(inside, () => {
        const availabilityUv = fract(xz.div(span).add(0.5 / PAINT_READINESS_SIDE));
        const ready = texture(input.readiness, availabilityUv).level(0).element(int(level));
        const share = ready.mul(smoothstep(span * 0.32, span * 0.46, distance).oneMinus()).toVar();
        If(share.greaterThan(0), () => {
          const grid = xz.div(surfacePageSize(level, REGIONAL_PAINT_SPANS));
          const wrapped = floor(fract(floor(grid).div(SURFACE_PAGE_SIDE)).mul(SURFACE_PAGE_SIDE));
          const index = int(wrapped.x.add(wrapped.y.mul(SURFACE_PAGE_SIDE)).add(level * SURFACE_PAGES_PER_LEVEL));
          const sampleAt = fract(grid).mul(REGIONAL_PAINT_QUADS).add(0.5).div(REGIONAL_PAINT_VERTICES);
          const uv = vec2(sampleAt.x.mul(0.5), sampleAt.y);
          delta0.assign(mix(delta0, texture(input.deltas, uv).depth(index).level(0), share));
          delta1.assign(mix(delta1, texture(input.deltas, uv.add(vec2(0.5, 0))).depth(index).level(0), share));
        });
      });
    }
    const result0 = w0.toVar(), result1 = w1.toVar();
    const change = dot(abs(delta0).add(abs(delta1)), lanes).toVar();
    If(change.greaterThan(1e-7), () => {
      const total = dot(w0.add(w1), lanes).toVar();
      const previous0 = select(total.greaterThan(0), w0.div(max(total, 1e-8)), vec4(1, 0, 0, 0));
      const next0 = max(previous0.add(delta0), 0).toVar();
      const next1 = max(w1.div(max(total, 1e-8)).add(delta1), 0).toVar();
      const sum = max(dot(next0.add(next1), lanes), 1e-8).toVar();
      result0.assign(next0.div(sum));
      result1.assign(next1.div(sum));
    });
    return mat4(result0, result1, vec4(smoothstep(0, 0.005, change), 0, 0, 0), vec4(0));
  });
  const result = sample(world, base0, base1).toVar();
  return { w0: result.element(0), w1: result.element(1), changed: result.element(2).x };
}
