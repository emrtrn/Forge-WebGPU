// Runtime tracks in soft terrain (plan phase 8a, INV-F28; decisions F8-B,
// F8-C). Ported from Forge WebGL src/scene/capabilities/terrainDeformationModule.ts
// @ forge-webgl-final (04b5fb23), rewritten for the World: the capability
// module's services become the World's physics, terrain residency and vehicle
// services.
//
// Owns the CPU-authoritative DeformationField, a toroidal window that follows
// the player's vehicle (else the first live one), and stamps every vehicle
// wheel standing on a deformable paint layer into it after each fixed physics
// slice. Authored tracks retain their layer's recovery rate. Weather snow
// tracks share the window in separate cells and refill as the cover changes.
//
// It hands physics the track depth under each wheel: the wheels settle into
// their ruts through a signed adjustment to suspension rest length (F8-C). Load sinkage,
// local digging, grip and drag come from the paint layers' physical materials
// through the vehicle feature's surface provider, with or without this.
//
// Beside the field it keeps the wet tyre prints (terrainWetTrail.ts, phase
// 8b): a tyre leaving rut water (a wet profile's track deeper than 3 cm)
// carries it for a few metres. Forge's Lakes soaked tyres too; a Lake here has
// no trail settings yet.
//
// It also keeps the tread the last tyre left in each cell (terrainTread.ts).
//
// Nothing here is written to the level. The save game keeps the tracks (phase
// 8d, decision of 2026-12-03): every checkpoint capture encodes the window and
// a coarse 1 m history of the cells it left (deformationStateCodec.ts, 64 KiB
// budget) into the vehicle feature's save state; a restored Play loads the
// window back. As in Forge, the coarse history is only kept: tracks the window
// left are not drawn or felt when it returns. The terrain draws the window and
// the wet prints (render/materials/terrainTracks.ts).

import {
  createServiceKey, type ActorId, type SaveStateDef, type SubsystemContext, type SubsystemInstance, type TextField,
} from "../../core/index.ts";
import { CheckpointKey } from "../persistence/checkpointService.ts";
import { snowCoverDepth, snowRutLimit } from "../environment/snowSurface.ts";
import { SNOW_TRACK_MIN_SHARE } from "../environment/terrainSnow.ts";
import { WorldEnvironmentKey } from "../environment/worldEnvironmentRuntime.ts";
import { PHYSICAL_MATERIALS } from "../physics/collision.ts";
import { PhysicsRuntimeKey } from "../physics/physicsService.ts";
import type { SurfaceDeformationSample } from "../physics/surface/surfaceDeformationSample.ts";
import type { VehicleGroundSinkProvider, VehicleSurfaceContact } from "../physics/surface/surfaceResponse.ts";
import { vehicleWheelWidth } from "../physics/surface/sinkage.ts";
import { wheelFootprintDepth } from "../physics/surface/wheelSink.ts";
import { rutSlopeAhead, WheelTrackStamper } from "../physics/surface/wheelTracks.ts";
import type { VehicleDefinition, VehicleState, VehicleVec3 } from "../physics/vehicle/vehicleTypes.ts";
import { VehicleEntryKey, VehicleServiceKey } from "../physics/vehicle/worldVehicle.ts";
import { LakeRippleState, type LakeRipple, type LakeWheelContact } from "../water/lakeInteraction.ts";
import { DEFORMATION_DEPTH_SCALE, DeformationField, type DeformationDirtyRect, type DeformationSample } from "./deformationField.ts";
import { CoarseDeformationLayer } from "./deformationPersistence.ts";
import {
  decodeDeformationState, encodeDeformationStateWithinBudget, type DecodedDeformationWindow, type DeformationIdentity,
} from "./deformationStateCodec.ts";
import { TerrainResidencyKey } from "./terrainResidency.ts";
import { TerrainTread } from "./terrainTread.ts";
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
  /** Tracks in weather snow above the terrain collider, in the same window. */
  snowField(): DeformationField | null;
  deckTracks(id: string): DeckTracks | undefined;
  snowCoverDepth(): number;
  /** The wet tyre prints on the field's cells; null with the field. */
  trail(): TerrainWetTrail | null;
  /** The tyre tread on the field's cells, soil or snow; null with the field. Its changes are its own `takeDirty`. */
  tread(): TerrainTread | null;
  /** Transient wavefronts from tyres in water held at the bottom of live ruts. */
  rutRipples(): readonly LakeRipple[];
  snapshot(): TerrainDeformationSnapshot | null;
}

