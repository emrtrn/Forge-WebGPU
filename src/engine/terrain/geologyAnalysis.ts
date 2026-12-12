import type { WorldTerrainDef } from "./terrainTypes.ts";

/** FGEA v1, little endian. Row zero is north, X runs east, Z south as in terrain tiles.
 * Origin is the first texel centre in the generation frame. Interleaved bytes are
 * signed net regional erosion (bias 128, 5 cm) and protection (0 free, 255 protected). */
export interface GeologyAnalysis {
  origin: [number, number];
  width: number;
  height: number;
  data: Uint8Array;
}

export const ANALYSIS_SPACING = 4;
const MAGIC = 0x41454746;
const HEADER = 28;
const CHANNELS = 2;

function validate({ origin, width, height, data }: GeologyAnalysis): void {
  if (!origin.every((v) => Number.isFinite(Math.fround(v)))
    || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
    || width * height * CHANNELS !== data.length) throw new Error("Invalid geology analysis dimensions or payload");
}

export function encodeGeologyAnalysis(raster: GeologyAnalysis): Uint8Array {
  validate(raster);
  const bytes = new Uint8Array(HEADER + raster.data.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint16(4, 1, true);
  view.setUint16(6, CHANNELS, true);
  view.setFloat32(8, raster.origin[0], true);
  view.setFloat32(12, raster.origin[1], true);
  view.setFloat32(16, ANALYSIS_SPACING, true);
  view.setUint32(20, raster.width, true);
  view.setUint32(24, raster.height, true);
  bytes.set(raster.data, HEADER);
  return bytes;
}

export function decodeGeologyAnalysis(bytes: Uint8Array): GeologyAnalysis {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < HEADER || view.getUint32(0, true) !== MAGIC || view.getUint16(4, true) !== 1
    || view.getUint16(6, true) !== CHANNELS || view.getFloat32(16, true) !== ANALYSIS_SPACING) {
    throw new Error("Invalid geology analysis header");
  }
  const raster: GeologyAnalysis = {
    origin: [view.getFloat32(8, true), view.getFloat32(12, true)],
    width: view.getUint32(20, true), height: view.getUint32(24, true), data: bytes.subarray(HEADER),
  };
  validate(raster);
  return raster;
}

/** World metres in, metres of height change or protection in [0,1] out. Clamp
 * the outer half texel to its centre and return null beyond the recorded area. */
export function createGeologyAnalysisSampler(def: Pick<WorldTerrainDef, "geology">, bytes: Uint8Array) {
  const { origin, width, height, data } = decodeGeologyAnalysis(bytes);
  const [ox, oz] = def.geology?.offset ?? [0, 0];
  function sample(x: number, z: number, channel: number): number | null {
    const u = (x - ox - origin[0]) / ANALYSIS_SPACING, v = (z - oz - origin[1]) / ANALYSIS_SPACING;
    if (!(u >= -0.5 && v >= -0.5 && u <= width - 0.5 && v <= height - 0.5)) return null;
    const i = Math.max(0, Math.floor(u)), j = Math.max(0, Math.floor(v));
    const a = (j * width + i) * CHANNELS + channel;
    const b = i + 1 < width ? a + CHANNELS : a;
    const stride = j + 1 < height ? width * CHANNELS : 0;
    const fx = Math.max(0, u - i), fz = Math.max(0, v - j);
    const top = data[a]! * (1 - fx) + data[b]! * fx;
    const bottom = data[a + stride]! * (1 - fx) + data[b + stride]! * fx;
    const value = top * (1 - fz) + bottom * fz;
    return channel === 0 ? (value - 128) / 20 : value / 255;
  }
  return { erosion: (x: number, z: number) => sample(x, z, 0), protection: (x: number, z: number) => sample(x, z, 1) };
}
