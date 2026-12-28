// Foliage prototypes with interchangeable shading share one instance store and
// one cull per view. The compute pass writes member/LOD lists; firstInstance
// points each draw at its own list. A mesh submits the live offsets of one
// surface. Opaque foliage can submit several LODs together, nearest first.
// Surface pools are shared by all views. Rebuilding a pool swaps its geometry
// wrappers, keeping the materials and compute nodes that are already warm.

import {
  Color, Euler, IndirectStorageBufferAttribute, LessEqualDepth, Mesh, MeshStandardMaterial, NormalBlending,
  StorageBufferAttribute, Vector2, Vector3, Vector4,
  type ComputeNode, type Node, type NodeMaterial, type Object3D, type WebGPURenderer,
} from "three/webgpu";
import {
  Fn, If, Return, atomicAdd, atomicStore, bool, cameraViewMatrix, context, distance, dot, float,
  instanceIndex, length, mat3, max, modelNormalMatrix, modelPosition, modelViewPosition, modelWorldMatrix,
  modelWorldMatrixInverse, overrideNodes, positionLocal, select, smoothstep, storage, uint, uniform,
  varying, vec4, velocity,
} from "three/tsl";
import { SCENE_SOURCE_KEY } from "../../engine/perf/sceneCost.ts";
import { MAX_INSTANCE_LODS, NO_CULL_DISTANCE } from "../../engine/world/instanceCulling.ts";
import { CASTER_FADE_START } from "../../engine/world/shadowCasters.ts";
import {
  ARGS, MAIN_VIEW_LAYER, MAX_CAMERA_VIEWS, MAX_COVER_VIEWS, MAX_SHADOW_VIEWS, cloneNodeMaterial,
  depthOnlyView, drawPasses, guardedCullDispatch, lodHasRange, maskWithFade, partDraws, shadingRole, shadowViewLayer, viewLodStarts,
  type Draw, type GpuCullView, type GpuDrivenBatch, type GpuDrivenBatchOptions, type ReadiedViews, type ZoneMode,
} from "./gpuDrivenBatch.ts";
import { MAX_ZONE_SLOTS, ZONE_MASK_WORDS, ZONE_SLOT_BITS, createGpuInstances } from "./gpuInstances.ts";
import {
  buildGeometryPool, describeGroupPiece, disposeGeometryPool, disposePoolGeometry, geometryForPool, groupSurfaceKey,
  type GroupGeometryPiece, type GroupGeometryPool,
} from "./groupGeometry.ts";
import { MAX_GROUP_MEMBERS, MAX_GROUP_ROWS, MEMBER_VECTORS, createMemberInstances, writeMemberTable, type MemberTableEntry } from "./groupMembers.ts";
import { applyGpuInstanceShading } from "./instanceShading.ts";
import { occupiedLods } from "./instanceTiles.ts";
import { CullViewBuffers } from "./cullViewBuffers.ts";
import { PREWARM_SHADOW_VIEWS } from "./prewarmBatch.ts";

const COUNTERS = MAX_GROUP_MEMBERS * MAX_INSTANCE_LODS;
const ALL_LODS = -1;
const MAX_VIEWS = 1 + MAX_SHADOW_VIEWS + MAX_CAMERA_VIEWS + MAX_COVER_VIEWS;
const ARGS_BYTES = ARGS * Uint32Array.BYTES_PER_ELEMENT;
const MEMBER_FLOATS = MEMBER_VECTORS * 4;

type ViewKey = Pick<GpuCullView, "role" | "layer">;
type GroupOptions = Pick<GpuDrivenBatchOptions,
  "group" | "name" | "parent" | "distanceMode" | "castShadow" | "precipitationCover" | "staggeredFade" |
  "source" | "lodOrder" | "combineOpaqueLods" | "zoneMasks" | "capacity" | "instanceShading">;

interface Member extends MemberTableEntry {
  readonly id: number;
  readonly options: GpuDrivenBatchOptions;
  readonly instances: GpuDrivenBatch["instances"];
  readonly batch: GpuDrivenBatch;
  rows: readonly Row[];
  distances: MemberTableEntry["distances"];
  mode: ZoneMode;
  ready: boolean;
  started: boolean;
  lastDraws: number;
}

interface Row extends Draw {
  readonly litSlot: number;
  readonly member: Member;
  readonly piece: GroupGeometryPiece;
  readonly key: string;
  readonly passes: number;
  index: number;
}

interface Surface {
  pool: GroupGeometryPool;
  rows: readonly Row[];
}

interface SurfaceMesh {
  readonly mesh: Mesh<ReturnType<typeof geometryForPool>, NodeMaterial>;
  readonly offsets: number[];
  rows: readonly Row[];
  held: boolean;
  warmed: boolean;
}

