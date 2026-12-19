import { RiverHabitatFlag, type sampleRiverHabitat } from "./riverHabitat.ts";

type RiverSample = NonNullable<ReturnType<typeof sampleRiverHabitat>>;
const { wet, unknown, fall, contested } = RiverHabitatFlag;
const UNSAFE = unknown | fall | contested;

function usable(sample: RiverSample | null): sample is RiverSample {
  return sample !== null && !(sample.flags & UNSAFE)
    && Number.isFinite(sample.distance) && Number.isFinite(sample.level) && Number.isFinite(sample.ground);
}

export function riverFlowShelter(sampleAt: (x: number, z: number) => RiverSample | null, x: number, z: number): number {
  let sample = sampleAt(x, z);
  if (!usable(sample)) return 0;

  if (sample.distance < 0.75) {
    const east = sampleAt(x + 0.5, z), west = sampleAt(x - 0.5, z);
    const south = sampleAt(x, z + 0.5), north = sampleAt(x, z - 0.5);
    if (!usable(east) || !usable(west) || !usable(south) || !usable(north)) return 0;
    const dx = east.distance - west.distance, dz = south.distance - north.distance;
    const length = Math.hypot(dx, dz);
    if (!(length > 1e-5) || !Number.isFinite(length)) return 0;

    // Probe in the water so a bank parallel to the current does not block itself.
    const inwardX = dx / length, inwardZ = dz / length;
    let offset = 0.75 - sample.distance;
    let targetX = x + inwardX * offset, targetZ = z + inwardZ * offset;
    sample = sampleAt(targetX, targetZ);
    if (!usable(sample) || !(sample.flags & wet)) {
      offset = Math.max(0, offset - 0.5);
      targetX = x + inwardX * offset;
      targetZ = z + inwardZ * offset;
      sample = sampleAt(targetX, targetZ);
    }
    x = targetX;
    z = targetZ;
  }

  if (!usable(sample) || !(sample.flags & wet)) return 0;
  const { flowX, flowZ } = sample;
  if (!Number.isFinite(flowX) || !Number.isFinite(flowZ) || (flowX === 0 && flowZ === 0)) return 0;
  let blocked = 0;
  for (let k = 1; k <= 6; k++) {
    const upstream = sampleAt(x - 1.5 * k * flowX, z - 1.5 * k * flowZ);
    if (!usable(upstream)) break;
    if (upstream.ground > upstream.level + 0.1) blocked += 7 - k;
  }
  return blocked / 21;
}
