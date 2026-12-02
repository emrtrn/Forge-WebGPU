import { describe, expect, test } from "vitest";
import { CaptureThrottle } from "./captureThrottle.ts";

describe("capture throttle", () => {
  test("every frame without an interval; the first capture is always due", () => {
    const throttle = new CaptureThrottle();
    expect(throttle.due(0)).toBe(true);
    throttle.captured(0);
    expect(throttle.due(1)).toBe(true);
  });

  test("with an interval a capture waits it out, and refresh() overrides the wait once", () => {
    const throttle = new CaptureThrottle();
    throttle.intervalMs = 100;
    throttle.captured(1000);
    expect(throttle.due(1050)).toBe(false);
    expect(throttle.due(1100)).toBe(true);
    throttle.refresh();
    expect(throttle.due(1010)).toBe(true);
    throttle.captured(1010);
    expect(throttle.due(1020)).toBe(false);
  });
});
