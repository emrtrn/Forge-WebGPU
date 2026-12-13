// A recipe's meshes, leaf atlas and impostor for its editor preview: the same
// pure generators `forge generate` runs (engine/procgen), off the main thread.
// Newer requests are told apart by their ticket.

import type { JsonObject } from "../../core/index.ts";
import { generateDeadwood } from "../../engine/procgen/deadwood/deadwoodGenerator.ts";
import { generateFronds, type FrondShape } from "../../engine/procgen/frond.ts";
import { generateGrass, grassHerbForm, type GrassShape } from "../../engine/procgen/grass.ts";
import { clumpTone } from "../../engine/procgen/grassClump.ts";
import { generateLitter } from "../../engine/procgen/litter/litterGenerator.ts";
import type { ProcMesh } from "../../engine/procgen/mesh.ts";
import { meshBytes } from "../../engine/procgen/recipeMemory.ts";
import { generateRockRecipe, rockAtlasCoordinates } from "../../engine/procgen/rock/rockRecipe.ts";
import { generateRoadModule } from "../../engine/procgen/road/roadModule.ts";
import { roadPreviewStrips } from "../../engine/procgen/road/roadPreview.ts";
import { roadRecipeInput, type RoadRecipeDocument } from "../../engine/procgen/road/roadRecipe.ts";
import { bakeHeartwoodTexture } from "../../engine/procgen/texture/heartwoodTexture.ts";
import { bakeSurfaceRecipe } from "../../engine/procgen/texture/surfaceRecipe.ts";
import type { SprayPoints } from "../../engine/procgen/texture/sprayPoints.ts";
import { generateTree } from "../../engine/procgen/tree/treeGenerator.ts";
import { bakeTreeImpostor, type TreeImpostor } from "../../engine/procgen/tree/treeImpostor.ts";
import { materialLookOf, treeImpostorSurfaces, type MaterialLook } from "../../engine/procgen/tree/treeLook.ts";
import type { TreeMesh } from "../../engine/procgen/tree/treeMesh.ts";
import { treePrototypeRecipe, treeRecipeAtlas, treeRecipePoints, type TreePrototype } from "../../engine/procgen/tree/treeRecipe.ts";

/** A prototype of the recipe: a tree recipe's young ones have seeds of their own. */
export type PreviewSeed = Pick<TreePrototype, "seed" | "young" | "key">;

interface MeshRequest {
  readonly kind: "meshes";
  readonly ticket: number;
  readonly recipe: JsonObject;
  readonly linked?: JsonObject | null;
  readonly seeds: readonly PreviewSeed[];
  readonly draft: boolean;
  /** A tree's LOD 0 without its thinning, before the LODs. */
  readonly source: boolean;
}

/** A material document and, when its colour texture is a generated surface, that texture's recipe. */
export interface PreviewMaterial { readonly document: JsonObject; readonly surface: JsonObject | null }

interface ImpostorRequest {
  readonly kind: "impostor";
  readonly ticket: number;
  readonly recipe: JsonObject;
  readonly seed: PreviewSeed;
  readonly wood: PreviewMaterial | null;
  readonly leaf: PreviewMaterial | null;
}

export type RecipePreviewRequest = MeshRequest | ImpostorRequest;

export interface PreviewPart {
  readonly role: "wood" | "leaf" | "body" | "heartwood";
  /** Instead of the LOD's: a herb clump's base draws both windings itself. */
  readonly doubleSided?: boolean;
  readonly mesh: ProcMesh;
  readonly uvs?: Float32Array | undefined;
  /** `_WIND`, vec4. */
  readonly wind?: Float32Array | undefined;
  /** `_LEAF`, vec2. */
  readonly leaf?: Float32Array | undefined;
  /** `_STONECOORD`, vec3, in the rock's LOD 0 frame. */
  readonly stoneCoordinates?: Float32Array | undefined;
}

