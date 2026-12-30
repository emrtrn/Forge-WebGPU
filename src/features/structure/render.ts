// Structure: render binding (buildings plan PB1, fences PB4). Every wall, flight and fence has measures of its own, so instancing would
// give each a draw per material. A cell's structures are merged instead, as a road's walls are: one geometry per
// material and cell of `STRUCTURE_CELL` metres (and zone, and shadow switch), drawn as one static batch.
//
// - The solids come from engine/procgen/structures/placedStructure.ts, at the actor's scale; vertices are written
//   around the cell's centre, so a far cell keeps its precision.
// - A structure that only moves inside its cell is written in place (the gizmo's drag). Any other change builds the
//   cell again; the drawn one stays until the new one is ready.
// - A merged geometry names its actors by triangle range (`tagPickPieces`): the editor picks and outlines one of them.
// - The earth behind a wall wears the terrain's own surface (materials/groundBlend.ts); where the surface cache has
//   none, a plain earth colour.
// - A fence is built in its style's materials (engine/procgen/structures/placedFence.ts), which are read first, in a
//   worker (render/sync/fenceGeometry.ts); a cell is drawn when all its fences are there. How worn
//   it is goes into its vertices, so worn and clean fences stay one draw. A fence whose style changes on disk is
//   drawn anew with the level, or when it is edited.

import { BufferAttribute, BufferGeometry, Color, Matrix3, Matrix4, MeshStandardNodeMaterial, Quaternion, Vector3, type Material } from "three/webgpu";
import { parseComponentTypeTag, type ActorId, type Vec3, type WorldActor } from "../../core/index.ts";
import {
  STRUCTURE_COLORS, buildPlacedStructure, placedFenceLine, placedStructureBounds, placedStructureKey, placedStructureOf, type PlacedStructure,
} from "../../engine/procgen/structures/placedStructure.ts";
import { buildFenceParts, loadFenceAssets, type FenceAssets, type FencePart } from "../../engine/procgen/structures/placedFence.ts";
import type { ZoneMode } from "../../render/gpu/gpuDrivenBatch.ts";
import { EDGE_ATTRIBUTE, mergedWear, WEAR_ATTRIBUTE } from "../../render/materials/placementColor.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import { MATERIAL_GROUND_BLEND_KEY, type GroundBlend } from "../../render/materials/groundBlend.ts";
import { cellSuffix, placementParts, zoneSuffix } from "../../render/sync/batchCells.ts";
import { createFenceBuilder } from "../../render/sync/fenceGeometry.ts";
import { changeInstances, createInstanceBatch, type InstanceBatch } from "../../render/sync/instanceBatches.ts";
import { tagPickPieces } from "../../render/sync/pickTags.ts";
import { defineRenderBinding } from "../../render/sync/renderBinding.ts";
import { createStreamedPlacements } from "../../render/sync/streamedPlacements.ts";
import { componentWorldMatrix } from "../../render/sync/transforms.ts";
import { transformZoneBox } from "../../engine/world/zones.ts";
import { Structure, type StructureData } from "./schema.ts";

/** Side of a merged cell, metres: a World Builder level's own cell, so one arrives whole. */
export const STRUCTURE_CELL = 128;
const EARTH_BLEND: GroundBlend = { enabled: true, height: 0.35, strength: 1, breakup: 0, normal: 1, mask: "vertex" };

interface EntryMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  /** More vertex data by attribute name; every mesh of one material has the same. */
  readonly data: Readonly<Record<string, { readonly array: Float32Array; readonly size: number }>>;
}

interface Entry {
  readonly id: string;
  readonly actor: ActorId;
  readonly structure: PlacedStructure;
  readonly wear: number;
  /** A fence is added when it is built (`fenced`). */
  parts: readonly { readonly material: string; readonly mesh: EntryMesh }[];
  fenced: "no" | "building" | "yes";
  /** The component's place without its scale. */
  readonly matrix: Matrix4;
}

/** Where an entry lies in a merged geometry. */
interface Range { readonly entry: Entry; readonly mesh: EntryMesh; readonly vertex: number; readonly index: number }

interface Drawn {
  readonly ids: ReadonlySet<string>;
  readonly batch: InstanceBatch;
  readonly geometries: readonly { readonly geometry: BufferGeometry; readonly ranges: readonly Range[]; readonly pieces: Map<ActorId, BufferGeometry> }[];
}

