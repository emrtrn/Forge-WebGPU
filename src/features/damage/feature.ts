// Damage (plan phase 8f): impact dents and pre-baked fracture on actors with a
// `forge.deformable` / `forge.fracturable` component: physics bodies, run-time
// state and numbers. Drawing them (8g) is `render.ts` and the vehicle binding,
// from `DamageDentsKey` and `DamageDebrisKey`.

import { defineFeature, defineSubsystem, normalizeJsonAsset } from "../../core/index.ts";
import { DamageDebrisKey, DamageDentsKey, DamageInspectKey, DamageServiceKey, HiddenActorsKey, type DamageSnapshot } from "../../engine/physics/damageService.ts";
import { FractureBakeBytesKey } from "../../engine/physics/damageGeometry.ts";
import { PhysicsRuntimeKey } from "../../engine/physics/physicsService.ts";
import { createDeformRuntime } from "./deform.ts";
import { createFractureRuntime } from "./fracture.ts";
import { createAssetCache, createDebris, createEffects, createGeometryCache, createHiddenActors } from "./runtime.ts";
import { Deformable, DeformableAsset, Fracturable, FractureAsset, FractureBakeAsset } from "./schema.ts";

export default defineFeature({
  id: "forge.damage",
  components: [Deformable, Fracturable],
  assetTypes: [FractureAsset, DeformableAsset, FractureBakeAsset],
  subsystems: [defineSubsystem({
    id: "forge.damage",
    tickGroups: ["postPhysics"],
    create(world) {
      const geometry = createGeometryCache(world);
      const debris = createDebris(() => world.services.get(PhysicsRuntimeKey)?.physics ?? null);
      const effects = createEffects(world);
      const hidden = createHiddenActors();
      const deform = createDeformRuntime(world, {
        asset: createAssetCache(world, (raw) => normalizeJsonAsset(DeformableAsset, raw, { strict: false }).value),
        geometry, debris, hidden,
      });
      const fracture = createFractureRuntime(world, {
        asset: createAssetCache(world, (raw) => normalizeJsonAsset(FractureAsset, raw, { strict: false }).value),
        bakedBytes: (id) => world.services.get(FractureBakeBytesKey)?.(id) ?? Promise.resolve(null),
        geometry, debris, effects, hidden,
        broke: (actor) => deform.forget(actor),
      });
      const snapshot = (): DamageSnapshot => ({ ...deform.counts(), ...fracture.counts() });
      world.services.provide(DamageServiceKey, {
        breakActor: (actor) => fracture.breakActor(actor),
        applyDamage: (actor, amount) => fracture.applyDamage(actor, amount),
        dent: (actor, point, direction, impulse) => deform.dent(actor, point, direction, impulse),
        snapshot,
      });
      world.services.provide(DamageDebrisKey, debris.source);
      world.services.provide(DamageDentsKey, deform.dents);
      world.services.provide(HiddenActorsKey, hidden.service);
      world.services.provide(DamageInspectKey, { deformable: deform.inspect, fracturable: fracture.inspect });
      return {
        actorsAdded(actors) {
          effects.added(actors);
          deform.added(actors);
          fracture.added(actors);
        },
        actorsRemoved(actors) {
          deform.removed(actors);
          fracture.removed(actors);
        },
        actorsChanged(changes) {
          const edited = changes.filter(({ transformOnly }) => !transformOnly);
          deform.removed(edited.map(({ previous }) => previous));
          fracture.removed(edited.map(({ previous }) => previous));
          deform.added(edited.map(({ actor }) => actor));
          fracture.added(edited.map(({ actor }) => actor));
        },
        tick(_group, dt) {
          effects.tick(dt);
          deform.tick(dt);
          fracture.tick(dt);
        },
        dispose() {
          deform.clear();
          fracture.clear();
          effects.clear();
        },
      };
    },
  })],
});
