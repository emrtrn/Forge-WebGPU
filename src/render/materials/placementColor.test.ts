import { expect, test } from "vitest";
import { BufferAttribute, BufferGeometry, Mesh, type InterleavedBufferAttribute } from "three/webgpu";
import { EDGE_ATTRIBUTE, foldTint, ROOM_ATTRIBUTE, WEAR_ATTRIBUTE } from "./placementColor.ts";

test("a worn model leaves room in WebGPU's eight vertex buffers for a fading instance's four", () => {
  const geometry = new BufferGeometry(), values = (size: number, from: number) => new BufferAttribute(Float32Array.from({ length: size * 3 }, (_, i) => from + i), size);
  for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2], ["_part", 2], ["_tint", 1], [EDGE_ATTRIBUTE, 4]] as const) geometry.setAttribute(name, values(size, 0));
  geometry.setAttribute(WEAR_ATTRIBUTE, new BufferAttribute(new Float32Array([4, 1, 2, 3, 4, 5, 6, 7, 4, 9, 10, 11]), 4));
  geometry.setAttribute("_tint", new BufferAttribute(new Float32Array([1, 0, 1]), 1));
  geometry.setAttribute(ROOM_ATTRIBUTE, values(4, 10));
  foldTint(new Mesh(geometry));
  const attributes = Object.values(geometry.attributes);
  expect(new Set(attributes.map((attribute) => (attribute as InterleavedBufferAttribute).data ?? attribute)).size).toBe(4);
  const read = (name: string) => [0, 1, 2].map((i) => [0, 1, 2, 3].map((c) => geometry.attributes[name]!.getComponent(i, c)));
  expect(read(EDGE_ATTRIBUTE)).toEqual([[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11]]);
  expect(read(ROOM_ATTRIBUTE)).toEqual([[10, 11, 12, 13], [14, 15, 16, 17], [18, 19, 20, 21]]);
  expect(read(WEAR_ATTRIBUTE)).toEqual([[4.25, 1, 2, 3], [4, 5, 6, 7], [4.25, 9, 10, 11]]);
});
