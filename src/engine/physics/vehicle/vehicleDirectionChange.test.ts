import { expect, test } from "vitest";
import { computeVehicleDrive } from "./vehicleDrive.ts";
import { initialVehicleDrivetrainState } from "./vehicleDrivetrain.ts";
import { NEUTRAL_VEHICLE_INPUT, normalizeVehicleDefinition, type VehicleDefinition, type VehicleInput } from "./vehicleTypes.ts";

function car(): VehicleDefinition {
  return normalizeVehicleDefinition({
    maxEngineForce: 100000, maxBrakeForce: 40000,
    drivetrain: {
      engine: { torqueCurve: [{ rpm: 0, torqueNm: 200 }], engineBrakeTorqueNm: 60 },
      transmission: { forwardRatios: [2], reverseRatio: 2, finalDriveRatio: 3, efficiency: 1, shiftDurationSeconds: 0.5 },
      differential: { driveType: "RWD", frontTorqueShare: 0.25 },
    },
  })!;
}
const forward: VehicleInput = { ...NEUTRAL_VEHICLE_INPUT, throttle: 1 };
const back: VehicleInput = { ...NEUTRAL_VEHICLE_INPUT, brake: 1 };
const braking = (result: ReturnType<typeof computeVehicleDrive>): number => result.wheels.reduce((sum, wheel) => sum + wheel.brakeForce, 0);

test("the opposite pedal brakes hard while the car still rolls the other way", () => {
  const def = car();
  const rollingBack = { engineRpm: 600, gear: -1, shiftTimeRemaining: 0 };
  const stopping = computeVehicleDrive(def, forward, -4, 0, 1 / 60, rollingBack);
  expect(braking(stopping)).toBeGreaterThanOrEqual(def.maxBrakeForce);
  const rollingOn = computeVehicleDrive(def, back, 4, 0, 1 / 60, initialVehicleDrivetrainState(def));
  expect(braking(rollingOn)).toBeGreaterThanOrEqual(def.maxBrakeForce);
});

test("through the reverse to forward gear change the brake holds the car on a slope", () => {
  const def = car();
  const reverse = { engineRpm: 600, gear: -1, shiftTimeRemaining: 0 };
  // Slow enough to change direction: the gear flips to 1 and the power is cut for the shift.
  let step = computeVehicleDrive(def, forward, -0.2, 0, 1 / 60, reverse);
  expect(step.drivetrain!.gear).toBe(1);
  expect(step.drivetrain!.shiftTimeRemaining).toBeGreaterThan(0);
  expect(braking(step)).toBeGreaterThanOrEqual(def.maxBrakeForce);
  // Still rolling a little backwards mid-shift: still held.
  step = computeVehicleDrive(def, forward, -0.4, 0, 1 / 60, step.drivetrain);
  expect(braking(step)).toBeGreaterThanOrEqual(def.maxBrakeForce);
  // The same the other way round.
  const forwardGear = { engineRpm: 600, gear: 1, shiftTimeRemaining: 0 };
  const turning = computeVehicleDrive(def, back, 0.2, 0, 1 / 60, forwardGear);
  expect(turning.drivetrain!.gear).toBe(-1);
  expect(braking(turning)).toBeGreaterThanOrEqual(def.maxBrakeForce);
});

test("a gear change under way in the pedal's direction does not brake", () => {
  const def = car();
  const upshifting = { engineRpm: 2500, gear: 1, shiftTimeRemaining: 0.3 };
  expect(braking(computeVehicleDrive(def, forward, 12, 0, 1 / 60, upshifting))).toBe(0);
  // After the change, with the gear in and the cut over, the pedal drives.
  const done = computeVehicleDrive(def, forward, 0, 0, 1 / 60, { engineRpm: 600, gear: 1, shiftTimeRemaining: 0 });
  expect(braking(done)).toBe(0);
  expect(done.wheels.some((wheel) => wheel.engineForce > 0)).toBe(true);
});

test("the handbrake cuts the drive so it still brakes while the throttle is held", () => {
  const def = car();
  const held = { engineRpm: 1500, gear: 1, shiftTimeRemaining: 0 };
  const driving = computeVehicleDrive(def, forward, 8, 0, 1 / 60, held);
  expect(driving.wheels.some((wheel) => wheel.engineForce > 0)).toBe(true);
  const handbraking = computeVehicleDrive(def, { ...forward, handbrake: true }, 8, 0, 1 / 60, held);
  expect(handbraking.wheels.every((wheel) => wheel.engineForce === 0)).toBe(true);
  expect(handbraking.wheels.some((wheel) => wheel.brakeForce > 0)).toBe(true);
});