export interface PreviewLod {
  /** `Source`, `LOD 0`â€¦ */
  readonly name: string;
  readonly triangles: number;
  readonly parts: readonly PreviewPart[];
  /** A two-sided leaf card LOD drawn without a leaf material. */
  readonly doubleSided: boolean;
}

export interface PreviewPrototype {
  readonly seed: number;
  readonly key: string;
  readonly source: PreviewLod | null;
  readonly lods: readonly PreviewLod[];
  /** What the generator counts: `295 stems · 2,840 sprays`. */
  readonly detail: string;
  /** Vertex and index bytes of the LODs. */
  readonly bytes: number;
}

export interface RecipeMeshes {
  readonly prototypes: readonly PreviewPrototype[];
  readonly atlas: { readonly size: number; readonly rgba: Uint8Array; readonly normal: Uint8Array; readonly points: SprayPoints | null } | null;
  readonly heartwood?: { readonly size: number; readonly baseColor: Uint8Array; readonly normal: Uint8Array; readonly orm: Uint8Array } | null;
  readonly milliseconds: number;
}

export type RecipePreviewReply =
  | { readonly ticket: number; readonly kind: "meshes"; readonly meshes: RecipeMeshes }
  | { readonly ticket: number; readonly kind: "impostor"; readonly impostor: TreeImpostor; readonly milliseconds: number }
  | { readonly ticket: number; readonly kind: "error"; readonly error: string };

type PreviewAtlas = ReturnType<typeof treeRecipeAtlas> & { readonly points: SprayPoints | null };
let cached: { key: string; atlas: PreviewAtlas } | null = null;

function atlasOf(recipe: JsonObject, draft: boolean): PreviewAtlas {
  const key = JSON.stringify([draft, recipe.habit, recipe.spray, (recipe.variants as number[])[0]]);
  if (cached?.key !== key) {
    const atlas = treeRecipeAtlas(recipe, draft ? 64 : undefined);
    cached = { key, atlas: { ...atlas, points: treeRecipePoints(recipe, atlas) } };
  }
  return cached.atlas;
}

const treePart = (role: "wood" | "leaf", mesh: TreeMesh): PreviewPart => ({ role, mesh, uvs: mesh.uvs, wind: mesh.attributes.wind, leaf: mesh.attributes.leaf });
const bytesOf = (lods: readonly PreviewLod[]): number => meshBytes(lods.flatMap((lod) => lod.parts.map((part) => ({
  positions: part.mesh.positions, normals: part.mesh.normals, indices: part.mesh.indices, colors: part.mesh.colors, uvs: part.uvs,
  attributes: { wind: part.wind, leaf: part.leaf, stoneCoordinates: part.stoneCoordinates },
}))));
const counted = (value: number, noun: string): string => `${value.toLocaleString("en-US")} ${noun}`;

function buildTree(request: MeshRequest): RecipeMeshes {
  const started = performance.now();
  const { recipe } = request;
  const atlas = atlasOf(recipe, request.draft);
  const lodsOf = (own: JsonObject, triangleCaps?: readonly number[]) => {
    const tree = generateTree(own, triangleCaps ? { triangleCaps } : {});
    if (!tree.ok) throw new Error(tree.report.message);
    return { tree, lods: tree.lods.map((lod, index): PreviewLod => ({
      name: `LOD ${index}`, triangles: tree.stats[index]!.triangles,
      parts: [treePart("wood", lod.wood), ...(lod.leaves ? [treePart("leaf", lod.leaves)] : [])],
      doubleSided: true,
    })) };
  };
  const prototypes = request.seeds.map((prototype): PreviewPrototype => {
    const own = treePrototypeRecipe(recipe, prototype), settings = own.lods as JsonObject[];
    const { tree, lods } = lodsOf(own);
    let source: PreviewLod | null = null;
    if (request.source && settings[0] && recipe.habit !== "shrub") {
      const full = lodsOf({ ...own, lods: [{ ...settings[0], minRadius: 0, leafFraction: 1 }, ...settings.slice(1)] }, [200000]).lods[0]!;
      source = { ...full, name: "Source" };
    }
    return { seed: prototype.seed, key: prototype.key, source, lods, detail: `${counted(tree.stems, "stems")} · ${counted(tree.sprays, "sprays")} · leaf area index ${(tree.crown.leafArea[0]! / tree.crown.referenceArea).toFixed(1)}`, bytes: bytesOf(lods) };
  });
  const points = atlas.points ? { size: atlas.points.size, rgba: atlas.points.rgba.slice() } : null;
  return { prototypes, atlas: { size: atlas.size, rgba: atlas.rgba.slice(), normal: atlas.normal.slice(), points }, milliseconds: Math.round(performance.now() - started) };
}

