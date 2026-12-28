import { expect, test } from "vitest";
import { computeVehicleDrive } from "./vehicleDrive.ts";
import { initialVehicleDrivetrainState, measureRoadLoad } from "./vehicleDrivetrain.ts";
import { NEUTRAL_VEHICLE_INPUT, normalizeVehicleDefinition } from "./vehicleTypes.ts";

const DT = 1 / 60;
const MASS = 4500;
const truck = normalizeVehicleDefinition({
  massKg: MASS, maxEngineForce: 50400, aerodynamics: { dragCoefficient: 0, downforceCoefficient: 0 },
  drivetrain: {
    engine: { idleRpm: 600, maxRpm: 3000, torqueCurve: [{ rpm: 600, torqueNm: 1000 }, { rpm: 3000, torqueNm: 850 }] },
    transmission: {
      forwardRatios: [6.48, 3.09, 1.71], finalDriveRatio: 3, efficiency: 0.85, upshiftRpm: 2700, downshiftRpm: 1100, shiftDurationSeconds: 0.5,
    },
    differential: { driveType: "RWD" },
  },
})!;

/** Full throttle for a minute against `resistance` (N) at a speed; returns the gears after the launch (10 s). */
function gears(resistance: (speed: number) => number, measured = true): number[] {
  let speed = 0, load = 0, drivetrain = initialVehicleDrivetrainState(truck);
  const seen: number[] = [];
  for (let slice = 0; slice < 3600; slice += 1) {
    const drive = computeVehicleDrive(truck, { ...NEUTRAL_VEHICLE_INPUT, throttle: 1 }, speed, 0, DT, drivetrain, measured ? load : 0);
    drivetrain = drive.drivetrain;
    const force = drive.wheels.reduce((sum, wheel) => sum + wheel.engineForce, 0);
    const change = (force - resistance(speed)) / MASS * DT;
    speed = Math.max(0, speed + change);
    load = measureRoadLoad(load, force, MASS, change, DT);
    if (slice >= 600 && drivetrain!.gear !== seen.at(-1)) seen.push(drivetrain!.gear);
  }
  return seen;
}

test("the gearbox settles in a gear that holds a tight turn's drag instead of hunting", () => {
  // More than third gear pulls at the upshift speed, less than second does.
  const turning = (speed: number) => 1700 * speed;
  expect(gears(turning)).toEqual([2]);
  expect(gears(turning, false).length).toBeGreaterThan(4);
  expect(gears((speed) => 100 * speed)).toEqual([3]);
});

test("the measured road load follows a steady resistance and one bump does not take it over", () => {
  let load = 0;
  for (let slice = 0; slice < 120; slice += 1) load = measureRoadLoad(load, 12000, MASS, (12000 - 8000) / MASS * DT, DT);
  expect(load).toBeCloseTo(8000, -1);
  expect(measureRoadLoad(load, 12000, MASS, -0.1, DT)).toBeLessThan(14000);
  expect(measureRoadLoad(load, 12000, MASS, 0, 0)).toBe(load);
});
