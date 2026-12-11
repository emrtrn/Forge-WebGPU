// Ported from Forge WebGL tests/engine/terrainErosion.test.ts @ forge-webgl-final (04b5fb23): checks unchanged, run by
// Vitest; whole file. docs/PORT_LOG.md §2.
import assert from "node:assert/strict";
import { DEFAULT_TERRAIN_EROSION_SETTINGS, erodeTerrainPatch, erodeTerrainRegion, thermalErosionReach, type TerrainErosionSettings } from "./terrainErosion.ts";
import { test } from "vitest";


type Check = (label: string, fn: () => void) => void;
const size = 65;
function run(source: Float64Array, patch: Partial<TerrainErosionSettings> = {}, strength = 0.75) {
  return erodeTerrainRegion({ x0: 0, x1: size - 1, z0: 0, z1: size - 1,
    originX: -32, originZ: -32, spacing: 1, x: 0, z: 0, radius: 26, strength, falloff: 1,
    settings: { ...DEFAULT_TERRAIN_EROSION_SETTINGS, ...patch }, sample: (x, z) => source[z * size + x],
  });
}
const total = (heights: Float64Array) => heights.reduce((sum, height) => sum + height, 0);

export function registerTerrainErosionTests(check: Check): void {
  check("terrain erosion Thermal lowers steep peaks, builds foothills and conserves soil", () => {
    const source = Float64Array.from({ length: size * size }, (_, i) => 25 * Math.exp(-((i % size - 32) ** 2 + (Math.floor(i / size) - 32) ** 2) / 12));
    const output = run(source);
    assert.ok(output[32 * size + 32]! < source[32 * size + 32]! - 1);
    assert.ok(output.some((height, i) => height > source[i]! + 0.05), "soil must accumulate below the eroded slope");
    assert.ok(Math.abs(total(output) - total(source)) < 1e-8);
    assert.deepEqual(run(source, { erosionTalus: 89 }), source, "stable slopes stay intact");
  });

  check("terrain erosion Hydraulic transports sediment downhill and creates seeded channel detail", () => {
    const source = Float64Array.from({ length: size * size }, (_, i) => 20 - 0.4 * Math.min(i % size, 40) + 0.2 * Math.sin(Math.floor(i / size) * 0.5));
    const output = run(source, { erosionHydraulic: true });
    assert.ok(output.every(Number.isFinite));
    assert.ok(output.some((height, i) => height < source[i]! - 0.05), "water must erode the slope");
    assert.ok(output.some((height, i) => height > source[i]! + 0.05), "transported soil must settle");
    assert.ok(total(output) <= total(source) + 1e-7, "runoff may remove soil; deposition must not create new soil");
    assert.deepEqual(output, run(source, { erosionHydraulic: true }));
    assert.notDeepEqual(output, run(source, { erosionHydraulic: true, erosionSeed: 2 }));
  });

  check("terrain erosion Thermal stays bounded on pits and checkerboard slopes at maximum iterations", () => {
    const source = Float64Array.from({ length: size * size }, (_, i) => ((i % size + Math.floor(i / size)) % 2) * 100);
    const output = run(source, { erosionIterations: 64, erosionTalus: 0 }, 1);
    assert.ok(output.every((height) => Number.isFinite(height) && height >= 0 && height <= 100));
    assert.ok(Math.abs(total(output) - total(source)) < 1e-7);
  });

  check("terrain erosion does not disturb flat ground or protected vertices; zero strength/rain/capacity are no-ops", () => {
    const flat = new Float64Array(size * size).fill(7);
    assert.deepEqual(run(flat), flat);
    assert.deepEqual(run(flat, { erosionHydraulic: true }), flat);
    const source = Float64Array.from({ length: size * size }, (_, i) => (i % size) * 2);
    assert.deepEqual(run(source, {}, 0), source);
    assert.deepEqual(run(source, { erosionHydraulic: true, erosionRainAmount: 0 }), source);
    assert.deepEqual(run(source, { erosionHydraulic: true, erosionSedimentCapacity: 0 }), source);
    for (const hydraulic of [false, true]) {
      const output = run(source, { erosionHydraulic: hydraulic });
      for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
        if (Math.hypot(x - 32, z - 32) >= 26) assert.equal(output[z * size + x], source[z * size + x]);
      }
    }
  });

  check("terrain erosion handles holes and outer boundaries without writing outside the mask", () => {
    for (const hydraulic of [false, true]) {
      const output = erodeTerrainRegion({ x0: 0, x1: 16, z0: 0, z1: 16, spacing: 1, originX: 0, originZ: 0,
        x: 1, z: 1, radius: 10, strength: 1, falloff: 1, settings: { ...DEFAULT_TERRAIN_EROSION_SETTINGS, erosionHydraulic: hydraulic },
        sample: (x, z) => x >= 5 && x <= 7 && z >= 5 && z <= 7 ? undefined : x * 2 + z,
      });
      for (let z = 0; z <= 16; z++) for (let x = 0; x <= 16; x++) {
        assert.equal(Number.isNaN(output[z * 17 + x]), x >= 5 && x <= 7 && z >= 5 && z <= 7);
      }
    }
  });

  check("terrain erosion validates settings and bounds expensive brush allocations", () => {
    const source = new Float64Array(size * size);
    for (const invalid of [{ erosionIterations: 0 }, { erosionIterations: 65 }, { erosionTalus: NaN },
      { erosionRainAmount: -1 }, { erosionSedimentCapacity: Infinity }, { erosionEvaporation: 2 }, { erosionSeed: -1 }]) {
      assert.throws(() => run(source, invalid), /Invalid terrain erosion settings/);
    }
    assert.throws(() => erodeTerrainRegion({ x0: 0, x1: 1024, z0: 0, z1: 1024, spacing: 0.01, originX: 0, originZ: 0,
      x: 1, z: 1, radius: 10, strength: 1, falloff: 1, settings: DEFAULT_TERRAIN_EROSION_SETTINGS, sample: () => 0,
    }), /reduce Brush Size/);
  });
}

