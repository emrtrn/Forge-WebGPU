import { expect, test } from "@playwright/test";
import type { SkeletalVelocityProbe } from "./fixtures/skeletalVelocity.ts";

test("skeletal clip weights preserve playback time and animated bones write WebGPU motion vectors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto("/tests/smoke/fixtures/skeletalVelocity.html");
  await page.waitForFunction(() => "probeSkeletalVelocity" in window);
  const result = await page.evaluate(() =>
    (window as unknown as { probeSkeletalVelocity: SkeletalVelocityProbe }).probeSkeletalVelocity());
  expect(result.webgpu).toBe(true);
  expect(result.idle.velocity).toEqual([0, 0]);
  expect(result.blended.x).toBeCloseTo(0.0625);
  expect(result.blended.velocity[0]).toBeCloseTo(0.0625);
  expect(result.advanced.x).toBeCloseTo(0.1875);
  expect(result.advanced.velocity[0]).toBeCloseTo(0.125);
  expect(result.stationary.velocity).toEqual([0, 0]);
  expect(errors).toEqual([]);
});
