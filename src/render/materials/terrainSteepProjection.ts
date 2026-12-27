// Steep ground reads its paint layers from the side (plan Yuzey.4d). The layers are tiled from above, so on a slope of
// angle a the texture is drawn out 1 / cos(a) times: past 45 degrees it turns into streaks down a road cut.
//
// Biplanar: of the three world-axis views a pixel takes the two its normal faces most, and the lesser one fades out
// before the third would replace it, so there is no seam. Up to about 30 degrees the view from above stands alone and
// the ground is what it was; from about 48 degrees the sides do. No texture and no binding of its own.

import * as TSLTyped from "three/tsl";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Fn, If, abs, cross, dFdx, dFdy, dot, float, mat4, max, normalize, select, smoothstep, vec2, vec3, vec4 } = TSLTyped as unknown as Record<string, any>;

/** The view from above counts this much, so the sides take over at a gentler slope than 45 degrees. */
const TOP_BIAS = 0.8;
/** A normal's middle component never exceeds this while it could still trade places with the least one. */
const THIRD = Math.sqrt(1 / 3);
/** Ground flatter than this (its normal's Y, about 29.5 degrees) sees only the view from above. */
export const STEEP_NORMAL_Y = Math.cos(Math.atan(TOP_BIAS * Math.SQRT1_2));

/** Views by the world axis they look along. */
const X = 0, TOP = 1, Z = 2;

/** One view of the ground: coordinates in metres, and their screen derivatives. */
export interface TerrainView2D { readonly P: AnyNode; readonly dPx: AnyNode; readonly dPy: AnyNode }

interface SteepView extends TerrainView2D {
  readonly weight: AnyNode;
  /** The view's axes in the ground's tangent frame: rows of a 2 x 2 matrix. */
  readonly turn: AnyNode;
}

export interface TerrainSteepProjection {
  readonly views: readonly [SteepView, SteepView];
  /** Above 0 where the ground is steep. */
  readonly steep: AnyNode;
  /** The share of the view from above. */
  readonly top: AnyNode;
  /** For a branch to read before it opens (terrainComposite.ts `readBefore`), in this order. */
  readonly shared: readonly AnyNode[];
}

const is = (axis: AnyNode, view: number): AnyNode => abs(axis.sub(view)).lessThan(0.5);

/** `position` in metres, X / Z terrain-local. `normal` is the ground's, without the layers' maps. */
export function terrainSteepProjection(position: AnyNode, normal: AnyNode): TerrainSteepProjection {
  const seen = (at: AnyNode, axis: AnyNode): AnyNode =>
    select(is(axis, TOP), at.xz, vec2(select(is(axis, X), at.z, at.x), at.y.negate()));
  const none = (): AnyNode => mat4(vec4(0), vec4(0), vec4(0), vec4(0));
  const dx = dFdx(position), dy = dFdy(position);
  // Columns: coordinates and weight; derivatives; turn; in the first view also steep and the top share.
  const second = none().toVar();
  const first = Fn(() => {
    const p = position.toVar(), px = dx.toVar(), py = dy.toVar(), n = normal.toVar();
    const result = mat4(vec4(p.xz, 1, 0), vec4(px.xz, py.xz), vec4(1, 0, 0, 1), vec4(0, 1, 0, 0)).toVar();
    second.assign(none());
    If(n.y.lessThan(STEEP_NORMAL_Y), () => {
      const facing = normalize(abs(n).mul(vec3(1, TOP_BIAS, 1))).toVar();
      const of = (axis: AnyNode): AnyNode => select(is(axis, X), facing.x, select(is(axis, TOP), facing.y, facing.z));
      const most = select(facing.y.greaterThanEqual(max(facing.x, facing.z)), float(TOP),
        select(facing.x.greaterThanEqual(facing.z), float(X), float(Z))).toVar();
      const least = select(facing.y.lessThanEqual(facing.x).and(facing.y.lessThanEqual(facing.z)), float(TOP),
        select(facing.x.lessThanEqual(facing.z), float(X), float(Z)));
      const middle = float(X + TOP + Z).sub(most).sub(least).toVar();
      const a = max(of(most).sub(THIRD), 0.0001), b = max(of(middle).sub(THIRD), 0);
      // Averaging two views washes both out: keep the blend narrow.
      const share = smoothstep(0.1, 1, b.div(a.add(b)).mul(2)).mul(0.5).toVar();
      // The tangent frame of terrainLayerWorldNormal.
      const tangent = normalize(vec3(1, 0, 0).sub(n.mul(n.x)).add(vec3(0, 0, 0.000001))).toVar();
      const bitangent = normalize(cross(tangent, n)).toVar();
      const turn = (axis: AnyNode): AnyNode => {
        const u = select(is(axis, X), vec3(0, 0, 1), vec3(1, 0, 0)), v = vec3(0, -1, 0);
        return select(is(axis, TOP), vec4(1, 0, 0, 1), vec4(dot(u, tangent), dot(v, tangent), dot(u, bitangent), dot(v, bitangent)));
      };
      const top = select(is(most, TOP), share.oneMinus(), select(is(middle, TOP), share, float(0)));
      result.assign(mat4(vec4(seen(p, most), share.oneMinus(), 0), vec4(seen(px, most), seen(py, most)), turn(most), vec4(1, top, 0, 0)));
      second.assign(mat4(vec4(seen(p, middle), share, 0), vec4(seen(px, middle), seen(py, middle)), turn(middle), vec4(0)));
    });
    return result;
  })().toVar();
  const view = (m: AnyNode): SteepView => ({
    P: m.element(0).xy, weight: m.element(0).z, dPx: m.element(1).xy, dPy: m.element(1).zw, turn: m.element(2),
  });
  return { views: [view(first), view(second)], steep: first.element(3).x, top: first.element(3).y, shared: [second, first] };
}

/** Reads a layer's texture through the views the ground shows. A packed normal map comes out in the ground's tangent frame. */
export function readSteepLayer({ views: [a, b], steep }: TerrainSteepProjection, read: (view: TerrainView2D) => AnyNode, normalMap = false): AnyNode {
  const turned = (sample: AnyNode, view: SteepView): AnyNode => {
    if (!normalMap) return sample;
    const xy = sample.xy.sub(0.5).toVar();
    return vec4(dot(view.turn.xy, xy).add(0.5), dot(view.turn.zw, xy).add(0.5), sample.z, sample.a);
  };
  return Fn(() => {
    const value = read(a).toVar();
    If(steep.greaterThan(0), () => {
      value.assign(turned(value, a));
      If(b.weight.greaterThan(0), () => {
        const other = read(b).toVar();
        value.assign(value.mul(a.weight).add(turned(other, b).mul(b.weight)));
      });
    });
    return value;
  })();
}
