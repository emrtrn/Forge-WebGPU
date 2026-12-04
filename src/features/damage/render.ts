// Damage: render binding (plan phase 8g; Forge WebGL's deformableMeshSync,
// fractureGeometry and the drawing half of its fracture / deformable modules).
// It draws what no other binding does:
//
// - A dented static mesh. The `forge.staticMesh` batches are instanced; an
//   actor that can dent gets its own copy of the model here when its dents are
//   set up (render/damage/dentedModel.ts: own geometry, worn materials), is
//   prepared at once and stays in the scene drawing nothing until its first
//   dent (so its main and shadow pipelines exist from load). Then the damage
//   runtime takes it out of its batch (`HiddenActorsKey`) and this copy shows,
//   in the same frame. A vehicle draws its own dents (features/vehicle/render.ts).
// - Debris (F8-M), from `DamageDebrisKey`: falling and standing chunks drawn
//   instanced, one `InstancedMesh` per baked chunk, its geometry the load-time
//   bake's (never baked again), outside with the model's first material and the
//   cut faces with the asset's interior one (else the outside's). A fracture
//   asset's chunks are prepared when its bake is in and a keeper with no
//   instances stays in the scene (a pipeline nothing uses is dropped, and the
//   shadow passes compile only what they draw), so the first break compiles
//   nothing. A torn-off part draws the meshes that left, dents and all, at its
//   body. Poses are the physics bodies' each frame.
//
// Not covered: a dented static mesh draws without its placement colour, the
// precipitation cover and the zones; debris does not block rain.

import { BufferAttribute, BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type Material } from "three/webgpu";
import { parseComponentTypeTag, type ActorId } from "../../core/index.ts";
import { DamageDebrisKey, DamageDentsKey, type DamageBake, type DamageDebris, type DamageDentView } from "../../engine/physics/damageService.ts";
import { attachDents, dentSourceOf, type DentedModel } from "../../render/damage/dentedModel.ts";
import { createDentWear } from "../../render/materials/dentWear.ts";
import { damageMeshObjects } from "../../render/resources/damageGeometry.ts";
import { assignSlotMaterials, slotMaterialIds } from "../../render/resources/modelSlots.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import type { ModelTemplate } from "../../render/resources/worldResources.ts";
import { defineRenderBinding, type RenderBindingContext } from "../../render/sync/renderBinding.ts";
import { componentWorldMatrix } from "../../render/sync/transforms.ts";

const STATIC_MESH = "forge.staticMesh";
/** Instances an `InstancedMesh` starts with; it doubles when a break needs more. */
const FIRST_CAPACITY = 4;

interface DentedStatic {
  readonly actor: ActorId;
  readonly component: string;
  readonly object: Group;
  readonly keys: string[];
  dents: DentedModel | null;
  disposed: boolean;
}

interface ChunkSet {
  readonly bake: DamageBake;
  readonly geometries: BufferGeometry[];
  readonly meshes: (InstancedMesh | null)[];
  /** No instances, always in the scene: keeps the set's pipelines (main and shadow) alive. */
  keeper: InstancedMesh | null;
  readonly keys: string[];
  materials: Material[] | null;
  disposed: boolean;
}

interface PartView {
  readonly object: Group;
  readonly offset: Matrix4;
  readonly dents: DentedModel;
  readonly model: string;
}

/** A model's material by GUID through the cache, or null (counted by the cache); the use is noted in `keys`. */
function material(ctx: RenderBindingContext, keys: string[], guid: string | null): Promise<Material | null> {
  if (guid === null) return Promise.resolve(null);
  keys.push(ctx.resources.materialKey(guid));
  return ctx.resources.material(guid).then((loaded) => loaded, () => null);
}

