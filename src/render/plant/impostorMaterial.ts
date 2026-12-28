// The impostor: a plant's farthest representation (vegetation plan PG3,
// §6.4), the last LOD of its GPU-driven batch. One quad per instance whose
// four vertices sit at the template's bounding-sphere centre; the
// instance-shading hook opens it toward the view (the shadow pass's light
// camera too) and picks the three hemi-octahedral frames around the view
// direction in the instance's own frame (its yaw turns with it), blending
// them by weight (each read at its own continuous coordinates: a per-pixel
// frame pick makes neighbours jump frames, wrecks the mip choice and leaves
// noise that only a temporal AA would hide). Mirrors engine/procgen/bake/impostorViews.ts exactly (layout, basis,
// blend) and reads the atlas engine/procgen/tree/treeImpostor.ts writes: the
// left half wood, the right half leaves, normal rg octahedral object-space,
// leaf alpha the smallest shedding threshold of the pixel's leaves.
//
// A crown family's atlas (generator version 6) carries the crown light in the
// normal texture's blue: both layers darken by it and the leaves let light
// through, as its meshes do (plantDrawing.ts).
//
// With a plant's appearance (render/plant/plantDrawing.ts) the leaves shed
// per pixel on the same rule as the model's clusters (threshold + the same
// per-instance shift below the leaves shown; shadow too), take the season
// tint, snow on up-facing leaves / wood and the wet darkening. Without one
// (a plain foliage type) the summer look.
//
// A one-layer atlas (an imported model's, baked at run time for its far
// billboards, plan 5c F3: render/plant/modelImpostor.ts) is drawn as leaves
// that never shed.
//
// Bounds: the atlas frames span the sphere three's Box3.getBoundingSphere
// gives for LOD 0 (the bake's AABB centre and half diagonal), so the quad
// matches the frames.

import {
  abs, clamp, cameraPosition, cameraViewMatrix, cross, dot, float, floor, hash, ivec2, max, min, mix, normalize, select, smoothstep, texture,
  textureLoad, transpose, uniform, uv, varying, vec2, vec3, vec4,
} from "three/tsl";
import {
  BufferGeometry, DataTexture, DoubleSide, Float32BufferAttribute, FloatType, Matrix4, MeshStandardNodeMaterial, NearestFilter, RGBAFormat,
  type Node, type NodeMaterial, type Texture, type Vector3,
} from "three/webgpu";
import type { GpuBatchPart } from "../gpu/gpuDrivenBatch.ts";
import { crownShade, instanceTone, seasonTint, termAlbedo, termNormal, throughColor } from "./crownShading.ts";
import { lightLeaves } from "./leafLighting.ts";
import { impostorSeen, plantSnow, snowPlace, underSnow } from "./plantSnow.ts";
import type { InstanceShadingNodes, InstanceShadingResult } from "../gpu/instanceShading.ts";

/** Material `userData` key of an impostor part: an id into {@link atlases} (three clones `userData` as JSON). */
export const IMPOSTOR_KEY = "forgeImpostor";
const atlases = new Map<string, ImpostorAtlasDraw>();
let nextAtlas = 0;

export interface ImpostorAtlasDraw {
  /** sRGB colour + coverage; wood left half, leaves right half. */
  readonly albedo: Texture;
  /** Linear: rg octahedral normal, b depth, a leaf threshold. */
  readonly normal: Texture;
  /** Frames per side. */
  readonly views: number;
  /** LOD 0's bounding sphere in template space. */
  readonly center: Vector3;
  readonly radius: number;
  /**
   * 2 (default): wood left half, leaves right half (a generated plant). 1: one layer over the whole atlas,
   * drawn as leaves that never shed (an imported model baked at run time, plan 5c F3).
   */
  readonly layers?: 1 | 2;
  /** The leaves' cut on the blended coverage (default 0.3; lower for sparse, thin silhouettes that otherwise disappear in the atlas mips). */
  readonly coverageCutoff?: number;
  /** The wood's cut on the blended coverage (default 0.3; PG3b.4, the recipe's `impostor.woodCutoff`). */
  readonly woodCutoff?: number;
  /**
   * The leaf layer's mip bias (default 0; PG3b crown clumps, the recipe's `impostor.mipBias`): below 0 the crown
   * reads finer mips than its screen size asks for, keeping its leaf clumps against some shimmer.
   */
  readonly mipBias?: number;
  /**
   * Per-view card rectangles in the frame plane (sphere radii), four floats per frame in frame order (j × views
   * + i: minX, maxX, minY, maxY; PG3b.2): the card's bounds and, PG3b.4, the rectangle each atlas frame holds (its crop).
   * Absent or null: the full card over uncropped frames.
   */
  readonly frames?: Float32Array | null;
}