interface Cell {
  readonly key: string;
  readonly zone: string | null;
  readonly castShadow: boolean;
  readonly centre: Vector3;
  readonly entries: Map<string, Entry>;
  dirty: boolean;
  drawn: Drawn | null;
  next: Drawn | null;
  mode: ZoneMode;
  untrack: (() => void) | null;
}

const point = new Vector3(), turn = new Matrix3();
const verticesOf = (mesh: EntryMesh): number => mesh.positions.length / 3;

/** Writes one entry's vertices where its range is, around `centre`. */
function write(geometry: BufferGeometry, { entry: { matrix }, mesh, vertex }: Range, centre: Vector3): void {
  const position = geometry.attributes.position!, normal = geometry.attributes.normal!;
  turn.setFromMatrix4(matrix);
  for (let i = 0; i < verticesOf(mesh); i += 1) {
    point.fromArray(mesh.positions, i * 3).applyMatrix4(matrix).sub(centre);
    position.setXYZ(vertex + i, point.x, point.y, point.z);
    point.fromArray(mesh.normals, i * 3).applyMatrix3(turn);
    normal.setXYZ(vertex + i, point.x, point.y, point.z);
  }
}

function merge(ranges: readonly Range[], centre: Vector3): BufferGeometry {
  const last = ranges.at(-1)!;
  const vertices = last.vertex + verticesOf(last.mesh);
  const geometry = new BufferGeometry();
  const uv = new Float32Array(vertices * 2);
  const data = Object.entries(last.mesh.data).map(([name, { size }]) => ({ name, size, array: new Float32Array(vertices * size) }));
  const indices = new Uint32Array(last.index + last.mesh.indices.length);
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(vertices * 3), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(vertices * 3), 3));
  for (const range of ranges) {
    const { mesh, vertex, index } = range;
    uv.set(mesh.uvs, vertex * 2);
    for (const { name, size, array } of data) array.set(mesh.data[name]!.array, vertex * size);
    for (let i = 0; i < mesh.indices.length; i += 1) indices[index + i] = mesh.indices[i]! + vertex;
    write(geometry, range, centre);
  }
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  for (const { name, size, array } of data) geometry.setAttribute(name, new BufferAttribute(array, size));
  geometry.setIndex(new BufferAttribute(indices, 1));
  return geometry;
}

/** One entry's own triangles, copied out for the outline and the bounds. */
function pieceOf(geometry: BufferGeometry, ranges: readonly Range[]): BufferGeometry {
  const positions: number[] = [], indices: number[] = [];
  const all = geometry.attributes.position!.array;
  for (const { mesh, vertex } of ranges) {
    const base = positions.length / 3;
    for (let i = vertex * 3; i < (vertex + verticesOf(mesh)) * 3; i += 1) positions.push(all[i]!);
    for (const index of mesh.indices) indices.push(base + index);
  }
  const piece = new BufferGeometry();
  piece.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  piece.setIndex(indices);
  return piece;
}

