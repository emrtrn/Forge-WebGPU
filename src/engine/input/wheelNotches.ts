// Ported from Forge WebGL src/input/pointerCursorSource.ts (wheelNotches) @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.

/**
 * Converts a raw `WheelEvent` delta into scroll notches (positive = scrolled
 * down / away, the conventional "zoom out" direction). Pure, so the deltaMode
 * arithmetic is unit-tested without a browser.
 *
 * Browsers report the same gesture in pixels, lines or pages depending on the
 * device and platform; normalizing here keeps a mode's zoom step meaning the
 * same everywhere. A single event is clamped so a coarse trackpad flick cannot
 * jump the whole zoom range in one frame.
 */
export function wheelNotches(deltaY: number, deltaMode: number): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
  // 0 = pixel, 1 = line, 2 = page (WheelEvent.DOM_DELTA_*).
  const perNotch = deltaMode === 1 ? 3 : deltaMode === 2 ? 1 : 100;
  const notches = deltaY / perNotch;
  return notches < -3 ? -3 : notches > 3 ? 3 : notches;
}
