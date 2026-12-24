import { defineFeature, defineSubsystem, parseComponentTypeTag, type ActorId, type Transform } from "../../core/index.ts";
import { CameraServiceKey, GameViewKey, type CameraService, type RuntimeCameraPose, type ViewModelOptions } from "../../engine/camera/worldCamera.ts";
import { TerrainPhysicsFocusKey } from "../../engine/terrain/terrainResidency.ts";
import { CharacterMovementKey, createCharacterMovement } from "../../gameplay/character/characterMovement.ts";
import { createInteraction, InteractionKey } from "../../gameplay/interaction/interaction.ts";
import { createPlayerService, PlayerServiceKey } from "../../gameplay/player/playerSpawn.ts";
import { CellStreamingKey } from "../../runtime/streaming/cellStreaming.ts";
import { PhysicsServiceKey } from "../../engine/physics/physicsService.ts";
import { decomposeMat4, rotate } from "../../engine/math/affine.ts";
import { screenPoint, screenRay } from "../../engine/camera/screenRay.ts";
import { springArmPosition } from "../../engine/camera/springArm.ts";
import { actorMatrix, componentMatrix } from "../../engine/world/worldMatrices.ts";
import { Camera, CharacterMovement, GameplaySpline, Interaction, PlayerStart, SpringArm, TargetPoint, ViewModel, type CharacterMovementData } from "./schema.ts";

export default defineFeature({
  id: "forge.player",
  components: [PlayerStart, CharacterMovement, TargetPoint, Interaction, Camera, SpringArm, GameplaySpline, ViewModel],
  subsystems: [defineSubsystem({
    id: "forge.player",
    tickGroups: ["postPhysics"],
    create(world) {
      const player = createPlayerService(world);
      world.services.provide(PlayerServiceKey, player);
      world.services.provide(TerrainPhysicsFocusKey, {
        sources() {
          const pawn = player.possessed();
          return pawn ? [{ position: [pawn.transform.p[0], pawn.transform.p[2]] }] : null;
        },
      });
      const movement = createCharacterMovement(
        world,
        (position, radius) => world.services.get(CellStreamingKey)?.isAreaActive(position, radius) ?? true,
        (actor) => Object.values(actor.components).find(
          (component) => parseComponentTypeTag(component.type)?.name === CharacterMovement.name,
        ) as unknown as CharacterMovementData | undefined,
      );
      world.services.provide(CharacterMovementKey, movement);
      let pose: RuntimeCameraPose | null = null;
      let follow: { actor: ActorId; camera: string; arm: string | undefined } | null = null;
      let viewModel: { actor: ActorId; key: string; local: Transform | undefined; visible: boolean | undefined } | null = null;
      const seen = <T>(read: (pose: RuntimeCameraPose, aspect: number) => T): T | null => {
        const current = camera.current(), aspect = world.services.get(GameViewKey)?.aspect() ?? 0;
        return current && Number.isFinite(aspect) && aspect > 0 ? read(current, aspect) : null;
      };
      const camera: CameraService = {
        set(next) {
          if (next && (!next.position.every(Number.isFinite) || !next.quaternion.every(Number.isFinite) ||
              !Number.isFinite(next.fov) || next.fov <= 0 || next.fov >= 180)) return;
          follow = null;
          pose = next ? structuredClone(next) : null;
        },
        follow(id, key, arm) {
          const actor = world.actor(id);
          if (parseComponentTypeTag(actor?.components[key]?.type)?.name !== Camera.name ||
              (arm !== undefined && parseComponentTypeTag(actor?.components[arm]?.type)?.name !== SpringArm.name)) return false;
          follow = { actor: id, camera: key, arm };
          pose = null;
          return true;
        },
        current() {
          if (!follow) return pose;
          const actor = world.actor(follow.actor);
          const camera = actor?.components[follow.camera];
          if (!actor || !camera) return null;
          const { p, r } = decomposeMat4(componentMatrix(actor, follow.camera, actorMatrix(actor, world.actor)));
          const arm = follow.arm ? actor.components[follow.arm] : null;
          if (!arm || typeof arm.length !== "number" || typeof arm.probeRadius !== "number") {
            return { position: p, quaternion: r, fov: camera.fov as number };
          }
          const position = springArmPosition(world.services.get(PhysicsServiceKey), p, rotate(r, [0, 0, 1]),
            arm.length, arm.probeRadius, [actor.id]);
          return { position, quaternion: r, fov: camera.fov as number };
        },
        screenRay: (point) => seen((from, aspect) => screenRay(from, aspect, point)),
        screenPoint: (position) => seen((from, aspect) => screenPoint(from, aspect, position)),
        setViewModel(actor: ActorId | null, key?: string, options?: ViewModelOptions) {
          if (actor === null) { viewModel = null; return true; }
          const component = key === undefined ? undefined : world.actor(actor)?.components[key];
          if (key === undefined || parseComponentTypeTag(component?.type)?.name !== ViewModel.name) return false;
          const local = options?.local;
          if (local && (!local.p.every(Number.isFinite) || !local.r.every(Number.isFinite) || !local.s.every(Number.isFinite))) return false;
          viewModel = { actor, key, local: local && structuredClone(local), visible: options?.visible };
          return true;
        },
        currentViewModel() {
          if (!viewModel) return null;
          const component = world.actor(viewModel.actor)?.components[viewModel.key];
          if (parseComponentTypeTag(component?.type)?.name !== ViewModel.name ||
              typeof component?.model !== "string" || typeof component.fov !== "number") return null;
          return {
            model: component.model,
            fov: component.fov,
            local: viewModel.local ?? component.local ?? { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
            ...(viewModel.visible === undefined ? {} : { visible: viewModel.visible }),
          };
        },
      };
      world.services.provide(CameraServiceKey, camera);
      return {
        tick: () => player.restoreBelowKillZ(),
        actorsRemoved(actors) {
          for (const actor of actors) {
            movement.forget(actor.id);
            player.forgetSpawn(actor.id);
          }
        },
        actorsChanged(changes) {
          for (const { actor, transformOnly, source } of changes) {
            if (!transformOnly || source !== "forge.player") movement.forget(actor.id);
          }
        },
      };
    },
  }), defineSubsystem({
    // After physics, so the focus shown this frame is what the interact key uses next frame.
    id: "forge.interaction",
    tickGroups: ["postPhysics"],
    create(world) {
      const interaction = createInteraction(world);
      world.services.provide(InteractionKey, interaction);
      return {
        tick: () => interaction.update(),
        endPlay: () => interaction.clear(),
        dispose: () => interaction.clear(),
      };
    },
  })],
});
