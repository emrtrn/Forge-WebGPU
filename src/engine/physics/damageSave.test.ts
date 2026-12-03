import assert from "node:assert/strict";
import { test } from "vitest";
import type { DamageMeshSource } from "./damageGeometry.ts";
import {
  captureDeformableState, captureFractureState, damageModelHash, restoreDeformableState, restoreFractureState,
} from "./damageSave.ts";
import type { Dent } from "./deformable/impactDeform.ts";

const mesh: DamageMeshSource = {
  nodes: ["Body", "Truck"],
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  indices: new Uint32Array([0, 1, 2]),
  normals: null,
  uvs: null,
  slot: 0,
  material: "Paint",
};

test("model hash is stable and uses UTF-8 paths and little-endian geometry", () => {
  const positions = new Float32Array([99, 1, -0, -2.5, 0, 0, 0, 0, 0, 0, 99]);
  const source: DamageMeshSource = {
    ...mesh, nodes: ["é", "A"], positions: positions.subarray(1, 10), indices: new Uint32Array([2, 0, 1]),
  };
  const hash = damageModelHash([source]);
  assert.equal(hash, "fnv1a:b9487485");
  assert.equal(damageModelHash([{ ...source, positions: source.positions.slice() }]), hash);
});

test("model hash changes with positions, node names, indices and mesh order", () => {
  const hash = damageModelHash([mesh]);
  const moved = mesh.positions.slice();
  moved[0] = 0.25;
  const renamed = { ...mesh, nodes: ["Body", "Vehicle"] };
  assert.notEqual(damageModelHash([{ ...mesh, positions: moved }]), hash);
  assert.notEqual(damageModelHash([renamed]), hash);
  assert.notEqual(damageModelHash([{ ...mesh, indices: new Uint32Array([0, 2, 1]) }]), hash);
  assert.notEqual(damageModelHash([mesh, renamed]), damageModelHash([renamed, mesh]));
});

test("model hash ignores normals, UVs, slots and material names", () => {
  const restyled: DamageMeshSource = {
    ...mesh,
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
    slot: 1,
    material: "Metal",
  };
  assert.equal(damageModelHash([restyled]), damageModelHash([mesh]));
});

test("model hash treats implicit indices as sequential indices", () => {
  assert.equal(damageModelHash([{ ...mesh, indices: null }]), damageModelHash([mesh]));
});

const modelHash = damageModelHash([mesh]);
const limits = { modelHash, maxDepth: 0.2, maxDents: 2, detachable: new Set(["door", "hood"]) };
const bodyDent: Dent = { point: [1, 0, 0], direction: [0, 0, -1], depth: 0.1 };

test("deformable state round-trips body and part dents and detached parts", () => {
  const dents: Dent[] = [bodyDent, { ...bodyDent, point: [0, 1, 0], part: "hood" }];
  const saved = captureDeformableState(dents, new Set(["hood", "door"]), modelHash);
  assert.deepEqual(saved.dents, [{ ...bodyDent, part: "" }, dents[1]]);
  assert.deepEqual(saved.detachedParts, ["door", "hood"]);
  assert.equal(saved.modelHash, modelHash);
  assert.deepEqual(restoreDeformableState(saved, limits), {
    status: "ok", dents, detached: new Set(["door", "hood"]),
  });
  assert.notEqual(saved.dents[0]?.point, bodyDent.point);
  assert.notEqual(saved.dents[0]?.direction, bodyDent.direction);
});

test("deformable state with damage is stale on a different model", () => {
  for (const saved of [
    captureDeformableState([bodyDent], [], "older-model"),
    captureDeformableState([], ["door"], "older-model"),
  ]) {
    const restored = restoreDeformableState(saved, limits);
    assert(restored.status === "stale");
    assert(restored.reason.length > 0);
  }
  assert.deepEqual(restoreDeformableState(captureDeformableState([], [], "older-model"), limits), { status: "empty" });
});

test("deformable state accepts an empty model hash", () => {
  const saved = captureDeformableState([bodyDent], [], "");
  assert.deepEqual(restoreDeformableState(saved, limits), { status: "ok", dents: [bodyDent], detached: new Set() });
});

