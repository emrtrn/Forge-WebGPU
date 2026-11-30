import { expect, test } from "@playwright/test";
import { isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";
import { SMOKE_SCENES } from "./renderScenes.ts";

function inverseDft2(input: number[], size: number): number[] {
  const expected = new Array<number>(input.length).fill(0);
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    const index = 4 * (z * size + x);
    for (let kz = 0; kz < size; kz++) for (let kx = 0; kx < size; kx++) {
      const phase = 2 * Math.PI * (x * kx + z * kz) / size;
      const source = 4 * (kz * size + kx);
      for (const channel of [0, 2]) {
        const real = input[source + channel]!;
        const imaginary = input[source + channel + 1]!;
        expected[index + channel]! += (real * Math.cos(phase) - imaginary * Math.sin(phase)) / size ** 2;
        expected[index + channel + 1]! += (real * Math.sin(phase) + imaginary * Math.cos(phase)) / size ** 2;
      }
    }
  }
  return expected;
}

test("ocean FFT: staged and workgroup compute agree with the CPU inverse DFT", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if ((message.type() === "error" || message.text().includes("GPUValidationError")) && !isOptionalHlodMiss(message)) errors.push(message.text());
  });
  const island = SMOKE_SCENES.find((scene) => scene.id === "island")!;
  await openSmokeLevel(page, island.level, island.poses[0]!);

  const size = 8;
  const input = Array.from({ length: size ** 2 * 4 }, (_, index) => Math.fround(Math.sin(index * 0.37) + Math.cos(index * 0.81)));
  const expected = inverseDft2(input, size);
  const result = await page.evaluate(async ({ size, input, moduleUrl, threeUrl }) => {
    type Three = typeof import("three/webgpu");
    type Fft = typeof import("../../src/render/water/inverseFft.ts");
    const { StorageBufferAttribute, WebGPURenderer }: Three = await import(threeUrl);
    const { createInverseFft }: Fft = await import(moduleUrl);
    const renderer = new WebGPURenderer({ trackTimestamp: true });
    await renderer.init();
    const backend = renderer.backend as { isWebGPUBackend?: boolean; trackTimestamp?: boolean };
    if (!backend.isWebGPUBackend) throw new Error("The FFT requires real WebGPU.");
    const source = new StorageBufferAttribute(Float32Array.from(input), 4);
    const paths = ["staged", "workgroup"] as const;
    const results: number[][] = [];
    try {
      for (const path of paths) {
        const fft = createInverseFft(size, source, path);
        try {
          fft.dispatch(renderer);
          results.push(Array.from(new Float32Array(await renderer.getArrayBufferAsync(fft.output) as ArrayBuffer)));
        } finally { fft.dispose(); }
      }
      await renderer.resolveTimestampsAsync("compute");
      const large = new StorageBufferAttribute(256 * 256, 4);
      const candidates = paths.map((path) => createInverseFft(256, large, path));
      const samples: Record<(typeof paths)[number], number[]> = { staged: [], workgroup: [] };
      try {
        for (let round = -10; round < 150; round++) {
          for (const index of round % 2 === 0 ? [0, 1] : [1, 0]) {
            candidates[index]!.dispatch(renderer);
            const elapsed = await renderer.resolveTimestampsAsync("compute");
            if (round >= 0 && backend.trackTimestamp && typeof elapsed === "number" && Number.isFinite(elapsed) && elapsed >= 0) samples[paths[index]!].push(elapsed);
          }
        }
      } finally {
        candidates.forEach((candidate) => candidate.dispose());
        large.dispose();
      }
      return { results, samples };
    } finally {
      source.dispose();
      renderer.dispose();
    }
  }, { size, input, moduleUrl: "/src/render/water/inverseFft.ts", threeUrl: "/node_modules/.vite/deps/three_webgpu.js" });
  for (const actual of result.results) {
    expect(actual).toHaveLength(expected.length);
    const maxError = Math.max(...actual.map((sample, index) => Math.abs(sample - expected[index]!)));
    expect(maxError).toBeLessThan(0.00001);
  }
  const p95 = (values: number[]) => values.sort((a, b) => a - b)[Math.ceil(values.length * .95) - 1] ?? null;
  const blockP95 = (samples: number[]) => [0, 50, 100].map((start) => p95(samples.slice(start, start + 50)));
  const report = { stagedMs: p95(result.samples.staged), workgroupMs: p95(result.samples.workgroup),
    stagedBlocks: blockP95(result.samples.staged), workgroupBlocks: blockP95(result.samples.workgroup), samples: result.samples.staged.length };
  console.log("Ocean IFFT 256² compute p95 (ms)", report);
  await info.attach("ocean-fft-measurement", { body: JSON.stringify(report), contentType: "application/json" });
  if (result.samples.staged.length) expect(result.samples.workgroup).toHaveLength(result.samples.staged.length);
  expect(errors).toEqual([]);
});
