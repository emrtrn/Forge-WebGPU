/**
 * What an analog instrument cluster shows (DOM-free): the numbers read off a
 * vehicle's state, and the layout of the dials they sweep. The drawing is
 * `runtime/ui/vehicleDashboardView.ts`.
 */
import type { VehicleState } from "./vehicleTypes.ts";

export type DashboardSpeedUnit = "kmh" | "mph";

/** The needle's travel: 270°, from the lower left over the top to the lower right (clockwise from 12 o'clock). */
export const DIAL_START_DEG = -135;
export const DIAL_SWEEP_DEG = 270;

const MPS_TO_KMH = 3.6;
const MPS_TO_MPH = 2.2369362920544;
/** A wheel that cannot put this share of the engine's push on the ground lights the slip lamp. */
const SLIP_LAMP_THRESHOLD = 0.3;

export interface DashboardReadout {
  /** Speed in the cluster's unit, always positive. */
  readonly speed: number;
  readonly reverse: boolean;
  /** Engine speed; null for a vehicle without a drivetrain (no tachometer). */
  readonly rpm: number | null;
  /** "1".."n", "R", or "N" through a gear change; null without a drivetrain. */
  readonly gear: string | null;
  readonly handbrake: boolean;
  readonly slip: boolean;
  readonly headlights: boolean;
  /** Distance driven this play session, in meters (the trip odometer). */
  readonly tripMeters: number;
}

export function speedInUnit(metersPerSecond: number, unit: DashboardSpeedUnit): number {
  return Math.abs(metersPerSecond) * (unit === "mph" ? MPS_TO_MPH : MPS_TO_KMH);
}

/** A frame longer than this (a stalled tab, a breakpoint) counts as this long toward the trip. */
const MAX_TRIP_STEP_SECONDS = 0.1;
const METERS_PER_MILE = 1609.344;

/** The trip distance after `dt` more seconds at `forwardSpeed` (m/s); driving backwards counts too. */
export function advanceTrip(meters: number, forwardSpeed: number, dt: number): number {
  if (!Number.isFinite(forwardSpeed) || !Number.isFinite(dt) || dt <= 0) return meters;
  return meters + Math.abs(forwardSpeed) * Math.min(dt, MAX_TRIP_STEP_SECONDS);
}

/** The trip odometer's digits in the cluster's unit: 12.34 up to 100, then one decimal, then whole numbers. */
export function formatTrip(meters: number, unit: DashboardSpeedUnit): string {
  const distance = Math.max(0, Number.isFinite(meters) ? meters : 0) / (unit === "mph" ? METERS_PER_MILE : 1000);
  return distance < 100 ? distance.toFixed(2) : distance < 1000 ? distance.toFixed(1) : String(Math.round(distance));
}

export function readVehicleDashboard(state: VehicleState, unit: DashboardSpeedUnit, headlights: boolean, tripMeters = 0): DashboardReadout {
  const drivetrain = state.drivetrain;
  const gear = drivetrain === null ? null
    : drivetrain.shiftTimeRemaining > 0 ? "N"
    : drivetrain.gear < 0 ? "R" : String(drivetrain.gear);
  return {
    speed: speedInUnit(state.forwardSpeed, unit),
    reverse: state.forwardSpeed < -0.3,
    rpm: drivetrain?.engineRpm ?? null,
    gear,
    handbrake: state.telemetry?.input.handbrake === true,
    slip: state.wheels.some((wheel) => (wheel.tractionSlip ?? 0) > SLIP_LAMP_THRESHOLD),
    headlights,
    tripMeters,
  };
}

/** Needle angle for `value` on a dial that ends at `max`; a value past either end rests on the stop. */
export function dialAngle(value: number, max: number): number {
  const fraction = max > 0 && Number.isFinite(value) ? Math.min(1, Math.max(0, value / max)) : 0;
  return DIAL_START_DEG + fraction * DIAL_SWEEP_DEG;
}

export interface DialTick {
  readonly angle: number;
  readonly major: boolean;
  /** The numeral beside a major tick. */
  readonly label: string | null;
}

export interface DialModel {
  /** The value at the end of the sweep. */
  readonly max: number;
  readonly ticks: readonly DialTick[];
  /** The red band's start and end angle; null for none. */
  readonly redZone: { readonly from: number; readonly to: number } | null;
}

/** Speedometer: a numeral every 20 (10 on a small dial, 40 on a large one), a tick halfway between. */
export function speedDial(requestedMax: number): DialModel {
  const wanted = Number.isFinite(requestedMax) ? Math.max(10, requestedMax) : 160;
  const step = wanted <= 80 ? 10 : wanted <= 240 ? 20 : 40;
  const max = Math.ceil(wanted / step) * step;
  const ticks: DialTick[] = [];
  for (let value = 0; value <= max + 1e-6; value += step / 2) {
    const major = Math.round(value / (step / 2)) % 2 === 0;
    ticks.push({ angle: dialAngle(value, max), major, label: major ? String(Math.round(value)) : null });
  }
  return { max, ticks, redZone: null };
}

/**
 * Tachometer in thousands of rpm: the sweep reaches a little past the engine's
 * limit and the last stretch (from 92% of the limit) is red.
 */
export function rpmDial(maxRpm: number): DialModel {
  const limit = Number.isFinite(maxRpm) && maxRpm > 0 ? maxRpm : 3000;
  const minor = limit <= 4000 ? 250 : 500;
  const max = Math.ceil(limit * 1.1 / 500) * 500;
  const ticks: DialTick[] = [];
  for (let rpm = 0; rpm <= max + 1e-6; rpm += minor) {
    const major = rpm % 1000 === 0;
    ticks.push({ angle: dialAngle(rpm, max), major, label: major ? String(rpm / 1000) : null });
  }
  return { max, ticks, redZone: { from: dialAngle(limit * 0.92, max), to: dialAngle(max, max) } };
}
