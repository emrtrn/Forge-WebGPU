// Layered weathering and rounded edges on generated buildings (buildings plan PB3b, §6.6). The generator says where
// (procgen/building/buildingEdges.ts): `_EDGE` holds the distances to a face's own edges, metres, one line a channel
// (convex above 0, an edge against another surface below 0, no edge exactly 0), so it is exact over a flat face;
// `_WEAR` holds the surface's kind, the metres below an opening and below the wall's top, and the place across that
// opening (on a wall) or the grain (on a piece); on a piece that stands on a slope the second is -1 minus the metres
// over the ground there, which is y = 0 anywhere else. What comes to light is a picture (an atlas of two pages: brick and stone, wood and rust), never noise; noise and the picture's own
// height only draw the line between the layers. A model without the attributes is drawn as it was.
//
// The material's amounts are the most a placement can show; the placement says how much of them it has
// (`forge.staticMesh` `wear`, placementColor.ts). At 0 only the rounded edges are drawn: the layers are behind a branch,
// so a street of clean buildings does not pay for them.
import * as TSLTyped from "three/tsl";
import { Color, Vector2, type Texture } from "three/webgpu";
import { BUILDING_WEAR_KINDS } from "../../engine/procgen/building/buildingEdges.ts";
import { placementWear, WEAR_ATTRIBUTE } from "./placementColor.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;

export interface SurfaceWear {
  readonly enabled: boolean;
  /** Radius of the rounded look of a convex edge, metres. */
  readonly bevel: number;
  readonly amount: number;
  readonly edges: number;
  readonly grime: number;
  readonly streaks: number;
  readonly texture: string | null;
  readonly normalTexture: string | null;
  /** What one page of the pictures covers, metres. */
  readonly metres: number;
  readonly undercoat: string;
  readonly grimeColor: string;
}

/** glTF `_EDGE` (three's loader keeps custom attributes lower-cased). */
export const EDGE_ATTRIBUTE = "_edge";

/** Rows of a page that repeat its content for the mips, and a page's and the atlas's rows. */
const GUTTER = 16, PAGE = 1024, ROWS = 2048;
/** By kind (none, plaster, masonry, paint, wood, metal): size of the patches, of their ragged edge, reach of an edge's wear, depth of the layer (metres), and the page under it. */
const PATCH = [1, 0.75, 1, 0.22, 0.3, 0.16], RAGGED = [1, 0.1, 0.2, 0.03, 0.04, 0.02], REACH = [0.01, 0.13, 0.04, 0.022, 0.02, 0.009];
const DEPTH = [0, 0.01, 0, 0.0012, 0, 0.0006], UNDER = [0, 0, 1, 0, 0, 1];

const linear = (hex: string): AnyNode => {
  const { r, g, b } = new Color(hex);
  return TSL.uniform(new Color(r, g, b));
};
const vertexData = (name: string): AnyNode => TSL.Fn((builder: { geometry?: { hasAttribute(name: string): boolean } }) =>
  (builder.geometry?.hasAttribute(name) ? TSL.attribute(name, "vec4") : TSL.vec4(0)))();

/** Value noise in space, 0..1 and mostly near the middle, on an integer hash: the same on every driver. */
const noise = TSL.Fn(([p]: [AnyNode]) => {
  const { floor, fract, int, mix, uint, uvec4, vec4 } = TSL;
  const i = floor(p), f = fract(p), u = f.mul(f).mul(f.mul(-2).add(3)).toVar();
  const PRIMES = [1597334677, 3812015801, 2798796415] as const;
  const [x, y, z] = [i.x, i.y, i.z].map((v, k) => uint(int(v)).mul(uint(PRIMES[k]!)).toVar()) as [AnyNode, AnyNode, AnyNode];
  const [x1, y1, z1] = [x, y, z].map((v, k) => v.add(uint(PRIMES[k]!)).toVar()) as [AnyNode, AnyNode, AnyNode];
  const flat = uvec4(x, x1, x, x1).bitXor(uvec4(y, y, y1, y1)).toVar();
  const hash = (v: AnyNode): AnyNode => {
    const a = v.bitXor(v.shiftRight(uvec4(15))).mul(uvec4(2654435769)).toVar();
    return vec4(a.bitXor(a.shiftRight(uvec4(13))).mul(uvec4(3266489917)).shiftRight(uvec4(8))).div(16777216);
  };
  const level = mix(hash(flat.bitXor(uvec4(z))), hash(flat.bitXor(uvec4(z1))), u.z).toVar();
  const row = mix(level.xz, level.yw, u.x);
  return mix(row.x, row.y, u.y).sub(0.5).mul(0.72).add(0.5);
});