/** The template's slot materials as a static mesh draws them: overrides, then the model's defaults, then the GLB's. */
async function slotMaterials(ctx: RenderBindingContext, keys: string[], template: ModelTemplate, overrides: readonly (string | null)[]): Promise<Material[]> {
  const ids = slotMaterialIds(template, overrides);
  const loaded = await Promise.all(ids.map((guid) => material(ctx, keys, guid)));
  return template.slots.map((own, index) => loaded[index] ?? own);
}

function chunkGeometry(chunk: DamageBake["chunks"][number]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(chunk.geometry.positions, 3));
  geometry.setAttribute("normal", new BufferAttribute(chunk.geometry.normals, 3));
  geometry.setAttribute("uv", new BufferAttribute(chunk.geometry.uvs, 2));
  geometry.setIndex(new BufferAttribute(chunk.geometry.indices, 1));
  for (const group of chunk.geometry.groups) geometry.addGroup(group.start, group.count, group.materialIndex);
  geometry.computeBoundingSphere();
  return geometry;
}

export default defineRenderBinding({
  feature: "forge.damage",
  create(ctx) {
    const wear = createDentWear();
    const weathered = <T extends Material | Material[]>(source: T): T => (ctx.surfaceWeather ? ctx.surfaceWeather.materials(source) : source);
    const matrix = new Matrix4();
    const position = new Vector3();
    const rotation = new Quaternion();
    const scale = new Vector3();

    // ---- Dented static meshes -------------------------------------------------
    const statics = new Map<ActorId, DentedStatic>();
    let dentsVersion = -1;
    let disposed = false;

    const setUpStatic = async (view: DamageDentView): Promise<void> => {
      const object = new Group();
      object.name = `damage/dented/${view.actor}`;
      object.matrixAutoUpdate = false;
      const entry: DentedStatic = { actor: view.actor, component: view.component, object, keys: [resourceKey.model(view.model)], dents: null, disposed: false };
      statics.set(view.actor, entry);
      const data = ctx.world.actor(view.actor)?.components[view.component];
      const template = await ctx.resources.model(view.model).catch(() => null);
      if (entry.disposed || !template || !data) return;
      const chosen = await slotMaterials(ctx, entry.keys, template, Array.isArray(data.materials) ? data.materials as (string | null)[] : []);
      if (entry.disposed) return;
      const clone = template.scene.clone(true);
      assignSlotMaterials(clone, template.slots, chosen);
      entry.dents = attachDents(clone, dentSourceOf(view), wear);
      clone.traverse((child) => {
        if (!(child instanceof Mesh)) return;
        child.castShadow = data.castShadow !== false;
        child.receiveShadow = true;
        child.material = weathered(child.material as Material | Material[]);
      });
      object.add(clone);
      // Compiled now, against this world's passes; then in the scene drawing nothing
      // (the shadow passes too): the first dent only uploads vertices.
      entry.dents.show(false);
      await ctx.prepare?.([object]).catch(() => {});
      if (entry.disposed) return;
      ctx.root.add(object);
    };

    const disposeStatic = (entry: DentedStatic): void => {
      entry.disposed = true;
      statics.delete(entry.actor);
      entry.dents?.dispose();
      entry.object.removeFromParent();
      for (const key of entry.keys) ctx.resources.release(key);
      entry.keys.length = 0;
    };

    const syncStatics = (): void => {
      const dents = ctx.world.services.get(DamageDentsKey);
      if (!dents) return;
      if (dents.version() !== dentsVersion) {
        dentsVersion = dents.version();
        const views = new Map(dents.list().filter((view) =>
          parseComponentTypeTag(ctx.world.actor(view.actor)?.components[view.component]?.type)?.name === STATIC_MESH).map((view) => [view.actor, view]));
        for (const entry of [...statics.values()]) if (views.get(entry.actor)?.component !== entry.component) disposeStatic(entry);
        for (const view of views.values()) if (!statics.has(view.actor)) void setUpStatic(view);
      }
      for (const entry of statics.values()) {
        const view = dents.of(entry.actor);
        const actor = ctx.world.actor(entry.actor);
        if (!entry.dents || !view || !actor || !entry.object.parent) continue;
        // Undented it is still the batch's to draw.
        entry.dents.show(view.target.revision > 0);
        entry.object.matrix.copy(componentWorldMatrix(ctx.world, actor, entry.component, matrix));
        entry.object.matrixWorldNeedsUpdate = true;
        entry.dents.update();
      }
    };

    // ---- Debris ---------------------------------------------------------------
    const sets = new Map<string, ChunkSet>();
    /** Fracture asset → chunk index → its live chunks (falling and standing). */
    let groups = new Map<string, Map<number, DamageDebris[]>>();
    const parts = new Map<string, PartView>();
    /** Parts whose model is loading. */
    const pendingParts = new Set<string>();
    let debrisVersion = -1;

    const instanced = (set: ChunkSet, index: number, capacity: number): InstancedMesh => {
      const mesh = new InstancedMesh(set.geometries[index]!, set.materials!, capacity);
      mesh.name = `damage/chunk/${set.bake.fracture}/${index}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // Few, and moving: culling them one by one is not worth a bounds pass.
      mesh.frustumCulled = false;
      mesh.count = 0;
      return mesh;
    };

    const setUpChunks = async (bake: DamageBake): Promise<void> => {
      const set: ChunkSet = { bake, geometries: bake.chunks.map(chunkGeometry), meshes: bake.chunks.map(() => null), keeper: null, keys: [resourceKey.model(bake.model)], materials: null, disposed: false };
      sets.set(bake.fracture, set);
      const template = await ctx.resources.model(bake.model).catch(() => null);
      if (!template || set.disposed) return;
      // Forge: the outside takes the model's first material.
      const outside = (await slotMaterials(ctx, set.keys, template, []))[0];
      if (set.disposed || !outside) return;
      const inside = await material(ctx, set.keys, bake.interiorMaterial);
      if (set.disposed) return;
      set.materials = weathered([outside, inside ?? outside]);
      // Every chunk shares the materials and the vertex layout: one keeper serves them all.
      if (set.geometries.length > 0) {
        const keeper = instanced(set, 0, 1);
        keeper.name = `damage/keeper/${bake.fracture}`;
        await ctx.prepare?.([keeper]).catch(() => {});
        if (set.disposed) { keeper.dispose(); return; }
        set.keeper = keeper;
        ctx.root.add(keeper);
      }
    };

    const disposeChunks = (set: ChunkSet): void => {
      set.disposed = true;
      sets.delete(set.bake.fracture);
      set.keeper?.removeFromParent();
      set.keeper?.dispose();
      for (const mesh of set.meshes) {
        mesh?.removeFromParent();
        mesh?.dispose();
      }
      for (const geometry of set.geometries) geometry.dispose();
      for (const key of set.keys) ctx.resources.release(key);
    };

    const setUpPart = async (item: DamageDebris): Promise<void> => {
      const piece = item.piece;
      if (!piece) return;
      const template = await ctx.resources.model(item.model).catch(() => null);
      if (disposed || !template || !ctx.world.services.get(DamageDebrisKey)?.list().some(({ id }) => id === item.id)) {
        ctx.resources.release(resourceKey.model(item.model));
        return;
      }
      const clone = template.scene.clone(true);
      const leaving = new Set(piece.surfaces.map(({ source }) => source));
      const all = damageMeshObjects(clone);
      const gone = new Set(all.map((_, index) => index).filter((index) => !leaving.has(index)));
      const [sx, sy, sz] = item.scale;
      const dents = attachDents(clone, {
        surfaces: () => piece.surfaces, revision: () => 1, sourceRevision: () => 1, gone: () => gone,
        scale: [sx, sy, sz], wear: ctx.world.services.get(DamageDentsKey)?.of(item.owner)?.wear ?? null,
      }, wear);
      dents.update();
      const object = new Group();
      object.name = `damage/part/${item.part}`;
      object.matrixAutoUpdate = false;
      object.add(clone);
      clone.traverse((child) => {
        if (child instanceof Mesh) { child.castShadow = true; child.receiveShadow = true; }
      });
      // Body at the part's centre (dent space, scaled), the model under it.
      const offset = new Matrix4().makeTranslation(-piece.centre[0], -piece.centre[1], -piece.centre[2]).multiply(new Matrix4().makeScale(sx, sy, sz));
      parts.set(item.id, { object, offset, dents, model: item.model });
      ctx.root.add(object);
    };

    const disposePart = (id: string): void => {
      const part = parts.get(id);
      if (!part) return;
      parts.delete(id);
      part.dents.dispose();
      part.object.removeFromParent();
      ctx.resources.release(resourceKey.model(part.model));
    };

    const syncDebris = (): void => {
      const debris = ctx.world.services.get(DamageDebrisKey);
      if (!debris) return;
      if (debris.version() !== debrisVersion) {
        debrisVersion = debris.version();
        for (const bake of debris.bakes()) if (!sets.has(bake.fracture)) void setUpChunks(bake);
        const live = debris.list();
        groups = new Map();
        for (const item of live) {
          if (item.kind === "part" || item.fracture === null) continue;
          let byChunk = groups.get(item.fracture);
          if (!byChunk) groups.set(item.fracture, byChunk = new Map());
          const list = byChunk.get(item.chunkIndex);
          if (list) list.push(item);
          else byChunk.set(item.chunkIndex, [item]);
        }
        const partIds = new Set(live.filter(({ kind }) => kind === "part").map(({ id }) => id));
        for (const id of [...parts.keys()]) if (!partIds.has(id)) disposePart(id);
        for (const item of live) if (item.kind === "part" && !parts.has(item.id) && !pendingParts.has(item.id)) {
          pendingParts.add(item.id);
          void setUpPart(item).finally(() => pendingParts.delete(item.id));
        }
      }
      for (const set of sets.values()) {
        if (!set.materials) continue;
        const byChunk = groups.get(set.bake.fracture);
        set.meshes.forEach((mesh, index) => {
          const items = byChunk?.get(index) ?? [];
          if (items.length === 0) {
            if (mesh) mesh.count = 0;
            return;
          }
          if (!mesh || mesh.instanceMatrix.count < items.length) {
            const capacity = Math.max(FIRST_CAPACITY, mesh ? mesh.instanceMatrix.count * 2 : 0, items.length);
            mesh?.removeFromParent();
            mesh?.dispose();
            mesh = instanced(set, index, capacity);
            set.meshes[index] = mesh;
            ctx.root.add(mesh);
          }
          let count = 0;
          for (const item of items) {
            const pose = debris.pose(item.id);
            if (!pose) continue;
            position.fromArray(pose.position);
            rotation.fromArray(pose.rotation);
            scale.fromArray(item.scale);
            mesh.setMatrixAt(count, matrix.compose(position, rotation, scale));
            count += 1;
          }
          mesh.count = count;
          mesh.instanceMatrix.needsUpdate = true;
        });
      }
      for (const [id, part] of parts) {
        const pose = debris.pose(id);
        part.object.visible = pose !== null;
        if (!pose) continue;
        part.object.matrix.compose(position.fromArray(pose.position), rotation.fromArray(pose.rotation), scale.set(1, 1, 1)).multiply(part.offset);
        part.object.matrixWorldNeedsUpdate = true;
      }
    };

    return {
      sync() {
        syncStatics();
        syncDebris();
      },
      dispose() {
        disposed = true;
        for (const entry of [...statics.values()]) disposeStatic(entry);
        for (const set of [...sets.values()]) disposeChunks(set);
        for (const id of [...parts.keys()]) disposePart(id);
        wear.dispose();
      },
    };
  },
});
