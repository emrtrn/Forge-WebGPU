// When a planar capture may redraw (water reflection interval, user request 2026-12-02).
// A capture is a second drawing of the scene, so water that asks for less than a
// frame-rate refresh lets it wait `intervalMs` between captures. Between captures the
// last texture stays and the material reprojects it by the capture's own camera
// (`render/materials/planarUv.ts`), so a camera move does not slide the image.
// Anything that makes the held texture wrong (first capture, a new camera, a new size,
// the plane or its settings changing) asks `refresh()` for the next frame.

export class CaptureThrottle {
  /** 0 or less: every frame. */
  intervalMs = 0;
  private last = -Infinity;
  private forced = true;

  /** The next `due()` is true whatever the interval. */
  refresh(): void {
    this.forced = true;
  }

  due(now: number): boolean {
    return this.forced || this.intervalMs <= 0 || now - this.last >= this.intervalMs;
  }

  /** A capture was drawn at `now`. */
  captured(now: number): void {
    this.last = now;
    this.forced = false;
  }
}