/**
 * PG3b.3: every impostor opens only as far as its blended frames' bounds reach (1), or the full card (0, the
 * PG3 card; dev A/B). One uniform for all: switching compiles nothing.
 */
const tightCard = uniform(1);
export function setImpostorTightCard(on: boolean): void {
  tightCard.value = on ? 1 : 0;
}

/**
 * PG3b.4 dev A/B: every impostor's wood and leaf cuts times these (uniforms: changing them compiles nothing).
 * The cuts themselves are the atlas's (the tree recipe's, per atlas uniforms).
 */
export interface ImpostorCoverage { readonly woodScale: number; readonly leafScale: number }
const woodCutScale = uniform(1);
const leafCutScale = uniform(1);
export function setImpostorCoverage(coverage: Partial<ImpostorCoverage>): ImpostorCoverage {
  if (coverage.woodScale !== undefined) woodCutScale.value = coverage.woodScale;
  if (coverage.leafScale !== undefined) leafCutScale.value = coverage.leafScale;
  return { woodScale: woodCutScale.value, leafScale: leafCutScale.value };
}

/** PG3b crown clumps dev A/B: added to every impostor's leaf mip bias (a uniform: changing it compiles nothing). */
const mipBiasOffset = uniform(0);
export function setImpostorMipBias(offset: number): number {
  mipBiasOffset.value = offset;
  return mipBiasOffset.value;
}

/** The frames' rectangles as a views × views float texture (read per vertex); the full card's for a plain atlas. */
const fullTables = new Map<number, DataTexture>();
const tables = new WeakMap<ImpostorAtlasDraw, DataTexture>();
function tableTexture(atlas: ImpostorAtlasDraw): DataTexture {
  const make = (data: Float32Array) => {
    const table = new DataTexture(data, atlas.views, atlas.views, RGBAFormat, FloatType);
    table.minFilter = NearestFilter; table.magFilter = NearestFilter; table.generateMipmaps = false;
    table.needsUpdate = true;
    return table;
  };
  if (atlas.frames && atlas.frames.length === atlas.views * atlas.views * 4) {
    let table = tables.get(atlas);
    if (!table) { table = make(atlas.frames); tables.set(atlas, table); }
    return table;
  }
  let full = fullTables.get(atlas.views);
  if (!full) {
    const data = new Float32Array(atlas.views * atlas.views * 4);
    for (let k = 0; k < data.length; k += 4) data.set([-1, 1, -1, 1], k);
    full = make(data);
    fullTables.set(atlas.views, full);
  }
  return full;
}

/** A plant's live appearance (plantDrawing.ts uniforms). */
export interface ImpostorLook {
  readonly foliage: Node<"float">;
  readonly tint: Node<"vec3">;
  readonly snowWood: Node<"float">;
  readonly snowLeaf: Node<"float">;
  readonly wet: Node<"float">;
  readonly snowColor: Node<"vec3">;
  readonly snowClumps: Node<"float">;
  /** A crown family's shading (PG5b); null without one. */
  readonly crown?: { readonly translucency: Node<"float">; readonly depth: Node<"float"> } | null;
}