export const TerrainDeformationKey = createServiceKey<TerrainDeformationService>("forge.terrain.deformation");

export interface TerrainDeformationOptions {
  /** Window edge (m) and cell size (m); default 64 m at 12.5 cm. */
  readonly windowSize?: number;
  readonly cellSize?: number;
  /** The save state the tracks are kept in (phase 8d): one text field for the codec's JSON. */
  readonly saveState?: SaveStateDef<{ readonly payload: TextField }>;
}

/** What a save game held: a decoded window (null when the budget dropped it) and the coarse history. */
export interface SavedTerrainTracks {
  readonly window: DecodedDeformationWindow | null;
  readonly coarse: CoarseDeformationLayer;
  readonly snow?: { readonly window: DecodedDeformationWindow; readonly coverDepth: number };
  /** Refill rate (m/s) of a loaded cell; the codec keeps none, so it comes from the ground under it. */
  readonly recoveryRate?: (worldX: number, worldZ: number) => number;
}

/** A vehicle the field stamps: its key in the stamper's memory, its fixed-step state and definition. */
export interface DeformingVehicle {
  readonly id: string;
  readonly state: VehicleState;
  readonly definition: Pick<VehicleDefinition, "massKg" | "wheels"> | null;
}

export type DeformationLookup = (groundEntityId: string, point: VehicleVec3) => SurfaceDeformationSample | null;
type SnowContact = Pick<NonNullable<VehicleSurfaceContact["terrain"]>, "snowDepth" | "snowShare" | "snowDeck" | "snowJoin">;
type SnowContactLookup = (groundEntityId: string, point: VehicleVec3) => SnowContact | undefined;
export interface DeckTracks {
  readonly field: DeformationField;
  readonly tread: TerrainTread;
}

const NO_SNOW: SnowContactLookup = () => undefined;
const snowProfile = PHYSICAL_MATERIALS.snow!.deformation!;
const cappedSnowRutLimit = (height: number) => Math.min(snowProfile.maxDepth, snowRutLimit(height));
const snowDepthOf = (snow: SnowContact | undefined) => snow && snow.snowShare >= SNOW_TRACK_MIN_SHARE ? snow.snowDepth : 0;
function snowDeformation(height: number): SurfaceDeformationSample | null {
  return height > 0 ? { ...snowProfile, maxDepth: cappedSnowRutLimit(height), deformability: 1, recoveryRate: 0 } : null;
}

