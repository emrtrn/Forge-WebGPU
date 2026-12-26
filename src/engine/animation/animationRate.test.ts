import { expect, test } from "vitest";
import { animationFrameStep, sphereReaches } from "./animationRate.ts";

test("a smaller figure is never posed more often", () => {
  const steps = [2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0].map(animationFrameStep);
  expect(steps[0]).toBe(1);
  expect(steps.at(-1)).toBeGreaterThan(1);
  expect([...steps].sort((a, b) => a - b)).toEqual(steps);
});

test("a body outside the view counts only when its sweep can enter it", () => {
  // The box -1..1 on every axis.
  const planes = [1, 0, 0, 1, -1, 0, 0, 1, 0, 1, 0, 1, 0, -1, 0, 1, 0, 0, 1, 1, 0, 0, -1, 1];
  expect(sphereReaches(planes, 0, 0, 0, 0.5)).toBe(true);
  expect(sphereReaches(planes, 1.4, 0, 0, 0.5)).toBe(true);
  expect(sphereReaches(planes, 5, 0, 0, 0.5)).toBe(false);
  expect(sphereReaches(planes, 5, 0, 0, 0.5, [-10, 0, 0])).toBe(true);
  expect(sphereReaches(planes, 5, 0, 0, 0.5, [-2, 0, 0])).toBe(false);
  expect(sphereReaches(planes, 5, 0, 0, 0.5, [10, 0, 0])).toBe(false);
});