export default defineRenderBinding({
  feature: "forge.structure",
  create(ctx) {
    const cells = new Map<string, Cell>();
    /** Entry id -> its cell. */
    const cellOf = new Map<string, Cell>();
    const matrix = new Matrix4(), position = new Vector3(), rotation = new Quaternion(), scale = new Vector3(), ONE = new Vector3(1, 1, 1);
    let disposed = false;

    // The few materials structures use, held for the binding's life: an asset or a plain colour by its key.
    const materials = new Map<string, Material | Promise<void>>();
    const keys: string[] = [], owned: Material[] = [];
    const plain = (key: string, color: string): Material => {
      const material = new MeshStandardNodeMaterial({ color: new Color(color), roughness: 0.95, metalness: 0 });
      if (key === "earth") material.userData[MATERIAL_GROUND_BLEND_KEY] = { ...EARTH_BLEND };
      owned.push(material);
      return material;
    };
    /** The material, once it is loaded. */
    const materialOf = (key: string): Material | null => {
      const known = materials.get(key);
      if (known) return known instanceof Promise ? null : known;
      if (key === "stone" || key === "cap" || key === "earth" || key === "fence") {
        const made = plain(key, STRUCTURE_COLORS[key]);
        materials.set(key, made);
        return made;
      }
      const id = key.slice(key.indexOf(" ") + 1);
      keys.push(ctx.resources.materialKey(id));
      materials.set(key, ctx.resources.material(id).then(
        (material) => { if (!disposed) materials.set(key, material); },
        // Counted and reported by the cache.
        () => { if (!disposed) materials.set(key, plain(key, STRUCTURE_COLORS[key.startsWith("cap") ? "cap" : key.startsWith("fence") ? "fence" : "stone"])); },
      ));
      return null;
    };

    const styles = new Map<string, FenceAssets | null | Promise<void>>();
    /** A fence style, once it is read; null for one that cannot be. */
    const styleOf = (id: string): FenceAssets | null | undefined => {
      const known = styles.get(id);
      if (known !== undefined) return known instanceof Promise ? undefined : known;
      const json = (guid: string): Promise<unknown> => { keys.push(resourceKey.json(guid)); return ctx.resources.json(guid); };
      // Counted and reported by the cache.
      styles.set(id, loadFenceAssets(id, json).catch(() => null).then((assets) => { if (!disposed) styles.set(id, assets); }));
      return undefined;
    };
    const fences = createFenceBuilder();
    const addFence = (entry: Entry, parts: readonly FencePart[]): void => {
      entry.fenced = "yes";
      entry.parts = [...entry.parts, ...parts.filter(({ indices }) => indices.length > 0).map(({ material, positions, normals, uvs, indices, edges, wear, tint }): Entry["parts"][number] => ({
        // Geometry with wear data and without does not merge.
        material: material ? `fence${edges && wear ? "+" : ""} ${material}` : "fence",
        mesh: { positions, normals, uvs, indices, data: edges && wear ? {
          [EDGE_ATTRIBUTE]: { array: edges, size: 4 }, [WEAR_ATTRIBUTE]: { array: mergedWear(wear, tint, entry.wear), size: 4 },
        } : {} },
      }))];
    };
    /** Whether the entry has its fence; asks for it once. */
    const complete = (entry: Entry): boolean => {
      if (entry.fenced !== "no") return entry.fenced === "yes";
      const line = placedFenceLine(entry.structure), style = entry.structure.fence;
      const assets = line && style ? styleOf(style) : null;
      if (assets === undefined) return false;
      entry.fenced = "building";
      if (line && assets) fences.build(line, assets, () => cellOf.get(entry.id)?.entries.get(entry.id) === entry, (parts) => addFence(entry, parts));
      else addFence(entry, line ? buildFenceParts(line, null) : []);
      return (entry as Entry).fenced === "yes";
    };

    const structuresOf = (actor: WorldActor) =>
      Object.entries(actor.components).filter(([, component]) => parseComponentTypeTag(component.type)?.name === Structure.name);

    /** The component's measures and its place; `matrix` is left without a scale. */
    const placeOf = (actor: WorldActor, key: string, data: StructureData): PlacedStructure => {
      componentWorldMatrix(ctx.world, actor, key, matrix);
      matrix.decompose(position, rotation, scale);
      matrix.compose(position, rotation, ONE);
      return placedStructureOf(data as unknown as Record<string, unknown>, scale.toArray() as Vec3);
    };
    const assignmentFor = (data: StructureData, structure: PlacedStructure) => {
      const zone = ctx.zones ? ctx.zones.zoneOf(transformZoneBox(placedStructureBounds(structure), matrix.elements)) : null;
      return { key: `${data.castShadow ? "cast" : "none"}${cellSuffix(matrix, STRUCTURE_CELL)}${zoneSuffix(zone)}`, zone };
    };

    const discard = (drawn: Drawn | null): void => {
      if (!drawn) return;
      drawn.batch.dispose();
      for (const { geometry, pieces } of drawn.geometries) {
        geometry.dispose();
        for (const piece of pieces.values()) piece.dispose();
      }
    };
    const disposeCell = (cell: Cell): void => {
      cells.delete(cell.key);
      cell.untrack?.();
      discard(cell.drawn);
      discard(cell.next);
      cell.drawn = cell.next = null;
    };

    const cellFor = (key: string, zone: string | null, castShadow: boolean): Cell => {
      const existing = cells.get(key);
      if (existing) return existing;
      const middle = (value: number): number => (Math.floor(value / STRUCTURE_CELL) + 0.5) * STRUCTURE_CELL;
      const cell: Cell = {
        key, zone, castShadow, centre: new Vector3(middle(matrix.elements[12]!), Math.round(matrix.elements[13]!), middle(matrix.elements[14]!)),
        entries: new Map(), dirty: false, drawn: null, next: null, mode: "visible", untrack: null,
      };
      cells.set(key, cell);
      if (zone !== null && ctx.zones) {
        cell.untrack = ctx.zones.track(zone, {
          get zoneMode() { return cell.mode; },
          setZoneMode(mode) {
            cell.mode = mode;
            cell.drawn?.batch.setZoneMode(mode);
            cell.next?.batch.setZoneMode(mode);
          },
        });
      }
      return cell;
    };

    /** The cell's geometry and batch, when its materials are there; null while one loads. */
    const build = (cell: Cell): Drawn | null => {
      // Every one asks for its style, so they are read together.
      if ([...cell.entries.values()].map(complete).includes(false)) return null;
      const byMaterial = new Map<string, Range[]>();
      for (const entry of cell.entries.values()) {
        for (const { material, mesh } of entry.parts) {
          let ranges = byMaterial.get(material);
          if (!ranges) byMaterial.set(material, (ranges = []));
          const last = ranges.at(-1);
          ranges.push({ entry, mesh, vertex: last ? last.vertex + verticesOf(last.mesh) : 0, index: last ? last.index + last.mesh.indices.length : 0 });
        }
      }
      const sources = [...byMaterial.keys()].map(materialOf);
      if (sources.includes(null)) return null;
      const geometries = [...byMaterial].map(([material, ranges]) => {
        const geometry = merge(ranges, cell.centre), pieces = new Map<ActorId, BufferGeometry>();
        geometry.name = `structure ${material} ${cell.key}`;
        const starts = ranges.map(({ index }) => index);
        const byActor = new Map<ActorId, Range[]>();
        for (const range of ranges) byActor.set(range.entry.actor, [...(byActor.get(range.entry.actor) ?? []), range]);
        tagPickPieces(geometry, {
          actors: [...byActor.keys()],
          actorOfFace(face) {
            let low = 0, high = starts.length - 1;
            while (low < high) {
              const middle = (low + high + 1) >> 1;
              if (starts[middle]! <= face * 3) low = middle;
              else high = middle - 1;
            }
            return ranges[low]?.entry.actor ?? null;
          },
          geometryOf(actor) {
            const own = byActor.get(actor);
            if (!own) return null;
            let piece = pieces.get(actor);
            if (!piece) pieces.set(actor, (piece = pieceOf(geometry, own)));
            return piece;
          },
        });
        return { geometry, ranges, pieces };
      });
      const batch = createInstanceBatch({
        name: `structure/${cell.key}`, source: "structure", parent: ctx.root, castShadow: cell.castShadow, singlePlacement: true,
        // The merged geometry names its actors itself.
        pick: false,
        ...(ctx.prepare ? { prepare: ctx.prepare } : {}),
        ...(ctx.precipitationCover ? { precipitationCover: true, coverChanged: () => ctx.precipitationCover!.invalidate() } : {}),
        ...(ctx.surfaceWeather ? { weather: ctx.surfaceWeather } : {}),
        ...(ctx.snowCaps ? { snowCaps: ctx.snowCaps } : {}),
        ...(ctx.gpuDriven?.instancedCasters ? { shadowCasters: ctx.gpuDriven.instancedCasters } : {}),
      });
      batch.setZoneMode(cell.mode);
      batch.set("cell", new Matrix4().setPosition(cell.centre), null, cell.entries.values().next().value!.actor);
      batch.setParts(geometries.map(({ geometry }, i) => ({ geometry, material: sources[i]!, local: new Matrix4(), name: [...byMaterial.keys()][i]! })));
      batch.flush();
      return { ids: new Set(cell.entries.keys()), batch, geometries };
    };

    const attach = (actor: WorldActor, key: string, data: StructureData, zone: string | null, cellKey: string): void => {
      const id = `${actor.id}/${key}`;
      const structure = placeOf(ctx.world.actor(actor.id) ?? actor, key, data);
      const keyOf = { stone: data.material ? `stone ${data.material}` : "stone", masonry: data.capMaterial ? `cap ${data.capMaterial}` : "cap", fill: "earth" } as Record<string, string>;
      const cell = cellFor(cellKey, zone, data.castShadow);
      cell.entries.set(id, {
        id, actor: actor.id, structure, matrix: matrix.clone(), wear: data.wear, fenced: "no",
        parts: buildPlacedStructure(structure).parts.filter(({ indices }) => indices.length > 0).map(({ material, positions, normals, uvs, indices, groundBlend }) => ({
          material: keyOf[material]!, mesh: { positions, normals, uvs, indices, data: material === "fill" ? { _groundblend: { array: groundBlend, size: 1 } } : {} } as EntryMesh,
        })),
      });
      cell.dirty = true;
      cellOf.set(id, cell);
    };
    const placements = createStreamedPlacements(ctx.zones, (id) => {
      const cell = cellOf.get(id);
      if (!cell) return;
      cellOf.delete(id);
      cell.entries.delete(id);
      // An emptied cell goes with the next frame: a change takes its structure out and puts it back.
      cell.dirty = true;
    });
    const add = (actor: WorldActor, key: string, data: StructureData): void => {
      const id = `${actor.id}/${key}`;
      const assignment = assignmentFor(data, placeOf(actor, key, data));
      placements.set(id, actor.id, assignment, () => attach(actor, key, data, assignment.zone, assignment.key),
        () => { const drawn = cellOf.get(id)?.drawn; return drawn?.ids.has(id) === true && drawn.batch.ready; });
    };
    const added = (actors: readonly WorldActor[]): void => {
      for (const actor of actors) for (const [key, component] of structuresOf(actor)) add(actor, key, component as unknown as StructureData);
    };
    const removed = (actors: readonly WorldActor[]): void => {
      for (const actor of actors) for (const [key] of structuresOf(actor)) placements.remove(`${actor.id}/${key}`);
    };
    const move = (actor: WorldActor): void => {
      for (const [key, component] of structuresOf(actor)) {
        const id = `${actor.id}/${key}`, data = component as unknown as StructureData;
        const structure = placeOf(actor, key, data);
        const cell = cellOf.get(id), entry = cell?.entries.get(id);
        if (!placements.matches(id, assignmentFor(data, structure)) || (entry && (entry.wear !== data.wear || placedStructureKey(entry.structure) !== placedStructureKey(structure)))) {
          add(actor, key, data);
          continue;
        }
        if (!cell || !entry) continue;
        entry.matrix.copy(matrix);
        for (const drawn of [cell.drawn, cell.next]) {
          if (!drawn) continue;
          for (const { geometry, ranges, pieces } of drawn.geometries) {
            // A cell waiting to be built again may still draw an older entry of this id.
            const own = ranges.filter((range) => range.entry === entry);
            if (own.length === 0) continue;
            for (const range of own) write(geometry, range, cell.centre);
            geometry.attributes.position!.needsUpdate = geometry.attributes.normal!.needsUpdate = true;
            geometry.computeBoundingSphere();
            geometry.computeBoundingBox();
            pieces.get(actor.id)?.dispose();
            pieces.delete(actor.id);
          }
          drawn.batch.move("cell", new Matrix4().setPosition(cell.centre));
          drawn.batch.flush();
        }
      }
    };

    // The zone set changed: structures whose zone changed move to another cell.
    const unsubscribe = ctx.zones?.onChange(() => {
      for (const id of [...placements.ids()]) {
        const [actorId, key] = placementParts(id);
        const actor = ctx.world.actor(actorId), data = actor?.components[key] as unknown as StructureData | undefined;
        if (actor && data && !placements.matches(id, assignmentFor(data, placeOf(actor, key, data)))) add(actor, key, data);
      }
    });

    return {
      isActorReady: placements.isActorReady,
      actorsAdded: added,
      actorsRemoved: removed,
      actorsChanged(changes) {
        changeInstances(changes, { move, removed, added });
      },
      sync() {
        for (const cell of [...cells.values()]) {
          if (cell.entries.size === 0) { disposeCell(cell); continue; }
          if (cell.next?.batch.ready) {
            discard(cell.drawn);
            cell.drawn = cell.next;
            cell.next = null;
          }
          if (!cell.dirty || cell.next) continue;
          const next = build(cell);
          if (!next) continue;
          cell.dirty = false;
          // Without a warm-up it is ready at once.
          if (next.batch.ready) {
            discard(cell.drawn);
            cell.drawn = next;
          } else cell.next = next;
        }
      },
      dispose() {
        disposed = true;
        fences.dispose();
        unsubscribe?.();
        placements.dispose();
        for (const cell of [...cells.values()]) disposeCell(cell);
        for (const material of owned) material.dispose();
        for (const key of keys) ctx.resources.release(key);
        cellOf.clear();
      },
    };
  },
});
