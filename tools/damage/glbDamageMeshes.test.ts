import assert from "node:assert/strict";
import { test } from "vitest";
import { normalizeJsonAsset } from "../../src/core/index.ts";
import { nodeBounds } from "../../src/engine/physics/deformable/dentTarget.ts";
import { DeformableAsset } from "../../src/features/damage/schema.ts";
import { openWorldProject, readLabelBytes } from "../world/worldProject.ts";
import { readGlbDamageMeshes } from "./glbDamageMeshes.ts";

function triangleGlb(): Uint8Array {
  const position = { POSITION: 0 };
  const document = {
    asset: { version: "2.0" },
    scene: 1,
    scenes: [{ nodes: [1] }, { nodes: [0] }],
    nodes: [
      { name: "Parent [A]", translation: [4, 5, 6], mesh: 0, children: [1] },
      { name: "Child.:/ B", matrix: [-2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1], mesh: 1 },
    ],
    meshes: [
      { primitives: [{ attributes: position, material: 2 }] },
      { primitives: [
        { attributes: { ...position, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 },
        { attributes: position, material: 2 },
        { attributes: position },
      ] },
    ],
    materials: [{ name: "Second" }, { name: "Unused" }, { name: "First" }],
    buffers: [{ byteLength: 66 }],
    bufferViews: [{ buffer: 0, byteLength: 60, byteStride: 20 }, { buffer: 0, byteOffset: 60, byteLength: 6 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] },
      { bufferView: 0, byteOffset: 12, componentType: 5120, normalized: true, count: 3, type: "VEC3" },
      { bufferView: 0, byteOffset: 16, componentType: 5123, normalized: true, count: 3, type: "VEC2" },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
    ],
  };
  const json = new TextEncoder().encode(JSON.stringify(document));
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const binStart = 28 + jsonLength;
  const bytes = new Uint8Array(binStart + 68 + 4).subarray(4);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.length, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.fill(0x20, 20, 20 + jsonLength);
  bytes.set(json, 20);
  view.setUint32(binStart - 8, 68, true);
  view.setUint32(binStart - 4, 0x004e4942, true);

  for (let vertex = 0; vertex < 3; vertex += 1) {
    const start = binStart + vertex * 20;
    const x = vertex === 1 ? 1 : 0;
    const y = vertex === 2 ? 1 : 0;
    view.setFloat32(start, x, true);
    view.setFloat32(start + 4, y, true);
    view.setInt8(start + 12, -128);
    view.setInt8(start + 13, 127);
    view.setUint16(start + 16, x * 65535, true);
    view.setUint16(start + 18, y * 65535, true);
    view.setUint16(binStart + 60 + vertex * 2, vertex, true);
  }
  return bytes;
}

test("GLB damage meshes use scene-root transforms, node paths and first-use material slots", () => {
  const meshes = readGlbDamageMeshes(triangleGlb());
  assert.deepEqual(meshes.map(({ slot, material }) => [slot, material]), [[0, "First"], [1, "Second"], [0, "First"], [0, ""]]);
  assert.deepEqual(meshes.map(({ nodes }) => nodes), [
    ["Parent_A"], ["Child_B", "Parent_A"], ["Child_B", "Parent_A"], ["Child_B", "Parent_A"],
  ]);
  const [parent, child, unindexed] = meshes;
  assert.deepEqual(parent!.positions, new Float32Array([4, 5, 6, 5, 5, 6, 4, 6, 6]));
  assert.equal(parent!.normals, null);
  assert.equal(parent!.uvs, null);
  assert.equal(parent!.indices, null);
  assert.deepEqual(child!.positions, new Float32Array([5, 7, 9, 3, 7, 9, 5, 8, 9]));
  const length = Math.sqrt(1.25);
  const normal = [0.5 / length, 1 / length, 0];
  assert.deepEqual(child!.normals, new Float32Array([...normal, ...normal, ...normal]));
  assert.deepEqual(child!.uvs, new Float32Array([0, 0, 1, 0, 0, 1]));
  assert.deepEqual(child!.indices, new Uint32Array([0, 2, 1]));
  assert.deepEqual(unindexed!.indices, new Uint32Array([0, 2, 1]));
});

test("the Doruk K-180 deformable asset is strict and its part nodes match the v2 GLB", async () => {
  const root = `${import.meta.dirname}/../..`;
  const project = await openWorldProject(root, `${root}/samples/offroad`);
  const label = "engine:content/packs/vehicles/doruk-k180/DorukK180";
  const file = project.files.get(`${label}.deformable.json`);
  assert.ok(file);
  const { ok, value, issues } = normalizeJsonAsset(DeformableAsset, file.json, { strict: true });
  assert.deepEqual(issues, []);
  assert.ok(ok && value);
  assert.deepEqual(value, file.json);
  assert.equal(value.id, "ast_6b5c5f6b1e444a0396354381cdbc72a7");
  assert.equal(value.model, "ast_9ba0b3a0fbad4eb798853fddbe4cefb9");

  const meshes = readGlbDamageMeshes(await readLabelBytes(project, `${label}.glb`));
  assert.ok(value.wear.enabled);
  assert.deepEqual(value.wear.materials, ["K180 V2 • Exterior"]);
  assert.ok(meshes.some(({ material }) => value.wear.materials.includes(material)));
  for (const { id, nodes, zone, detach } of value.parts) {
    assert.equal(detach.enabled, false, id);
    if (id === "rigid_core") {
      assert.deepEqual(zone, { min: [0, -100, 0], max: [0, -100, 0] });
    } else if (nodes.length > 0) {
      assert.ok(nodeBounds(meshes, nodes), `${id}: no meshes under ${nodes.join(", ")}`);
    }
  }
});