interface View extends ViewKey {
  readonly counters: StorageBufferAttribute;
  readonly args: IndirectStorageBufferAttribute;
  readonly casterRadii: Vector4;
  readonly casterEnds: Vector3;
  readonly slots: Map<Surface, Map<number, SurfaceMesh>>;
  readonly occupied: Uint8Array;
  readonly dispatches: readonly [ComputeNode, ComputeNode, ComputeNode];
  readonly materialOf: (row: Row) => NodeMaterial;
  readonly rebind: () => void;
  readonly disposeVisible: () => void;
  drawnMembers: number;
  culled: boolean;
  compiling: boolean;
}

export interface GpuDrivenGroup {
  readonly name: string;
  readonly parent: Object3D;
  readonly batches: readonly GpuDrivenBatch[];
  readonly cameraRevision: number;
  readonly lastDraws: number;
  readonly objects: number;
  canAdd(options: GpuDrivenBatchOptions, rows: readonly Draw[]): boolean;
  add(options: GpuDrivenBatchOptions, rows: readonly Draw[]): GpuDrivenBatch;
  sync(): void;
  prepare(views: readonly GpuCullView[]): readonly ComputeNode[];
  readyViews(views: readonly ViewKey[]): ReadiedViews;
  dispose(): void;
}

export function groupDraws(options: GpuDrivenBatchOptions): Draw[] {
  return options.lods.flatMap((parts, lod) => parts.flatMap((part) => partDraws(lod, part)));
}

// Generated grass GLBs repeat the same untextured standard material for every
// prototype and LOD. Compare the exact inputs copied to the view's clone.
// Custom nodes, textures, callbacks and nonstandard state keep their own key.
function surfaceMaterialId(material: Draw["material"]): string {
  if (Object.getPrototypeOf(material) !== MeshStandardMaterial.prototype || material.transparent ||
    (material.name !== "Grass" && material.name !== "GrassBase")) return material.uuid;
  const inputs: unknown[] = [];
  for (const [key, value] of Object.entries(material)) {
    if (key === "uuid" || key === "_listeners") continue;
    if (value instanceof Color || value instanceof Euler || value instanceof Vector2) inputs.push(key, value.toArray());
    else if (key === "defines" || key === "userData") {
      if (!value || typeof value !== "object" || Object.values(value).some(item => typeof item !== "string")) return material.uuid;
      inputs.push(key, value);
    } else if (value === null || typeof value === "boolean" || typeof value === "string" || Number.isFinite(value)) inputs.push(key, value);
    else return material.uuid;
  }
  return JSON.stringify(inputs);
}

