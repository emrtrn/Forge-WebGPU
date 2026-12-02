import { DataTexture, FloatType, RGBAFormat, type Node, type TextureNode, type UniformNode } from "three/webgpu";
import * as TSL from "three/tsl";
import type { CooperativeWork } from "../../engine/work/cooperativeWork.ts";

type ReadTexel = (index: Node<"int">) => Node<"vec4">;
/** Texels per row; WebGPU's default 8192 rows give 16 M texels. */
const WIDTH = 2048;
const MAX_ROWS = 8192;

interface Range { readonly start: UniformNode<"int", number>; texels: number }

/**
 * Every water body's data for the terrain, the lake bed and the water materials in one texture per world: the
 * terrain beside a lake, a river and the ocean samples one binding for all of them (it is at WebGPU's limit of 16
 * sampled textures otherwise). A body holds a range; its start is a uniform, so packing the ranges again (a body
 * removed) or a larger texture (a body added) changes no shader. The texture node is shared, so materials built
 * at any time bind the current texture.
 */
export class WaterDataPool {
  readonly node: TextureNode;
  private texture: DataTexture;
  private data: Float32Array;
  private used = 0;
  private readonly ranges: Range[] = [];

  constructor() {
    this.texture = WaterDataPool.create(1);
    this.data = this.texture.image.data as Float32Array;
    this.node = TSL.texture(this.texture);
  }

  private static create(rows: number): DataTexture {
    const texture = new DataTexture(new Float32Array(rows * WIDTH * 4), WIDTH, rows, RGBAFormat, FloatType);
    texture.name = "terrain water data";
    texture.needsUpdate = true;
    return texture;
  }

  /** Copies `pixels` (four floats per texel; the last texel is zero-padded) into a new range. */
  allocate(pixels: Float32Array, start: UniformNode<"int", number> = TSL.uniform(0, "int")): () => void {
    const texels = Math.ceil(pixels.length / 4);
    if (this.used + texels > this.data.length / 4) this.resize(this.used + texels);
    const at = this.used * 4;
    this.data.set(pixels, at);
    this.data.fill(0, at + pixels.length, at + texels * 4);
    const range: Range = { start, texels };
    start.value = this.used;
    this.used += texels;
    this.ranges.push(range);
    this.texture.needsUpdate = true;
    return () => this.release(range);
  }

  /** Texel `index` of a range whose start is `start`. */
  read(start: Node<"int">): ReadTexel {
    return (index) => {
      const texel = index.add(start).toVar();
      return TSL.textureLoad(this.node, TSL.ivec2(texel.mod(WIDTH), texel.div(WIDTH)));
    };
  }

  dispose(): void {
    this.ranges.length = 0;
    this.used = 0;
    this.texture.dispose();
  }

  private release(range: Range): void {
    const index = this.ranges.indexOf(range);
    if (index < 0) return;
    this.ranges.splice(index, 1);
    const from = range.start.value;
    this.data.copyWithin(from * 4, (from + range.texels) * 4, this.used * 4);
    for (const later of this.ranges.slice(index)) later.start.value -= range.texels;
    this.used -= range.texels;
    // Give the memory back once most of it is free.
    if (this.used * 4 < this.data.length / 4 && this.data.length > WIDTH * 4) this.resize(this.used);
    else this.texture.needsUpdate = true;
  }

  private resize(texels: number): void {
    const current = this.data.length / (WIDTH * 4);
    const needed = Math.max(1, Math.ceil(texels / WIDTH));
    const rows = needed > current ? Math.max(needed, Math.min(MAX_ROWS, current * 2)) : needed;
    if (rows > MAX_ROWS) throw new Error(`Water data exceeds ${MAX_ROWS} rows of ${WIDTH} texels.`);
    const next = WaterDataPool.create(rows);
    const data = next.image.data as Float32Array;
    data.set(this.data.subarray(0, this.used * 4));
    const previous = this.texture;
    this.texture = next;
    this.data = data;
    this.node.value = next;
    previous.dispose();
  }
}

/** One body's pieces for the terrain (caustics, coverage, the shoreline), packed as one range of the pool. */
export class TerrainWaterAtlas {
  private readonly parts: Float32Array[] = [];
  private length = 0;
  private readonly start = TSL.uniform(0, "int");
  private release: (() => void) | null = null;
  private readonly pool: WaterDataPool;

  constructor(pool: WaterDataPool) { this.pool = pool; }

  add(pixels: Float32Array): ReadTexel {
    const offset = this.length / 4;
    this.parts.push(pixels);
    this.length += pixels.length;
    const read = this.pool.read(this.start);
    return (index) => read(index.add(offset));
  }

  async prepare(work: CooperativeWork): Promise<void> {
    if (this.length === 0) return;
    const data = new Float32Array(this.length);
    const parts = this.parts;
    function* copy() {
      let offset = 0;
      for (const part of parts) {
        for (let i = 0; i < part.length; i += 65_536) {
          data.set(part.subarray(i, i + 65_536), offset + i);
          yield;
        }
        offset += part.length;
      }
    }
    await work.run("water-terrain-atlas", copy());
    this.parts.length = 0;
    this.release = this.pool.allocate(data, this.start);
  }

  dispose(): void { this.release?.(); this.release = null; }
}

export function packedWaterScalars(length: number): Float32Array {
  return new Float32Array(Math.ceil(length / 4) * 4);
}

export function waterScalar(read: ReadTexel, index: Node<"int">): Node<"float"> {
  // TSL supports indexing vectors, though the vec4 variable type only declares swizzles.
  const texel = read(index.div(4)).toVar() as unknown as { element(lane: Node<"int">): Node<"float"> };
  return texel.element(index.mod(4));
}