/** A tyre standing in a rut this wet and this deep is soaked (Forge's rut puddle test). */
const PUDDLE_WETNESS = 0.4;
const PUDDLE_DEPTH = 0.03;
export const RUT_RIPPLE_LIMIT = 12;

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
  readonly snowField: DeformationField;
  readonly decks = new Map<string, DeckTracks & { stamper: WheelTrackStamper }>();
  /** Max-pooled 1 m history of the cells the window left; saved, never drawn (phase 8d). */
  readonly coarse: CoarseDeformationLayer;
  readonly trail: TerrainWetTrail;
  readonly tread: TerrainTread;
  readonly rutWater = new LakeRippleState();
  private readonly stamper: WheelTrackStamper;
  private readonly snowStamper: WheelTrackStamper;
  coverDepth = 0;
  private centre: [number, number] = [0, 0];
  private stampedWheels = 0;
  /** Vehicles stamped last slice; one that is gone has its track memory dropped. */
  private known = new Set<string>();

  constructor(options: TerrainDeformationOptions = {}, saved: SavedTerrainTracks | null = null) {
    this.coarse = saved?.coarse ?? new CoarseDeformationLayer();
    this.field = new DeformationField({
      ...(options.windowSize === undefined ? {} : { windowSize: options.windowSize }),
      ...(options.cellSize === undefined ? {} : { cellSize: options.cellSize }),
      onEvictCell: this.coarse.absorbCell,
    });
    this.tread = new TerrainTread(this.field.cellsPerSide);
    this.stamper = new WheelTrackStamper(this.field, true, this.tread);
    this.snowField = new DeformationField({ windowSize: this.field.windowSize, cellSize: this.field.cellSize });
    this.snowStamper = new WheelTrackStamper(this.snowField, false, this.tread);
    this.field.recenter(0, 0);
    const window = saved?.window;
    if (window && !this.field.restore(window, saved.recoveryRate)) {
      // Saved on another grid: its cells join the coarse history instead.
      const size = window.cellsPerSide;
      for (let index = 0; index < size ** 2; index += 1) {
        this.coarse.absorbCell((window.minCellX + index % size + 0.5) * window.cellSize,
          (window.minCellZ + Math.floor(index / size) + 0.5) * window.cellSize,
          window.depth[index]! / DEFORMATION_DEPTH_SCALE, window.disturbance[index]!);
      }
    }
    if (saved?.snow && this.snowField.restore(saved.snow.window)) this.coverDepth = saved.snow.coverDepth;
    this.trail = new TerrainWetTrail(this.field.cellsPerSide, this.field.cellSize);
    this.rutWater.setLimit(RUT_RIPPLE_LIMIT);
    this.trail.setOrigin(...this.field.originCell);
    this.tread.setOrigin(...this.field.originCell);
  }

  /** Recentres on `focus`, stamps every vehicle's wheels, prints wet tyres, then refills recovering cells. */
  step(dtSeconds: number, focus: VehicleState | null, vehicles: Iterable<DeformingVehicle>, deformationAt: DeformationLookup,
    snowAt = NO_SNOW, coverDepth = 0): void {
    const centre = focus ? vehicleCentre(focus) : null;
    if (centre) {
      this.centre = centre;
      this.field.recenter(centre[0], centre[1]);
    }
    const [cx, cz] = this.field.originCell;
    const half = Math.floor(this.field.cellsPerSide / 2);
    const xCentre = (cx + half + .5) * this.field.cellSize, zCentre = (cz + half + .5) * this.field.cellSize;
    this.snowField.recenter(xCentre, zCentre);
    for (const [id, deck] of this.decks) {
      deck.field.recenter(xCentre, zCentre);
      if (deck.field.empty) this.decks.delete(id);
      else deck.tread.setOrigin(cx, cz);
    }
    this.updateCoverDepth(coverDepth);
    this.trail.setOrigin(...this.field.originCell);
    this.tread.setOrigin(...this.field.originCell);
    this.stampedWheels = 0;
    const seen = new Set<string>();
    const contacts: TerrainWetTrailContact[] = [];
    const rutContacts: LakeWheelContact[] = [];
    const snowAtContact = new Map<VehicleVec3, SnowContact | undefined>();
    const contactAt: SnowContactLookup = (ground, point) => {
      if (coverDepth <= 0) return undefined;
      if (!snowAtContact.has(point)) snowAtContact.set(point, snowAt(ground, point));
      return snowAtContact.get(point);
    };
    const baseAt: DeformationLookup = (ground, point) => {
      const snow = contactAt(ground, point);
      return snow?.snowDeck || snowDepthOf(snow) > 0 ? null : deformationAt(ground, point);
    };
    // Allocate only on a wheel contact inside the live window. Each surface keeps
    // its own sweep history, including the last tread and any wheelspin.
    const snowDeformationAt: DeformationLookup = (ground, point) => {
      const snow = contactAt(ground, point), height = snowDepthOf(snow);
      if (snow?.snowDeck && height > 0 && !this.decks.has(snow.snowDeck)) {
        const { windowSize, cellSize, cellsPerSide } = this.field;
        const x = point[0] / cellSize - cx, z = point[2] / cellSize - cz;
        if (x >= 0 && x < cellsPerSide && z >= 0 && z < cellsPerSide) {
          const field = new DeformationField({ windowSize, cellSize }), tread = new TerrainTread(cellsPerSide);
          field.recenter(xCentre, zCentre);
          tread.setOrigin(cx, cz);
          this.decks.set(snow.snowDeck, { field, tread, stamper: new WheelTrackStamper(field, false, tread) });
        }
      }
      return snow?.snowDeck && !snow.snowJoin ? null : snowDeformation(height);
    };
    for (const vehicle of vehicles) {
      seen.add(vehicle.id);
      this.stampedWheels += this.stamper.stampVehicle(vehicle.id, vehicle.state, vehicle.definition, baseAt, dtSeconds);
      this.stampedWheels += this.snowStamper.stampVehicle(vehicle.id, vehicle.state, vehicle.definition, snowDeformationAt, dtSeconds);
      for (const [id, deck] of this.decks) {
        let shared = 0;
        const count = deck.stamper.stampVehicle(vehicle.id, vehicle.state, vehicle.definition, (ground, point) => {
          const snow = contactAt(ground, point);
          if (snow?.snowDeck !== id) return null;
          const profile = snowDeformation(snowDepthOf(snow));
          if (profile && snow.snowJoin) shared++;
          return profile;
        }, dtSeconds);
        this.stampedWheels += count - shared;
      }
      vehicle.state.wheels.forEach((wheel, index) => {
        if (!wheel.inContact || !wheel.contactPoint || wheel.groundEntityId === null) return;
        const [x, , z] = wheel.contactPoint;
        const wetness = baseAt(wheel.groundEntityId, wheel.contactPoint)?.wetness ?? 0;
        const inWater = wetness > PUDDLE_WETNESS && this.field.sample(x, z).depth > PUDDLE_DEPTH;
        const id = `${vehicle.id}:${index}`;
        if (inWater) rutContacts.push({
          id, x, y: wheel.contactPoint[1], z, radius: wheel.radius, rotation: wheel.rotation,
          ...(wheel.tractionSlip === undefined ? {} : { tractionSlip: wheel.tractionSlip }),
        });
        contacts.push({
          id, x, z, width: vehicleWheelWidth(vehicle.definition?.wheels[index] ?? wheel), inWater,
        });
      });
    }
    for (const id of this.known) if (!seen.has(id)) {
      this.stamper.forget(id);
      this.snowStamper.forget(id);
      for (const deck of this.decks.values()) deck.stamper.forget(id);
    }
    this.known = seen;
    this.trail.advance(dtSeconds, contacts);
    this.rutWater.advance(dtSeconds, rutContacts);
    this.field.recover(dtSeconds);
  }

  /** Only fresh snow fills ruts. Local thickness caps them until the last patch melts. */
  updateCoverDepth(next: number): void {
    const previousUnits = Math.round(this.coverDepth * DEFORMATION_DEPTH_SCALE);
    const nextUnits = Math.round(next * DEFORMATION_DEPTH_SCALE);
    if (next === 0) {
      this.snowField.decay(Number.MAX_VALUE, 1);
      this.decks.clear();
    } else if (nextUnits > previousUnits) {
      const fill = (nextUnits - previousUnits) / DEFORMATION_DEPTH_SCALE;
      this.snowField.decay(fill, 1);
      for (const deck of this.decks.values()) deck.field.decay(fill, 1);
    }
    this.coverDepth = next;
  }

  /** Physics sees the field stamped after the preceding fixed slice. */
  groundSink(deformationAt: DeformationLookup, snowAt = NO_SNOW): VehicleGroundSinkProvider {
    return (query) => {
      if (query.groundEntityId === null) return null;
      const [x, , z] = query.contactPoint;
      const snow = query.surfaceContact ? query.surfaceContact.terrain : snowAt(query.groundEntityId, query.contactPoint);
      const snowHeight = snowDepthOf(snow);
      if (snowHeight > 0) {
        const field = snow?.snowDeck && !snow.snowJoin ? this.decks.get(snow.snowDeck)?.field : this.snowField;
        if (!field) return { depth: 0, snowHeight, resistance: snowProfile.sinkResistance, slope: 0 };
        const depthAt = (sx: number, sz: number) => Math.min(field.sample(sx, sz).depth, cappedSnowRutLimit(snowHeight));
        const depth = wheelFootprintDepth(depthAt, x, z, query.heading, query.width);
        const slope = rutSlopeAhead(depthAt, x, z, query.heading, query.width, query.radius ?? 0, depth, query.travel ?? 0);
        return { depth, snowHeight, resistance: snowProfile.sinkResistance, slope };
      }
      if (snow?.snowDeck) return null;
      const depthAt = (sx: number, sz: number) => this.field.sample(sx, sz).depth;
      const depth = wheelFootprintDepth(depthAt, x, z, query.heading, query.width);
      if (depth <= 0) return null;
      const profile = deformationAt(query.groundEntityId, query.contactPoint);
      // Dry, firm ground no longer stamps soft ruts, but its existing depressions still guide the wheel.
      if (!profile && !query.surfaceContact?.terrain) return null;
      const slope = rutSlopeAhead(depthAt, x, z, query.heading, query.width, query.radius ?? 0, depth, query.travel ?? 0);
      return { depth, resistance: profile?.sinkResistance ?? 0, slope };
    };
  }

  /** Saves current tracks and coarse history, prioritising authored ground over weather snow. */
  encode(identity: DeformationIdentity): ReturnType<typeof encodeDeformationStateWithinBudget> {
    return encodeDeformationStateWithinBudget({ ...identity, window: this.field, coarse: this.coarse,
      ...(this.snowField.stats().activeCellCount > 0 ? { snow: { field: this.snowField, coverDepth: this.coverDepth } } : {}) });
  }

  snapshot(): TerrainDeformationSnapshot {
    const base = this.field.stats(), snow = this.snowField.stats();
    let activeCells = base.activeCellCount + snow.activeCellCount, maxDepth = Math.max(base.maxDepth, snow.maxDepth);
    for (const deck of this.decks.values()) {
      const stats = deck.field.stats();
      activeCells += stats.activeCellCount;
      maxDepth = Math.max(maxDepth, stats.maxDepth);
    }
    return { activeCells, maxDepth,
      stampedWheels: this.stampedWheels, centre: [...this.centre] };
  }
}

