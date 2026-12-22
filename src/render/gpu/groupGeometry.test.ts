import { expect, test, vi } from "vitest";
import {
  BufferAttribute, BufferGeometry, Float32BufferAttribute, InstancedInterleavedBuffer, InterleavedBuffer, InterleavedBufferAttribute,
  Matrix4, MeshBasicNodeMaterial, Vector3, type WebGPURenderer,
} from "three/webgpu";
import { buildGeometryPool, describeGroupPiece, disposeGeometryPool, disposePoolGeometry, geometryForPool, groupSurfaceKey } from "./groupGeometry.ts";

const identity = new Matrix4();

const piece = (x: number, wide = false) => new BufferGeometry()
  .setAttribute("position", new Float32BufferAttribute([x, 0, 0, x + 1, 1, 0, x + 2, 0, 1], 3))
  .setIndex(new BufferAttribute(wide ? new Uint32Array([2, 0, 1]) : new Uint16Array([2, 0, 1]), 1));

test.each([false, true])("combined draws fetch each piece's original vertices (u32: %s)", (wide) => {
  const a = piece(2), b = piece(17, wide);
  const snapshot = [a, b].map((geometry) => geometry.toJSON());
  const first = describeGroupPiece(a, identity), second = describeGroupPiece(b, identity);
  const pool = buildGeometryPool([first, second, first]);
  expect(pool.index.array).toBeInstanceOf(wide ? Uint32Array : Uint16Array);
  expect(pool.index.count).toBe(6);
  expect(pool.attributes.position!.count).toBe(6);
  expect(pool.pieces.get(second.key)).toEqual({ firstIndex: 3, baseVertex: 3 });
  for (const { key, geometry: source } of [first, second]) {
    const { baseVertex, firstIndex } = pool.pieces.get(key)!;
    for (let i = 0; i < source.index!.count; i += 1) {
      const index = source.index!.getX(i), merged = pool.index.getX(firstIndex + i) + baseVertex;
      expect(Array.from(pool.attributes.position!.array.slice(3 * merged, 3 * merged + 3)))
        .toEqual(Array.from(source.attributes.position!.array.slice(3 * index, 3 * index + 3)));
    }
  }
  expect([a, b].map((geometry) => geometry.toJSON())).toEqual(snapshot);
});

test("every wrapper of a pool shares one sphere, centred where three would compute it", () => {
  const pool = buildGeometryPool([describeGroupPiece(piece(2), identity), describeGroupPiece(piece(17), new Matrix4().makeScale(2, 2, 2).setPosition(0, 3, 0))]);
  const wrapper = geometryForPool(pool), sphere = wrapper.boundingSphere!;
  expect(geometryForPool(pool).boundingSphere).toBe(sphere);
  const radius = sphere.radius, center = sphere.center.toArray();
  wrapper.boundingSphere = null;
  wrapper.computeBoundingSphere();
  expect(center).toEqual(wrapper.boundingSphere!.center.toArray());
  expect(radius).toBeGreaterThanOrEqual(wrapper.boundingSphere!.radius);
});

test("a single piece shares its buffers and disposing a wrapper leaves them with the source", () => {
  const source = piece(1);
  const part = describeGroupPiece(source, identity);
  const pool = buildGeometryPool([part, part]);
  const retired = geometryForPool(pool), survivor = geometryForPool(pool);
  const attributes = Object.values(source.attributes);
  const disposeAttribute = vi.fn();
  const unregister = () => {
    for (const attribute of Object.values(retired.attributes)) disposeAttribute(attribute);
    if (retired.index) disposeAttribute(retired.index);
  };
  retired.addEventListener("dispose", unregister);
  retired.addEventListener("dispose", () => expect(Object.values(retired.attributes)).toEqual(attributes));
  const renderer = { _geometries: { has: () => true, get: () => ({ onDispose: unregister }) } } as unknown as WebGPURenderer;
  disposePoolGeometry(renderer, retired);
  expect(disposeAttribute).not.toHaveBeenCalled();
  expect(survivor.attributes.position).toBe(source.attributes.position);
  expect(survivor.index).toBe(source.index);
  expect(pool.owned).toEqual([]);
});

test("surfaces split by layout, material and complex local, and isolate unsupported attributes", () => {
  const material = new MeshBasicNodeMaterial();
  const key = (geometry: BufferGeometry, id = "a", matrix = identity, uuid = material.uuid) =>
    groupSurfaceKey(describeGroupPiece(geometry, matrix), uuid, id);
  const a = piece(1), b = piece(20, true);
  expect(key(a)).toBe(key(b));
  expect(key(a)).toBe(key(b, "a", new Matrix4().makeTranslation(1, 0, 0)));
  for (const complex of [new Matrix4().makeRotationY(.1), new Matrix4().makeScale(1, 2, 1), new Matrix4().makeScale(-1, -1, -1)]) {
    const descriptor = describeGroupPiece(b, complex);
    expect(descriptor.bake).toBeUndefined();
    expect(descriptor.local).toBe(complex);
    expect(key(a)).not.toBe(key(b, "a", complex));
  }
  expect(key(a)).not.toBe(key(b, "a", identity, new MeshBasicNodeMaterial().uuid));
  b.setAttribute("color", new BufferAttribute(new Uint8Array(9), 3, true));
  expect(key(a)).not.toBe(key(b));
  b.morphAttributes.position = [new Float32BufferAttribute(new Float32Array(9), 3)];
  expect(key(b)).not.toBe(key(b, "b"));
  b.morphAttributes = {};
  // An int16 vec3 consumes four shorts in the GPU view, so this crosses the stride.
  b.setAttribute("normal", new InterleavedBufferAttribute(new InterleavedBuffer(new Int16Array(12), 4), 3, 1, true));
  expect(key(b)).not.toBe(key(b, "b"));
  b.setAttribute("normal", new InterleavedBufferAttribute(new InstancedInterleavedBuffer(new Int16Array(12), 4), 3, 0, true));
  expect(key(b)).not.toBe(key(b, "b"));
});

