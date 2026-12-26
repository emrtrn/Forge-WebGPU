// How often a skeletal mesh takes a new pose (crowds). Posing an animated rig
// is CPU work per bone, so a figure that is small on screen is posed every
// second or third frame. Frames, not seconds: the work per frame stays the
// same when the frame rate drops. Its clip time and animation events still
// advance every frame.

/** Part of the view's height from which every frame poses (a person closer than about 22 m at 45 degrees). */
const EVERY_FRAME = 0.1;
/** And every second frame; below it every third. */
const EVERY_SECOND = 0.04;

/** Frames between two poses of a figure that spans `screenSize` of the view's height. */
export function animationFrameStep(screenSize: number): number {
  return screenSize >= EVERY_FRAME ? 1 : screenSize >= EVERY_SECOND ? 2 : 3;
}

/**
 * Whether a sphere, or anything it passes over when it moves by `sweep`, may
 * lie in the frustum: a body with no sweep, its shadow with the light's
 * direction times its reach. Never misses; may answer true for a near miss.
 */
export function sphereReaches(planes: ArrayLike<number>, x: number, y: number, z: number, radius: number, sweep: readonly [number, number, number] | null = null): boolean {
  for (let i = 0; i + 3 < planes.length; i += 4) {
    const a = planes[i]!, b = planes[i + 1]!, c = planes[i + 2]!;
    const start = a * x + b * y + c * z + planes[i + 3]!;
    const along = sweep ? a * sweep[0] + b * sweep[1] + c * sweep[2] : 0;
    if (Math.max(start, start + along) < -radius) return false;
  }
  return true;
}
