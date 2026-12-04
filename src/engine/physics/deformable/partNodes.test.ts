import { strict as assert } from "node:assert";
import { test } from "vitest";
import type { DamageMeshSource } from "../damageGeometry.ts";
import { nodeBounds } from "./dentTarget.ts";
import { modelPartNodes, partNodeOfMesh } from "./partNodes.ts";

function mesh(nodes: readonly string[], positions = [0, 0, 0, 1, 0, 0, 0, 1, 0]): DamageMeshSource {
  return { nodes, positions: new Float32Array(positions), normals: null, uvs: null, indices: null, slot: 0, material: "" };
}

test("deformable nodes: a wrapper node names its mesh, a shared one does not", () => {
  const sources = [
    mesh(["Door_L_Gaz-52_0", "Door_L"]),
    mesh(["Light_L", "Lights"]),
    mesh(["Light_R", "Lights"]),
    mesh(["Body"]),
    mesh([""]),
  ];

  assert.equal(partNodeOfMesh(sources, 0), "Door_L");
  assert.equal(partNodeOfMesh(sources, 1), "Light_L");
  assert.equal(partNodeOfMesh(sources, 3), "Body");
  assert.deepEqual(modelPartNodes(sources), ["Door_L", "Light_L", "Light_R", "Body"]);
});

test("deformable nodes: bounds are in the root's space and cover every named node", () => {
  const sources = [
    mesh(["Panel", "Door"], [0, -2, 0, 4, -2, 0, 4, 2, 0]),
    mesh(["Body"], [-10, -10, 0, 10, -10, 0, 10, 10, 0]),
  ];

  const bounds = nodeBounds(sources, ["Door"]);
  assert.ok(bounds);
  assert.ok(Math.abs(bounds.min[0]) < 1e-3);
  assert.ok(Math.abs(bounds.min[1] + 2) < 1e-3);
  assert.ok(Math.abs(bounds.min[2]) < 1e-3);
  assert.ok(Math.abs(bounds.max[0] - 4) < 1e-3);
  assert.ok(Math.abs(bounds.max[1] - 2) < 1e-3);
  assert.ok(Math.abs(bounds.max[2]) < 1e-3);
  assert.equal(nodeBounds(sources, ["Nope"]), null);
});

test("deformable nodes: same-named wrappers in different branches are independent", () => {
  const sources = [mesh(["mesh1", "Wheel", "A"]), mesh(["mesh2", "Wheel", "B"])];

  assert.equal(partNodeOfMesh(sources, 0), "Wheel");
  assert.equal(partNodeOfMesh(sources, 1), "Wheel");
  assert.deepEqual(modelPartNodes(sources), ["Wheel"]);
});
