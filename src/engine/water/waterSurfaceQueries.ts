import { createServiceKey } from "../../core/index.ts";

/** Mean water level in metres over a settled wet footprint, or null on dry ground. */
type WaterLevelAt = (x: number, z: number) => number | null;

export const WaterSurfaceLevelKey = createServiceKey<WaterLevelAt>("forge.water.surfaceLevel");
export const PuddleSurfaceLevelKey = createServiceKey<WaterLevelAt>("forge.puddle.surfaceLevel");
