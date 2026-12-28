import { CylinderGeometry, Group, Matrix4, Mesh, MeshStandardNodeMaterial, Object3D, Quaternion, Vector3 } from "three/webgpu";
import { parseComponentTypeTag, type ActorId, type WorldActor } from "../../core/index.ts";
import { DamageDentsKey } from "../../engine/physics/damageService.ts";
import { VehicleServiceKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { attachDents, dentSourceOf, type DentedModel } from "../../render/damage/dentedModel.ts";
import { batchVehicleBody } from "../../render/damage/vehicleBody.ts";
import { createDentWear } from "../../render/materials/dentWear.ts";
import { resourceKey } from "../../render/resources/resourceCache.ts";
import { tagActorObject } from "../../render/sync/pickTags.ts";
import { defineRenderBinding } from "../../render/sync/renderBinding.ts";
import { componentWorldMatrix } from "../../render/sync/transforms.ts";
import { Vehicle } from "./schema.ts";

interface WheelView {
  readonly object: Object3D;
  readonly base: Quaternion;
  readonly basePosition: Vector3;
  readonly geometry?: CylinderGeometry;
}

interface VehicleView {
  readonly actor: ActorId;
  readonly component: string;
  readonly group: Group;
  readonly wheels: WheelView[];
  readonly modelId: string | null;
  loadingModel: boolean;
  model: Object3D | null;
  /** Plan 8g: the dents of a deformable vehicle on its own copy of the model. */
  dents: DentedModel | null;
  restoreBody?: (() => void) | undefined;
}

/** The model's meshes side by side: the warmup compiles the meshes it is handed, culled or not, shadows too. */
function warmupMeshes(model: Object3D): Object3D[] {
  const meshes: Object3D[] = [];
  model.updateMatrixWorld(true);
  model.traverse((child) => {
    if (!(child instanceof Mesh)) return;
    const mesh = child.clone(false);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(child.matrixWorld);
    meshes.push(mesh);
  });
  return meshes;
}

export default defineRenderBinding({
  feature: "forge.vehicle",
  create(ctx) {
    const vehicles = new Map<ActorId, VehicleView>();
    const tire = new MeshStandardNodeMaterial({ color: "#202226", roughness: 0.93 });
    const wear = createDentWear();
    const matrix = new Matrix4();
    const steer = new Quaternion(), spin = new Quaternion();
    const up = new Vector3(0, 1, 0), axle = new Vector3(1, 0, 0);
    const clearWheels = (entry: VehicleView) => {
      for (const wheel of entry.wheels.splice(0)) if (wheel.geometry) {
        wheel.object.removeFromParent();
        wheel.geometry.dispose();
      }
    };
    const restoreBody = (entry: VehicleView) => {
      entry.restoreBody?.();
      entry.restoreBody = undefined;
    };
    /** Plan 8g: set up once the model and the actor's dents are both there (at load: no compile in a crash). */
    const fitDents = (entry: VehicleView) => {
      const view = ctx.world.services.get(DamageDentsKey)?.of(entry.actor) ?? null;
      const matching = !!view && view.component === entry.component;
      const damaged = matching && view.target.revision > 0;
      // A late damage binding needs the original traversal order. On first
      // damage switch back before update() hides detached parts or moves vertices.
      if (!!entry.dents !== matching || damaged) restoreBody(entry);
      if (entry.dents && !matching) {
        entry.dents.dispose();
        entry.dents = null;
      }
      if (!entry.model) return;
      if (!entry.dents && matching) entry.dents = attachDents(entry.model, dentSourceOf(view), wear);
      if (!entry.restoreBody && !damaged) {
        const definition = ctx.world.services.get(VehicleServiceKey)?.definition(entry.actor);
        if (definition) entry.restoreBody = batchVehicleBody(entry.model, new Set(definition.wheels.flatMap(w => w.visualNode ? [w.visualNode] : [])));
      }
    };
    const add = (actors: readonly WorldActor[]) => {
      for (const actor of actors) {
        const match = Object.entries(actor.components).find(([, c]) => parseComponentTypeTag(c.type)?.name === Vehicle.name);
        if (!match) continue;
        const [component, data] = match;
        const group = new Group();
        group.name = `${actor.name}/vehicle visual`;
        group.matrixAutoUpdate = false;
        tagActorObject(group, actor.id);
        const modelId = typeof data.model === "string" ? data.model : null;
        const entry: VehicleView = { actor: actor.id, component, group, wheels: [], modelId, loadingModel: !!modelId, model: null, dents: null };
        vehicles.set(actor.id, entry);
        ctx.root.add(group);
        if (modelId) void ctx.resources.model(modelId).then(async ({ scene }) => {
          if (vehicles.get(actor.id) !== entry) return;
          clearWheels(entry);
          const model = entry.model = scene.clone(true);
          fitDents(entry);
          // Compiled before it is drawn: a vehicle dropped into a full level does not stop the frame.
          await ctx.prepare?.(warmupMeshes(model)).catch(() => {});
          if (vehicles.get(actor.id) === entry) {
            group.add(model);
            entry.loadingModel = false;
          }
        }, () => { entry.loadingModel = false; });
      }
    };
    const remove = (id: ActorId) => {
      const entry = vehicles.get(id);
      if (!entry) return;
      vehicles.delete(id);
      restoreBody(entry);
      entry.dents?.dispose();
      clearWheels(entry);
      entry.group.removeFromParent();
      if (entry.modelId) ctx.resources.release(resourceKey.model(entry.modelId));
    };
    return {
      actorsAdded: add,
      actorsRemoved(actors) { for (const actor of actors) remove(actor.id); },
      actorsChanged(changes) {
        for (const { actor, transformOnly } of changes) if (!transformOnly) { remove(actor.id); add([actor]); }
      },
      sync() {
        const service = ctx.world.services.get(VehicleServiceKey);
        for (const entry of vehicles.values()) {
          const actor = ctx.world.actor(entry.actor);
          if (!actor) continue;
          entry.group.matrix.copy(componentWorldMatrix(ctx.world, actor, entry.component, matrix));
          entry.group.matrixWorldNeedsUpdate = true;
          fitDents(entry);
          entry.dents?.update();
          // Editor worlds draw the authored pose without running vehicle physics.
          const state = service?.state(entry.actor);
          const definition = service?.definition(entry.actor);
          // On cell re-entry the physics wheels can precede the model by several frames.
          // Only build fallback cylinders once we know which wheels the model lacks.
          if (!state || !definition || entry.loadingModel) continue;
          state.wheels.forEach((wheel, index) => {
            const spec = definition.wheels[index]!;
            let current = entry.wheels[index];
            if (!current) {
              const named = spec.visualNode ? entry.model?.getObjectByName(spec.visualNode) : null;
              if (named) current = { object: named, base: named.quaternion.clone(), basePosition: named.position.clone() };
              else {
                const geometry = new CylinderGeometry(spec.radius, spec.radius, spec.width ?? spec.radius * 0.7, 18);
                geometry.rotateZ(Math.PI / 2);
                const mesh = new Mesh(geometry, tire);
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                entry.group.add(mesh);
                current = {
                  object: mesh, base: new Quaternion(), geometry,
                  basePosition: new Vector3(spec.position[0], spec.position[1] - spec.suspensionRestLength, spec.position[2]),
                };
              }
              entry.wheels[index] = current;
            }
            current.object.position.copy(current.basePosition);
            current.object.position.y += spec.suspensionRestLength - wheel.suspensionLength - (wheel.sinkDepth ?? 0);
            current.object.quaternion.copy(steer.setFromAxisAngle(up, wheel.steering)).multiply(current.base)
              .multiply(spin.setFromAxisAngle(axle, wheel.rotation));
          });
        }
      },
      dispose() { for (const id of vehicles.keys()) remove(id); tire.dispose(); wear.dispose(); },
    };
  },
});
