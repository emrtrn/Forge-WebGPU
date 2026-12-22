import { matchesRiverFrame, riverGrid, RIVER_BLOCK_SAMPLES, RIVER_LIMIT_MM, type RiverGround } from "./riverGround.ts";
import type { WorldTerrainDef } from "./terrainTypes.ts";

export interface RiverSurfaceFile {
  readonly version: 1 | 2;
  readonly ground: RiverGround;
  readonly globalRevision: string;
  readonly tileRevisions: Readonly<Record<string, string>>;
}

const MAGIC = 0x52564952; // RIVR
const HEADER = 16;
const aligned = (size: number) => Math.ceil(size / 4) * 4;

// Four little-endian words, padded UTF-8 metadata, u32 block keys, i16 samples, then in version 2 one u16 of paint per sample.
export function encodeRiverSurfaceFile(file: RiverSurfaceFile): Uint8Array {
  const { signature, spacing, blocks, paint } = file.ground;
  const json = new TextEncoder().encode(JSON.stringify({ signature, spacing, ...(paint ? { paint: paint.layers } : {}),
    globalRevision: file.globalRevision, tileRevisions: file.tileRevisions }));
  let index = HEADER + aligned(json.length), data = index + blocks.size * 4;
  const bytes = new Uint8Array(data + blocks.size * RIVER_BLOCK_SAMPLES * (paint ? 4 : 2));
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, paint ? 2 : 1, true);
  view.setUint32(8, json.length, true);
  view.setUint32(12, blocks.size, true);
  bytes.set(json, HEADER);
  for (const [key, block] of blocks) {
    if (block.length !== RIVER_BLOCK_SAMPLES) invalid();
    view.setUint32(index, key, true);
    index += 4;
    for (const mm of block) {
      view.setInt16(data, mm, true);
      data += 2;
    }
  }
  if (paint) for (const key of blocks.keys()) {
    const block = paint.blocks.get(key);
    for (let i = 0; i < RIVER_BLOCK_SAMPLES; i++, data += 2) view.setUint16(data, block?.[i] ?? 0, true);
  }
  return bytes;
}

function invalid(): never { throw new Error("River surface part does not match its terrain"); }

export function decodeRiverSurfaceFile(bytes: Uint8Array, def: WorldTerrainDef): RiverSurfaceFile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < HEADER || view.getUint32(0, true) !== MAGIC ) invalid();
  const version = view.getUint32(4, true);
  if (version !== 1 && version !== 2) invalid();
  const length = view.getUint32(8, true), count = view.getUint32(12, true);
  const { columns, rows, cells, spacing } = riverGrid(def);
  let index = HEADER + aligned(length), data = index + count * 4;
  if (!count || count > columns * rows || data + count * RIVER_BLOCK_SAMPLES * 2 * version !== bytes.length) invalid();
  for (let i = HEADER + length; i < index; i++) if (bytes[i]) invalid();
  const meta = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(HEADER, HEADER + length)));
  const { signature, globalRevision, tileRevisions } = meta ?? {};
  if (version === 2 && !(Array.isArray(meta?.paint) && meta.paint.length === 4 && meta.paint.every((id: unknown) => typeof id === "string"))) invalid();
  const revision = (v: unknown) => typeof v === "string" && /^[\da-f]{16}$/.test(v);
  if (!matchesRiverFrame(def, signature) || meta.spacing !== spacing || !revision(globalRevision)
    || !tileRevisions || Array.isArray(tileRevisions) || Object.keys(tileRevisions).length !== def.tiles.length
    || def.tiles.some(t => !revision(tileRevisions[t.key]))) invalid();

  const blocks = new Map<number, Int16Array>();
  const samples = new Int16Array(count * RIVER_BLOCK_SAMPLES);
  for (let n = 0; n < count; n++) {
    const key = view.getUint32(index, true);
    index += 4;
    if (key >= columns * rows || blocks.has(key)) invalid();
    const block = samples.subarray(n * RIVER_BLOCK_SAMPLES, (n + 1) * RIVER_BLOCK_SAMPLES);
    let occupied = false;
    for (let i = 0; i < block.length; i++) {
      const mm = view.getInt16(data, true);
      if (Math.abs(mm) > RIVER_LIMIT_MM) invalid();
      block[i] = mm;
      occupied ||= mm !== 0;
      data += 2;
    }
    if (!occupied) invalid();
    blocks.set(key, block);
  }
  const painted = new Map<number, Uint16Array>();
  if (version === 2) for (const key of blocks.keys()) {
    const block = new Uint16Array(RIVER_BLOCK_SAMPLES);
    for (let i = 0; i < block.length; i++, data += 2) block[i] = view.getUint16(data, true);
    if (block.some(v => v)) painted.set(key, block);
  }
  const stride = cells + 1, last = cells * stride;
  for (const [key, block] of blocks) {
    const left = key % columns ? blocks.get(key - 1) : undefined;
    const right = (key + 1) % columns ? blocks.get(key + 1) : undefined;
    const top = blocks.get(key - columns), bottom = blocks.get(key + columns);
    for (let i = 0; i <= cells; i++) {
      if (block[i] !== (top?.[last + i] ?? 0) || block[last + i] !== (bottom?.[i] ?? 0)
        || block[i * stride] !== (left?.[i * stride + cells] ?? 0)
        || block[i * stride + cells] !== (right?.[i * stride] ?? 0)) invalid();
    }
  }
  return { version, ground: { signature, spacing, blocks, ...(version === 2 ? { paint: { layers: meta.paint, blocks: painted } } : {}) }, globalRevision, tileRevisions };
}