function quantized(x: number): BufferGeometry {
  const geometry = piece(0);
  const positions = new InterleavedBuffer(new Int16Array([x, -32768, 0, 9, 32767, 0, -x, 9, 0, x, 32767, 9]), 4);
  const other = new InterleavedBuffer(new Int16Array([0, 0, 32767, 4, x, 20, 27, 28, 0, 32767, 0, 5, x, 22, 29, 30, 32767, 0, 0, 6, x, 24, 31, 32]), 8);
  return geometry.setAttribute("position", new InterleavedBufferAttribute(positions, 3, 0, true))
    .setAttribute("normal", new InterleavedBufferAttribute(other, 3, 0, true))
    .setAttribute("_custom", new InterleavedBufferAttribute(other, 2, 4, true));
}

test("quantized pieces bake only position and concatenate shared interleaved views by stride", () => {
  const a = quantized(-14000), b = quantized(5000);
  const aLocal = new Matrix4().makeScale(7, 7, 7).setPosition(1, 2, 3);
  const bLocal = new Matrix4().makeScale(3, 3, 3).setPosition(9, -2, 4);
  const first = describeGroupPiece(a, aLocal), next = describeGroupPiece(b, bLocal);
  expect(groupSurfaceKey(first, "material", "first")).toBe(groupSurfaceKey(next, "material", "next"));
  expect(first.local.equals(identity) && next.local.equals(identity)).toBe(true);
  const single = buildGeometryPool([first]);
  expect(single.owned).toEqual([single.attributes.position]);
  expect(single.attributes.normal).toBe(a.attributes.normal);
  expect(single.attributes._custom).toBe(a.attributes._custom);
  expect(single.index).toBe(a.index);

  const pool = buildGeometryPool([first, next]);
  const positions = pool.attributes.position!;
  expect(positions.array).toBeInstanceOf(Float32Array);
  expect(positions.itemSize).toBe(3);
  expect(positions.count).toBe(6);
  for (const [part, matrix] of [[first, aLocal], [next, bLocal]] as const) {
    const { firstIndex, baseVertex } = pool.pieces.get(part.key)!;
    for (let i = 0; i < part.geometry.index!.count; i += 1) {
      const from = part.geometry.index!.getX(i);
      const to = pool.index.getX(firstIndex + i) + baseVertex;
      const expected = new Vector3().fromBufferAttribute(part.geometry.attributes.position!, from).applyMatrix4(matrix);
      const actual = new Vector3().fromBufferAttribute(positions, to);
      expect(actual.distanceTo(expected)).toBeLessThan(2e-6);
    }
  }
  const normal = pool.attributes.normal as InterleavedBufferAttribute;
  const custom = pool.attributes._custom as InterleavedBufferAttribute;
  expect([normal.itemSize, normal.offset, normal.data.stride, normal.normalized]).toEqual([3, 0, 8, true]);
  expect([custom.itemSize, custom.offset, custom.data.stride, custom.normalized]).toEqual([2, 4, 8, true]);
  expect(normal.data).toBe(custom.data);
  expect(normal.array).toBeInstanceOf(Int16Array);
  expect([...normal.array]).toEqual([...a.attributes.normal!.array, ...b.attributes.normal!.array]);

  const deleteAttribute = vi.fn();
  const renderer = { _attributes: { delete: deleteAttribute } } as unknown as WebGPURenderer;
  disposeGeometryPool(renderer, single);
  expect(deleteAttribute).not.toHaveBeenCalled();
  disposeGeometryPool(renderer, pool);
  expect(deleteAttribute).toHaveBeenCalledExactlyOnceWith(normal.data);
});

test("one source geometry at different simple locals gets distinct vertex ranges", () => {
  const geometry = piece(1);
  const first = describeGroupPiece(geometry, identity);
  const next = describeGroupPiece(geometry, new Matrix4().makeTranslation(7, 0, 0));
  expect(groupSurfaceKey(first, "material", "first")).toBe(groupSurfaceKey(next, "material", "next"));
  const pool = buildGeometryPool([first, next, next]);
  expect(pool.pieces.get(next.key)?.baseVertex).toBe(3);
  expect([...pool.attributes.position!.array]).toEqual([1, 0, 0, 2, 1, 0, 3, 0, 1, 8, 0, 0, 9, 1, 0, 10, 0, 1]);
});