/** The batch part: a quad collapsed onto the sphere centre, opened by {@link applyImpostor}. */
export function impostorPart(atlas: ImpostorAtlasDraw, name: string): GpuBatchPart {
  const geometry = new BufferGeometry();
  const { x, y, z } = atlas.center;
  geometry.setAttribute("position", new Float32BufferAttribute([x, y, z, x, y, z, x, y, z, x, y, z], 3));
  geometry.setAttribute("normal", new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  geometry.setAttribute("uv", new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const material = new MeshStandardNodeMaterial({ side: DoubleSide, roughness: 0.85, metalness: 0 });
  material.name = "Impostor";
  const id = `impostor${(nextAtlas += 1)}`;
  atlases.set(id, atlas);
  material.userData[IMPOSTOR_KEY] = id;
  // The batch clones the part's material per view; the source's dispose ends the atlas entry (and its table).
  material.addEventListener("dispose", () => {
    atlases.delete(id);
    tables.get(atlas)?.dispose();
    tables.delete(atlas);
  });
  return { geometry, material, local: new Matrix4(), name: `${name}/impostor` };
}

export const isImpostor = (material: NodeMaterial): ImpostorAtlasDraw | null => {
  const id = material.userData?.[IMPOSTOR_KEY];
  return typeof id === "string" ? atlases.get(id) ?? null : null;
};

type V2 = Node<"vec2">;
type V3 = Node<"vec3">;

/** impostorViews.ts `hemiOctDecode`. */
const hemiOctDecode = (p01: V2): V3 => {
  const p = p01.mul(2).sub(1);
  const x = p.x.add(p.y).mul(0.5), z = p.x.sub(p.y).mul(0.5);
  return normalize(vec3(x, max(float(1).sub(abs(x)).sub(abs(z)), 0), z));
};

/** impostorViews.ts `impostorBasisOf`: right / up of the view toward the camera `v`. */
const basisOf = (v: V3): { right: V3; up: V3 } => {
  const hint = select(abs(v.y).greaterThan(0.999), vec3(0, 0, -1), vec3(0, 1, 0));
  const right = normalize(cross(hint, v));
  return { right, up: cross(v, right) };
};

/** rasterizer.ts `octDecode` (full sphere). */
const octDecode = (e: V2): V3 => {
  const p = e.mul(2).sub(1);
  const z = float(1).sub(abs(p.x)).sub(abs(p.y));
  const t = clamp(z.negate(), 0, 1);
  const x = p.x.add(select(p.x.greaterThanEqual(0), t.negate(), t));
  const y = p.y.add(select(p.y.greaterThanEqual(0), t.negate(), t));
  return normalize(vec3(x, y, z));
};

/**
 * Sets the impostor's nodes on its material (main, camera and shadow views alike) and returns the world offset
 * that opens the quad. `look` null: the summer appearance, no shedding.
 */
export function applyImpostor(
  material: NodeMaterial, instance: InstanceShadingNodes, role: "main" | "shadow" | "camera", look: ImpostorLook | null,
): InstanceShadingResult {
  const atlas = isImpostor(material)!;
  // The atlas's numbers are uniforms: impostors of other plants share the program and pipeline (P0, first use).
  const views = uniform(atlas.views), radius = uniform(atlas.radius);
  const center = uniform(atlas.center.clone());
  const toLocal = transpose(instance.basis);
  const scale2 = instance.scale.mul(instance.scale).max(1e-8);

  // Vertex: the quad toward the camera (world), its offset back in template space.
  const centreWorld = instance.origin.add(instance.basis.mul(center));
  const v = normalize(cameraPosition.sub(centreWorld));
  const view = basisOf(v);
  const local = normalize(toLocal.mul(v));
  // A card corner (-1..1 across the sphere) as an offset in template space.
  const offsetOf = (corner: V2): V3 => toLocal.mul(view.right.mul(corner.x).add(view.up.mul(corner.y)).mul(instance.scale.mul(radius))).div(scale2);

  // The three frames around the local view direction (impostorViews.ts `impostorBlend`).
  const dy = max(local.y, 0);
  const sum = abs(local.x).add(dy).add(abs(local.z)).max(1e-6);
  const lx = local.x.div(sum), lz = local.z.div(sum);
  const g = vec2(lx.add(lz), lx.sub(lz)).mul(0.5).add(0.5).mul(views.sub(1));
  const cell = clamp(floor(g), 0, views.sub(2));
  const f = clamp(g.sub(cell), 0, 1);
  const lower = f.x.add(f.y).lessThan(1);
  const frames = [
    select(lower, cell, cell.add(vec2(1, 1))),
    select(lower, cell.add(vec2(1, 0)), cell.add(vec2(0, 1))),
    select(lower, cell.add(vec2(0, 1)), cell.add(vec2(1, 0))),
  ];
  const weights = select(lower, vec3(float(1).sub(f.x).sub(f.y), f.x, f.y), vec3(f.x.add(f.y).sub(1), float(1).sub(f.x), float(1).sub(f.y)));
  const frameBases = frames.map((frame) => basisOf(hemiOctDecode(frame.div(views.sub(1)))));

  // PG3b.3 tight card: a card point c maps to frame k's plane as M_k c (M_k from the two card axes' offsets);
  // the card spans the preimages of every blended frame's rectangle (its four corners through M_k^-1), within
  // the full card. An ill-conditioned M (never between neighbouring views) keeps the full card.
  const table = tableTexture(atlas);
  const axisX = offsetOf(vec2(1, 0)), axisY = offsetOf(vec2(0, 1));
  let low: V2 = vec2(1, 1), high: V2 = vec2(-1, -1);
  let conditioned: Node<"bool"> | null = null;
  const rects: Node<"vec4">[] = [];
  frames.forEach((frame, k) => {
    const basis = frameBases[k]!;
    const m00 = dot(axisX, basis.right).div(radius), m01 = dot(axisY, basis.right).div(radius);
    const m10 = dot(axisX, basis.up).div(radius), m11 = dot(axisY, basis.up).div(radius);
    const det = m00.mul(m11).sub(m01.mul(m10));
    const ok = abs(det).greaterThan(0.2);
    conditioned = conditioned ? conditioned.and(ok) : ok;
    const inv = float(1).div(select(ok, det, float(1)));
    const rect = textureLoad(table, ivec2(frame)) as unknown as Node<"vec4">;
    rects.push(rect);
    for (const p of [vec2(rect.x, rect.z), vec2(rect.y, rect.z), vec2(rect.x, rect.w), vec2(rect.y, rect.w)]) {
      const c = vec2(m11.mul(p.x).sub(m01.mul(p.y)), m00.mul(p.y).sub(m10.mul(p.x))).mul(inv);
      low = min(low, c); high = max(high, c);
    }
  });
  const tight = tightCard.greaterThan(0.5).and(conditioned!);
  const cardLow = select(tight, clamp(low, -1, 1), vec2(-1, -1));
  const cardHigh = select(tight, clamp(high, -1, 1), vec2(1, 1));
  const corner = mix(cardLow, cardHigh, uv());
  const worldOffset = view.right.mul(corner.x).add(view.up.mul(corner.y)).mul(instance.scale.mul(radius));
  const offset = offsetOf(corner);

  // Per frame: the vertex projected on that frame's image plane (linear across the quad), then onto the frame's
  // crop (PG3b.4: the atlas frame holds only its rectangle; the full card's table maps the plane as it is).
  const frameUv = frames.map((frame, k) => {
    const basis = frameBases[k]!, rect = rects[k]!;
    const px = dot(offset, basis.right).div(radius), py = dot(offset, basis.up).div(radius);
    const x = px.sub(rect.x).div(max(rect.y.sub(rect.x), 1e-4));
    const y = rect.w.sub(py).div(max(rect.w.sub(rect.z), 1e-4));
    return varying(vec4(frame, x, y), `vForgeImpostorFrame${k}`);
  });
  const blend = varying(weights, "vForgeImpostorWeights");

  // Fragment: the three frames, each read at its own continuous coordinates (its own mip), blended by weight.
  // Coverage is the weighted sum: views disagree a little (parallax), so the cut sits below one half.
  const jitter = hash(instance.seed).sub(0.5).mul(0.24);
  let woodCover: Node<"float"> = float(0), leafCover: Node<"float"> = float(0);
  let woodRgb: V3 = vec3(0, 0, 0), leafRgb: V3 = vec3(0, 0, 0);
  // The encoded normals blend as they are: decoding each frame first (PG3b.4) cost 0.5-1 ms of GPU over a
  // forest seen from above and did not remove the top-view seam (that is in the atlas itself, §12).
  let woodOct: V2 = vec2(0, 0), leafOct: V2 = vec2(0, 0);
  let woodLight: Node<"float"> = float(0), leafLight: Node<"float"> = float(0);
  const single = atlas.layers === 1;
  const leafBias = uniform(atlas.mipBias ?? 0).add(mipBiasOffset);
  frameUv.forEach((entry, k) => {
    const w = [blend.x, blend.y, blend.z][k]!;
    const inFrame = select(entry.z.greaterThanEqual(0).and(entry.z.lessThanEqual(1)).and(entry.w.greaterThanEqual(0)).and(entry.w.lessThanEqual(1)), float(1), float(0));
    const frameAt = entry.xy.add(clamp(entry.zw, 0, 1)).div(views);
    const at = (half: number) => (single ? frameAt : frameAt.mul(vec2(0.5, 1)).add(vec2(half * 0.5, 0)));
    const leaf = { color: texture(atlas.albedo, at(1)).bias(leafBias), normal: texture(atlas.normal, at(1)).bias(leafBias) };
    const kept = look && !single ? select(clamp(leaf.normal.w.add(jitter), 0.001, 0.999).lessThan(look.foliage), float(1), float(0)) : float(1);
    const cl = w.mul(inFrame).mul(leaf.color.w).mul(kept);
    leafCover = leafCover.add(cl);
    leafRgb = leafRgb.add(leaf.color.xyz.mul(cl));
    leafOct = leafOct.add(leaf.normal.xy.mul(cl));
    leafLight = leafLight.add(leaf.normal.z.mul(cl));
    if (single) return;
    const wood = { color: texture(atlas.albedo, at(0)), normal: texture(atlas.normal, at(0)) };
    const cw = w.mul(inFrame).mul(wood.color.w);
    woodCover = woodCover.add(cw);
    woodRgb = woodRgb.add(wood.color.xyz.mul(cw));
    woodOct = woodOct.add(wood.normal.xy.mul(cw));
    woodLight = woodLight.add(wood.normal.z.mul(cw));
  });
  // Thin twigs bake to partial coverage: the wood keeps a lower cut than the leaves.
  const isLeaf = leafCover.greaterThan(uniform(atlas.coverageCutoff ?? 0.3).mul(leafCutScale));
  const shown = isLeaf.or(woodCover.greaterThan(uniform(atlas.woodCutoff ?? 0.3).mul(woodCutScale)));
  material.maskNode = material.maskNode ? (material.maskNode as Node<"bool">).and(shown) : shown;
  material.maskShadowNode = material.maskShadowNode ? (material.maskShadowNode as Node<"bool">).and(shown) : shown;
  if (role === "shadow") return { worldOffset };

  const octOf = (sum: V2, cover: Node<"float">): V2 => sum.div(cover.max(1e-4));
  const normalLocal = select(isLeaf, octDecode(octOf(leafOct, leafCover)), octDecode(octOf(woodOct, woodCover)));
  const normalWorld = normalize(look?.crown ? termNormal(instance.basis.mul(normalLocal)) : instance.basis.mul(normalLocal));
  material.normalNode = normalize(cameraViewMatrix.mul(vec4(normalWorld, 0)).xyz);
  let leafColor: V3 = look?.crown ? termAlbedo(leafRgb.div(leafCover.max(1e-4))) : leafRgb.div(leafCover.max(1e-4));
  let woodColor: V3 = woodRgb.div(woodCover.max(1e-4));
  const lightOf = { leaf: leafLight.div(leafCover.max(1e-4)), wood: woodLight.div(woodCover.max(1e-4)) };
  let pads: { cover: Node<"float">; depth: Node<"float"> } | null = null;
  if (look) {
    const up = (from: number, to: number) => smoothstep(from, to, max(normalWorld.y, 0));
    // The card is flat: the crown's normal says how far before it the leaf stood, so the pads stay put as the card turns.
    // The view direction and the crown's radius in one slot: every varying() call takes its own, and WebGPU allows 16 in all.
    const seen = varying(vec4(v, instance.scale.mul(radius)), "vForgeImpostorSeen");
    const before = seen.xyz.mul(normalWorld.dot(seen.xyz).mul(seen.w).mul(0.7));
    pads = plantSnow({
      amount: select(isLeaf, look.snowLeaf.mul(up(0.15, 0.6)), look.snowWood.mul(up(0.35, 0.85))),
      place: varying(snowPlace(instance.basis.mul(center).add(worldOffset), instance.seed)).add(before) as V3,
      clumps: look.snowClumps, light: look.crown ? select(isLeaf, lightOf.leaf, float(1)) : null, seen: select(isLeaf, impostorSeen(seen.y), float(1)),
    });
  }
  let leafShade: Node<"float"> | null = null;
  if (look?.crown) {
    const { depth, translucency } = look.crown;
    leafShade = crownShade(lightOf.leaf, depth);
    leafColor = seasonTint(leafColor, look.tint).mul(instanceTone(instance.seed)).mul(leafShade);
    woodColor = woodColor.mul(crownShade(lightOf.wood, depth));
    // As the mesh's leaves (plantDrawing.ts): the crown's shade also occludes the ambient (sky) light.
    (material as unknown as { aoNode: Node<"float"> | null }).aoNode = select(isLeaf, leafShade, float(1));
    lightLeaves(material, select(isLeaf, throughColor(leafColor, translucency), vec3(0, 0, 0)).mul(float(1).sub(pads!.cover.mul(look.snowClumps))));
  }
  if (look && pads) {
    const dried = float(1).sub(look.wet.mul(0.45));
    leafColor = underSnow((look.crown ? leafColor : leafColor.mul(look.tint)).mul(dried), look.snowColor, pads, look.snowClumps, leafShade);
    woodColor = underSnow(woodColor.mul(dried), look.snowColor, pads, look.snowClumps);
    (material as unknown as { roughnessNode?: Node | null }).roughnessNode = float(0.85).mul(float(1).sub(look.wet.mul(0.45)));
  }
  material.colorNode = vec4(select(isLeaf, leafColor, woodColor), 1);
  return { worldOffset };
}
