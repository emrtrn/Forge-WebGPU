// Runtime tracks in soft terrain (plan phase 8a, INV-F28; decisions F8-B,
// F8-C). Ported from Forge WebGL src/scene/capabilities/terrainDeformationModule.ts
// @ forge-webgl-final (04b5fb23), rewritten for the World: the capability
// module's services become the World's physics, terrain residency and vehicle
// services.
//
// Owns the CPU-authoritative DeformationField, a toroidal window that follows
// the player's vehicle (else the first live one), and stamps every vehicle
// wheel standing on a deformable paint layer into it after each fixed physics
// slice. Snow tracks refill at their layer's rate; mud ones stay while the
// window holds them.
//
// It hands physics the track depth under each wheel: the wheels settle into
// their ruts through shorter suspension rest lengths (the virtual ground
// offset), never through a rebuilt terrain collider (F8-C). Load sinkage,
// local digging, grip and drag come from the paint layers' physical materials
// through the vehicle feature's surface provider, with or without this.
//
// Beside the field it keeps the wet tyre prints (terrainWetTrail.ts, phase
// 8b): a tyre leaving rut water (a wet profile's track deeper than 3 cm)
// carries it for a few metres. Forge's Lakes soaked tyres too; a Lake here has
// no trail settings yet.
//
// Nothing here is written to the level; the field is runtime state (its save
// state is phase 8d). The terrain draws both (render/materials/terrainTracks.ts).

import { createServiceKey, type ActorId, type SubsystemContext, type SubsystemInstance } from "../../core/index.ts";
import { PhysicsRuntimeKey } from "../physics/physicsService.ts";
import type { SurfaceDeformationSample } from "../physics/surface/surfaceDeformationSample.ts";
import type { VehicleGroundSinkProvider } from "../physics/surface/surfaceResponse.ts";
import { vehicleWheelWidth } from "../physics/surface/sinkage.ts";
import { wheelFootprintDepth } from "../physics/surface/wheelSink.ts";
import { rutSlopeAhead, WheelTrackStamper } from "../physics/surface/wheelTracks.ts";
import type { VehicleDefinition, VehicleState, VehicleVec3 } from "../physics/vehicle/vehicleTypes.ts";
import { VehicleEntryKey, VehicleServiceKey } from "../physics/vehicle/worldVehicle.ts";
import { DeformationField, type DeformationDirtyRect, type DeformationSample } from "./deformationField.ts";
import { TerrainResidencyKey } from "./terrainResidency.ts";
import { TerrainWetTrail, type TerrainWetTrailContact } from "./terrainWetTrail.ts";

export interface TerrainDeformationSnapshot {
  readonly activeCells: number;
  /** Deepest track in the window, metres. */
  readonly maxDepth: number;
  /** Wheels that stamped in the last physics slice. */
  readonly stampedWheels: number;
  /** World X/Z the window is centred on. */
  readonly centre: readonly [number, number];
}

export interface TerrainDeformationService {
  /** Presses a disc into the field (a game's footstep, an explosion); no-op while no deformable terrain exists. */
  stamp(worldX: number, worldZ: number, radius: number, depth: number): void;
  sample(worldX: number, worldZ: number): DeformationSample;
  /** Cells changed since the last call, the field's and the wet prints' (the GPU mirror's uploads, phase 8b). */
  takeDirty(): DeformationDirtyRect[];
  /** The live field; null while no deformable terrain exists. A new one (another level) is a new object. */
  field(): DeformationField | null;
  /** The wet tyre prints on the field's cells; null with the field. */
  trail(): TerrainWetTrail | null;
  snapshot(): TerrainDeformationSnapshot | null;
}

export const TerrainDeformationKey = createServiceKey<TerrainDeformationService>("forge.terrain.deformation");

export interface TerrainDeformationOptions {
  /** Window edge (m) and cell size (m); default 64 m at 12.5 cm. */
  readonly windowSize?: number;
  readonly cellSize?: number;
}