function buildGrass(request: MeshRequest): RecipeMeshes {
  const started = performance.now();
  const shape = request.recipe as unknown as GrassShape;
  const clump = shape.form === "clump";
  const herbClump = grassHerbForm(shape.form)?.clump === true;
  const ribbon = !shape.form || shape.form === "ribbon" || shape.form === "ground-mat";
  const plants = Math.round(shape.patchPlants ?? 1);
  const detail = clump ? counted(Math.round(shape.tufts ?? 18), "tufts")
    : herbClump ? `${counted(Math.min(40, Math.max(2, plants)), "plants")} · ${counted(Math.round(shape.tufts ?? 18), "base tufts")}`
    : ribbon ? counted(Math.round(shape.bladeCount), "blades")
    : plants > 1 ? counted(plants, "plants") : counted(Math.round(shape.shoots ?? 3), "shoots");
  const spread = (request.recipe as { toneSpread?: number }).toneSpread ?? 0.6;
  const prototypes = request.seeds.map(({ seed, key }, prototype): PreviewPrototype => {
    const lods = generateGrass(shape, seed, clumpTone(prototype, request.seeds.length, spread)).map(({ mesh, wind, base }, index): PreviewLod => ({
      name: `LOD ${index}`, triangles: (mesh.indices.length + (base?.mesh.indices.length ?? 0)) / 3,
      parts: [{ role: "body", mesh, wind }, ...(base ? [{ role: "body" as const, mesh: base.mesh, wind: base.wind, doubleSided: false }] : [])],
      doubleSided: !clump,
    }));
    return { seed, key, source: null, lods, detail, bytes: bytesOf(lods) };
  });
  return { prototypes, atlas: null, milliseconds: Math.round(performance.now() - started) };
}

function buildFrond(request: MeshRequest): RecipeMeshes {
  const started = performance.now();
  const shape = request.recipe as unknown as FrondShape;
  const detail = counted(Math.round(shape.fronds), "fronds");
  const prototypes = request.seeds.map(({ seed, key }): PreviewPrototype => {
    const lods = generateFronds(shape, seed).map(({ mesh, wind }, index): PreviewLod => ({
      name: `LOD ${index}`, triangles: mesh.indices.length / 3,
      parts: [{ role: "body", mesh, wind }], doubleSided: true,
    }));
    return { seed, key, source: null, lods, detail, bytes: bytesOf(lods) };
  });
  return { prototypes, atlas: null, milliseconds: Math.round(performance.now() - started) };
}

function buildRock(request: MeshRequest): RecipeMeshes {
  const started = performance.now();
  const { recipe } = request;
  const prototypes = request.seeds.map(({ seed, key }): PreviewPrototype => {
    const rock = generateRockRecipe(recipe, seed);
    if (!rock.ok) throw new Error(rock.report.message);
    const stoneCoordinates = rockAtlasCoordinates(rock.lods);
    const lods = rock.lods.map((mesh, index): PreviewLod => ({ name: `LOD ${index}`, triangles: rock.stats[index]!.triangles,
      parts: [{ role: "body", mesh, stoneCoordinates: stoneCoordinates[index] }], doubleSided: false }));
    const surface = "collision" in rock && recipe.collision === "surface" ? rock.collision : undefined;
    const detail = "pebbles" in rock ? `${rock.pebbles} pebbles`
      : `${rock.blocks === undefined ? "" : `${rock.blocks} blocks, `}${surface
        ? `${surface.reduce((n, part) => n + part.indices.length / 3, 0)} collider triangles`
        : `${recipe.collision === "hull" ? rock.collider.points.length / 3 : 0} collider points`}`;
    return { seed, key, source: null, lods, detail, bytes: bytesOf(lods) };
  });
  return { prototypes, atlas: null, milliseconds: Math.round(performance.now() - started) };
}

