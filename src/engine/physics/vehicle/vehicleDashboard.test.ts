import { expect, test } from "vitest";
import {
  DIAL_START_DEG, DIAL_SWEEP_DEG, advanceTrip, dialAngle, formatTrip, readVehicleDashboard, rpmDial, speedDial, speedInUnit,
} from "./vehicleDashboard.ts";
import type { VehicleState, VehicleWheelState } from "./vehicleTypes.ts";

const wheel = { position: [0, 0, 0], radius: 0.5, suspensionLength: 0.3, suspensionForce: 0, steering: 0, rotation: 0, inContact: true, groundEntityId: null, contactPoint: null, hardPoint: null } as const satisfies VehicleWheelState;
function state(over: Partial<VehicleState> & { forwardSpeed: number }): VehicleState {
  return { engineLoad: 0, wheels: [wheel, wheel], drivetrain: { engineRpm: 1800, gear: 2, shiftTimeRemaining: 0 }, ...over };
}

test("speed is shown positive in the chosen unit", () => {
  expect(speedInUnit(10, "kmh")).toBeCloseTo(36, 6);
  expect(speedInUnit(-10, "kmh")).toBeCloseTo(36, 6);
  expect(speedInUnit(10, "mph")).toBeCloseTo(22.369, 3);
});

test("the readout carries gear, rpm and lamps from the vehicle's state", () => {
  const driving = readVehicleDashboard(state({ forwardSpeed: 15 }), "kmh", true);
  expect(driving).toMatchObject({ speed: 54, reverse: false, rpm: 1800, gear: "2", handbrake: false, slip: false, headlights: true });

  const reversing = readVehicleDashboard(state({ forwardSpeed: -2, drivetrain: { engineRpm: 1500, gear: -1, shiftTimeRemaining: 0 } }), "kmh", false);
  expect(reversing).toMatchObject({ reverse: true, gear: "R" });

  // Through the power cut of a gear change the window reads N.
  expect(readVehicleDashboard(state({ forwardSpeed: 8, drivetrain: { engineRpm: 2500, gear: 2, shiftTimeRemaining: 0.3 } }), "kmh", false).gear).toBe("N");

  const slipping = readVehicleDashboard(state({ forwardSpeed: 1, wheels: [wheel, { ...wheel, tractionSlip: 0.6 }] }), "kmh", false);
  expect(slipping.slip).toBe(true);
  expect(readVehicleDashboard(state({ forwardSpeed: 1, wheels: [{ ...wheel, tractionSlip: 0.1 }] }), "kmh", false).slip).toBe(false);
});

test("a vehicle without a drivetrain has no rpm or gear, and the handbrake comes from the last input", () => {
  const input = { throttle: 0, brake: 0, steer: 0, handbrake: true };
  const plain = readVehicleDashboard(state({ forwardSpeed: 0, drivetrain: null, telemetry: {
    input, pitchDeg: 0, requestedDriveForce: 0, appliedDriveForce: 0, appliedGroundResistanceForce: 0, bellyResistanceForce: 0, gravityForwardForce: 0,
  } }), "kmh", false);
  expect(plain).toMatchObject({ rpm: null, gear: null, handbrake: true });
});

test("needle angle sweeps 270 degrees and rests on the stops", () => {
  expect(dialAngle(0, 200)).toBe(DIAL_START_DEG);
  expect(dialAngle(200, 200)).toBe(DIAL_START_DEG + DIAL_SWEEP_DEG);
  expect(dialAngle(100, 200)).toBe(0);
  expect(dialAngle(500, 200)).toBe(DIAL_START_DEG + DIAL_SWEEP_DEG);
  expect(dialAngle(-5, 200)).toBe(DIAL_START_DEG);
  expect(dialAngle(Number.NaN, 200)).toBe(DIAL_START_DEG);
});

test("the speedometer numbers every step and rounds its end up to one", () => {
  const dial = speedDial(220);
  expect(dial.max).toBe(220);
  const labels = dial.ticks.filter((tick) => tick.label !== null).map((tick) => tick.label);
  expect(labels).toEqual(["0", "20", "40", "60", "80", "100", "120", "140", "160", "180", "200", "220"]);
  expect(dial.ticks.filter((tick) => !tick.major)).toHaveLength(11);
  expect(speedDial(225).max).toBe(240);
  expect(speedDial(60).ticks.filter((tick) => tick.label !== null)).toHaveLength(7);
  expect(speedDial(300).max).toBe(320);
});

test("the tachometer reads in thousands and reddens from 92% of the engine's limit", () => {
  const dial = rpmDial(3000);
  expect(dial.max).toBe(3500);
  expect(dial.ticks.filter((tick) => tick.label !== null).map((tick) => tick.label)).toEqual(["0", "1", "2", "3"]);
  expect(dial.redZone!.from).toBeCloseTo(dialAngle(2760, 3500), 6);
  expect(dial.redZone!.to).toBe(DIAL_START_DEG + DIAL_SWEEP_DEG);
  expect(rpmDial(6500).max).toBe(7500);
});

test("the trip adds distance in either direction, ignores bad frames and caps a stalled one", () => {
  expect(advanceTrip(0, 20, 0.05)).toBeCloseTo(1, 9);
  expect(advanceTrip(1, -20, 0.05)).toBeCloseTo(2, 9);
  expect(advanceTrip(5, 20, 0)).toBe(5);
  expect(advanceTrip(5, 20, Number.NaN)).toBe(5);
  expect(advanceTrip(5, Number.NaN, 0.016)).toBe(5);
  expect(advanceTrip(0, 20, 10)).toBeCloseTo(2, 9);
  expect(readVehicleDashboard(state({ forwardSpeed: 1 }), "kmh", false, 123).tripMeters).toBe(123);
});

test("the trip reads in the cluster's unit with fewer decimals as it grows", () => {
  expect(formatTrip(0, "kmh")).toBe("0.00");
  expect(formatTrip(1234, "kmh")).toBe("1.23");
  expect(formatTrip(123_456, "kmh")).toBe("123.5");
  expect(formatTrip(1_234_567, "kmh")).toBe("1235");
  expect(formatTrip(1609.344, "mph")).toBe("1.00");
  expect(formatTrip(-5, "kmh")).toBe("0.00");
});