export interface WornSurface { readonly color: AnyNode; readonly roughness: AnyNode; readonly metalness: AnyNode; readonly normal: AnyNode; /** 1 where the surface still has its own coat, which the placement's colour paints. */ readonly coat: AnyNode }
interface WearTextures { readonly under?: Texture | undefined; readonly normal?: Texture | undefined }

/** The surface's slope along a scalar, from screen derivatives (Mikkelsen's surface gradient), and the metres one pixel covers. */
function screenSlope(): { px: AnyNode; slope(gx: AnyNode, gy: AnyNode): AnyNode } {
  const { abs, cross, dFdx, dFdy, dot, float, length, max, normalViewGeometry, positionView, select } = TSL;
  const across = dFdx(positionView).toVar(), down = dFdy(positionView).toVar();
  const r1 = cross(down, normalViewGeometry).toVar(), r2 = cross(normalViewGeometry, across).toVar(), det = dot(across, r1).toVar();
  return {
    px: max(length(across), length(down)).toVar(),
    slope: (gx, gy) => r1.mul(gx).add(r2.mul(gy)).div(select(abs(det).lessThan(1e-12), float(1e-12), det)),
  };
}

export function applyWear(wear: SurfaceWear, textures: WearTextures, surface: { color: AnyNode; roughness: AnyNode; metalness: AnyNode; normal: AnyNode | null }): WornSurface {
  const { clamp, dFdx, dFdy, dot, float, Fn, If, mat4, mix, normalize, normalView, select, smoothstep, uniform, vec3, vec4 } = TSL;

  // ---- the rounded normal near a convex edge
  const edge = vertexData(EDGE_ATTRIBUTE), bevel = uniform(Math.max(1e-4, wear.bevel)), { px, slope } = screenSlope();
  const bend = clamp(select(edge.greaterThan(0), edge, vec4(1e3)).div(bevel).oneMinus(), 0, 1).mul(smoothstep(0.35, 1.1, px.div(bevel)).oneMinus()).toVar();
  const rounded = slope(dot(bend, dFdx(edge)), dot(bend, dFdy(edge)));
  if (Math.max(wear.amount, wear.edges, wear.grime, wear.streaks) <= 0) {
    return { ...surface, normal: normalize((surface.normal ?? normalView).sub(rounded)), coat: float(1) };
  }

  // One value for the colour, the roughness and the normal: the columns of `wornLayers`, or the surface as it is.
  const layers = Fn(() => {
    const own = vec3(surface.color).toVar(), out = mat4(vec4(own, 0), vec4(0), vec4(0), vec4(0)).toVar("forgeWorn");
    const worn = placementWear().toVar();
    If(worn.greaterThan(0), () => { out.assign(wornLayers(wear, textures, own, worn)); });
    return out;
  })().toVar("forgeWornLayers");
  const [painted, below, step, share] = [0, 1, 2, 3].map((column) => layers.element(column)) as [AnyNode, AnyNode, AnyNode, AnyNode];
  const normal = mix(surface.normal ?? normalView, below.xyz, below.w);
  return {
    color: painted.xyz,
    roughness: clamp(mix(mix(surface.roughness, 0.88, share.x), 0.38, share.y), 0, 1),
    metalness: mix(surface.metalness.mul(share.z.oneMinus()), 1, share.y),
    normal: normalize(normal.sub(rounded).sub(step.xyz)),
    coat: share.z.oneMinus(),
  };
}

