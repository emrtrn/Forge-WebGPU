// Ported from Forge WebGL engine/terrain/puddleInteraction.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
import type { VehicleWheelState } from "../physics/vehicle/vehicleTypes.ts";
import { lakeWheelContact, LakeRippleState, type LakeRipple, type LakeWheelContact } from "../water/lakeInteraction.ts";
import { samplePuddleWater, type TerrainPuddleGeometry } from "./terrainPuddle.ts";
import type { PuddleWheelRippleSettings } from "./puddleWater.ts";

export const PUDDLE_RIPPLE_SECTORS = 32;
export const PUDDLE_MAX_RIPPLES = 12;
export const PUDDLE_TOTAL_RIPPLES = 48;
export const PUDDLE_MAX_RIPPLE_SHORE_SEGMENTS = 1024;
export const PUDDLE_MAX_WHEEL_CONTACTS = 128;
const SHORE_DROP_STEP = .01;

/** A grounded tyre must cut the current wet surface of the terrain that owns the puddle. */
export function puddleWheelContact(id: string, wheel: VehicleWheelState, width: number, speed: number,
  water: TerrainPuddleGeometry, drop: number, ownsGround: (id: string) => boolean): LakeWheelContact | null {
  const point = wheel.contactPoint;
  if (!wheel.inContact || !point || wheel.groundEntityId === null || !ownsGround(wheel.groundEntityId)) return null;
  const waterAtContact = samplePuddleWater(water, point[0], point[2], drop);
  if (!waterAtContact) return null;
  const contact = lakeWheelContact(id, wheel, width, waterAtContact.level, {
    depthAt: (x, z) => samplePuddleWater(water, x, z, drop)?.depth ?? null,
    offsetAt: () => 0,
  });
  return contact ? { ...contact, entrySpeed: speed } : null;
}

/** Where the lowered plane crosses the published mesh's wet-depth attribute. */
export function puddleRippleShore(water: TerrainPuddleGeometry, drop: number): Float32Array {
  if (drop === 0 && water.shore) return water.shore;
  const { positions, depths } = water;
  const shore: number[] = [];
  for (let vertex = 0; vertex < depths.length; vertex += 3) {
    const a = depths[vertex]! > drop, b = depths[vertex + 1]! > drop, c = depths[vertex + 2]! > drop;
    if (a === b && b === c) continue;
    const segment = shore.length;
    for (let edge = 0; edge < 3; edge += 1) {
      const from = vertex + edge, to = vertex + (edge + 1) % 3;
      const start = depths[from]!, end = depths[to]!;
      if ((start > drop) === (end > drop)) continue;
      const fraction = (drop - start) / (end - start);
      const x = positions[from * 3]!, z = positions[from * 3 + 2]!;
      shore.push(x + (positions[to * 3]! - x) * fraction, z + (positions[to * 3 + 2]! - z) * fraction);
    }
    if (Math.hypot(shore[segment + 2]! - shore[segment]!, shore[segment + 3]! - shore[segment + 1]!) <= 1e-8) shore.length = segment;
    if (shore.length / 4 > PUDDLE_MAX_RIPPLE_SHORE_SEGMENTS) return new Float32Array();
  }
  return Float32Array.from(shore);
}

/** Conservative stop radius for each angular sector. Clip every exact shore
 * segment against the sector cone and find its nearest point. A narrow island
 * between centre rays still blocks the whole sector; waves never jump it.
 * This stops waves at obstacles; it does not simulate diffraction or flow. */
