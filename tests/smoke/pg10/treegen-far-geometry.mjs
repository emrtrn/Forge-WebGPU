// Experimental LOD2. All geometry and leaf colour come from the CLI's TreeGen outputs.
import assert from "node:assert/strict";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
import { dilate, rasterize } from "../../../src/engine/procgen/bake/rasterizer.ts";
import { MeshBuilder } from "../../../src/engine/procgen/mesh.ts";
import { cross, dot, pointAt, unit } from "../../../src/engine/procgen/vector.ts";

const CLUSTERS = 32;
const WOOD_TRIANGLES = 600;
const TILE = 64;
const COLUMNS = 16;
const DIRECTIONS = [
  { right: [1, 0, 0], up: [0, 1, 0] },
  { right: [0, 0, -1], up: [0, 1, 0] },
  { right: [1, 0, 0], up: [0, 0, -1] },
];

function floats(accessor) {
  const size = accessor.getElementSize(), values = new Float32Array(accessor.getCount() * size);
  const row = [];
  for (let i = 0; i < accessor.getCount(); i++) values.set(accessor.getElement(i, row), i * size);
  return values;
}

async function readModel(io, path) {
  const [node] = (await io.read(path)).getRoot().listNodes();
  const scale = node.getWorldScale(), offset = node.getWorldTranslation();
  assert.deepEqual(node.getWorldRotation(), [0, 0, 0, 1]);
  assert.ok(scale.every(value => value === scale[0] && value > 0));
  return node.getMesh().listPrimitives().map(primitive => {
    const read = name => floats(primitive.getAttribute(name));
    const joint = primitive.getAttribute("_TREEGEN_JOINT");
    return {
      mesh: {
        // Meshopt's KHR_mesh_quantization moves the dequantization transform onto the node.
        positions: read("POSITION").map((value, i) => value * scale[i % 3] + offset[i % 3]),
        normals: read("NORMAL"), colors: read("COLOR_0"),
        indices: Uint32Array.from(primitive.getIndices().getArray()),
      },
      uvs: read("TEXCOORD_0"),
      ...(joint ? { attributes: { _TREEGEN_JOINT: { data: floats(joint), size: 3 } } } : {}),
    };
  });
}

function simplifyWood(source) {
  const [indices, error] = MeshoptSimplifier.simplify(source.mesh.indices, source.mesh.positions, 3, WOOD_TRIANGLES * 3, 0.01);
  const [remap, vertices] = MeshoptSimplifier.compactMesh(indices);
  function compact(data, stride) {
    const output = new Float32Array(vertices * stride);
    for (let old = 0; old < remap.length; old++) {
      if (remap[old] < vertices) output.set(data.subarray(old * stride, (old + 1) * stride), remap[old] * stride);
    }
    return output;
  }
  const { positions, normals, colors } = source.mesh;
  const { data: joint, size } = source.attributes._TREEGEN_JOINT;
  return { primitive: { material: 0, mesh: {
    indices, positions: compact(positions, 3), normals: compact(normals, 3), colors: compact(colors, 4),
  }, uvs: compact(source.uvs, 2), attributes: { _TREEGEN_JOINT: { data: compact(joint, size), size } } }, error };
}

