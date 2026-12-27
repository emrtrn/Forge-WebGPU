// Terrain surface cache consumer (TGE.2). Explicit LOD / loads make this
// available to vertex and fragment shaders, with two texture bindings.

import { DataTexture, FloatType, LinearFilter, RGBAFormat, UnsignedByteType, Vector2, Vector4, type Node, type Texture } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { SURFACE_LEVEL_SPANS, SURFACE_PAGES_PER_LEVEL, SURFACE_PAGE_SIDE } from "../../engine/terrain/terrainSurfacePages.ts";
import { terrainNormalFromXZ } from "./terrainComposite.ts";
import { dryTarget } from "../plant/herbShading.ts";

// Append terrain colours to the existing uniform table, including on worlds loaded after the consumer.
export const SURFACE_SEASON_SLOTS = 64;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;
const { Fn, If, clamp, dot, float, floor, fract, int, ivec2, mat3, min, mix, select, smoothstep, texture, textureLoad, uniform, uniformArray, vec2, vec3, vec4 } = TSL;

export interface TerrainSurfaceSample {
  readonly albedo: Node<"vec3">;
  readonly roughness: Node<"float">;
  readonly normal: Node<"vec3">;
  readonly height: Node<"float">;
  readonly weight: Node<"float">;
}

export type SampleTerrainSurface = (position: Node<"vec3">) => TerrainSurfaceSample;

export function emptyTerrainSurfaceSample(): TerrainSurfaceSample {
  return { albedo: vec3(0), roughness: float(1), normal: vec3(0, 1, 0), height: float(0), weight: float(0) };
}

