// Per-view bounds of a baked impostor (vegetation plan PG3b steps 2–4,
// PG3B_ADVANCED_OCTAHEDRAL_IMPOSTOR_PLAN.md §PG3b.2 / PG3b.4): for every frame
// of the hemi-octahedral grid, the rectangle its covered texels occupy in the
// frame's own image plane. The bake re-rasterizes each frame into that
// rectangle (the cropped atlas: the tree fills the frame) and the runtime both
// opens the card only that far and maps the plane onto the cropped frame.
//
// Units: the frame plane in sphere radii, x right and y up, -1..1 across the
// canonical frame (the bake's camera spans the bounding sphere: halfWidth =
// halfHeight = radius). Texel edges count 0..frameSize of the canonical frame,
// row 0 the top. Frame (i, j) of an atlas occupies columns i × frameSize..,
// rows j × frameSize..; a multi-layer atlas (a tree's wood | leaves) sits side
// by side in one image and every layer counts.
//
// Conservative: a texel counts from `alphaCut` up, then the rectangle grows by
// `padTexels` on every side (bilinear filtering and the dilated rim) and is
// clamped to the frame. A frame with nothing covered is empty (min > max).

export interface ImpostorFrameRect {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

/** A rectangle on the canonical frame's texel edges: columns left..right, rows top..bottom (0..frameSize). */
export interface ImpostorTexelRect {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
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
}

export const EMPTY_FRAME_RECT: ImpostorFrameRect = { minX: 1, maxX: -1, minY: 1, maxY: -1 };

export const isEmptyFrameRect = (rect: ImpostorFrameRect): boolean => rect.minX > rect.maxX || rect.minY > rect.maxY;

/** Texel edges to the plane: x from -1 at the left, y from +1 at the top. */
export function texelRectToPlane(rect: ImpostorTexelRect | null, frameSize: number): ImpostorFrameRect {
  if (!rect) return EMPTY_FRAME_RECT;
  return { minX: (rect.left / frameSize) * 2 - 1, maxX: (rect.right / frameSize) * 2 - 1, minY: 1 - (rect.bottom / frameSize) * 2, maxY: 1 - (rect.top / frameSize) * 2 };
}

/**
 * The covered texels of one frame, padded and clamped, as texel edges; null when nothing is covered.
 * `alphaAt(x, y)` reads the frame's coverage (0..255, the largest over its layers).
 */
export function coveredTexelRect(alphaAt: (x: number, y: number) => number, frameSize: number, alphaCut = 8, padTexels = 1): ImpostorTexelRect | null {
  let x0 = frameSize, x1 = -1, y0 = frameSize, y1 = -1;
  for (let y = 0; y < frameSize; y += 1) for (let x = 0; x < frameSize; x += 1) {
    if (alphaAt(x, y) < alphaCut) continue;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const pad = Math.max(0, Math.floor(padTexels));
  return { left: Math.max(0, x0 - pad), right: Math.min(frameSize, x1 + 1 + pad), top: Math.max(0, y0 - pad), bottom: Math.min(frameSize, y1 + 1 + pad) };
}

/**
 * The cropped frame for `rect` (PG3b.4): grown so that, once the crop fills the frame, `gutter` texels of the
 * cropped frame stay empty on every side (its mips do not reach a neighbour frame's tree), snapped outward to
 * canonical texel edges (the table stores it exactly) and clamped to the frame.
 */
export function cropTexelRect(rect: ImpostorTexelRect, frameSize: number, gutter: number): ImpostorTexelRect {
  const share = Math.min(0.45, Math.max(0, gutter) / frameSize);
  const grow = (low: number, high: number): [number, number] => {
    const extra = ((high - low) / (1 - 2 * share) - (high - low)) / 2;
    return [Math.max(0, Math.floor(low - extra)), Math.min(frameSize, Math.ceil(high + extra))];
  };
  const [left, right] = grow(rect.left, rect.right);
  const [top, bottom] = grow(rect.top, rect.bottom);
  return { left, right, top, bottom };
}

/** The bounds of every frame of an atlas image, frame (i, j) at index j × views + i (null: empty). */
export function impostorTexelRects(albedo: Uint8Array, options: ImpostorBoundsOptions): (ImpostorTexelRect | null)[] {
  const { views, frameSize } = options;
  const layers = Math.max(1, Math.floor(options.layers ?? 1));
  const size = views * frameSize, width = size * layers;
  if (albedo.length !== width * size * 4) throw new Error(`impostorTexelRects: ${albedo.length} bytes, expected ${width * size * 4}`);
  const result: (ImpostorTexelRect | null)[] = [];
  for (let j = 0; j < views; j += 1) for (let i = 0; i < views; i += 1) {
    result.push(coveredTexelRect((x, y) => {
      let alpha = 0;
      for (let layer = 0; layer < layers; layer += 1) alpha = Math.max(alpha, albedo[((j * frameSize + y) * width + layer * size + i * frameSize + x) * 4 + 3]!);
      return alpha;
    }, frameSize, options.alphaCut ?? 8, options.padTexels ?? 1));
  }
  return result;
}

/** Hex digits per texel edge in the slot's `frames` (edges 0..4095: every frame size a recipe offers). */
export const IMPOSTOR_FRAME_EDGE_DIGITS = 3;
const FRAME_DIGITS = IMPOSTOR_FRAME_EDGE_DIGITS * 4;

/**
 * The impostor slot's `frames`: per frame, in frame order, the rectangle's left, right, top and bottom texel
 * edges (0..frameSize), three hex digits each. An empty frame is all zeros.
 */
export function encodeImpostorFrames(rects: readonly (ImpostorTexelRect | null)[], frameSize: number): string {
  if (frameSize >= 16 ** IMPOSTOR_FRAME_EDGE_DIGITS) throw new Error(`encodeImpostorFrames: frame size ${frameSize} does not fit ${IMPOSTOR_FRAME_EDGE_DIGITS} hex digits`);
  const hex = (value: number) => value.toString(16).padStart(IMPOSTOR_FRAME_EDGE_DIGITS, "0");
  return rects.map((rect) => (rect ? [rect.left, rect.right, rect.top, rect.bottom].map(hex).join("") : "0".repeat(FRAME_DIGITS))).join("");
}

/**
 * Plane rectangles as the runtime's table, four floats per frame (minX, maxX, minY, maxY); an empty frame is
 * the point at the centre (it adds nothing to a union of rectangles, and no texel maps onto it).
 */
export function impostorFrameTable(rects: readonly (ImpostorTexelRect | null)[], frameSize: number): Float32Array {
  const out = new Float32Array(rects.length * 4);
  rects.forEach((rect, k) => {
    if (!rect || rect.left >= rect.right || rect.top >= rect.bottom) return;
    const plane = texelRectToPlane(rect, frameSize);
    out.set([plane.minX, plane.maxX, plane.minY, plane.maxY], k * 4);
  });
  return out;
}

/**
 * The slot's `frames` as the runtime's table ({@link impostorFrameTable}). Null when the text is absent or does
 * not describe `views` × `views` frames of `frameSize` (the caller draws the full, uncropped card).
 */
export function decodeImpostorFrames(hex: string | null | undefined, views: number, frameSize: number): Float32Array | null {
  const count = views * views;
  if (typeof hex !== "string" || hex.length !== count * FRAME_DIGITS || !/^[0-9a-f]*$/i.test(hex) || !(frameSize > 0 && frameSize < 16 ** IMPOSTOR_FRAME_EDGE_DIGITS)) return null;
  const rects: (ImpostorTexelRect | null)[] = [];
  for (let k = 0; k < count; k += 1) {
    const at = k * FRAME_DIGITS;
    const [left, right, top, bottom] = [0, 1, 2, 3].map((n) => Number.parseInt(hex.slice(at + n * IMPOSTOR_FRAME_EDGE_DIGITS, at + (n + 1) * IMPOSTOR_FRAME_EDGE_DIGITS), 16)) as [number, number, number, number];
    rects.push(left >= right || top >= bottom || right > frameSize || bottom > frameSize ? null : { left, right, top, bottom });
  }
  return impostorFrameTable(rects, frameSize);
}

/** Area of the rectangle as a share of the full frame (0..1); 0 when empty. */
export function frameRectShare(rect: ImpostorFrameRect): number {
  return isEmptyFrameRect(rect) ? 0 : ((rect.maxX - rect.minX) * (rect.maxY - rect.minY)) / 4;
}
