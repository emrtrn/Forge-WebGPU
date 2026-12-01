import { DataTexture, FloatType, RGBAFormat, type Node } from "three/webgpu";
import * as TSL from "three/tsl";
import type { CooperativeWork } from "../../engine/work/cooperativeWork.ts";

type ReadTexel = (index: Node<"int">) => Node<"vec4">;
const WIDTH = 512;

/** Pack caustics, coverage and the shoreline in one binding per inland body. */
export class TerrainWaterAtlas {
  private readonly parts: Float32Array[] = [];
  private length = 0;
  private texture: DataTexture | null = null;

  add(pixels: Float32Array): ReadTexel {
    const start = this.length / 4;
    this.parts.push(pixels);
    this.length += pixels.length;
    return (index) => {
      const texel = index.add(start).toVar();
      return TSL.textureLoad(this.texture!, TSL.ivec2(texel.mod(WIDTH), texel.div(WIDTH)));
    };
  }

  async prepare(work: CooperativeWork): Promise<void> {
    if (this.length === 0) return;
    const rows = Math.ceil(this.length / (WIDTH * 4));
    const data = new Float32Array(rows * WIDTH * 4);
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
    this.texture = new DataTexture(data, WIDTH, rows, RGBAFormat, FloatType);
    this.texture.name = "inland terrain water";
    this.texture.needsUpdate = true;
  }

  dispose(): void { this.texture?.dispose(); }
}

export function packedWaterScalars(length: number): Float32Array {
  return new Float32Array(Math.ceil(length / 4) * 4);
}

export function waterScalar(read: ReadTexel, index: Node<"int">): Node<"float"> {
  // TSL supports indexing vectors, though the vec4 variable type only declares swizzles.
  const texel = read(index.div(4)).toVar() as unknown as { element(lane: Node<"int">): Node<"float"> };
  return texel.element(index.mod(4));
}
