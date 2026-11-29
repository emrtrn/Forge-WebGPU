import { expect, test } from "@playwright/test";
import type { DisplacedVelocityProbe } from "./fixtures/displacedVelocity.ts";

test("a displaced vertex writes only its object's motion into WebGPU motion vectors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/tests/smoke/fixtures/displacedVelocity.html");
  await page.waitForFunction(() => "probeDisplacedVelocity" in window);
  const { webgpu, step, results } = await page.evaluate(() =>
    (window as unknown as { probeDisplacedVelocity: DisplacedVelocityProbe }).probeDisplacedVelocity());
  expect(webgpu).toBe(true);
  // A bare positionNode: the probe sees the shift as motion.
  expect(results.raw!.still[0]).toBeCloseTo(0.25);
  for (const name of ["placed", "offset", "gpuInstance", "cpuInstance"]) {
    const { still, moved } = results[name]!;
    expect(still, `${name}, still`).toEqual([0, 0]);
    expect(moved[0], `${name}, moved`).toBeCloseTo(step);
    expect(moved[1], `${name}, moved`).toBeCloseTo(0);
  }
  expect(errors).toEqual([]);
});