/** A road recipe's straight module (PRI.2): one level, one part per surface material, metre UVs. */
function buildRoad(request: MeshRequest): RecipeMeshes {
  const started = performance.now();
  const road = generateRoadModule(roadRecipeInput(request.recipe as unknown as RoadRecipeDocument));
  const { section } = road;
  // The module, then the same module bent along a straight, a curved and a sloped path (Side by Side shows all four).
  const lods: PreviewLod[] = [{ name: "Module", triangles: road.triangles, doubleSided: false,
    parts: road.parts.map((part) => ({ role: "body" as const, mesh: part.mesh, uvs: part.uvs })) },
  ...roadPreviewStrips(road).map((strip): PreviewLod => ({ name: strip.name, triangles: strip.triangles, doubleSided: false,
    parts: strip.parts.map((part) => ({ role: "body" as const, mesh: part.mesh, uvs: part.uvs })) }))];
  const metres = (value: number): string => `${Math.round(value * 100) / 100} m`;
  const detail = `mesh ${metres(section.meshExtent[1] - section.meshExtent[0])} · paint ${metres(section.paintWidth)} · corridor ${metres(section.corridorWidth)}`;
  const { seed, key } = request.seeds[0] ?? { seed: 1, key: "1" };
  return { prototypes: [{ seed, key, source: null, lods, detail, bytes: bytesOf(lods) }], atlas: null, milliseconds: Math.round(performance.now() - started) };
}

function buildDeadwood(request: MeshRequest): RecipeMeshes {
  const started = performance.now();
  const { recipe, linked } = request;
  const linkedTree = linked && String(linked.schema).startsWith("forge.treeRecipe/") ? linked : null;
  const materials = recipe.materials as JsonObject | undefined;
  const heartwood = typeof materials?.heartwood === "string" ? null : bakeHeartwoodTexture(
    Array.isArray(recipe.variants) && typeof recipe.variants[0] === "number" ? recipe.variants[0] : 1,
  );
  const prototypes = request.seeds.map(({ seed, key }): PreviewPrototype => {
    const built = generateDeadwood({ ...recipe, seed }, { linkedTree, collision: recipe.collision === "none" ? "none" : "hull" });
    if (!built.ok) throw new Error(built.report.message);
    const lods = built.lods.map((lod, index): PreviewLod => ({
      name: `LOD ${index}`,
      triangles: built.stats[index]!.triangles,
      parts: [
        { role: "wood", mesh: lod.bark, uvs: lod.bark.uvs },
        ...(lod.heartwood ? [{ role: "heartwood" as const, mesh: lod.heartwood, uvs: lod.heartwood.uvs }] : []),
      ],
      doubleSided: false,
    }));
    const detail = `${recipe.collision === "hull" && built.collider ? built.collider.points.length / 3 : 0} collider points`;
    return { seed, key, source: null, lods, detail, bytes: bytesOf(lods) };
  });
  return {
    prototypes,
    atlas: null,
    heartwood,
    milliseconds: Math.round(performance.now() - started),
  };
}

function buildLitter(request: MeshRequest): RecipeMeshes {
  const started = performance.now();
  const { recipe, linked } = request;
  const linkedSchema = linked ? String(linked.schema) : "";
  const linkedTree = linkedSchema.startsWith("forge.treeRecipe/") ? linked ?? null : null;
  const linkedRock = linkedSchema.startsWith("forge.rockRecipe/") ? linked ?? null : null;
  const doubleSided = recipe.kind !== "twigs" && recipe.kind !== "pebbles";
  const prototypes = request.seeds.map(({ seed, key }): PreviewPrototype => {
    const built = generateLitter({ ...recipe, seed }, { linkedTree, linkedRock });
    if (!built.ok) throw new Error(built.report.message);
    const lods = built.lods.map((mesh, index): PreviewLod => ({
      name: `LOD ${index}`,
      triangles: built.stats[index]!.triangles,
      parts: [{ role: "body", mesh }],
      doubleSided,
    }));
    return { seed, key, source: null, lods, detail: String(recipe.kind ?? "leaves"), bytes: bytesOf(lods) };
  });
  return { prototypes, atlas: null, milliseconds: Math.round(performance.now() - started) };
}

