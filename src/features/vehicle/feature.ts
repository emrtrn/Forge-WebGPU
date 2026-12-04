import { defineFeature, defineSubsystem, normalizeJsonAsset, parseComponentTypeTag, type ActorId, type ComponentData, type Vec3, type WorldActor } from "../../core/index.ts";
import type { AudioPlaybackHandle } from "../../engine/audio/audioTypes.ts";
import { AudioServiceKey } from "../../engine/audio/worldAudio.ts";
import { InputServiceKey } from "../../engine/input/inputService.ts";
import { PhysicsRuntimeKey } from "../../engine/physics/physicsService.ts";
import { resolvePhysicalMaterial } from "../../engine/physics/collision.ts";
import { createPhysicalMaterialSurfaceProvider } from "../../engine/physics/surface/surfaceResponse.ts";
import { wheelSurfaceFxLevels } from "../../engine/physics/surface/wheelSurfaceFx.ts";
import { WheelSoundMixer } from "../../engine/physics/surface/wheelSurfaceSound.ts";
import { vehicleEngineSoundLevels } from "../../engine/physics/vehicle/vehicleEngineSound.ts";
import { createReferenceCarDefinition, resolveVehicleDefinition, type VehicleDefinition, type VehicleState, type VehicleWheelState } from "../../engine/physics/vehicle/vehicleTypes.ts";
import { VehicleDriverKey, VehicleEntryKey, VehicleServiceKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { createTerrainDeformation } from "../../engine/terrain/terrainDeformation.ts";
import { TerrainResidencyKey } from "../../engine/terrain/terrainResidency.ts";
import { createTerrainSurfaceProvider } from "../../engine/terrain/terrainSurface.ts";
import { WorldJsonAssetsKey } from "../../engine/world/worldAssets.ts";
import { PlayerServiceKey } from "../../gameplay/player/playerSpawn.ts";
import { createVehicleEntry, PARKED_VEHICLE_INPUT } from "../../gameplay/player/vehicleEntry.ts";
import { createVehicleAi } from "./runtime.ts";
import { TerrainTracksState, Vehicle, VehicleAiDriver, VehicleAsset } from "./schema.ts";

interface RuntimeVehicle {
  readonly actor: WorldActor;
  readonly playerInput: boolean;
  readonly ai: ReturnType<typeof createVehicleAi> | null;
  definition: VehicleDefinition | null;
  chassis: string | null;
  audio: AudioPlaybackHandle | null;
  driven: boolean;
  aiDriving: boolean;
  /** Its bodies were told to wait for the ground under them (plan 8g). */
  groundWait: boolean;
  /** Phase 8e: one tyre loop per soft surface under the wheels. */
  readonly tyres: WheelSoundMixer;
  readonly tyreVoices: Map<string, AudioPlaybackHandle>;
}

const TYRE_REF_DISTANCE = 6;
const TYRE_MAX_DISTANCE = 60;

export default defineFeature({
  id: "forge.vehicle",
  components: [Vehicle, VehicleAiDriver],
  assetTypes: [VehicleAsset],
  saveStates: [TerrainTracksState],
  subsystems: [defineSubsystem({
    id: "forge.vehicle",
    tickGroups: ["prePhysics", "postPhysics"],
    create(world) {
      const physics = world.services.get(PhysicsRuntimeKey);
      const assetLoader = world.services.get(WorldJsonAssetsKey);
      const assets = new Map<string, Promise<VehicleDefinition>>();
      const vehicles = new Map<ActorId, RuntimeVehicle>();
      const reference = () => createReferenceCarDefinition();
      if (physics) physics.physics.setVehicleSurfaceProvider(createTerrainSurfaceProvider(
        (id) => world.services.get(TerrainResidencyKey)?.samplerFor(id),
        createPhysicalMaterialSurfaceProvider((id) => physics.physics.colliderPhysicalMaterialId(id)),
      ));
      const load = (id: string): Promise<VehicleDefinition> => {
        let request = assets.get(id);
        if (!request) {
          request = (async () => {
            if (!assetLoader) return reference();
            const doc = normalizeJsonAsset(VehicleAsset, await assetLoader(id), { strict: true });
            if (!doc.ok || !doc.value) throw new Error(`Invalid vehicle asset ${id}.`);
            const { wheels, sound, soundMix, drivetrain, ...data } = doc.value;
            return resolveVehicleDefinition({
              ...data, wheels: wheels.length ? wheels : reference().wheels,
              drivetrain: drivetrain.enabled ? drivetrain : null,
              engineSound: sound ? { sound, ...soundMix } : null,
            });
          })().catch((error: unknown) => {
            console.warn("forge vehicle: unable to load definition", error);
            return reference();
          });
          assets.set(id, request);
        }
        return request;
      };
      const add = (actors: readonly WorldActor[]) => {
        for (const actor of actors) {
          const component = Object.values(actor.components).find((entry) => parseComponentTypeTag(entry.type)?.name === Vehicle.name);
          if (!component) continue;
          const driver = Object.values(actor.components).find((entry) =>
            parseComponentTypeTag(entry.type)?.name === VehicleAiDriver.name);
          const id = component.definition;
          const item: RuntimeVehicle = {
            actor, playerInput: component.playerInput === true,
            ai: driver ? createVehicleAi(world, driver as unknown as ComponentData<typeof VehicleAiDriver>) : null,
            definition: null, chassis: null, audio: null, driven: false, aiDriving: false, groundWait: false,
            tyres: new WheelSoundMixer(), tyreVoices: new Map(),
          };
          vehicles.set(actor.id, item);
          if (typeof id === "string") void load(id).then((definition) => { if (vehicles.get(actor.id) === item) item.definition = definition; });
          else item.definition = reference();
        }
      };
      const remove = (id: ActorId) => {
        const item = vehicles.get(id);
        if (!item) return;
        if (item.chassis) physics?.physics.removeVehicle(item.chassis);
        item.audio?.stop();
        for (const voice of item.tyreVoices.values()) voice.stop();
        vehicles.delete(id);
      };
      // The wheel's surface: the terrain layer under it, else its collider's physical material.
      const surfaceOf = (wheel: VehicleWheelState): string | null => {
        if (!wheel.inContact || wheel.groundEntityId === null || !wheel.contactPoint) return null;
        const sampler = world.services.get(TerrainResidencyKey)?.samplerFor(wheel.groundEntityId);
        return sampler ? sampler.dominantMaterialAt(wheel.contactPoint) : physics?.physics.colliderPhysicalMaterialId(wheel.groundEntityId) ?? null;
      };
      const fx = { emissionRate: 0, soundVolume: 0, soundPitch: 0 };
      const playTyres = (item: RuntimeVehicle, state: VehicleState, position: Vec3, dt: number): void => {
        const audio = world.services.get(AudioServiceKey);
        if (!audio) return;
        const speed = state.forwardSpeed;
        const samples = state.wheels.map((wheel) => {
          const material = surfaceOf(wheel);
          const sound = material === null ? null : resolvePhysicalMaterial(material).wheelSound ?? null;
          wheelSurfaceFxLevels({ inContact: wheel.inContact, wheelSpeed: speed, groundSpeed: speed, chassisSpeed: speed,
            tractionSlip: wheel.tractionSlip ?? 0 }, fx);
          return { sound, volume: fx.soundVolume, pitch: fx.soundPitch };
        });
        const changes = item.tyres.step(dt, samples);
        for (const voice of changes.start) {
          item.tyreVoices.get(voice.sound)?.stop();
          item.tyreVoices.set(voice.sound, audio.play(voice.sound, { loop: true, spatial: true, position,
            volume: voice.volume, pitch: voice.pitch, refDistance: TYRE_REF_DISTANCE, maxDistance: TYRE_MAX_DISTANCE }));
        }
        for (const voice of changes.update) {
          const handle = item.tyreVoices.get(voice.sound);
          handle?.setPosition(position);
          handle?.setPitch(voice.pitch);
          handle?.setVolume(voice.volume, 0.05);
        }
        for (const sound of changes.stop) {
          item.tyreVoices.get(sound)?.stop();
          item.tyreVoices.delete(sound);
        }
      };
      world.services.provide(VehicleServiceKey, {
        input(actor, input) {
          const item = vehicles.get(actor);
          if (!physics || !item?.chassis) return false;
          physics.physics.setVehicleInput(item.chassis, input);
          return true;
        },
        definition: (actor) => vehicles.get(actor)?.definition ?? null,
        state(actor) {
          const item = vehicles.get(actor);
          return item?.chassis ? physics?.physics.vehicleState(item.chassis) ?? null : null;
        },
      });
      const entry = createVehicleEntry(world,
        function* () { for (const item of vehicles.values()) if (item.playerInput) yield item.actor; },
        (actor) => {
          const chassis = vehicles.get(actor)?.chassis;
          return chassis ? physics?.physics.vehicleMotion(chassis) ?? null : null;
        },
      );
      world.services.provide(VehicleEntryKey, entry);
      world.services.provide(VehicleDriverKey, entry);
      return {
        actorsAdded: add,
        actorsRemoved(actors) { for (const { id } of actors) remove(id); },
        actorsChanged(changes) {
          for (const { actor, transformOnly } of changes) if (!transformOnly) { remove(actor.id); add([actor]); }
        },
        tick(group, dt) {
          if (!physics) return;
          const stopping = group === "prePhysics" ? entry.update() : null;
          const driver = world.services.get(PlayerServiceKey)?.possessed();
          const input = world.services.get(InputServiceKey);
          for (const item of vehicles.values()) {
            if (group === "prePhysics" && !item.groundWait) {
              // Plan 8g: streamed terrain arrives after the vehicle; it waits for it instead of falling into it.
              const bodies = [...physics.ids(item.actor.id)];
              for (const body of bodies) physics.physics.waitForGround(body);
              item.groundWait = bodies.length > 0;
            }
            if (!item.definition) continue;
            if (group === "prePhysics") {
              if (!item.chassis || !physics.physics.hasVehicle(item.chassis)) {
                item.chassis = [...physics.ids(item.actor.id)].find((id) => physics.physics.createVehicle(id, item.definition!)) ?? null;
                if (item.chassis && item.playerInput) physics.physics.setVehicleInput(item.chassis, PARKED_VEHICLE_INPUT);
                // Still waiting: every wheel needs ground under it (a truck can straddle two terrain tiles).
                if (item.chassis && physics.physics.isWaitingForGround(item.chassis)) {
                  physics.physics.waitForGround(item.chassis, item.definition.wheels.map((wheel) => [...wheel.position] as Vec3));
                }
              }
              if (!item.chassis) continue;
              const driving = driver?.id === item.actor.id;
              if (stopping === item.actor.id) {
                item.ai?.release();
                item.aiDriving = false;
                item.driven = driving;
                continue;
              }
              if (!driving) {
                const state = item.ai && physics.physics.vehicleState(item.chassis);
                const pedals = state && item.ai?.drive(item.actor, state.forwardSpeed, item.definition);
                if (pedals) physics.physics.setVehicleInput(item.chassis, pedals);
                else if (item.driven || item.aiDriving) physics.physics.setVehicleInput(item.chassis, PARKED_VEHICLE_INPUT);
                item.driven = false;
                item.aiDriving = Boolean(pedals);
                continue;
              }
              item.ai?.release();
              if (item.aiDriving) physics.physics.setVehicleInput(item.chassis, PARKED_VEHICLE_INPUT);
              item.aiDriving = false;
              if (!item.playerInput || !input) continue;
              item.driven = true;
              const held = (action: string) => input.get(action).held;
              const stickX = input.axis("move-x");
              const stickY = input.axis("move-y");
              const forward = stickY !== 0 ? Math.max(0, -stickY) : Number(held("move-forward"));
              const back = stickY !== 0 ? Math.max(0, stickY) : Number(held("move-back"));
              physics.physics.setVehicleInput(item.chassis, {
                throttle: Math.max(forward, input.axis("trigger-right")),
                brake: Math.max(back, input.axis("trigger-left")),
                steer: stickX || Number(held("move-right")) - Number(held("move-left")),
                ...(stickX === 0 ? {} : { steerAnalog: true }),
                handbrake: held("jump"),
              });
            } else if (item.chassis) {
              const state = physics.physics.vehicleState(item.chassis);
              if (!state) continue;
              const position = item.actor.transform.p;
              const sound = item.definition.engineSound;
              if (sound) {
                const levels = vehicleEngineSoundLevels(sound, item.definition, state);
                item.audio ??= world.services.get(AudioServiceKey)?.play(sound.sound, { ...levels, loop: true,
                  position, spatial: true, refDistance: sound.refDistance, maxDistance: sound.maxDistance }) ?? null;
                item.audio?.setPosition(position);
                item.audio?.setPitch(levels.pitch);
                item.audio?.setVolume(levels.volume, 0.05);
              }
              playTyres(item, state, position, dt);
            }
          }
        },
        endPlay: entry.release,
        dispose() { for (const id of vehicles.keys()) remove(id); },
      };
    },
  }), defineSubsystem({
    // Phase 8a: tracks in soft terrain under every vehicle's wheels; 8d: kept in the save game.
    id: "forge.terrainDeformation",
    create: (world) => createTerrainDeformation(world, { saveState: TerrainTracksState }),
  })],
});
