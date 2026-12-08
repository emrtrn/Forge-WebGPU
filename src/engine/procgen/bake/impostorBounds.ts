// Per-view bounds of a baked impostor atlas (vegetation plan PG3b step 2,
// PG3B_ADVANCED_OCTAHEDRAL_IMPOSTOR_PLAN.md §PG3b.2): for every frame of the
// hemi-octahedral grid, the rectangle (and optionally horizontal bands) its
// covered texels occupy, in the frame's own image plane. The one source of
// truth for the tight card (the runtime opens the quad only as far as the
// blended frames reach) and for the cropped re-bake.
//
// Units: the frame plane in sphere radii, x right and y up, -1..1 across the
// frame (the bake's camera spans the bounding sphere: halfWidth = halfHeight =
// radius). Frame (i, j) occupies atlas columns i × frameSize.., rows
// j × frameSize.. (row 0 the top), as impostorAtlas.ts lays it out; a
// multi-layer atlas (a tree's wood | leaves) sits side by side in one image
// and every layer counts.
//
// Conservative: a texel counts from `alphaCut` up, then everything grows by
// `padTexels` on every side (bilinear filtering and the dilated rim) and is
// clamped to the frame. A frame with nothing covered is empty (min > max).

export interface ImpostorFrameRect {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface ImpostorFrameBounds {
  readonly rect: ImpostorFrameRect;
  /**
   * `bands` horizontal strips of equal height over the whole frame, top first; each strip's [minX, maxX] (the
   * covered texels of its rows and of the rows within the pad above and below it), or null when none.
   * Absent when no bands were asked for.
   */
  readonly bands?: readonly (readonly [number, number] | null)[];
}

export interface ImpostorBoundsOptions {
  /** Frames per side. */
  readonly views: number;
  /** Pixels per frame side. */
  readonly frameSize: number;
  /** Layers side by side in the image (2: wood left, leaves right). Default 1. */
  readonly layers?: number;
  /** Coverage (albedo alpha, 0..255) from which a texel counts. Default 8. */
  readonly alphaCut?: number;
  /** Texels added on every side. Default 1. */
  readonly padTexels?: number;
  /** Horizontal strips per frame; 0 or absent: the rectangle only. */
  readonly bands?: number;
}

export const EMPTY_FRAME_RECT: ImpostorFrameRect = { minX: 1, maxX: -1, minY: 1, maxY: -1 };

export const isEmptyFrameRect = (rect: ImpostorFrameRect): boolean => rect.minX > rect.maxX || rect.minY > rect.maxY;

/**
 * The bounds of every frame, frame (i, j) at index j × views + i. `albedo` is RGBA, `layers × views × frameSize`
 * texels wide and `views × frameSize` high; coverage in alpha.
 */
export function impostorFrameBounds(albedo: Uint8Array, options: ImpostorBoundsOptions): ImpostorFrameBounds[] {
  const { views, frameSize } = options;
  const layers = Math.max(1, Math.floor(options.layers ?? 1));
  const alphaCut = options.alphaCut ?? 8;
  const pad = Math.max(0, Math.floor(options.padTexels ?? 1));
  const bands = Math.max(0, Math.floor(options.bands ?? 0));
  const size = views * frameSize, width = size * layers;
  if (albedo.length !== width * size * 4) throw new Error(`impostorFrameBounds: ${albedo.length} bytes, expected ${width * size * 4}`);
  // Texel edge `t` (0..frameSize) to the plane: x from -1 at the left, y from +1 at the top.
  const planeX = (t: number) => Math.min(1, Math.max(-1, (t / frameSize) * 2 - 1));
  const planeY = (t: number) => Math.min(1, Math.max(-1, 1 - (t / frameSize) * 2));
  const rowMin = new Int32Array(frameSize), rowMax = new Int32Array(frameSize);
  const result: ImpostorFrameBounds[] = [];
  for (let j = 0; j < views; j += 1) for (let i = 0; i < views; i += 1) {
    let x0 = frameSize, x1 = -1, y0 = frameSize, y1 = -1;
    for (let y = 0; y < frameSize; y += 1) {
      let lo = frameSize, hi = -1;
      const row = (j * frameSize + y) * width;
      for (let layer = 0; layer < layers; layer += 1) {
        const start = row + layer * size + i * frameSize;
        for (let x = 0; x < frameSize; x += 1) {
          if (albedo[(start + x) * 4 + 3]! < alphaCut) continue;
          if (x < lo) lo = x;
          if (x > hi) hi = x;
        }
      }
      rowMin[y] = lo; rowMax[y] = hi;
      if (hi < 0) continue;
      if (lo < x0) x0 = lo;
      if (hi > x1) x1 = hi;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    if (x1 < 0) {
      result.push(bands ? { rect: EMPTY_FRAME_RECT, bands: new Array<null>(bands).fill(null) } : { rect: EMPTY_FRAME_RECT });
      continue;
    }
    const rect: ImpostorFrameRect = { minX: planeX(x0 - pad), maxX: planeX(x1 + 1 + pad), minY: planeY(y1 + 1 + pad), maxY: planeY(y0 - pad) };
    if (!bands) { result.push({ rect }); continue; }
    const strips = Array.from({ length: bands }, (_, b) => {
      const top = Math.floor((b * frameSize) / bands), bottom = Math.floor(((b + 1) * frameSize) / bands);
      let lo = frameSize, hi = -1;
      for (let y = Math.max(0, top - pad); y < Math.min(frameSize, bottom + pad); y += 1) {
        if (rowMax[y]! < 0) continue;
        if (rowMin[y]! < lo) lo = rowMin[y]!;
        if (rowMax[y]! > hi) hi = rowMax[y]!;
      }
      return hi >= 0 ? [planeX(lo - pad), planeX(hi + 1 + pad)] as const : null;
    });
    result.push({ rect, bands: strips });
  }
  return result;
}

/**
 * The impostor slot's `frames` (PG3b.2): per frame, in frame order, four bytes as hex — the rectangle's left,
 * right, top and bottom texel edges (0..frameSize, row 0 the top). Every rectangle edge sits on a texel edge
 * (impostorFrameBounds), so the encoding is exact. An empty frame is 00000000.
 */
export function encodeImpostorFrames(bounds: readonly ImpostorFrameBounds[], frameSize: number): string {
  if (frameSize > 255) throw new Error(`encodeImpostorFrames: frame size ${frameSize} does not fit a byte`);
  const edge = (plane: number) => Math.round(((plane + 1) / 2) * frameSize);
  const hex = (value: number) => value.toString(16).padStart(2, "0");
  return bounds.map(({ rect }) => (isEmptyFrameRect(rect) ? "00000000"
    : [edge(rect.minX), edge(rect.maxX), frameSize - edge(rect.maxY), frameSize - edge(rect.minY)].map(hex).join(""))).join("");
}

/**
 * The slot's `frames` as plane rectangles, four floats per frame (minX, maxX, minY, maxY); an empty frame is
 * the point at the centre (it adds nothing to a union of rectangles). Null when the text is absent or does not
 * describe `views` × `views` frames of `frameSize` (the caller draws the full card).
 */
export function decodeImpostorFrames(hex: string | null | undefined, views: number, frameSize: number): Float32Array | null {
  const count = views * views;
  if (typeof hex !== "string" || hex.length !== count * 8 || !/^[0-9a-f]*$/i.test(hex) || !(frameSize > 0 && frameSize <= 255)) return null;
  const out = new Float32Array(count * 4);
  for (let k = 0; k < count; k += 1) {
    const [left, right, top, bottom] = [0, 1, 2, 3].map((n) => Number.parseInt(hex.slice(k * 8 + n * 2, k * 8 + n * 2 + 2), 16)) as [number, number, number, number];
    if (left >= right || top >= bottom || right > frameSize || bottom > frameSize) continue;
    out[k * 4] = (left / frameSize) * 2 - 1;
    out[k * 4 + 1] = (right / frameSize) * 2 - 1;
    out[k * 4 + 2] = 1 - (bottom / frameSize) * 2;
    out[k * 4 + 3] = 1 - (top / frameSize) * 2;
  }
  return out;
}

/** Area of the rectangle as a share of the full frame (0..1); 0 when empty. */
export function frameRectShare(rect: ImpostorFrameRect): number {
  return isEmptyFrameRect(rect) ? 0 : ((rect.maxX - rect.minX) * (rect.maxY - rect.minY)) / 4;
}