/** The `?debug` World line (Forge's terrain deformation snapshot row). */
export function formatTerrainDeformation(snapshot: TerrainDeformationSnapshot): string {
  const [x, z] = snapshot.centre;
  return `tracks ${snapshot.activeCells} cells, deepest ${(snapshot.maxDepth * 100).toFixed(1)} cm, `
    + `${snapshot.stampedWheels} wheels stamping, window at ${x.toFixed(0)}, ${z.toFixed(0)}`;
}

const VEHICLE_COMPONENT = "forge.vehicle";
/** The checkpoint ledger already belongs to one level, so the codec's level identity is fixed. */
const SAVED_LEVEL = "checkpoint";
const IDENTITY_LIMIT = 4096;

/** The codec's terrain identity: every placed terrain; another set of terrains ignores the saved tracks. */
export function terrainTracksIdentity(placed: readonly string[]): DeformationIdentity {
  const id = placed.length === 0 ? "none" : placed.join(",");
  if (id.length <= IDENTITY_LIMIT) return { levelPath: SAVED_LEVEL, terrainId: id };
  let hash = 0x811c9dc5;
  for (let index = 0; index < id.length; index += 1) hash = Math.imul(hash ^ id.charCodeAt(index), 0x01000193) >>> 0;
  return { levelPath: SAVED_LEVEL, terrainId: `${placed.length} terrains ${hash.toString(16)}` };
}

