import { bakeImpostorAtlas, IMPOSTOR_CROP } from "../../src/engine/procgen/bake/impostorAtlas.ts";
import { encodeImpostorFrames } from "../../src/engine/procgen/bake/impostorBounds.ts";
import type { BakeSurface, BakeTexture } from "../../src/engine/procgen/bake/rasterizer.ts";
import type { GlbPrimitive } from "../../src/engine/procgen/glb.ts";
import { hashString } from "../../src/engine/procgen/random.ts";

/** Closely spaced leaves shed together. The spatial hash is anchored in the source tree, not in LOD vertex order. */
const leafOrder = (x: number, y: number, z: number): number =>
  (hashString(`${Math.floor(x * 2)},${Math.floor(y * 2)},${Math.floor(z * 2)}`) >>> 0) / 4294967296;

export function plantChannels(primitive: GlbPrimitive, height: number, isLeaf: boolean, cards: boolean): GlbPrimitive {
  const positions = primitive.mesh.positions;
  const wind = new Float32Array(positions.length / 3 * 4), leaves = new Float32Array(positions.length / 3 * 2);
  const step = cards && isLeaf ? 4 : 1;
  for (let i = 0; i < positions.length / 3; i += step) {
    let x = 0, y = 0, z = 0;
    for (let j = i; j < i + step; j++) {
      x += positions[3 * j]! / step;
      y += positions[3 * j + 1]! / step;
      z += positions[3 * j + 2]! / step;
    }
    const order = leafOrder(x, y, z), weight = Math.min(1, Math.max(0, y / Math.max(0.01, height)));
    for (let j = i; j < i + step; j++) {
      wind.set([weight ** 2, weight * (isLeaf ? 0.26 : 0.12), order, isLeaf ? weight * 0.55 : 0], j * 4);
      leaves.set([isLeaf ? order : 0, 0.5], j * 2);
    }
  }
  return { ...primitive, attributes: { ...primitive.attributes, _WIND: { data: wind, size: 4 }, _LEAF: { data: leaves, size: 2 } } };
}

export function treegenImpostor(
  primitives: readonly GlbPrimitive[],
  surfaces: readonly { name: string; texture: BakeTexture; alphaTest: number; color: readonly [number, number, number] }[],
  bakeLeafVertexColors = true,
) {
  const layers = primitives.map((primitive): BakeSurface => {
    const surface = surfaces[primitive.material]!;
    const leaf = surface.name === "leaf";
    return {
      mesh: primitive.mesh, ...((!leaf || bakeLeafVertexColors) && primitive.mesh.colors ? { vertexColors: primitive.mesh.colors } : {}),
      ...(primitive.uvs ? { uvs: primitive.uvs } : {}), texture: surface.texture, color: surface.color,
      alphaTest: surface.alphaTest, layer: leaf ? 1 : 0,
      ...(leaf ? { keepNormals: true, threshold: primitive.attributes!._LEAF!.data.filter((_, index) => index % 2 === 0) } : {}),
    };
  });
  const atlas = bakeImpostorAtlas(layers, { views: 6, frameSize: 96, layers: 2, crop: IMPOSTOR_CROP });
  const { size } = atlas, width = size * 2;
  const albedo = new Uint8Array(width * size * 4), normal = new Uint8Array(width * size * 4);
  atlas.layers.forEach((layer, i) => {
    for (let y = 0; y < size; y++) {
      const from = y * size * 4, to = (y * width + i * size) * 4;
      albedo.set(layer.albedo.subarray(from, from + size * 4), to);
      normal.set(layer.normal.subarray(from, from + size * 4), to);
    }
  });
  return { albedo, normal, width, height: size, views: atlas.views, frameSize: atlas.frameSize,
    frames: encodeImpostorFrames(atlas.crops!, atlas.frameSize) };
}