export function createTerrainSurfaceSampler() {
  const emptyColor = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat, UnsignedByteType);
  emptyColor.minFilter = emptyColor.magFilter = LinearFilter;
  const emptyGround = new DataTexture(new Float32Array(4), 1, 1, RGBAFormat, FloatType);
  emptyColor.needsUpdate = emptyGround.needsUpdate = true;
  const color = texture(emptyColor).setUpdateMatrix(false);
  const ground = texture(emptyGround).setUpdateMatrix(false);
  // Binding identity stays with the nodes across allocation, resize and eviction.
  color.mergeable = ground.mergeable = false;
  // One snapshot per pass. In the object group r187 uploads the full
  // 128-entry page table again for every tinted plant and ground blend.
  const enabled = uniform(0).setGroup(TSL.renderGroup);
  const resolution = uniform(1).setGroup(TSL.renderGroup);
  const windows = SURFACE_LEVEL_SPANS.map(() => new Vector2());
  const windowNodes = windows.map((value) => uniform(value).setGroup(TSL.renderGroup));
  const pages = Array.from({ length: SURFACE_LEVEL_SPANS.length * SURFACE_PAGES_PER_LEVEL }, () => new Vector4());
  const seasons = Array.from({ length: SURFACE_SEASON_SLOTS }, () => new Vector4(0, 0, 0, 0));
  const drying = uniform(0).setGroup(TSL.renderGroup);
  const table = uniformArray([...pages, ...seasons], "vec4").setGroup(TSL.renderGroup);

  const wrap = (p: AnyNode, size: AnyNode): AnyNode => p.sub(floor(p.div(size)).mul(size));
  const bilinear = (a: AnyNode, b: AnyNode, c: AnyNode, d: AnyNode, f: AnyNode): AnyNode =>
    mix(mix(a, b, f.x), mix(c, d, f.x), f.y);

  // Columns are linear albedo, unit normal, and (roughness, height, weight).
  const levelAt = (p: AnyNode, level: number, share: AnyNode, seasonal: boolean): AnyNode => {
    const span = SURFACE_LEVEL_SPANS[level]!;
    const pageSize = span / SURFACE_PAGE_SIDE;
    const origin = windowNodes[level]!;
    const fromMin = p.sub(origin).toVar();
    const edge = min(min(fromMin.x, fromMin.y), min(float(span).sub(fromMin.x), float(span).sub(fromMin.y)));
    const weight = smoothstep(0, pageSize, edge).mul(share).toVar();
    const result = mat3(vec3(0), vec3(0, 1, 0), vec3(1, 0, 0)).toVar();
    If(weight.greaterThan(0), () => {
      const grid = p.mul(resolution.div(span)).sub(0.5).toVar();
      const cell = floor(grid).toVar();
      const fraction = fract(grid).toVar();
      const offset = vec2(resolution.mul(level), 0);
      const pageTexels = resolution.div(SURFACE_PAGE_SIDE);
      const current = (texel: AnyNode): AnyNode => {
        const expected = floor(texel.div(pageTexels)).toVar();
        const slot = wrap(expected, float(SURFACE_PAGE_SIDE));
        const entry = table.element(int(slot.x.add(slot.y.mul(SURFACE_PAGE_SIDE)).add(level * SURFACE_PAGES_PER_LEVEL))).toVar();
        return entry.z.greaterThan(0).and(entry.x.equal(expected.x)).and(entry.y.equal(expected.y));
      };
      const x = cell.add(vec2(1, 0)), z = cell.add(vec2(0, 1)), diagonal = cell.add(1);
      If(current(cell).and(current(x)).and(current(z)).and(current(diagonal)), () => {
        const physical = (texel: AnyNode): AnyNode => wrap(texel, resolution).add(offset);
        const a = physical(cell).toVar(), b = physical(x).toVar(), c = physical(z).toVar(), d = physical(diagonal).toVar();
        const ba = textureLoad(ground, ivec2(a)).level(0).toVar();
        const bb = textureLoad(ground, ivec2(b)).level(0).toVar();
        const bc = textureLoad(ground, ivec2(c)).level(0).toVar();
        const bd = textureLoad(ground, ivec2(d)).level(0).toVar();
        If(min(min(ba.a, bb.a), min(bc.a, bd.a)).greaterThan(0.5), () => {
          const data = bilinear(ba, bb, bc, bd, fraction).toVar();
          const encoded = vec4(0).toVar();
          If(d.x.lessThan(a.x).or(d.y.lessThan(a.y)), () => {
            // Across the physical wrap, hardware filtering would reach the other level or clamp.
            const load = (at: AnyNode): AnyNode => textureLoad(color, ivec2(at)).level(0);
            encoded.assign(bilinear(load(a), load(b), load(c), load(d), fraction));
          }).Else(() => {
            const uv = clamp(a.sub(offset).add(fraction).add(0.5), vec2(0.5), vec2(resolution.sub(0.5)))
              .add(offset).div(vec2(resolution.mul(2), resolution));
            encoded.assign(texture(color, uv).level(0));
          });
          const rgb = encoded.rgb.mul(encoded.rgb).toVar();
          if (seasonal) If(drying.greaterThan(0), () => {
            // Decode before filtering. Neighbouring texels can belong to different terrains.
            const tint = (texel: AnyNode) => {
              const packed = texel.a.sub(1);
              const slot = floor(packed.mul(0.5));
              return table.element(int(slot).add(pages.length)).mul(packed.sub(slot.mul(2)));
            };
            const dry = bilinear(tint(ba), tint(bb), tint(bc), tint(bd), fraction).toVar();
            rgb.assign(rgb.mul(dry.w.oneMinus()).add(dryTarget(rgb, dry.rgb)));
          });
          result.assign(mat3(rgb, terrainNormalFromXZ(data.gb), vec3(encoded.a, data.r, weight)));
        });
      });
    });
    return result;
  };

  const sampler = (seasonal: boolean) => Fn(([position]: [AnyNode]) => {
    const result = mat3(vec3(0), vec3(0, 1, 0), vec3(1, 0, 0)).toVar();
    If(enabled.greaterThan(0), () => {
      const near = levelAt(position.xz, 0, float(1), seasonal);
      const n = near.element(2).z.toVar();
      const far = levelAt(position.xz, 1, float(1).sub(n), seasonal);
      const f = far.element(2).z.toVar();
      const total = n.add(f).toVar();
      If(total.greaterThan(0), () => {
        const share = f.div(total).toVar();
        const albedo = mix(near.element(0), far.element(0), share);
        const tilt = mix(near.element(1), far.element(1), share).toVar();
        const normal = select(dot(tilt, tilt).greaterThan(1e-10), tilt.normalize(), vec3(0, 1, 0));
        const surface = mix(near.element(2).xy, far.element(2).xy, share);
        result.assign(mat3(albedo, normal, vec3(surface, total)));
      });
    });
    return result;
  });

  const sample = (seasonal: boolean): SampleTerrainSurface => {
    const sampleAt = sampler(seasonal);
    return position => {
      const value = sampleAt(position).toVar();
      const surface = value.element(2);
      return { albedo: value.element(0), normal: value.element(1), roughness: surface.x, height: surface.y, weight: surface.z };
    };
  };

  return {
    windows, pages, enabled, resolution, seasons, drying,
    sample: sample(true),
    samplePaint: sample(false),
    bind(a?: Texture, b?: Texture) {
      color.value = a ?? emptyColor;
      ground.value = b ?? emptyGround;
    },
    dispose() {
      emptyColor.dispose();
      emptyGround.dispose();
    },
  };
}
