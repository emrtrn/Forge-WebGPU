import assert from "node:assert/strict";
import { test } from "vitest";
import { meshBounds, validateMesh, weldVertices, type ProcMesh } from "../mesh.ts";
import { cross, dot, pointAt } from "../vector.ts";
import { bankRootGround, generateBankRoots } from "./bankRoots.ts";

const seeds = [0, 25, 719, 1010];

function components({ positions, indices }: ProcMesh): number[][] {
  const neighbours = Array.from({ length: positions.length / 3 }, () => new Set<number>());
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.subarray(i, i + 3);
    neighbours[a!]!.add(b!).add(c!);
    neighbours[b!]!.add(a!).add(c!);
    neighbours[c!]!.add(a!).add(b!);
  }
  const seen = new Set<number>(), groups: number[][] = [];
  for (const start of neighbours.keys()) {
    if (seen.has(start)) continue;
    const group = [start];
    seen.add(start);
    for (const vertex of group) {
      for (const next of neighbours[vertex]!) {
        if (seen.has(next)) continue;
        seen.add(next);
        group.push(next);
      }
    }
    groups.push(group);
  }
  return groups;
}

test("every root crosses the bank and its entire terminal cap is buried", () => {
  for (const seed of seeds) {
    const { lods } = generateBankRoots({ seed });
    const mains = components(lods[1]!.mesh).length;
    assert.ok(mains >= 5 && mains <= 7);
    assert.ok(components(lods[0]!.mesh).length >= 2 * mains);
    for (const { mesh, uvs } of lods) {
      const depth = (i: number) => bankRootGround(mesh.positions[3 * i]!) - mesh.positions[3 * i + 1]!;
      for (const group of components(mesh)) {
        assert.ok(group.some(i => depth(i) > 0) && group.some(i => depth(i) < 0));
        // V increases along the root, even when a tip bends back towards the trunk.
        const v = (i: number) => uvs[2 * i + 1]!;
        const last = Math.max(...group.map(v));
        const tip = group.filter(i => v(i) === last);
        assert.ok(tip.length >= 3);
        for (const i of tip) assert.ok(depth(i) >= 0.03 && depth(i) <= 0.06);
      }
    }
  }
});

test("each LOD fits its budget and has closed, outward-facing tubes across UV seams", () => {
  for (const seed of seeds) {
    const { lods } = generateBankRoots({ seed });
    assert.equal(lods.length, 2);
    for (const [index, { mesh, uvs }] of lods.entries()) {
      assert.deepEqual(validateMesh(mesh), []);
      assert.ok(mesh.indices.length / 3 <= (index ? 350 : 1400));
      assert.equal(uvs.length, mesh.positions.length / 3 * 2);
      assert.ok(uvs.every(Number.isFinite));
      const welded = weldVertices(mesh, 0);
      const edges = new Set<string>();
      const volume = new Float64Array(welded.positions.length / 3);
      for (let i = 0; i < welded.indices.length; i += 3) {
        const face = welded.indices.subarray(i, i + 3);
        for (let j = 0; j < 3; j++) {
          const edge = `${face[j]},${face[(j + 1) % 3]}`;
          assert.ok(!edges.has(edge));
          edges.add(edge);
        }
        const [a, b, c] = Array.from(face, j => pointAt(welded.positions, j));
        volume[face[0]!]! += dot(a!, cross(b!, c!)) / 6;
      }
      for (const edge of edges) assert.ok(edges.has(edge.split(",").reverse().join(",")));
      for (const group of components(welded)) assert.ok(group.reduce((sum, i) => sum + volume[i]!, 0) > 0);
    }
  }
});

test("the fan extends towards +X with two contacts on the bank crown", () => {
  assert.equal(bankRootGround(1.1), 0.1);
  assert.equal(bankRootGround(-0.1), 0);
  assert.equal(bankRootGround(2.3), 0);
  for (const seed of seeds) {
    const { lods, contacts } = generateBankRoots({ seed });
    const { min, max } = meshBounds(lods[0]!.mesh);
    assert.ok(min[0] >= -0.3 && max[0] > 2.2 && max[0] < 2.4);
    assert.ok(Math.abs(max[2] - min[2] - 2) < 0.2);
    assert.deepEqual(contacts, [0.1, bankRootGround(0.1), 0, 2.1, bankRootGround(2.1), 0, Math.max(-min[2], max[2])]);
  }
});

test("the seed reproduces all buffers byte for byte and changes the shape", () => {
  const first = generateBankRoots({ seed: 25 });
  assert.deepEqual(first, generateBankRoots({ seed: 25 }));
  assert.notDeepEqual(first.lods[0]!.mesh.positions, generateBankRoots({ seed: 26 }).lods[0]!.mesh.positions);
});