export function createGpuDrivenGroup(renderer: WebGPURenderer, {
  group: name, name: firstName, parent, distanceMode, castShadow, precipitationCover, staggeredFade,
  source, lodOrder, combineOpaqueLods = false, zoneMasks, capacity, instanceShading,
}: GroupOptions, sharedViews?: CullViewBuffers): GpuDrivenGroup {
  const cullViews = sharedViews ?? new CullViewBuffers();
  const members = Array<Member | undefined>(MAX_GROUP_MEMBERS).fill(undefined);
  const instances = createGpuInstances(capacity, staggeredFade, false);
  const tableData = new Float32Array(MAX_GROUP_MEMBERS * MEMBER_FLOATS);
  const nextTable = new Float32Array(tableData.length);
  const memberTable = new StorageBufferAttribute(tableData, 4);
  const rowData = new Uint32Array(MAX_GROUP_ROWS);
  const rowOf = new StorageBufferAttribute(rowData, 1);
  const instanceCount = uniform(0, "uint"), rowCount = uniform(0, "uint");
  const surfaces = new Map<string, Surface>();
  const views = new Map<string, View>();
  let prepared: View[] = [];
  let totalRows = 0;
  let dirty = false, tableDirty = false, closed = false;
  let cameraRevision = 0, lastDraws = 0;
  let busy = 0, idle: Promise<void> | undefined, resume: (() => void) | undefined;

  // Geometry and materials can be in the host's queue before compileAsync starts.
  const hold = (): (() => void) => {
    if (busy++ === 0) idle = new Promise<void>((resolve) => { resume = resolve; });
    return () => {
      if (--busy !== 0) return;
      idle = undefined;
      resume?.();
      if (closed) releaseGroup();
      else sync();
    };
  };

  const makeView = ({ role, layer }: ViewKey): View => {
    const shadow = depthOnlyView(role);
    const { planes: planesNode, origin: cullOrigin, lodDistance, renderOrigin: originNode } = cullViews.read(layer);
    const casterRadii = new Vector4(), radiiNode = uniform(casterRadii);
    const casterEnds = new Vector3(), endsNode = uniform(casterEnds);
    const counters = new StorageBufferAttribute(new Uint32Array(COUNTERS), 1);
    const args = new IndirectStorageBufferAttribute(new Uint32Array(MAX_GROUP_ROWS * ARGS), 1);
    let visible = new StorageBufferAttribute(new Uint32Array(instances.capacity * MAX_INSTANCE_LODS), 1);
    let generation = instances.generation;
    const matrixRead = storage(instances.matrixBuffer, "mat4", instances.capacity).toReadOnly();
    const extraRead = storage(instances.extraBuffer, "vec4", instances.capacity).toReadOnly();
    const visibleRead = storage(visible, "uint", visible.count).toReadOnly();
    const matrixCull = storage(instances.matrixBuffer, "mat4", instances.capacity).toReadOnly();
    const extraCull = storage(instances.extraBuffer, "vec4", instances.capacity).toReadOnly();
    const visibleWrite = storage(visible, "uint", visible.count);
    const table = storage(memberTable, "vec4", memberTable.count).toReadOnly();
    const masks = zoneMasks ? storage(zoneMasks, "uint", ZONE_MASK_WORDS * 2).toReadOnly() : null;
    const atomic = storage(counters, "uint", COUNTERS).toAtomic();
    const counts = storage(counters, "uint", COUNTERS).toReadOnly();
    const rows = storage(rowOf, "uint", MAX_GROUP_ROWS).toReadOnly();
    const argsWrite = storage(args, "uint", MAX_GROUP_ROWS * ARGS);
    const memberVector = (id: Node<"uint">, field: number) => table.element(id.mul(uint(MEMBER_VECTORS)).add(uint(field)));
    const memberId = (packed: Node<"float">) => uint(packed).shiftRight(uint(ZONE_SLOT_BITS));
    const measure = (matrix: Node<"mat4">, eye: Node<"vec3">) => {
      const scale = max(max(length(matrix.mul(vec4(1, 0, 0, 0)).xyz), length(matrix.mul(vec4(0, 1, 0, 0)).xyz)), length(matrix.mul(vec4(0, 0, 1, 0)).xyz));
      const at = matrix.mul(vec4(0, 0, 0, 1)).xyz;
      const raw = distance(at, eye);
      return { at, scale, measured: distanceMode === "scaled" ? raw.div(max(scale, 1e-6)) : raw };
    };
    const reset = guardedCullDispatch(Fn(() => {
      If(instanceIndex.lessThan(uint(COUNTERS)), () => { atomicStore(atomic.element(instanceIndex), uint(0)); });
    })(), COUNTERS);
    const cull = guardedCullDispatch(Fn(() => {
      If(instanceIndex.greaterThanEqual(instanceCount), () => { Return(); });
      const matrix = matrixCull.element(instanceIndex).toVar();
      const extra = extraCull.element(instanceIndex).toVar();
      const id = memberId(extra.z).toVar();
      const bounds = memberVector(id, 0).toVar();
      const nearLods = memberVector(id, 1).toVar();
      const shadowLods = memberVector(id, 2).toVar();
      const { scale, measured } = measure(matrix, cullOrigin);
      const radius = bounds.w.mul(scale).toVar();
      if (shadow) If(radius.lessThan(radiiNode.x), () => { Return(); });
      const center = matrix.mul(vec4(bounds.xyz, 1)).xyz.toVar();
      const reach = radius.negate().toVar();
      let inside: Node<"bool"> = bool(true);
      for (let plane = 0; plane < 6; plane += 1) {
        const p = planesNode.element(plane);
        inside = inside.and(dot(p.xyz, center).add(p.w).greaterThanEqual(reach));
      }
      const d = measured.toVar();
      const end = staggeredFade ? nearLods.w.sub(extra.w.mul(shadowLods.w)) : nearLods.w;
      let keep: Node<"bool"> = inside.and(d.lessThan(end));
      if (masks) {
        const zone = uint(extra.z).bitAnd(uint(MAX_ZONE_SLOTS - 1)).toVar();
        const word = masks.element(zone.shiftRight(uint(5)).add(uint(shadow ? ZONE_MASK_WORDS : 0)));
        keep = keep.and(word.shiftRight(zone.bitAnd(uint(31))).bitAnd(uint(1)).equal(uint(1)));
      }
      If(keep, () => {
        const starts = shadow ? shadowLods : nearLods;
        const lodAt = d.mul(lodDistance);
        const lod = select(lodAt.greaterThanEqual(starts.x), uint(1), uint(0))
          .add(select(lodAt.greaterThanEqual(starts.y), uint(1), uint(0)))
          .add(select(lodAt.greaterThanEqual(starts.z), uint(1), uint(0))).toVar();
        const range = memberVector(id, 3).toVar();
        const slot = atomicAdd(atomic.element(id.mul(uint(MAX_INSTANCE_LODS)).add(lod)), uint(1));
        visibleWrite.element(uint(range.z).add(lod.mul(uint(range.w))).add(slot)).assign(instanceIndex);
      });
    })(), instances.count);
    const writeArgs = guardedCullDispatch(Fn(() => {
      If(instanceIndex.lessThan(rowCount), () => {
        const row = rows.element(instanceIndex).toVar();
        const lod = row.mod(uint(MAX_INSTANCE_LODS));
        const range = memberVector(row.div(uint(MAX_INSTANCE_LODS)), 3).toVar();
        const at = instanceIndex.mul(uint(ARGS));
        argsWrite.element(at.add(uint(1))).assign(counts.element(row));
        argsWrite.element(at.add(uint(4))).assign(uint(range.z).add(lod.mul(uint(range.w))));
      });
    })(), rowCount.value);

    const materialOf = (row: Row): NodeMaterial => {
      const material = cloneNodeMaterial(renderer, row.material, firstName);
      // firstInstance already points at this row's visible list. The slot is flat in the fragment stage.
      const slot = varying(visibleRead.element(instanceIndex), "vForgeGpuInstance");
      const instance = matrixRead.element(slot);
      const localMatrix = row.piece.local;
      const world = instance.mul(uniform(localMatrix.clone()));
      const placement = measure(instance, originNode);
      const extra = extraRead.element(slot);
      const id = memberId(extra.z);
      const fade = memberVector(id, 3);
      const fadeEnd = memberVector(id, 1).w;
      if (instanceShading) {
        applyGpuInstanceShading(instanceShading, material, shadingRole(role), {
          instance, world, scale: placement.scale, extraY: extra.y, partLocal: localMatrix, fadeEnd,
          ...(row.member.options.groundTintHeight === undefined ? {} : { groundTintHeight: fade.y }),
        });
      }
      if (shadow) {
        const local = (material.castShadowPositionNode as Node<"vec3"> | null) ?? (material.positionNode as Node<"vec3"> | null) ?? positionLocal;
        material.castShadowPositionNode = modelWorldMatrixInverse.mul(world.mul(vec4(local, 1))).xyz;
      } else {
        const worldPosition = world.mul(vec4(0, 0, 0, 1)).xyz;
        material.contextNode = context(overrideNodes([
          [modelWorldMatrix, world],
          [modelWorldMatrixInverse, world.inverse()],
          [modelNormalMatrix, mat3(world).inverse().transpose()],
          [modelPosition, worldPosition],
          [modelViewPosition, cameraViewMatrix.mul(vec4(worldPosition, 1)).xyz],
          [velocity.previousModelWorldMatrix, world],
        ]), (material.contextNode as unknown as { getFlowContextData(): Record<string, unknown> } | null)?.getFlowContextData() ?? {});
      }
      const fadeDistance = staggeredFade ? placement.measured.add(extra.w.mul(memberVector(id, 2).w)) : placement.measured;
      let opacity = float(1).sub(smoothstep(fade.x, fadeEnd, fadeDistance)).mul(extra.x);
      if (shadow) {
        const radius = memberVector(id, 0).w.mul(placement.scale);
        const end = select(radius.lessThan(radiiNode.y), endsNode.x,
          select(radius.lessThan(radiiNode.z), endsNode.y, select(radius.lessThan(radiiNode.w), endsNode.z, float(NO_CULL_DISTANCE))));
        opacity = opacity.mul(float(1).sub(smoothstep(end.mul(CASTER_FADE_START), end, distance(placement.at, originNode))));
      }
      maskWithFade(material, varying(opacity, "vForgeGpuFade"));
      return material;
    };
    const view: View = {
      role, layer, counters, args, casterRadii, casterEnds, materialOf, dispatches: [reset, cull, writeArgs],
      slots: new Map(), occupied: new Uint8Array(MAX_GROUP_MEMBERS), drawnMembers: 0, culled: false, compiling: false,
      rebind() {
        if (generation === instances.generation) return;
        visible.dispose();
        visible = new StorageBufferAttribute(new Uint32Array(instances.capacity * MAX_INSTANCE_LODS), 1);
        const point = (nodes: { value: unknown; bufferCount: number }[], buffer: StorageBufferAttribute) => {
          for (const node of nodes) { node.value = buffer; node.bufferCount = buffer.count; }
        };
        point([matrixRead, matrixCull], instances.matrixBuffer);
        point([extraRead, extraCull], instances.extraBuffer);
        point([visibleRead, visibleWrite], visible);
        generation = instances.generation;
        view.culled = false;
      },
      disposeVisible() { visible.dispose(); },
    };
    return view;
  };

  const entriesOf = (view: View): SurfaceMesh[] => [...view.slots.values()].flatMap((slots) => [...slots.values()]);
  const dropMesh = ({ mesh }: SurfaceMesh): void => {
    mesh.removeFromParent();
    disposePoolGeometry(renderer, mesh.geometry);
  };
  const dropSurface = (slots: Map<number, SurfaceMesh>): void => {
    slots.values().next().value?.mesh.material.dispose();
    for (const entry of slots.values()) dropMesh(entry);
  };
  const syncView = (view: View, changedPools: ReadonlySet<Surface>): void => {
    const depthOnly = depthOnlyView(view.role);
    const live = new Set(surfaces.values());
    const args = view.args.array as Uint32Array;
    view.dispatches[2].dispatchSize = Math.max(1, rowCount.value);
    args.fill(0);
    for (const [surface, slots] of view.slots) {
      if (live.has(surface)) continue;
      dropSurface(slots);
      view.slots.delete(surface);
    }
    for (const surface of live) {
      const byLod = new Map<number, Row[]>();
      for (const row of surface.rows) {
        const lod = depthOnly ? ALL_LODS : row.litSlot;
        const list = byLod.get(lod) ?? [];
        list.push(row);
        byLod.set(lod, list);
        const at = row.index * ARGS;
        const piece = surface.pool.pieces.get(row.piece.key)!;
        args[at] = row.count;
        args[at + 2] = piece.firstIndex + row.start;
        args[at + 3] = piece.baseVertex;
      }
      const slots = view.slots.get(surface) ?? new Map<number, SurfaceMesh>();
      view.slots.set(surface, slots);
      // The surface key already includes the source material, local matrix
      // and vertex layout. firstInstance selects the LOD's visible list, so
      // all levels of this surface can share the view's shading graph.
      const material = slots.values().next().value?.mesh.material ?? view.materialOf(surface.rows[0]!);
      for (const [lod, entry] of slots) {
        if (byLod.has(lod)) continue;
        dropMesh(entry);
        slots.delete(lod);
      }
      for (const [lod, rows] of byLod) {
        // Sort only on topology changes. The indirect arguments still belong to
        // the original member and LOD, even when a level drops out of view.
        if (!depthOnly && lod === ALL_LODS) rows.sort((a, b) => a.lod - b.lod);
        const current = slots.get(lod);
        if (current) {
          current.rows = rows;
          if (changedPools.has(surface)) {
            const old = current.mesh.geometry;
            current.mesh.geometry = geometryForPool(surface.pool).setIndirect(view.args, current.offsets);
            disposePoolGeometry(renderer, old);
          }
          continue;
        }
        const row = rows[0]!;
        const offsets: number[] = [];
        const mesh = new Mesh(geometryForPool(surface.pool).setIndirect(view.args, offsets), material);
        mesh.name = `${firstName}/${view.role}${view.layer}/lod${lod}/${row.part.name}`;
        mesh.visible = false;
        mesh.frustumCulled = false;
        mesh.castShadow = depthOnly;
        mesh.receiveShadow = !depthOnly;
        mesh.matrixAutoUpdate = false;
        mesh.layers.set(view.layer);
        if (!depthOnly) mesh.renderOrder = lodOrder?.[row.lod] ?? 0;
        if (source !== undefined) mesh.userData[SCENE_SOURCE_KEY] = source;
        parent.add(mesh);
        slots.set(lod, { mesh, offsets, rows, held: false, warmed: false });
      }
    }
    view.args.needsUpdate = true;
  };

  function sync(): void {
    if (!dirty || busy > 0 || closed) return;
    dirty = false;
    const bySurface = new Map<string, Row[]>();
    let at = 0;
    for (const member of members) {
      if (!member) continue;
      for (const row of member.rows) {
        row.index = at;
        rowData[at++] = member.id * MAX_INSTANCE_LODS + row.lod;
        const list = bySurface.get(row.key) ?? [];
        list.push(row);
        bySurface.set(row.key, list);
      }
    }
    rowOf.needsUpdate = true;
    rowCount.value = at;
    const retired: GroupGeometryPool[] = [];
    const changedPools = new Set<Surface>();
    for (const [key, surface] of surfaces) {
      if (bySurface.has(key)) continue;
      retired.push(surface.pool);
      surfaces.delete(key);
    }
    let newCameraMeshes = false;
    for (const [key, rows] of bySurface) {
      const unique = [...new Map(rows.map(({ piece }) => [piece.key, piece])).values()];
      const surface = surfaces.get(key);
      if (!surface) {
        surfaces.set(key, { rows, pool: buildGeometryPool(unique) });
        newCameraMeshes = true;
        continue;
      }
      if (rows.some((row) => !surface.rows.some((old) => old.litSlot === row.litSlot))) newCameraMeshes = true;
      surface.rows = rows;
      if (unique.length !== surface.pool.pieces.size || unique.some((piece) => !surface.pool.pieces.has(piece.key))) {
        retired.push(surface.pool);
        surface.pool = buildGeometryPool(unique);
        changedPools.add(surface);
      }
    }
    if (newCameraMeshes) cameraRevision += 1;
    for (const view of views.values()) syncView(view, changedPools);
    for (const view of prepared) setDraws(view, false);
    for (const pool of retired) disposeGeometryPool(renderer, pool);
  }

  const viewId = ({ role, layer }: ViewKey) => `${role}/${layer}`;
  const viewOf = (key: ViewKey): View => {
    const id = viewId(key);
    let view = views.get(id);
    if (!view) {
      view = makeView(key);
      views.set(id, view);
      syncView(view, new Set());
    }
    return view;
  };

  const setDraws = (view: View, count: boolean): void => {
    view.drawnMembers = 0;
    for (const slots of view.slots.values()) for (const entry of slots.values()) {
      const { mesh, offsets, held, rows } = entry;
      offsets.length = 0;
      if (!held && !view.compiling) for (const row of rows) {
        if ((view.occupied[row.member.id]! & (1 << row.lod)) === 0 || !row.member.ready || members[row.member.id] !== row.member) continue;
        if (offsets.length === 0 && row.litSlot === ALL_LODS && !depthOnlyView(view.role)) mesh.renderOrder = lodOrder?.[row.lod] ?? 0;
        offsets.push(row.index * ARGS_BYTES);
        view.drawnMembers |= 1 << row.member.id;
        if (count) { lastDraws += row.passes; row.member.lastDraws += row.passes; }
      }
      mesh.visible = offsets.length > 0;
      if (count && mesh.visible) entry.warmed = true;
    }
  };

  const prepare = (list: readonly GpuCullView[]): readonly ComputeNode[] => {
    if (!sharedViews) cullViews.update(list);
    if (closed) return [];
    sync();
    instances.flush(renderer);
    instanceCount.value = instances.count;
    // Counts can change at the same total when one member streams in as another streams out.
    if (tableDirty || members.some((member, id) => member && member.instances.count !== tableData[(id + 1) * MEMBER_FLOATS - 1])) {
      writeMemberTable(nextTable, members);
      if (nextTable.some((value, index) => value !== tableData[index])) {
        tableData.set(nextTable);
        memberTable.needsUpdate = true;
      }
      tableDirty = false;
    }
    lastDraws = 0;
    for (const member of members) if (member) { member.started = true; member.lastDraws = 0; }
    const previous = new Set(prepared);
    const dispatches: ComputeNode[] = [];
    prepared = [];
    for (const input of list) {
      if (prepared.length === MAX_VIEWS) break;
      if ((input.role === "shadow" && castShadow === false) || (input.role === "cover" && precipitationCover !== true)) continue;
      const view = viewOf(input);
      prepared.push(view);
      previous.delete(view);
      if (!view.compiling) view.rebind();
      view.dispatches[1].dispatchSize = Math.max(1, instances.count);
      const profile = input.casterProfile;
      const threshold = (index: number) => (profile?.texels[index] ?? 0) * (profile?.minTexels ?? 0);
      view.casterRadii.set(input.minCasterRadius ?? 0, threshold(1), threshold(2), threshold(3));
      view.casterEnds.set(profile?.splits[0] ?? NO_CULL_DISTANCE, profile?.splits[1] ?? NO_CULL_DISTANCE, profile?.splits[2] ?? NO_CULL_DISTANCE);
      const shadow = depthOnlyView(view.role);
      view.occupied.fill(0);
      for (const member of members) {
        if (!member?.ready || member.mode === "hidden" || (member.mode === "shadow" && !shadow)) continue;
        const { bounds } = member.options;
        const { lodStarts, shadowLodStarts = lodStarts, cullEnd } = member.distances;
        const starts = viewLodStarts(shadow ? shadowLodStarts : lodStarts, input);
        const end = Math.min(cullEnd, NO_CULL_DISTANCE);
        let occupied = occupiedLods(member.instances.tiles(), input.planes, input.origin, bounds, distanceMode === "scaled", starts, end, member.batch.lodCount, shadow ? input.minCasterRadius : 0);
        for (let lod = 0; lod < member.batch.lodCount; lod += 1) if (!lodHasRange(starts, lod, end)) occupied &= ~(1 << lod);
        view.occupied[member.id] = occupied;
      }
      setDraws(view, true);
      if (!view.compiling && (view.drawnMembers !== 0 || !view.culled)) {
        view.culled = true;
        dispatches.push(...view.dispatches);
      }
    }
    for (const view of previous) {
      view.occupied.fill(0);
      setDraws(view, false);
    }
    return dispatches;
  };

  const compileViews = async (slots: readonly View[]): Promise<void> => {
    if (closed) return;
    const fresh = slots.filter((view) => !view.culled && !view.compiling);
    if (fresh.length === 0) return;
    const done = hold();
    for (const view of fresh) { view.rebind(); view.compiling = true; }
    try {
      await renderer.compileComputeAsync(fresh.flatMap((view) => view.dispatches));
    } finally {
      for (const view of fresh) view.compiling = false;
      done();
    }
  };

  const detach = (entries: readonly SurfaceMesh[]): (() => void) => {
    for (const entry of entries) {
      entry.held = true;
      entry.mesh.removeFromParent();
    }
    return () => {
      for (const entry of entries) {
        entry.held = false;
        if (!closed) parent.add(entry.mesh);
      }
    };
  };

  const prewarm = async (member: Member, casts: boolean, compile: (objects: readonly Object3D[]) => Promise<void>): Promise<void> => {
    if (!member.started) member.ready = false;
    try {
      const keys: ViewKey[] = [{ role: "main", layer: MAIN_VIEW_LAYER }];
      if (casts && castShadow !== false) for (let i = 1; i <= PREWARM_SHADOW_VIEWS; i += 1) {
        keys.push({ role: "shadow", layer: shadowViewLayer(i) });
      }
      const covered = keys.every((key) => {
        const view = views.get(viewId(key));
        return view && member.rows.every((row) => {
          const surface = surfaces.get(row.key);
          return surface && view.slots.get(surface)?.get(depthOnlyView(key.role) ? ALL_LODS : row.litSlot)?.warmed;
        });
      });
      if (covered) return;
      while (idle) await idle;
      if (closed || members[member.id] !== member) return;
      sync();
      const slots = keys.map(viewOf);
      const entries = slots.flatMap(entriesOf).filter((entry) => !entry.warmed && entry.rows.some((row) => row.member === member));
      if (entries.length === 0) return;
      const done = hold();
      const attach = detach(entries);
      const compiling = compileViews(slots).catch((error: unknown) => console.warn(`forge render: cull warmup failed (${firstName})`, error));
      try {
        await compile(entries.map(({ mesh }) => mesh));
      } finally {
        await compiling;
        for (const entry of entries) entry.warmed = true;
        attach();
        done();
      }
    } finally {
      member.ready = true;
    }
  };

  function releaseGroup(): void {
    for (const view of views.values()) {
      for (const slots of view.slots.values()) dropSurface(slots);
      for (const node of view.dispatches) node.dispose();
      view.disposeVisible();
      view.args.dispose();
      view.counters.dispose();
    }
    for (const surface of surfaces.values()) disposeGeometryPool(renderer, surface.pool);
    views.clear();
    surfaces.clear();
    instances.dispose();
    memberTable.dispose();
    rowOf.dispose();
    if (!sharedViews) cullViews.dispose();
  }

  const remove = (member: Member): void => {
    if (members[member.id] !== member) return;
    member.instances.clear();
    members[member.id] = undefined;
    totalRows -= member.rows.length;
    dirty = true; tableDirty = true;
    for (const view of prepared) {
      view.occupied[member.id] = 0;
      setDraws(view, false);
    }
    if (members.every((entry) => entry === undefined)) group.dispose();
    else sync();
  };

  const meshesOf = (view: View, member: Member) => entriesOf(view).filter((entry) => entry.rows.some((row) => row.member === member)).map(({ mesh }) => mesh);
  const group: GpuDrivenGroup = {
    name: name ?? firstName, parent,
    get batches() { return members.flatMap((member) => member ? [member.batch] : []); },
    get cameraRevision() { return cameraRevision; },
    get lastDraws() { return lastDraws; },
    get objects() {
      let visible = 0;
      for (const view of prepared) for (const slots of view.slots.values()) for (const { mesh } of slots.values()) {
        if (mesh.visible && mesh.parent) visible += 1;
      }
      return visible;
    },
    canAdd(options, rows) {
      return !closed && members.includes(undefined) && totalRows + rows.length <= MAX_GROUP_ROWS
        && (options.combineOpaqueLods === true) === combineOpaqueLods
        && (options.precipitationCover === true) === (precipitationCover === true);
    },
    add(options, draws) {
      const id = members.indexOf(undefined);
      const lodCount = options.lods.length;
      if (lodCount < 1 || lodCount > MAX_INSTANCE_LODS) throw new Error(`gpu batch ${options.name}: 1 to ${MAX_INSTANCE_LODS} LODs`);
      if (!group.canAdd(options, draws)) throw new Error(`gpu group ${group.name}: no space for ${options.name}`);
      const own = createMemberInstances(instances, id);
      let warming: Promise<void> | undefined;
      const batch: GpuDrivenBatch = {
        name: options.name, path: "gpu", instances: own, lodCount, bundleUpdates: 0,
        get draws() { return member.rows.reduce((sum, row) => sum + row.passes, 0); },
        lodTriangles: options.lods.map((_, lod) => draws.filter((row) => row.lod === lod)
          .reduce((sum, row) => sum + Math.floor(row.count / 3) * drawPasses(row.material), 0)),
        get lastDraws() { return member.lastDraws; },
        get uncountedDraws() { return member.lastDraws; },
        get meshes() {
          const main = views.get(viewId({ role: "main", layer: MAIN_VIEW_LAYER }));
          return main ? meshesOf(main, member) : [];
        },
        get allMeshes() { return [...views.values()].flatMap((view) => meshesOf(view, member)); },
        get views() { return prepared.length; },
        get viewLayers() { return prepared.map(({ layer }) => layer); },
        get zoneMode() { return member.mode; },
        setZoneMode(mode) {
          member.mode = mode;
          if (mode === "visible") return;
          for (const view of prepared) if (mode === "hidden" || !depthOnlyView(view.role)) {
            view.occupied[id] = 0;
            setDraws(view, false);
          }
        },
        setDistances(next) {
          if (next.lodStarts.length !== lodCount - 1 || (next.shadowLodStarts ?? next.lodStarts).length !== lodCount - 1) throw new Error(`gpu batch ${options.name}: ${lodCount - 1} LOD starts`);
          member.distances = next;
          tableDirty = true;
        },
        get cullBatch() {
          return { ...options.bounds, distanceMode, lodStarts: member.distances.lodStarts, cullEnd: Math.min(member.distances.cullEnd, NO_CULL_DISTANCE) };
        },
        get shadowCullBatch() { return { ...batch.cullBatch, lodStarts: member.distances.shadowLodStarts ?? member.distances.lodStarts }; },
        get fadeSpread() { return staggeredFade ? member.distances.fadeSpread ?? 0 : 0; },
        prepare,
        prewarm: (casts, compile) => warming ??= prewarm(member, casts, compile).finally(() => { warming = undefined; }),
        async readCounts(target, index = 0) {
          const view = prepared[index];
          if (!view || members[id] !== member || (view.drawnMembers & (1 << id)) === 0) return new Array<number>(lodCount).fill(0);
          return Array.from(new Uint32Array(await target.getArrayBufferAsync(view.counters), id * MAX_INSTANCE_LODS * Uint32Array.BYTES_PER_ELEMENT, lodCount));
        },
        dispose() { remove(member); },
      };
      const member: Member = {
        id, options, instances: own, batch, rows: [], mode: "visible", ready: true, started: false, lastDraws: 0,
        distances: { fadeStart: NO_CULL_DISTANCE, cullEnd: NO_CULL_DISTANCE, lodStarts: new Array<number>(lodCount - 1).fill(NO_CULL_DISTANCE) },
      };
      const pieces = new Map<Draw["part"], GroupGeometryPiece>();
      member.rows = draws.map((draw) => {
        let piece = pieces.get(draw.part);
        if (!piece) {
          piece = describeGroupPiece(draw.part.geometry, draw.part.local);
          pieces.set(draw.part, piece);
        }
        const m = draw.material;
        const combine = combineOpaqueLods && !m.transparent && m.blending === NormalBlending &&
          m.depthTest && m.depthWrite && m.depthFunc === LessEqualDepth && !m.stencilWrite && !m.polygonOffset;
        return {
          ...draw, member, piece, index: -1, passes: drawPasses(draw.material), litSlot: combine ? ALL_LODS : draw.lod,
          key: groupSurfaceKey(piece, surfaceMaterialId(draw.material), `${id}/${draw.lod}/${options.lods[draw.lod]!.indexOf(draw.part)}`),
        };
      });
      members[id] = member;
      totalRows += draws.length;
      dirty = true; tableDirty = true;
      return batch;
    },
    sync, prepare,
    readyViews(list) {
      sync();
      const slots = list.map(viewOf);
      const entries = slots.map(entriesOf);
      const done = hold();
      const attach = detach(entries.flat());
      return {
        meshes: entries.map((list) => list.map(({ mesh }) => mesh)),
        compute: () => compileViews(slots),
        attach() { attach(); done(); },
      };
    },
    dispose() {
      if (closed) return;
      closed = true;
      for (const member of members) member?.instances.clear();
      members.fill(undefined);
      prepared = [];
      for (const view of views.values()) for (const entry of entriesOf(view)) {
        if (!entry.held) entry.mesh.removeFromParent();
      }
      if (busy === 0) releaseGroup();
    },
  };
  return group;
}
