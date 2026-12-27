// Draws a road network's walls, barriers and culvert mouths (PRI.10g) with the set of its road meshes: the same worker
// makes them (engine/terrain/roadStructureMesh.ts), the same batches draw them. One batch per 256 m cell and detail.
// Measured on 4 km of wall and 4.5 km of barrier (2026-12-27, 1080p high): the near model everywhere cost 0.33 ms and 110
// draws from above; with the far model and rails ending it is 0.07 ms and 36, on the road 0.79 ms and 82. Posts without
// a shadow saved nothing.
// Materials are the terrain's own choice (`WorldTerrainDef.roadStructures`); a plain colour stands in for a missing one.

import { BufferAttribute, BufferGeometry, Color, Matrix4, MeshBasicNodeMaterial, MeshStandardNodeMaterial, Sphere, Vector3, type Camera, type Material } from "three/webgpu";
import type { ActorId } from "../../core/index.ts";
import type { StructureMaterial } from "../../engine/procgen/structures/structureMesh.ts";
import type { RoadStructureBuild } from "../../engine/terrain/roadStructureMesh.ts";
import type { RoadStructureSet } from "../../engine/terrain/roadStructureSet.ts";
import type { WorldTerrainDocument } from "../../engine/terrain/terrainLoader.ts";
import type { TerrainLayerInput } from "../resources/terrains.ts";
import { MATERIAL_GROUND_BLEND_KEY, type GroundBlend } from "../materials/groundBlend.ts";
import { liftedRoadMaterial } from "../materials/roadLift.ts";
import { terrainLayerMeanColor, terrainPaintColors } from "../materials/terrainPaintColor.ts";
import type { WorldResources } from "../resources/worldResources.ts";
import type { InstanceBatch, InstancePart } from "./instanceBatches.ts";

/** From here on a cell draws its far model, metres to its bounds: the fold of a rail and a coping's joints are below a pixel. */
const FAR_FROM = 220;
/** A rail is less than half a pixel high from here on at 1080p: only walls are still drawn. */
const RAIL_TO = 800;
/** Changing back takes this much less, so a camera on the line does not flicker. */
const HYSTERESIS = 15;

const PLAIN: Record<Exclude<StructureMaterial, "dark" | "fill">, readonly [string, number, number]> = {
  stone: ["#8b857a", 0.9, 0], masonry: ["#9a948a", 0.9, 0], timber: ["#7a6448", 0.85, 0], post: ["#6b5840", 0.9, 0],
  steel: ["#9aa0a4", 0.5, 0.8], concrete: ["#a3a19b", 0.9, 0],
};
const RAILS: ReadonlySet<StructureMaterial> = new Set(["steel", "timber"]);
const GROUND_BLEND: GroundBlend = { enabled: true, height: 0.35, strength: 1, breakup: 0.5, normal: 0.6, mask: "vertex" };

export interface RoadStructureDrawing {
  readonly batches: readonly InstanceBatch[];
  readonly geometries: readonly BufferGeometry[];
  /** Its own copies of materials. */
  readonly materials: readonly Material[];
  readonly triangles: number;
  /** Shows each cell's near or far model for this camera. */
  updateDetail(camera: Camera | null, scale: number): void;
}

function plainMaterial(kind: StructureMaterial): Material {
  // A pipe's inside has no light of its own.
  if (kind === "dark") return new MeshBasicNodeMaterial({ color: new Color(0.004, 0.004, 0.004) });
  // The ground's own colour, by its vertices.
  if (kind === "fill") return new MeshStandardNodeMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  const [color, roughness, metalness] = PLAIN[kind];
  return new MeshStandardNodeMaterial({ color: new Color(color), roughness, metalness });
}