/** The layers of a worn placement: (colour), (normal below, bare), (slope of the coat's edge), (roughened, polished, chipped). */
function wornLayers(wear: SurfaceWear, textures: WearTextures, own: AnyNode, worn: AnyNode): AnyNode {
  const { abs, clamp, dFdx, dFdy, dot, float, floor, fract, mat4, max, min, mix, normalGeometry, normalize, normalViewGeometry, positionGeometry, positionWorld, select, smoothstep, texture, uniform, vec2, vec3, vec4 } = TSL;
  const [amount, edges, grime, streaks] = [wear.amount, wear.edges, wear.grime, wear.streaks].map((most) => uniform(most).mul(worn).toVar()) as [AnyNode, AnyNode, AnyNode, AnyNode];
  const metres = uniform(Math.max(0.01, wear.metres)), { px, slope } = screenSlope();
  const edge = vertexData(EDGE_ATTRIBUTE).toVar(), data = vertexData(WEAR_ATTRIBUTE).toVar();
  const kind = floor(data.x.add(0.5)).toVar();
  const is = (name: keyof typeof BUILDING_WEAR_KINDS): AnyNode => abs(kind.sub(BUILDING_WEAR_KINDS[name])).lessThan(0.5).select(float(1), float(0));
  const byKind = (values: readonly number[]): AnyNode => values.slice(1).reduce<AnyNode>((node, value, i) => select(abs(kind.sub(i + 1)).lessThan(0.5), float(value), node), float(values[0]!));
  const least = (v: AnyNode): AnyNode => min(min(v.x, v.y), min(v.z, v.w));
  const toEdge = least(select(edge.greaterThan(0), edge, vec4(1e3))).toVar(), toContact = least(select(edge.lessThan(0), edge.negate(), vec4(1e3))).toVar();

  // ---- the picture of the layer below, on the model's own axes, the grain along the piece
  const n = abs(normalGeometry), p = positionGeometry;
  const sideways = select(n.x.greaterThan(n.y).and(n.x.greaterThan(n.z)), p.zy, select(n.y.greaterThan(n.z), p.xz, p.xy)).toVar();
  const upright = data.w.greaterThan(0.5).and(kind.greaterThan(2.5));
  const at = select(upright, sideways.yx, sideways).div(metres).toVar();
  const page = byKind(UNDER);
  const row = page.mul(PAGE).add(PAGE - GUTTER).sub(fract(at.y).mul(PAGE - 2 * GUTTER));
  const share = uniform(new Vector2(1, (PAGE - 2 * GUTTER) / ROWS));
  const place = vec2(at.x, row.div(ROWS).oneMinus()), gx = dFdx(at).mul(share), gy = dFdy(at).mul(share);
  const read = (map: Texture): AnyNode => texture(map, (map as Texture & { isCompressedTexture?: boolean }).isCompressedTexture === true ? place : vec2(place.x, place.y.oneMinus())).grad(gx, gy);
  const under = textures.under ? read(textures.under).toVar() : vec4(0.3, 0.28, 0.25, 0.5);

  // ---- where the coat is gone
  const patch = byKind(PATCH).toVar(), ragged = byKind(RAGGED).toVar(), reach = byKind(REACH).toVar();
  const broad = noise(positionWorld.div(patch)).toVar();
  const fine = noise(positionWorld.div(ragged).add(17)).sub(0.5).mul(smoothstep(0.5, 2, px.div(ragged)).oneMinus()).toVar();
  // An edge wears in stretches and to a changing width: never one line along it.
  const stretch = smoothstep(0.4, 0.68, noise(positionWorld.div(patch.mul(1.7)).add(5))).mul(0.8).add(0.2);
  const atEdge = smoothstep(0, 1, toEdge.div(reach.mul(broad.mul(1.6).add(0.25)))).oneMinus().mul(edges).mul(stretch).toVar();
  const height = data.y.lessThan(0).select(data.y.negate().sub(1), p.y).toVar();
  const low = smoothstep(0.35, 1.7, height).oneMinus();
  const wet = data.y.greaterThan(0).select(smoothstep(0, 0.7, data.y).oneMinus(), float(0));
  const score = broad.add(fine.mul(0.34)).add(under.a.sub(0.5).mul(0.12));
  const limit = float(1.02).sub(amount.mul(low.mul(0.16).add(wet.mul(0.08)).add(0.34))).sub(atEdge.mul(0.62)).toVar();
  const soft = px.div(ragged).mul(0.12).add(0.012);
  const coated = clamp(is("plaster").add(is("paint")).add(is("metal")), 0, 1);
  const gone = (from: AnyNode): AnyNode => smoothstep(from.sub(soft), from.add(soft), score).mul(coated).mul(max(amount, edges).greaterThan(0).select(float(1), float(0)));
  const chipped = gone(limit).toVar(), bare = gone(limit.add(is("plaster").mul(broad.mul(0.045)).add(0.006))).toVar();

  // ---- the layers
  const grey = dot(own, vec3(0.2126, 0.7152, 0.0722));
  // The coat fades before it goes: paler and greyer around the patches.
  const faded = mix(own, mix(own, vec3(grey), 0.35).mul(1.12), smoothstep(limit.sub(0.3), limit, score).mul(coated).mul(amount));
  const undercoat = mix(mix(linear(wear.undercoat), under.rgb.mul(0.6), is("paint")), vec3(0.18, 0.052, 0.03), is("metal"));
  let color = mix(mix(faded, undercoat, chipped), under.rgb, bare);
  // Bare wood and stone have no coat to lose: their edges are rubbed.
  const rubbed = atEdge.mul(is("wood").mul(0.55).add(is("masonry").mul(0.3)));
  color = mix(color, color.mul(1.7).add(0.015), rubbed);
  // Metal is polished at the very edge.
  const polished = is("metal").mul(bare).mul(smoothstep(0, 0.0025, toEdge).oneMinus()).mul(smoothstep(0.0015, 0.004, px).oneMinus()).mul(edges);
  color = mix(color, vec3(0.42, 0.41, 0.4), polished);

  // ---- dirt: from the ground up, into contacts, and down from openings and the eave
  const seen = kind.greaterThan(0.5).select(float(1), float(0));
  const ground = smoothstep(0, broad.mul(1.1).add(fine.mul(0.5)).add(0.25).max(0.05), height).oneMinus();
  const corner = smoothstep(0, broad.mul(0.05).add(0.012), toContact).oneMinus();
  const run = noise(positionWorld.mul(vec3(19, 0.5, 19))).toVar();
  const from = (distance: AnyNode, long: number): AnyNode => distance.greaterThan(0).select(smoothstep(0, run.mul(long).add(0.05), distance).oneMinus(), float(0));
  // A sill sheds at its ends most, and nothing past them.
  const side = abs(data.w), sill = smoothstep(0.86, 1, side).oneMinus().mul(smoothstep(0.45, 0.85, side).mul(0.5).add(0.5));
  const running = max(from(data.y, 1.5).mul(sill), from(data.z, 1.1).mul(0.75)).mul(smoothstep(0.38, 0.72, run)).mul(streaks);
  const dirt = clamp(max(max(ground.mul(0.85), corner.mul(0.8)).mul(grime), running.mul(0.8)), 0, 1).mul(seen).toVar();
  color = mix(color, color.mul(linear(wear.grimeColor)).mul(3.2), dirt.mul(0.85));

  // ---- the relief: the layer below lies deeper
  const coatHeight = chipped.add(bare).mul(0.5).mul(byKind(DEPTH)).negate();
  const near = smoothstep(0.2, 0.9, px.div(ragged)).oneMinus();
  const step = slope(dFdx(coatHeight), dFdy(coatHeight)).mul(near);
  let below = normalViewGeometry;
  if (textures.normal) {
    const packed = read(textures.normal).xyz.mul(2).sub(1);
    const tilt = slope(dFdx(at.x).mul(packed.x).add(dFdx(at.y).mul(packed.y)), dFdy(at.x).mul(packed.x).add(dFdy(at.y).mul(packed.y))).mul(metres);
    below = normalize(normalViewGeometry.mul(packed.z).add(tilt));
  }
  return mat4(vec4(color, 0), vec4(below, textures.normal ? bare : 0), vec4(clamp(step, -1.5, 1.5), 0), vec4(max(chipped, dirt.mul(0.7)), polished, chipped, 0));
}