test("deformable restore skips bad entries and keeps valid dents in order up to the limit", () => {
  const dent = { ...bodyDent, part: "" };
  const restored = restoreDeformableState({
    modelHash,
    detachedParts: [],
    dents: [
      null,
      { ...dent, point: [NaN, 0, 0] },
      { ...dent, direction: [0, Infinity, 0] },
      { ...dent, direction: [0, 0, 0] },
      { ...dent, depth: Infinity },
      { ...dent, depth: -0.1 },
      { ...dent, depth: 0 },
      { ...dent, direction: [0, 3, 4], depth: 2 },
      { ...dent, point: [0, 1, 0], part: "hood" },
      { ...dent, point: [0, 0, 1] },
    ],
  }, limits);
  assert.deepEqual(restored, {
    status: "ok",
    dents: [
      { ...bodyDent, direction: [0, 0.6, 0.8], depth: 0.2 },
      { ...bodyDent, point: [0, 1, 0], part: "hood" },
    ],
    detached: new Set(),
  });
});

test("deformable restore normalizes extreme finite directions", () => {
  for (const component of [Number.MIN_VALUE, Number.MAX_VALUE]) {
    const saved = captureDeformableState([{ ...bodyDent, direction: [component, component, 0] }], [], modelHash);
    const restored = restoreDeformableState(saved, limits);
    assert(restored.status === "ok");
    const direction = restored.dents[0]!.direction;
    assert(Math.abs(Math.hypot(...direction) - 1) < Number.EPSILON);
    assert.equal(direction[0], direction[1]);
    assert.equal(direction[2], 0);
  }
});

test("deformable restore drops parts that can no longer detach", () => {
  const saved = captureDeformableState([], ["door", "mirror"], modelHash);
  assert.deepEqual(restoreDeformableState(saved, limits), { status: "ok", dents: [], detached: new Set(["door"]) });
  assert.deepEqual(restoreDeformableState({ ...saved, detachedParts: ["mirror"] }, limits), { status: "empty" });
});

test("deformable restore returns empty for missing, malformed or unusable state", () => {
  for (const state of [undefined, {}, { modelHash, dents: "bad", detachedParts: [] }, {
    modelHash, dents: [{ ...bodyDent, direction: [0, 0, 0], part: "" }], detachedParts: [3],
  }]) {
    assert.deepEqual(restoreDeformableState(state, limits), { status: "empty" });
  }
});

const standing = [true, true, false, false, true];
const anchored = [true, false, false, false, false];
const savedFracture = captureFractureState({ damage: 5, standing, anchored, modelHash });
const current = { chunkCount: standing.length, modelHash };

test("fracture state round-trips standing and anchored chunks and accumulated damage", () => {
  assert.deepEqual(savedFracture, {
    fracture: "damaged", damage: 5, chunkCount: 5, standing: "13", anchored: "01", modelHash,
  });
  assert.deepEqual(restoreFractureState(savedFracture, current), { status: "damaged", damage: 5, standing, anchored });
});

test("intact fracture state captures empty masks and restores its damage", () => {
  const saved = captureFractureState({ damage: 5, standing: null, anchored: null, modelHash });
  assert.deepEqual(saved, { fracture: "intact", damage: 5, chunkCount: 0, standing: "", anchored: "", modelHash });
  assert.deepEqual(restoreFractureState(saved, current), { status: "intact", damage: 5 });
});

test("damaged fracture state loads broken when the bake has a different chunk count", () => {
  const restored = restoreFractureState(savedFracture, { ...current, chunkCount: 6 });
  assert(restored.status === "broken");
  assert.equal(restored.damage, 5);
  assert.match(restored.reason, /chunk count/);
});

test("damaged fracture state loads broken on a different model hash", () => {
  const restored = restoreFractureState(savedFracture, { ...current, modelHash: "new-model" });
  assert(restored.status === "broken");
  assert.equal(restored.damage, 5);
  assert.match(restored.reason, /model hash/);
});

test("damaged fracture state loads broken when either mask is invalid", () => {
  for (const saved of [{ ...savedFracture, standing: "zz" }, { ...savedFracture, anchored: "21" }]) {
    const restored = restoreFractureState(saved, current);
    assert(restored.status === "broken");
    assert.equal(restored.damage, 5);
    assert.match(restored.reason, /masks/);
  }
});

test("fracture restore defaults missing or malformed state to intact", () => {
  for (const state of [undefined, [], {}, { fracture: "unknown" }]) {
    assert.deepEqual(restoreFractureState(state, current), { status: "intact", damage: 0 });
  }
});

test("fracture restore replaces negative and non-finite damage with zero", () => {
  for (const damage of [-1, NaN, Infinity]) {
    assert.deepEqual(restoreFractureState({ fracture: "intact", damage }, current), { status: "intact", damage: 0 });
    assert.deepEqual(restoreFractureState({ ...savedFracture, damage }, current), {
      status: "damaged", damage: 0, standing, anchored,
    });
  }
});
