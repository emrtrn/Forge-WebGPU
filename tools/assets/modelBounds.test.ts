import { expect, test } from "vitest";
import { gltfModelBounds } from "./modelBounds.ts";

test("indexes transformed primitive boxes from the default glTF scene", () => {
  expect(gltfModelBounds({
    scene: 1,
    scenes: [{ nodes: [2] }, { nodes: [0] }],
    nodes: [{ translation: [10, 0, 0], children: [1] }, { mesh: 0, scale: [-2, 1, 3] }, { mesh: 0, translation: [100, 0, 0] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ min: [1, 0, -1], max: [2, 2, 2] }],
  })).toEqual({ min: [6, 0, -3], max: [8, 2, 6] });
});

test("leaves absent position bounds to the runtime model loader", () => {
  expect(gltfModelBounds({
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{}],
  })).toBeNull();
});

test("reads a quantized model's normalized integers as the fractions the loader draws", () => {
  const document = {
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, translation: [0, 1, 0] as [number, number, number], scale: [2, 2, 2] as [number, number, number] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ min: [-32768, -32767, 0] as [number, number, number], max: [32767, 0, 32767] as [number, number, number], normalized: true, componentType: 5122 }],
  };
  expect(gltfModelBounds(document)).toEqual({ min: [-2, -1, 0], max: [2, 1, 2] });
  document.accessors[0]!.componentType = 5126;
  expect(gltfModelBounds(document)).toBeNull();
});
