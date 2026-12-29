import { expect, test } from "vitest";
import { createCpuFrameWindow } from "./cpuFrameWindow.ts";

test("only valid frames count toward warmup and the rolling average", () => {
  const frames = createCpuFrameWindow(30);
  for (let i = 1; i < 30; i++) frames.push(i);
  frames.push(-1);
  frames.push(NaN);
  frames.push(Infinity);
  expect(frames.averageMs()).toBeNull();
  frames.push(30);
  expect(frames.averageMs()).toBe(15.5);
  frames.push(31);
  expect(frames.averageMs()).toBe(16.5);
  frames.clear();
  expect(frames.averageMs()).toBeNull();
  for (let i = 0; i < 30; i++) frames.push(0);
  expect(frames.averageMs()).toBe(0);
});
