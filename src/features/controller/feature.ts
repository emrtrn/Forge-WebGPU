// Player controllers, locomotion animation and Game Mode assets (plan S11).
// This feature is the one place outside the SDK that reaches the controllers in
// `src/gameplay/controllers` (layer rule `controllers-only-from-feature`).

import { defineFeature, defineSubsystem, normalizeJsonAsset, parseComponentTypeTag, type ComponentData, type ComponentDef, type FieldMap, type WorldActor } from "../../core/index.ts";
import { WorldJsonAssetsKey } from "../../engine/world/worldAssets.ts";
import { createControllerRunner } from "../../gameplay/controllers/controllerRunner.ts";
import { PlayerViewKey, type ControllerComponent } from "../../gameplay/controllers/controllerTypes.ts";
import { createGameModeRunner } from "../../gameplay/controllers/gameMode.ts";
import { LocomotionAnimationKey, createLocomotionAnimation } from "../../gameplay/controllers/locomotionAnimation.ts";
import {
  FirstPersonController, GameModeAsset, LocomotionAnimation, ThirdPersonController, TopDownCamera, VehicleController,
} from "./schema.ts";

function component<M extends FieldMap>(actor: WorldActor, def: ComponentDef<M>): ComponentData<ComponentDef<M>> | undefined {
  return Object.values(actor.components).find((entry) => parseComponentTypeTag(entry.type)?.name === def.name) as
    unknown as ComponentData<ComponentDef<M>> | undefined;
}

/** The first controller component on the actor, in this order. */
export function findController(actor: WorldActor): ControllerComponent | undefined {
  const third = component(actor, ThirdPersonController);
  if (third) return { kind: "thirdPerson", settings: third };
  const first = component(actor, FirstPersonController);
  if (first) return { kind: "firstPerson", settings: first };
  const vehicle = component(actor, VehicleController);
  if (vehicle) return { kind: "vehicle", settings: vehicle };
  const topDown = component(actor, TopDownCamera);
  if (topDown) return { kind: "topDown", settings: topDown };
  return undefined;
}

export default defineFeature({
  id: "forge.controller",
  components: [ThirdPersonController, FirstPersonController, VehicleController, TopDownCamera, LocomotionAnimation],
  assetTypes: [GameModeAsset],
  subsystems: [defineSubsystem({
    id: "forge.controller",
    tickGroups: ["prePhysics", "postPhysics"],
    create(world) {
      const controllers = createControllerRunner(world, findController);
      const locomotion = createLocomotionAnimation(world, (actor) => component(actor, LocomotionAnimation));
      const modes = createGameModeRunner(world, async (id) => {
        const loader = world.services.get(WorldJsonAssetsKey);
        if (!loader) return null;
        try {
          const doc = normalizeJsonAsset(GameModeAsset, await loader(id), { strict: true });
          if (doc.ok && doc.value) return doc.value;
          console.warn(`Game Mode ${id} cannot be read: ${doc.issues.map((issue) => issue.message).join("; ")}`);
        } catch (error) {
          console.warn(`Game Mode ${id} cannot be read.`, error);
        }
        return null;
      }, (actor) => findController(actor) !== undefined);
      world.services.provide(PlayerViewKey, controllers.view);
      world.services.provide(LocomotionAnimationKey, { setClips: locomotion.setClips });
      return {
        actorsAdded: (actors) => locomotion.added(actors),
        actorsRemoved: (actors) => locomotion.removed(actors),
        actorsChanged(changes) {
          const edited = changes.filter(({ transformOnly }) => !transformOnly).map(({ actor }) => actor);
          locomotion.changed(edited);
          for (const actor of edited) controllers.changed(actor.id);
        },
        beginPlay: () => modes.beginPlay(),
        tick(group, dt) {
          if (group === "prePhysics") controllers.update(dt);
          else {
            controllers.place();
            locomotion.tick(dt);
          }
        },
        endPlay() {
          modes.endPlay();
          controllers.stop();
          locomotion.stop();
        },
      };
    },
  })],
});
