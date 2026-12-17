// Triplanar projection in model space (vegetation plan PG1, §6.3 / §6.6):
// three axis projections of the geometry's own position, blended by the
// geometry normal raised to `sharpness`. No UVs are needed (the generated rock
// has none). Model space is the vertex attribute itself, so the texture sticks
// to the object on every draw path (instanced, GPU-driven template space).
//
// Normal maps: each projection's tangent frame comes from screen derivatives
// of the view position and that projection's coordinates (three's
// `tangentViewFrame` formula, thetenthplanet.de/archives/1180, with the
// projection's UV instead of `uv()`), so the frame is right whatever matrices
// the draw path applies; the three perturbed view normals are blended by the
// same weights.

import { abs, attribute, float, Fn, normalGeometry, normalView, normalize, positionGeometry, positionView, pow, smoothstep, texture, vec2, vec3 } from "three/tsl";
import type { Node, Texture } from "three/webgpu";

type Pair = readonly [number, number];
type Vec2Node = Node<"vec2">;
type Vec3Node = Node<"vec3">;

export interface TriplanarProjection {
  /** The three projections' samples of `tex`, blended. */
  sample(tex: Texture, tiling: Pair): Node<"vec4">;
  /** A tangent-space normal map (0..1 packed) as a view-space normal, `scale` on its XY. */
  normal(tex: Texture, tiling: Pair, scale?: number): Vec3Node;
}

/** The view-space normal of a packed normal map sample in the frame of `coords` (derivatives, no tangents). */
export const perturb = Fn(([packed, coords, scale]: [Vec3Node, Vec2Node, Node<"float">]) => {
  const q0 = positionView.dFdx(), q1 = positionView.dFdy();
  const st0 = coords.dFdx(), st1 = coords.dFdy();
  const n = normalView;
  const q1perp = q1.cross(n), q0perp = n.cross(q0);
  const t = q1perp.mul(st0.x).add(q0perp.mul(st1.x));
  const b = q1perp.mul(st0.y).add(q0perp.mul(st1.y));
  const det = t.dot(t).max(b.dot(b));
  const inv = det.equal(0).select(0, det.inverseSqrt());
  const m = packed.mul(2).sub(1);
  return normalize(t.mul(inv).mul(m.x.mul(scale)).add(b.mul(inv).mul(m.y.mul(scale))).add(n.mul(m.z)));
});

function projectedSurface(coords: (tiling: Pair) => [Vec2Node, Vec2Node, Vec2Node], raw: Vec3Node): TriplanarProjection {
  const weights = raw.div(raw.x.add(raw.y).add(raw.z).max(1e-5)).toVar();
  return {
    sample(tex, tiling) {
      const [x, y, z] = coords(tiling);
      return texture(tex, x).mul(weights.x).add(texture(tex, y).mul(weights.y)).add(texture(tex, z).mul(weights.z)) as unknown as Node<"vec4">;
    },
    normal(tex, tiling, scale = 1) {
      const [x, y, z] = coords(tiling);
      const s = float(scale);
      const nx = perturb(texture(tex, x).xyz, x, s), ny = perturb(texture(tex, y).xyz, y, s), nz = perturb(texture(tex, z).xyz, z, s);
      return normalize(nx.mul(weights.x).add(ny.mul(weights.y)).add(nz.mul(weights.z))) as unknown as Vec3Node;
    },
  };
}

export function triplanarProjection(metersPerRepeat: number, sharpness: number): TriplanarProjection {
  const p = positionGeometry.div(Math.max(1e-4, metersPerRepeat));
  const raw = pow(abs(normalize(normalGeometry)), vec3(sharpness, sharpness, sharpness));
  return projectedSurface(tiling => {
    const t = vec2(tiling[0], tiling[1]);
    return [p.zy.mul(t), p.xz.mul(t), p.xy.mul(t)];
  }, raw);
}

/** Invert TreeGen's six padded charts using coordinates shared by all mesh LODs. */
export function stoneAtlasProjection(): TriplanarProjection {
  const stone = attribute<"vec3">("_stonecoord", "vec3");
  const p = stone.length().lessThan(1e-5).select(normalGeometry, stone).toVar();
  const a = abs(p);
  const extent = a.x.max(a.y).max(a.z).max(1e-5);
  // Overlap the charts within the source's 4.4% gutters, where the 3D pattern agrees.
  const overlap = float(0.94);
  const denominator = a.max(extent.mul(overlap));
  const weights = smoothstep(vec3(overlap), vec3(1), a.div(extent));
  const xNeg = p.x.lessThan(0), yNeg = p.y.lessThan(0), zNeg = p.z.lessThan(0);
  const chart = (u: Node<"float">, v: Node<"float">, column: Node<"float">, row: Node<"float">): Vec2Node =>
    vec2(u, v).mul(0.456).add(vec2(column, row)).add(0.5).div(vec2(3, 2));
  const x = chart(xNeg.select(p.z, p.z.negate()).div(denominator.x), p.y.div(denominator.x), xNeg.select(1, 0), float(0));
  const y = chart(p.x.div(denominator.y), yNeg.select(p.z, p.z.negate()).div(denominator.y), yNeg.select(0, 2), yNeg.select(1, 0));
  const z = chart(zNeg.select(p.x.negate(), p.x).div(denominator.z), p.y.div(denominator.z), zNeg.select(2, 1), float(1));
  return projectedSurface(() => [x, y, z], weights);
}