export function puddleRippleStops(x: number, z: number, shore: Float32Array, maximum: number): Float32Array {
  const stops = new Float32Array(PUDDLE_RIPPLE_SECTORS);
  if (!Number.isFinite(x + z + maximum) || maximum <= 0 || !shore.length || shore.length / 4 > PUDDLE_MAX_RIPPLE_SHORE_SEGMENTS) return stops;
  stops.fill(maximum);
  for (let sector = 0; sector < stops.length; sector++) {
    const left = sector * 2 * Math.PI / stops.length, right = (sector + 1) * 2 * Math.PI / stops.length;
    const lx = Math.cos(left), lz = Math.sin(left), rx = Math.cos(right), rz = Math.sin(right);
    for (let i = 0; i < shore.length; i += 4) {
      const ax = shore[i]! - x, az = shore[i + 1]! - z, dx = shore[i + 2]! - shore[i]!, dz = shore[i + 3]! - shore[i + 1]!;
      let lo = 0, hi = 1;
      // cross(left,p)>=0 and cross(p,right)>=0 form the convex sector.
      const a = lx * az - lz * ax, b = lx * dz - lz * dx;
      if (Math.abs(b) < 1e-12) { if (a < -1e-8) continue; }
      else if (b > 0) lo = Math.max(lo, -a / b); else hi = Math.min(hi, -a / b);
      const c = ax * rz - az * rx, d = dx * rz - dz * rx;
      if (Math.abs(d) < 1e-12) { if (c < -1e-8) continue; }
      else if (d > 0) lo = Math.max(lo, -c / d); else hi = Math.min(hi, -c / d);
      if (lo > hi) continue;
      const length = dx * dx + dz * dz;
      const t = Math.max(lo, Math.min(hi, length > 0 ? -(ax * dx + az * dz) / length : 0));
      stops[sector] = Math.min(stops[sector]!, Math.max(0, Math.hypot(ax + dx * t, az + dz * t) - .002));
    }
  }
  return stops;
}

/** Shares the lake emitter's timing, with a shore cache for the puddle's live water level. */
export class PuddleRippleState {
  private readonly state = new LakeRippleState();
  private geometry: TerrainPuddleGeometry | null = null;
  private shoreDrop = -1;
  private reach = 0;
  private shore: Float32Array = new Float32Array();
  private rows = new WeakMap<LakeRipple, Float32Array>();

  get active(): boolean { return this.state.ripples.length > 0; }

  advance(dt: number, contacts: readonly LakeWheelContact[], settings: PuddleWheelRippleSettings, limit: number,
    geometry: TerrainPuddleGeometry, drop: number) {
    this.state.setSettings(settings);
    this.state.setLimit(limit);
    this.state.advance(dt, contacts);
    const ripples = this.state.ripples;
    for (let i = ripples.length - 1; i >= 0; i -= 1) {
      const { x, z } = ripples[i]!;
      if (!samplePuddleWater(geometry, x, z, drop)) ripples.splice(i, 1);
    }
    if (ripples.length === 0) return { ripples, stops: [] };
    // Round toward the shallower footprint. Reuse stops across sub-centimetre fill changes.
    const rounded = Math.ceil(drop / SHORE_DROP_STEP) * SHORE_DROP_STEP;
    // A shallow contact can still be wet below the rounded shoreline.
    const shoreDrop = ripples.every(({ x, z }) => samplePuddleWater(geometry, x, z, rounded)) ? rounded : drop;
    const reach = settings.wheelRippleSpeed * settings.wheelRippleLifetime + settings.wheelRippleWidth * 4;
    if (geometry !== this.geometry || shoreDrop !== this.shoreDrop || reach !== this.reach) {
      this.geometry = geometry;
      this.shore = puddleRippleShore(geometry, shoreDrop);
      this.shoreDrop = shoreDrop;
      this.reach = reach;
      this.rows = new WeakMap();
    }
    const stops = ripples.map((ripple) => {
      const cached = this.rows.get(ripple);
      if (cached) return cached;
      const row = puddleRippleStops(ripple.x, ripple.z, this.shore, reach);
      this.rows.set(ripple, row);
      return row;
    });
    return { ripples, stops };
  }

  clear(): void {
    this.state.clear();
    this.geometry = null;
  }
}
