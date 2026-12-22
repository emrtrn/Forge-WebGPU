import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType, Vector2, Vector3 } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { createStream } from "../../engine/procgen/random.ts";
import type { TerrainLayerTurf } from "../../engine/terrain/terrainTypes.ts";

// Same TSL types as terrain.ts and terrainDetail.ts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { float, mat2, max, mix, smoothstep, texture, uniform, vec3 } = TSLTyped as unknown as Record<string, any>;

const SIZE = 256;
/** Metres one tile of the field spans: read wide for the patches, close for the clumps. */
const PATCH_TILE = 172, CLUMP_TILE = 21.5;
const PATCH_ROTATION = 0.83, CLUMP_ROTATION = 2.17;

/** Smooth value noise with `cells` cells a side, repeating at the edge. */
function lattice(random: ReturnType<typeof createStream>, cells: number): (x: number, y: number) => number {
  const values = Float32Array.from({ length: cells * cells }, () => random.range(0, 1));
  const at = (x: number, y: number): number => values[(y % cells) * cells + x % cells]!;
  return (x, y) => {
    const u = x / SIZE * cells, v = y / SIZE * cells, i = Math.floor(u), j = Math.floor(v);
    const fx = (u - i) ** 2 * (3 - 2 * (u - i)), fy = (v - j) ** 2 * (3 - 2 * (v - j));
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * fx, low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
    return top + (low - top) * fy;
  };
}

let field: DataTexture | undefined;
/** Red the broad patches; green, blue and alpha the clumps, tufts and single blades. Its mips fade each to its mean. */
function turfField(): DataTexture {
  if (field) return field;
  const random = createStream(1, "world-terrain/turf-field"), data = new Uint8Array(SIZE * SIZE * 4);
  const broad = lattice(random, 6), patch = lattice(random, 27);
  const fine = [16, 51, 126].map((cells) => lattice(random, cells));
  for (let y = 0, k = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    data[k++] = Math.round((broad(x, y) + patch(x, y)) * 127.5);
    for (const noise of fine) data[k++] = Math.round(noise(x, y) * 255);
  }
  field = new DataTexture(data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  field.name = "terrain-turf";
  field.wrapS = field.wrapT = RepeatWrapping;
  field.magFilter = LinearFilter;
  field.minFilter = LinearMipmapLinearFilter;
  field.anisotropy = 4;
  field.generateMipmaps = true;
  field.needsUpdate = true;
  return field;
}

/**
 * Turf seen from further than its blades (Yuzey.8.4e): one grass tile is a single green from the air. Patches of
 * dry and of lush growth, and clumps that stand lighter over the darker ground between them. Several paint layers
 * can share the result. The noise is read from a table: computed in the shader it cost close to a millisecond.
 */
export function terrainTurf(worldXZ: AnyNode, footprint: AnyNode, { seed, dry, contrast }: TerrainLayerTurf): (color: AnyNode) => AnyNode {
  const random = createStream(seed, "world-terrain/turf");
  const phase = (): AnyNode => uniform(new Vector2(random.range(0, 1), random.range(0, 1)));
  const read = (metres: number, angle: number): AnyNode => {
    const c = Math.cos(angle) / metres, s = Math.sin(angle) / metres;
    return texture(turfField(), mat2(c, s, -s, c).mul(worldXZ).add(phase()));
  };
  const broad = read(PATCH_TILE, PATCH_ROTATION).r, close = read(CLUMP_TILE, CLUMP_ROTATION).toVar();
  const clump = close.g, tuft = close.b;
  // Clumps carry the edge of a dry patch, so it frays instead of fading.
  const grown = broad.add(clump.sub(0.5).mul(0.34)).add(tuft.sub(0.5).mul(0.2)).toVar();
  // Without the clumps a tight edge would draw blotches on a far hillside.
  const soft = smoothstep(0.25, 0.9, footprint).mul(0.16).toVar();
  const straw = smoothstep(float(0.5).sub(soft), float(0.66).add(soft), grown).mul(uniform(dry));
  const lush = smoothstep(float(0.5).add(soft), float(0.3).sub(soft), grown);
  // Dead blades and flower heads catch the light one by one.
  const flecks = smoothstep(0.66, 0.86, close.a).mul(uniform(contrast)).mul(0.8);
  const tone = clump.mul(0.45).add(tuft.mul(0.55)).sub(0.5).mul(uniform(contrast)).mul(1.9).add(1);
  const growth = mix(mix(vec3(1), uniform(new Vector3(0.74, 0.98, 0.72)), lush), uniform(new Vector3(1.95, 1.42, 2.1)), max(straw, flecks)).mul(tone).toVar();
  return (color) => color.mul(growth);
}