/** A vehicle the field stamps: its key in the stamper's memory, its fixed-step state and definition. */
export interface DeformingVehicle {
  readonly id: string;
  readonly state: VehicleState;
  readonly definition: Pick<VehicleDefinition, "massKg" | "wheels"> | null;
}

export type DeformationLookup = (groundEntityId: string, point: VehicleVec3) => SurfaceDeformationSample | null;

/** A tyre standing in a rut this wet and this deep is soaked (Forge's rut puddle test). */
const PUDDLE_WETNESS = 0.4;
const PUDDLE_DEPTH = 0.03;

/** Ground centre of a vehicle: the mean of its wheels' world hard points. */
export function vehicleCentre(state: VehicleState): [number, number] | null {
  let x = 0, z = 0, count = 0;
  for (const wheel of state.wheels) {
    if (!wheel.hardPoint) continue;
    x += wheel.hardPoint[0];
    z += wheel.hardPoint[2];
    count += 1;
  }
  return count > 0 ? [x / count, z / count] : null;
}

/**
 * The field, its wheel stamper and the physics sink, without the World: one
 * `step` per fixed physics slice. Created only while a deformable terrain
 * exists, so a track-free level never allocates the window.
 */
export class TerrainDeformationRuntime {
  readonly field: DeformationField;
  readonly trail: TerrainWetTrail;
  private readonly stamper: WheelTrackStamper;
  private centre: [number, number] = [0, 0];
  private stampedWheels = 0;
  /** Vehicles stamped last slice; one that is gone has its track memory dropped. */
  private known = new Set<string>();

  constructor(options: TerrainDeformationOptions = {}) {
    this.field = new DeformationField({
      ...(options.windowSize === undefined ? {} : { windowSize: options.windowSize }),
      ...(options.cellSize === undefined ? {} : { cellSize: options.cellSize }),
    });
    this.stamper = new WheelTrackStamper(this.field);
    this.field.recenter(0, 0);
    this.trail = new TerrainWetTrail(this.field.cellsPerSide, this.field.cellSize);
    this.trail.setOrigin(...this.field.originCell);
  }

  /** Recentres on `focus`, stamps every vehicle's wheels, prints wet tyres, then refills recovering cells. */
  step(dtSeconds: number, focus: VehicleState | null, vehicles: Iterable<DeformingVehicle>, deformationAt: DeformationLookup): void {
    const centre = focus ? vehicleCentre(focus) : null;
    if (centre) {
      this.centre = centre;
      this.field.recenter(centre[0], centre[1]);
    }
    this.trail.setOrigin(...this.field.originCell);
    this.stampedWheels = 0;
    const seen = new Set<string>();
    const contacts: TerrainWetTrailContact[] = [];
    for (const vehicle of vehicles) {
      seen.add(vehicle.id);
      this.stampedWheels += this.stamper.stampVehicle(vehicle.id, vehicle.state, vehicle.definition, deformationAt, dtSeconds);
      vehicle.state.wheels.forEach((wheel, index) => {
        if (!wheel.inContact || !wheel.contactPoint || wheel.groundEntityId === null) return;
        const [x, , z] = wheel.contactPoint;
        const wetness = deformationAt(wheel.groundEntityId, wheel.contactPoint)?.wetness ?? 0;
        contacts.push({
          id: `${vehicle.id}:${index}`, x, z, width: vehicleWheelWidth(vehicle.definition?.wheels[index] ?? wheel),
          inWater: wetness > PUDDLE_WETNESS && this.field.sample(x, z).depth > PUDDLE_DEPTH,
        });
      });
    }
    for (const id of this.known) if (!seen.has(id)) this.stamper.forget(id);
    this.known = seen;
    this.trail.advance(dtSeconds, contacts);
    this.field.recover(dtSeconds);
  }