function buildImpostor({ recipe, seed, wood, leaf }: ImpostorRequest): { impostor: TreeImpostor; milliseconds: number } {
  const started = performance.now();
  const atlas = atlasOf(recipe, false);
  const own = treePrototypeRecipe(recipe, seed), tree = generateTree(own);
  if (!tree.ok) throw new Error(tree.report.message);
  const settings = own.impostor as { views: number; frameSize: string };
  const woodTexture = wood?.surface ? bakeSurfaceRecipe(wood.surface) : null;
  const looks = {
    wood: wood ? materialLookOf(wood.document, woodTexture ? { width: woodTexture.size, height: woodTexture.size, rgba: woodTexture.baseColor } : null) : null,
    leaf: leaf ? materialLookOf(leaf.document, "leafAtlas" satisfies MaterialLook["texture"]) : null,
  };
  const impostor = bakeTreeImpostor(tree.lods[0]!, treeImpostorSurfaces(looks, atlas, recipe), { views: settings.views, frameSize: Number(settings.frameSize) });
  return { impostor, milliseconds: Math.round(performance.now() - started) };
}

function reply(request: RecipePreviewRequest): { message: RecipePreviewReply; transfer: ArrayBufferLike[] } {
  const { ticket } = request;
  if (request.kind === "impostor") {
    const built = buildImpostor(request);
    return { message: { ticket, kind: "impostor", ...built }, transfer: [built.impostor.albedo.buffer, built.impostor.normal.buffer] };
  }
  const schema = String(request.recipe.schema);
  const meshes = schema.startsWith("forge.grassRecipe/") ? buildGrass(request)
    : schema.startsWith("forge.frondRecipe/") ? buildFrond(request)
    : schema.startsWith("forge.rockRecipe/") ? buildRock(request)
    : schema.startsWith("forge.deadwoodRecipe/") ? buildDeadwood(request)
    : schema.startsWith("forge.litterRecipe/") ? buildLitter(request)
    : schema.startsWith("forge.roadRecipe/") ? buildRoad(request)
    : buildTree(request);
  const transfer: ArrayBufferLike[] = meshes.atlas ? [meshes.atlas.rgba.buffer, meshes.atlas.normal.buffer] : [];
  if (meshes.atlas?.points) transfer.push(meshes.atlas.points.rgba.buffer);
  if (meshes.heartwood) transfer.push(meshes.heartwood.baseColor.buffer, meshes.heartwood.normal.buffer, meshes.heartwood.orm.buffer);
  for (const { source, lods } of meshes.prototypes) for (const lod of source ? [source, ...lods] : lods) for (const part of lod.parts) {
    for (const data of [part.mesh.positions, part.mesh.normals, part.mesh.indices, part.mesh.colors, part.uvs, part.wind, part.leaf, part.stoneCoordinates]) if (data) transfer.push(data.buffer);
  }
  // A rock level is one shared index array: a buffer is transferred once.
  return { message: { ticket, kind: "meshes", meshes }, transfer: [...new Set(transfer)] };
}

self.onmessage = ({ data }: MessageEvent<RecipePreviewRequest>) => {
  try {
    const { message, transfer } = reply(data);
    self.postMessage(message, { transfer: transfer as ArrayBuffer[] });
  } catch (error) {
    self.postMessage({ ticket: data.ticket, kind: "error", error: error instanceof Error ? error.message : String(error) } satisfies RecipePreviewReply);
  }
};