/** Decodes a saved payload; empty, unreadable or made on other terrain is null. */
export function loadTerrainTracks(payload: string, identity: DeformationIdentity): Omit<SavedTerrainTracks, "recoveryRate"> | null {
  if (payload === "") return null;
  let value: unknown;
  try {
    value = JSON.parse(payload);
  } catch {
    value = null;
  }
  const decoded = decodeDeformationState(value, identity);
  if (decoded.status === "ok") return decoded;
  if (decoded.status === "error") console.warn(`forge.terrainTracks: saved tracks dropped (${decoded.reason}).`);
  return null;
}

/** The World subsystem: stamps after each fixed physics slice, provides {@link TerrainDeformationKey}. */
export function createTerrainDeformation(world: SubsystemContext, options: TerrainDeformationOptions = {}): SubsystemInstance {
  const physics = world.services.get(PhysicsRuntimeKey);
  let runtime: TerrainDeformationRuntime | null = null;
  let identity: DeformationIdentity | null = null;
  let stopSaving: (() => void) | null = null;
  const deformationAt: DeformationLookup = (ground, point) =>
    world.services.get(TerrainResidencyKey)?.samplerFor(ground)?.deformationAt(point) ?? null;
  const snowAt: SnowContactLookup = (ground, point) =>
    world.services.get(TerrainResidencyKey)?.samplerFor(ground)?.contactAt(point)?.terrain;
  const { saveState } = options;
  const payload = () => (runtime && identity ? { payload: JSON.stringify(runtime.encode(identity).payload) } : null);

  const release = () => {
    if (!runtime) return;
    // The checkpoint keeps what the field held: a field that comes back (streamed terrain) loads it again.
    const checkpoint = world.services.get(CheckpointKey);
    const kept = saveState && checkpoint ? payload() : null;
    if (saveState && checkpoint && kept) checkpoint.setState(saveState, kept);
    stopSaving?.();
    stopSaving = null;
    physics?.physics.setVehicleGroundSinkProvider(null);
    runtime = null;
    identity = null;
  };

  const step = (dtSeconds: number) => {
    const residency = world.services.get(TerrainResidencyKey);
    const vehicles = world.services.get(VehicleServiceKey);
    const vehicleComponents = world.componentsOf(VEHICLE_COMPONENT);
    const weather = world.services.get(WorldEnvironmentKey);
    const surface = weather?.controller.weatherDrivesSurface ? weather.controller.current()?.surface : null;
    const coverDepth = surface ? snowCoverDepth(surface, weather?.environment?.surface.snowSpread) : 0;
    const needsSnowWindow = coverDepth > 0 && residency?.hasSurfaceTerrain() && (runtime !== null || vehicleComponents.length > 0);
    if (!physics || !residency || !(residency.deformable() || needsSnowWindow) || !vehicles) {
      if (coverDepth === 0) runtime?.updateCoverDepth(0);
      release();
      return;
    }
    if (!runtime) {
      const checkpoint = world.services.get(CheckpointKey);
      identity = terrainTracksIdentity(residency.placedKeys());
      const saved = saveState && checkpoint ? loadTerrainTracks(checkpoint.state(saveState).payload, identity) : null;
      runtime = new TerrainDeformationRuntime(options, saved && {
        ...saved, recoveryRate: (x, z) => residency.deformationAt([x, 0, z])?.recoveryRate ?? 0,
      });
      if (saveState && checkpoint) stopSaving = checkpoint.provideState(saveState, payload);
      physics.physics.setVehicleGroundSinkProvider(runtime.groundSink(deformationAt, snowAt));
    }
    const live: DeformingVehicle[] = [];
    for (const { actor } of vehicleComponents) {
      const state = vehicles.state(actor.id);
      if (state) live.push({ id: actor.id, state, definition: vehicles.definition(actor.id) });
    }
    const mounted: ActorId | null = world.services.get(VehicleEntryKey)?.mounted() ?? null;
    const focus = live.find(({ id }) => id === mounted) ?? live[0];
    runtime.step(dtSeconds, focus?.state ?? null, live, deformationAt, snowAt, coverDepth);
  };

  const unsubscribe = physics?.physics.onFixedStep(step) ?? null;
  world.services.provide(TerrainDeformationKey, {
    stamp(worldX, worldZ, radius, depth) { runtime?.field.stampDisc([worldX, worldZ], radius, depth, 1, 255, runtime.tread.wipe); },
    sample: (worldX, worldZ) => runtime?.field.sample(worldX, worldZ) ?? { depth: 0, disturbance: 0 },
    takeDirty: () => (runtime ? [...runtime.field.takeDirty(), ...runtime.snowField.takeDirty(), ...runtime.trail.takeDirty()] : []),
    field: () => runtime?.field ?? null,
    snowField: () => runtime?.snowField ?? null,
    deckTracks: id => runtime?.decks.get(id),
    snowCoverDepth: () => runtime?.coverDepth ?? 0,
    trail: () => runtime?.trail ?? null,
    tread: () => runtime?.tread ?? null,
    rutRipples: () => runtime?.rutWater.ripples ?? [],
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