registerTerrainErosionTests(test as unknown as Parameters<typeof registerTerrainErosionTests>[0]);

test("thermal erosion is bit-identical inside a patch with a full halo", () => {
  const size = 96, iterations = 8, halo = thermalErosionReach(iterations);
  const settings = { ...DEFAULT_TERRAIN_EROSION_SETTINGS, erosionIterations: iterations };
  const source = (x: number, z: number) => 4 * Math.sin(x * 0.9) * Math.cos(z * 0.7) + Math.sin(x + z) * 2;
  const simulate = (x0: number, z0: number, width: number, depth: number) => {
    const mask = Float64Array.from({ length: width * depth }, (_, index) => {
      const x = x0 + index % width, z = z0 + Math.floor(index / width);
      return ((x * 17 + z * 13 + x * z) % 31) / 30;
    });
    const heights = Float64Array.from(mask, (weight, index) => weight === 0 ? NaN
      : source(x0 + index % width, z0 + Math.floor(index / width)));
    erodeTerrainPatch({ x0, z0, width, depth, spacing: 1, heights, mask, strength: 0.85, settings });
    return heights;
  };
  const whole = simulate(0, 0, size, size);
  const x0 = 11, z0 = 19, width = 63, depth = 56;
  const window = simulate(x0, z0, width, depth);
  const bytes = (samples: Float64Array) => new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  for (let j = halo; j < depth - halo; j += 1) {
    const from = (z0 + j) * size + x0 + halo;
    assert.deepEqual(bytes(window.subarray(j * width + halo, (j + 1) * width - halo)),
      bytes(whole.subarray(from, from + width - 2 * halo)));
  }
  assert.ok(whole.some((height, i) => Number.isFinite(height) && height !== source(i % size, Math.floor(i / size))));
});