// Recover each original leaf from its shared edges so the partition keeps whole leaves.
function leafGroups({ indices, positions }) {
  const parent = Uint32Array.from({ length: positions.length / 3 }, (_, i) => i);
  const root = start => {
    let i = start;
    while (i !== parent[i]) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (let i = 0; i < indices.length; i += 3) {
    const group = root(indices[i]);
    parent[root(indices[i + 1])] = group;
    parent[root(indices[i + 2])] = group;
  }
  const total = new Map();
  for (let i = 0; i < indices.length; i += 3) {
    const id = root(indices[i]);
    let leaf = total.get(id);
    if (!leaf) {
      leaf = { center: [0, 0, 0], indices: [] };
      total.set(id, leaf);
    }
    for (let corner = 0; corner < 3; corner++) {
      const index = indices[i + corner];
      leaf.indices.push(index);
      for (let axis = 0; axis < 3; axis++) leaf.center[axis] += positions[3 * index + axis];
    }
  }
  return [...total.values()].map(leaf => ({ ...leaf, center: leaf.center.map(value => value / leaf.indices.length) }));
}

function partition(leaves, count) {
  if (count === 1 || leaves.length < 2) return [Uint32Array.from(leaves.flatMap(leaf => leaf.indices))];
  const span = [0, 1, 2].map(axis => {
    const values = leaves.map(leaf => leaf.center[axis]);
    return Math.max(...values) - Math.min(...values);
  });
  const axis = span.indexOf(Math.max(...span));
  leaves.sort((a, b) => a.center[axis] - b.center[axis]);
  const mid = Math.floor(leaves.length / 2);
  return [...partition(leaves.slice(0, mid), count / 2), ...partition(leaves.slice(mid), count / 2)];
}

function fitCamera(mesh, { right, up }) {
  const forward = cross(up, right);
  const axes = [right, up, forward];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const index of mesh.indices) {
    const point = pointAt(mesh.positions, index);
    axes.forEach((axis, i) => {
      const value = dot(point, axis);
      min[i] = Math.min(value, min[i]);
      max[i] = Math.max(value, max[i]);
    });
  }
  const middle = min.map((value, i) => (value + max[i]) / 2);
  const extents = min.map((value, i) => (max[i] - value) * 0.56);
  const center = [0, 1, 2].map(i => axes.reduce((sum, axis, j) => sum + axis[i] * middle[j], 0));
  const [halfWidth, halfHeight, halfDepth] = extents;
  return { center, halfWidth, halfHeight, halfDepth, right, up, forward };
}

function bakeCards(source, texture, alphaTest) {
  const clusters = partition(leafGroups(source.mesh), CLUSTERS);
  const width = COLUMNS * TILE, height = 2 ** Math.ceil(Math.log2(Math.ceil(clusters.length * DIRECTIONS.length / COLUMNS))) * TILE;
  const rgba = new Uint8Array(width * height * 4);
  const builder = new MeshBuilder(), uvs = [];
  let cards = 0;
  for (const indices of clusters) for (const basis of DIRECTIONS) {
    const mesh = { ...source.mesh, indices };
    const camera = fitCamera(mesh, basis);
    const [layer] = rasterize([{ mesh, uvs: source.uvs, vertexColors: mesh.colors, texture, alphaTest, layer: 0 }],
      camera, { width: TILE, height: TILE, layers: 1 });
    dilate(layer, TILE, TILE, 6);
    const left = (cards % COLUMNS) * TILE, top = Math.floor(cards / COLUMNS) * TILE;
    for (let y = 0; y < TILE; y++) rgba.set(layer.albedo.subarray(y * TILE * 4, (y + 1) * TILE * 4), ((top + y) * width + left) * 4);
    const { center, right, up, forward, halfWidth, halfHeight } = camera;
    // Tip the shading normal toward the sky on the vertical planes.
    const normal = unit(forward.map((value, i) => -value + (i === 1 ? 0.5 : 0)));
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
      uvs.push((left + (x > 0 ? TILE : 0)) / width, (top + (y > 0 ? 0 : TILE)) / height);
      return builder.addVertex(center.map((value, i) => value + x * halfWidth * right[i] + y * halfHeight * up[i]), normal);
    });
    const [a, b, c, d] = corners;
    builder.addTriangle(a, b, c);
    builder.addTriangle(a, c, d);
    cards++;
  }
  return { primitive: { material: 1, mesh: builder.build(), uvs: Float32Array.from(uvs) }, atlas: { width, height, rgba }, cards, clusters: clusters.length };
}

export async function makeFarOak(lod0, lowLod, leafTexture, alphaTest) {
  await Promise.all([MeshoptSimplifier.ready, MeshoptDecoder.ready]);
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const [[referenceWood, leaves], [wood]] = await Promise.all([readModel(io, lod0), readModel(io, lowLod)]);
  const simplified = simplifyWood(wood);
  const crown = bakeCards(leaves, leafTexture, alphaTest);
  return { ...crown, wood: simplified.primitive, referenceWood, woodError: simplified.error };
}