export async function createRoadStructures(
  { chunks }: RoadStructureBuild,
  set: RoadStructureSet | undefined,
  { resources, keys, centre, actor, batch, terrain, layers }: {
    readonly resources: WorldResources;
    /** The road set's cache uses. */
    readonly keys: string[];
    readonly centre: Matrix4;
    readonly actor: ActorId;
    readonly batch: (label: string) => InstanceBatch;
    /** The ground the structures were built on, with its paint, and how its layers look. */
    readonly terrain: WorldTerrainDocument;
    readonly layers: readonly TerrainLayerInput[];
  },
): Promise<RoadStructureDrawing> {
  const materials = new Map<string, Material>(), owned: Material[] = [], geometries: BufferGeometry[] = [];
  await Promise.all([...new Set(chunks.map(({ material }) => material))].map(async (kind) => {
    const id = set?.materials?.[kind];
    let source: Material | null = null;
    if (id) {
      keys.push(resources.materialKey(id));
      source = await resources.material(id).catch(() => null); // counted by the cache
    }
    const plain = source ? null : plainMaterial(kind);
    // It stands on the road's edge, which rises with distance.
    const own = liftedRoadMaterial((source ?? plain)!);
    plain?.dispose();
    if (!own) {
      materials.set(kind, source!);
      return;
    }
    const blended = chunks.some((chunk) => chunk.material === kind && chunk.attributes._groundblend);
    if (blended && !(own.userData[MATERIAL_GROUND_BLEND_KEY] as GroundBlend | undefined)?.enabled) {
      // The backfill continues the ground, so it takes the ground's relief too.
      own.userData[MATERIAL_GROUND_BLEND_KEY] = kind === "fill" ? { ...GROUND_BLEND, breakup: 0, normal: 1 } : { ...GROUND_BLEND };
    }
    materials.set(kind, own);
    owned.push(own);
  }));

  /** A cell's batches: `rail` is the part of its far model that ends first. */
  type Layer = "near" | "far" | "rail";
  const cells = new Map<string, Record<Layer, InstancePart[]>>();
  const centreAt = new Vector3().setFromMatrixPosition(centre).toArray();
  let triangles = 0, means: Color[] | null = null;
  for (const { cell, detail, material, attributes, indices } of chunks) {
    const geometry = new BufferGeometry();
    for (const [name, { size, values }] of Object.entries(attributes)) geometry.setAttribute(name, new BufferAttribute(values, size));
    if (material === "fill" && !set?.materials?.fill) {
      means ??= layers.map(terrainLayerMeanColor);
      geometry.setAttribute("color", new BufferAttribute(terrainPaintColors(terrain, means, attributes.position!.values, centreAt), 3));
    }
    geometry.setIndex(new BufferAttribute(indices, 1));
    geometry.name = `road ${material} ${cell} ${detail}`;
    geometries.push(geometry);
    if (detail === "near") triangles += indices.length / 3;
    let parts = cells.get(cell);
    if (!parts) cells.set(cell, (parts = { near: [], far: [], rail: [] }));
    parts[detail === "far" && RAILS.has(material) ? "rail" : detail].push({ geometry, material: materials.get(material)!, local: new Matrix4(), name: `${material}/${detail}` });
  }
  const switches: { layers: Partial<Record<Layer, InstanceBatch>>; bounds: Sphere; isFar: boolean }[] = [];
  const batches: InstanceBatch[] = [];
  for (const [cell, parts] of cells) {
    const layers: Partial<Record<Layer, InstanceBatch>> = {}, bounds = new Sphere().makeEmpty();
    for (const layer of ["near", "far", "rail"] as const) {
      if (!parts[layer].length) continue;
      const made = layers[layer] = batch(`structures ${cell} ${layer}`);
      made.set("structures", centre, null, actor);
      made.setParts(parts[layer]);
      batches.push(made);
    }
    for (const { geometry } of parts.near) {
      geometry.computeBoundingSphere();
      bounds.union(geometry.boundingSphere!);
    }
    switches.push({ layers, bounds: bounds.applyMatrix4(centre), isFar: false });
  }
  const eye = new Vector3();
  return {
    batches, geometries, triangles,
    materials: owned,
    updateDetail(camera, scale) {
      camera?.getWorldPosition(eye);
      for (const one of switches) {
        const { layers: { near, far, rail }, bounds } = one;
        const away = camera ? eye.distanceTo(bounds.center) - bounds.radius : 0;
        one.isFar = away > (FAR_FROM - (one.isFar ? HYSTERESIS : 0)) * scale;
        near?.setZoneMode(one.isFar ? "hidden" : "visible");
        far?.setZoneMode(one.isFar ? "visible" : "hidden");
        rail?.setZoneMode(one.isFar && away < RAIL_TO * scale ? "visible" : "hidden");
      }
    },
  };
}