  /** Physics sees the field stamped after the preceding fixed slice. */
  groundSink(deformationAt: DeformationLookup): VehicleGroundSinkProvider {
    return (query) => {
      if (query.groundEntityId === null) return null;
      const [x, , z] = query.contactPoint;
      const depthAt = (sx: number, sz: number) => this.field.sample(sx, sz).depth;
      const depth = wheelFootprintDepth(depthAt, x, z, query.heading, query.width);
      if (depth <= 0) return null;
      const profile = deformationAt(query.groundEntityId, query.contactPoint);
      if (!profile) return null;
      const slope = rutSlopeAhead(depthAt, x, z, query.heading, query.width, query.radius ?? 0, depth, query.travel ?? 0);
      return { depth, resistance: profile.sinkResistance, slope };
    };
  }

  snapshot(): TerrainDeformationSnapshot {
    const { activeCellCount, maxDepth } = this.field.stats();
    return { activeCells: activeCellCount, maxDepth, stampedWheels: this.stampedWheels, centre: [...this.centre] };
  }
}

/** The `?debug` World line (Forge's terrain deformation snapshot row). */
export function formatTerrainDeformation(snapshot: TerrainDeformationSnapshot): string {
  const [x, z] = snapshot.centre;
  return `tracks ${snapshot.activeCells} cells, deepest ${(snapshot.maxDepth * 100).toFixed(1)} cm, `
    + `${snapshot.stampedWheels} wheels stamping, window at ${x.toFixed(0)}, ${z.toFixed(0)}`;
}

const VEHICLE_COMPONENT = "forge.vehicle";

/** The World subsystem: stamps after each fixed physics slice, provides {@link TerrainDeformationKey}. */
export function createTerrainDeformation(world: SubsystemContext, options: TerrainDeformationOptions = {}): SubsystemInstance {
  const physics = world.services.get(PhysicsRuntimeKey);
  let runtime: TerrainDeformationRuntime | null = null;
  const deformationAt: DeformationLookup = (ground, point) =>
    world.services.get(TerrainResidencyKey)?.samplerFor(ground)?.deformationAt(point) ?? null;

  const release = () => {
    if (!runtime) return;
    physics?.physics.setVehicleGroundSinkProvider(null);
    runtime = null;
  };

  const step = (dtSeconds: number) => {
    const residency = world.services.get(TerrainResidencyKey);
    const vehicles = world.services.get(VehicleServiceKey);
    if (!physics || !residency?.deformable() || !vehicles) {
      release();
      return;
    }
    if (!runtime) {
      runtime = new TerrainDeformationRuntime(options);
      physics.physics.setVehicleGroundSinkProvider(runtime.groundSink(deformationAt));
    }
    const live: DeformingVehicle[] = [];
    for (const { actor } of world.componentsOf(VEHICLE_COMPONENT)) {
      const state = vehicles.state(actor.id);
      if (state) live.push({ id: actor.id, state, definition: vehicles.definition(actor.id) });
    }
    const mounted: ActorId | null = world.services.get(VehicleEntryKey)?.mounted() ?? null;
    const focus = live.find(({ id }) => id === mounted) ?? live[0];
    runtime.step(dtSeconds, focus?.state ?? null, live, deformationAt);
  };

  const unsubscribe = physics?.physics.onFixedStep(step) ?? null;
  world.services.provide(TerrainDeformationKey, {
    stamp(worldX, worldZ, radius, depth) { runtime?.field.stampDisc([worldX, worldZ], radius, depth); },
    sample: (worldX, worldZ) => runtime?.field.sample(worldX, worldZ) ?? { depth: 0, disturbance: 0 },
    takeDirty: () => (runtime ? [...runtime.field.takeDirty(), ...runtime.trail.takeDirty()] : []),
    field: () => runtime?.field ?? null,
    trail: () => runtime?.trail ?? null,
    snapshot: () => runtime?.snapshot() ?? null,
  });
  return {
    // Level travel: tracks belong to the level that made them.
    endPlay: release,
    dispose() {
      unsubscribe?.();
      release();
    },
  };
}
