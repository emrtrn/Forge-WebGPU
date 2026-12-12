// Cluster cards from TreeGen's own leaf geometry and textures.
import assert from "node:assert/strict";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression, KHRMeshQuantization } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptSimplifier } from "meshoptimizer";
import { dilate, octDecode, rasterize } from "../../src/engine/procgen/bake/rasterizer.ts";
import { MeshBuilder } from "../../src/engine/procgen/mesh.ts";
import { cross, dot, pointAt, unit } from "../../src/engine/procgen/vector.ts";

const CLUSTERS = 32;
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
  const model = typeof path === "string" ? await io.read(path) : await io.readBinary(path);
  const [node] = model.getRoot().listNodes();
  const scale = node.getWorldScale(), offset = node.getWorldTranslation();
  const [x, y, z, w] = node.getWorldRotation();
  assert.ok(Math.hypot(x, y, z) < 1e-10 && Math.abs(Math.abs(w) - 1) < 1e-10, "Expected an unrotated TreeGen model");
  assert.ok(scale.every(value => Math.abs(value - scale[0]) < 1e-10 && value > 0), "Expected uniform mesh dequantization");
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

function simplifyWood(source, triangleBudget) {
  const [indices, error] = MeshoptSimplifier.simplify(source.mesh.indices, source.mesh.positions, 3, triangleBudget * 3, 0.01);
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
  const left = Math.floor(count / 2), right = count - left;
  const mid = Math.floor(leaves.length * left / count);
  return [...partition(leaves.slice(0, mid), left), ...partition(leaves.slice(mid), right)];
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

function clusterSource(source, corners) {
  const remap = new Map();
  const indices = corners.map(index => {
    if (!remap.has(index)) remap.set(index, remap.size);
    return remap.get(index);
  });
  const selected = [...remap.keys()];
  const select = (data, stride) => {
    const out = new Float32Array(selected.length * stride);
    selected.forEach((vertex, i) => out.set(data.subarray(vertex * stride, (vertex + 1) * stride), i * stride));
    return out;
  };
  return { mesh: { indices, positions: select(source.mesh.positions, 3), normals: select(source.mesh.normals, 3),
    colors: select(source.mesh.colors, 4) }, uvs: select(source.uvs, 2) };
}

function bakeCards(source, texture, alphaTest, pairedFaces, { clusterCount = CLUSTERS, tile = TILE, columns = COLUMNS } = {}) {
  const clusters = partition(leafGroups(source.mesh), clusterCount);
  const views = clusters.map(indices => ({ ...clusterSource(source, indices), bases: DIRECTIONS }));
  if (pairedFaces) {
    // Two crossed vertical cards per cluster, with an extra horizontal card at the crown top.
    // Re-invest those saved cards into front-facing geometry for both sides of each retained card.
    const byHeight = views.map(view => ({ view, y: fitCamera(view.mesh, DIRECTIONS[0]).center[1] })).sort((a, b) => b.y - a.y);
    for (const { view } of byHeight.slice(Math.floor(views.length / 4))) view.bases = DIRECTIONS.slice(0, 2);
  }
  const tileCount = views.reduce((count, view) => count + view.bases.length, 0);
  const width = columns * tile, height = 2 ** Math.ceil(Math.log2(Math.ceil(tileCount / columns))) * tile;
  const rgba = new Uint8Array(width * height * 4);
  const normals = new Uint8Array(width * height * 4);
  const builder = new MeshBuilder(), uvs = [];
  let cards = 0;
  for (const { mesh, uvs: sourceUvs, bases } of views) for (const basis of bases) {
    const camera = fitCamera(mesh, basis);
    // Forge's near leaf material samples the atlas without applying TreeGen vertex tint.
    const [layer] = rasterize([{ mesh, uvs: sourceUvs, texture, alphaTest, layer: 0, keepNormals: true }],
      camera, { width: tile, height: tile, layers: 1 });
    dilate(layer, tile, tile, Math.min(6, tile / 8));
    const left = (cards % columns) * tile, top = Math.floor(cards / columns) * tile;
    for (let y = 0; y < tile; y++) {
      const row = ((top + y) * width + left) * 4;
      rgba.set(layer.albedo.subarray(y * tile * 4, (y + 1) * tile * 4), row);
      for (let x = 0; x < tile; x++) {
        const from = (y * tile + x) * 4;
        const u = layer.normal[from], v = layer.normal[from + 1];
        const hasLeaf = layer.albedo[from + 3] || layer.albedo[from] || layer.albedo[from + 1] || layer.albedo[from + 2];
        const normal = hasLeaf ? octDecode(u / 255, v / 255) : [0, 1, 0];
        const to = row + x * 4;
        for (let c = 0; c < 3; c++) normals[to + c] = Math.round((normal[c] * 0.5 + 0.5) * 255);
        normals[to + 3] = 255;
      }
    }
    const { center, right, up, forward, halfWidth, halfHeight } = camera;
    // With front-face culling, both sides can keep the same up-facing normal.
    // A slight radial tilt gives neighbouring clusters some directional shading.
    const normal = pairedFaces ? unit([center[0] * 0.055, 1, center[2] * 0.055])
      : unit(forward.map((value, i) => -value + (i === 1 ? 0.5 : 0)));
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
      uvs.push((left + (x > 0 ? tile : 0)) / width, (top + (y > 0 ? 0 : tile)) / height);
      return builder.addVertex(center.map((value, i) => value + x * halfWidth * right[i] + y * halfHeight * up[i]), normal);
    });
    const [a, b, c, d] = corners;
    builder.addTriangle(a, b, c);
    builder.addTriangle(a, c, d);
    if (pairedFaces) {
      builder.addTriangle(a, c, b);
      builder.addTriangle(a, d, c);
    }
    cards++;
  }
  return { primitive: { material: 1, mesh: builder.build(), uvs: Float32Array.from(uvs) }, atlas: { width, height, rgba }, normals, cards, clusters: clusters.length };
}

async function modelReader() {
  await Promise.all([MeshoptSimplifier.ready, MeshoptDecoder.ready]);
  return new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
}

export async function makeFarOak(lod0, lowLod, leafTexture, alphaTest, { pairedFaces = false } = {}) {
  const io = await modelReader();
  const [[referenceWood, leaves], [wood]] = await Promise.all([readModel(io, lod0), readModel(io, lowLod)]);
  const crown = bakeCards(leaves, leafTexture, alphaTest, pairedFaces);
  const woodBudget = Math.min(600, 800 - crown.primitive.mesh.indices.length / 3);
  const simplified = simplifyWood(wood, woodBudget);
  return { ...crown, wood: simplified.primitive, referenceWood, woodError: simplified.error };
}

export async function makeMiddleOak(lod0, nativeLod1, leafTexture, alphaTest) {
  const io = await modelReader();
  const [[, leaves], [wood]] = await Promise.all([readModel(io, lod0), readModel(io, nativeLod1)]);
  const crown = bakeCards(leaves, leafTexture, alphaTest, true, { clusterCount: 384, tile: 32, columns: 32 });
  return { ...crown, wood: { ...wood, material: 0 } };
}
