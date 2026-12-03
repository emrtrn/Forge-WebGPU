// Ported from Forge WebGL tests/engine/deformableMeshSync.test.ts @ forge-webgl-final (04b5fb23):
// engine checks keep their labels and use DamageMeshSource fixtures in Vitest.
import assert from "node:assert/strict";
import { test } from "vitest";
import { add, quatFromAxisAngle, rotate } from "../../math/affine.ts";
import type { DamageMeshSource } from "../damageGeometry.ts";
import { DentTarget, nodeBounds, worldToDent } from "./dentTarget.ts";
import type { DentParams, DentPart, DentSurface, DentVec3 } from "./impactDeform.ts";

const params: DentParams = { dentImpulse: 100, fullImpulse: 1100, radius: 0.5, maxDepth: 0.2, plasticity: 0.5, maxDents: 8 };
const INTO: DentVec3 = [0, 0, -1];
const DOOR: DentPart = { id: "door", nodes: ["Door"], zone: { min: [0, -2, -1], max: [4, 2, 1] } };
const PANEL: DentPart = { id: "panel", nodes: ["Panel"], zone: { min: [-9, -9, 50], max: [9, 9, 51] } };

function grid(nodes: readonly string[] = [], [cx, cy, z]: DentVec3 = [0, 0, 0], size = 4, cells = 40): DamageMeshSource {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const row = cells + 1;
  for (let y = 0; y < row; y += 1) {
    for (let x = 0; x < row; x += 1) {
      positions.push(cx + (x / cells - 0.5) * size, cy + (y / cells - 0.5) * size, z);
      normals.push(0, 0, 1);
    }
  }
  for (let y = 0; y < cells; y += 1) {
    for (let x = 0; x < cells; x += 1) {
      const a = y * row + x;
      indices.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  }
  return {
    nodes, positions: Float32Array.from(positions), normals: Float32Array.from(normals),
    indices: Uint32Array.from(indices), uvs: null, slot: 0, material: "Paint",
  };
}

const twoPiece = (): DamageMeshSource[] => [
  grid(["Panel"], [-2, 0, 0]), grid(["DoorPanel", "Door"], [2, 0, 0]),
];

function doorWithMirror(): { sources: DamageMeshSource[]; parts: DentPart[] } {
  const mirror: DentPart = { id: "mirror", nodes: ["Mirror"], zone: { min: [2, -1, 0.4], max: [4, 1, 1] } };
  return { sources: [...twoPiece(), grid(["Mirror", "Door"], [3, 0, 0.5], 1)], parts: [mirror, DOOR] };
}

function surface(target: DentTarget, source: number): DentSurface {
  const mesh = target.meshes().find((mesh) => mesh.source === source);
  assert.ok(mesh, `mesh source ${source}`);
  return mesh.surface;
}

function depthOf({ rest, positions }: DentSurface): number {
  let deepest = 0;
  for (let z = 2; z < positions.length; z += 3) deepest = Math.max(deepest, rest[z]! - positions[z]!);
  return deepest;
}

function near(actual: number, expected: number, tolerance = 1e-5): void {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≈ ${expected}`);
}

test("deformable mesh: a hit in a part's zone stays on that part, however close the body is", () => {
  const target = new DentTarget(twoPiece(), { parts: [DOOR] });
  assert.equal(target.hit([0.1, 0, 0.1], INTO, 0.1, params), "dented");
  assert.equal(target.lastPart, "door");
  assert.equal(depthOf(surface(target, 0)), 0);
  near(depthOf(surface(target, 1)), 0.1, 0.02);
  assert.equal(target.dentList[0]!.part, "door");
});

test("deformable mesh: a hit outside every zone stays on the body", () => {
  const target = new DentTarget(twoPiece(), { parts: [DOOR] });
  assert.equal(target.partAt([-0.1, 0, 0.1], INTO, params.radius), null);
  assert.equal(target.hit([-0.1, 0, 0.1], INTO, 0.1, params), "dented");
  assert.equal(target.lastPart, null);
  assert.equal(depthOf(surface(target, 1)), 0);
  assert.ok(depthOf(surface(target, 0)) > 0.05);
  assert.equal("part" in target.dentList[0]!, false);
});

test("deformable mesh: a zone is read in object space, so it follows a moved, scaled object", () => {
  const target = new DentTarget(twoPiece(), {
    scale: [2, 2, 2], parts: [{ ...DOOR, zone: { min: [0, -9, -9], max: [9, 9, 9] } }],
  });
  const position: DentVec3 = [100, 0, 0];
  const rotation = quatFromAxisAngle([0, 1, 0], Math.PI);
  const door = worldToDent(position, rotation, [95, 0, -0.1], [0, 0, 1]);
  const body = worldToDent(position, rotation, [105, 0, -0.1], [0, 0, 1]);
  assert.equal(target.partAt(door.point, door.direction, params.radius), "door");
  assert.equal(target.partAt(body.point, body.direction, params.radius), null);
});

test("deformable mesh: a contact point off the surface still counts for the part under it", () => {
  const thin: DentPart = { ...DOOR, zone: { min: [0, -2, -0.1], max: [4, 2, 0.1] } };
  const target = new DentTarget(twoPiece(), { parts: [thin] });
  assert.equal(target.partAt([1, 0, 0.6], INTO, params.radius), "door");
  assert.equal(target.hit([1, 0, 0.6], INTO, 0.1, params), "dented");
  assert.equal(target.lastPart, "door");
});

test("deformable mesh: a surface point outside the zone stays off the part behind it", () => {
  const behind: DentPart = { ...DOOR, zone: { min: [0, -2, -3], max: [4, 2, -1] } };
  const target = new DentTarget(twoPiece(), { parts: [behind] });
  assert.equal(target.partAt([1, 0, 0.1], INTO, params.radius), null);
});

test("deformable mesh: a zone with no surface along the hit falls back to the body", () => {
  const target = new DentTarget(twoPiece(), { parts: [{ ...DOOR, zone: { min: [-9, -9, -9], max: [9, 9, 9] } }] });
  assert.equal(target.partAt([-3, 0, 0.1], INTO, params.radius), "door");
  assert.equal(target.hit([-3, 0, 0.1], INTO, 0.1, params), "dented");
  assert.equal(target.lastPart, null);
  assert.deepEqual(target.dentList.map(({ part }) => part), [undefined]);
});

test("deformable mesh: neighbouring dents on two parts stay separate, and replay on their own meshes", () => {
  const sources = twoPiece();
  const target = new DentTarget(sources, { parts: [DOOR] });
  target.hit([0.05, 0, 0.1], INTO, 0.05, params);
  target.hit([-0.05, 0, 0.1], INTO, 0.05, params);
  assert.deepEqual(target.dentList.map(({ part }) => part), ["door", undefined]);

  const replay = new DentTarget(sources, { parts: [DOOR] });
  replay.restore(target.dentList, params);
  assert.deepEqual(surface(replay, 0).positions, surface(target, 0).positions);
  assert.deepEqual(surface(replay, 1).positions, surface(target, 1).positions);
});

test("deformable mesh: alsoDents dents the panel too, and the panel keeps it when the lamp goes", () => {
  const parts = [{ ...DOOR, alsoDents: ["panel", "no-such-part"] }, PANEL];
  const sources = twoPiece();
  const target = new DentTarget(sources, { parts });
  assert.equal(target.hit([0.1, 0, 0.1], INTO, 0.1, params), "dented");
  assert.equal(target.lastPart, "door");
  assert.deepEqual(target.dentList.map(({ part }) => part), ["door", "panel"]);
  const [door, panel] = target.dentList;
  assert.deepEqual(panel, { ...door, part: "panel" });
  assert.ok(depthOf(surface(target, 0)) > 0.01);

  const alone = new DentTarget(sources, { parts: [DOOR] });
  alone.hit([0.1, 0, 0.1], INTO, 0.1, params);
  assert.ok(target.lastMoved > alone.lastMoved);
  assert.ok(target.detachPart("door"));
  assert.deepEqual(target.dentList.map(({ part }) => part), ["panel"]);
  const replay = new DentTarget(sources, { parts });
  replay.restore(target.dentList, params);
  assert.deepEqual(surface(replay, 0).positions, surface(target, 0).positions);
});

test("deformable mesh: a second hit deepens the part and its linked panel, one list entry each", () => {
  const target = new DentTarget(twoPiece(), { parts: [{ ...DOOR, alsoDents: ["panel"] }, PANEL] });
  target.hit([0.1, 0, 0.1], INTO, 0.05, params);
  target.hit([0.1, 0, 0.1], INTO, 0.05, params);
  assert.deepEqual(target.dentList.map(({ part, depth }) => [part, depth]), [["door", 0.1], ["panel", 0.1]]);
});

test("deformable mesh: a detached part keeps its dented shape and its world pose", () => {
  const target = new DentTarget(twoPiece(), { parts: [DOOR] });
  const position: DentVec3 = [10, 1, -3];
  const rotation = quatFromAxisAngle([0, 1, 0], Math.PI / 2);
  const hit = worldToDent(position, rotation, [10.1, 1, -4], [-1, 0, 0]);
  assert.equal(target.hit(hit.point, hit.direction, 0.1, params), "dented");
  const leaving = target.meshes()[1]!;
  const before = leaving.surface.positions.slice();

  const piece = target.detachPart("door")!;
  assert.deepEqual(piece.meshes, [leaving.source]);
  assert.deepEqual(leaving.surface.positions, before);
  near(depthOf(leaving.surface), 0.1);
  const worldCentre = add(position, rotate(rotation, piece.centre));
  near(worldCentre[0], 9.95);
  near(worldCentre[1], 1);
  near(worldCentre[2], -5);
});

test("deformable mesh: a detached part's box, pose and outward direction", () => {
  const target = new DentTarget(twoPiece(), { scale: [2, 1, 3], parts: [DOOR] });
  const piece = target.detachPart("door")!;
  assert.deepEqual(piece.centre, [4, 0, 0]);
  assert.deepEqual(piece.outward, [1, 0, 0]);
  assert.deepEqual(piece.hull, [
    [-4, -2, -0], [-4, -2, 0], [-4, 2, -0], [-4, 2, 0],
    [4, -2, -0], [4, -2, 0], [4, 2, -0], [4, 2, 0],
  ]);
});

test("deformable mesh: a detached part goes once, then hits land on what is left", () => {
  const target = new DentTarget(twoPiece(), { parts: [DOOR] });
  const door = surface(target, 1);
  assert.ok(target.detachPart("door"));
  assert.equal(target.detachPart("door"), null);
  assert.deepEqual(target.unmatchedParts(), []);
  assert.equal(target.hit([0.1, 0, 0.1], INTO, 0.1, params), "dented");
  assert.equal(target.lastPart, null);
  assert.deepEqual(target.meshes().map(({ source }) => source), [0]);
  assert.deepEqual(door.positions, door.rest);
});

test("deformable mesh: a part leaves with its dents, the object's list keeps the rest", () => {
  const target = new DentTarget(twoPiece(), { parts: [DOOR] });
  target.hit([1, 0, 0.1], INTO, 0.05, params);
  target.hit([-1, 0, 0.1], INTO, 0.05, params);
  const [doorDent, bodyDent] = target.dentList;
  const piece = target.detachPart("door")!;
  assert.deepEqual(piece.dents, [doorDent]);
  assert.deepEqual(target.dentList, [bodyDent]);
  assert.deepEqual([...target.detached], ["door"]);
});

test("deformable mesh: a part under another part's node leaves with it", () => {
  const { sources, parts } = doorWithMirror();
  const target = new DentTarget(sources, { parts });
  target.hit([3, 0, 0.6], INTO, 0.05, params);
  assert.equal(target.lastPart, "mirror");
  const mirror = surface(target, 2);
  const dentedShape = mirror.positions.slice();
  const piece = target.detachPart("door")!;
  assert.equal(piece.part, "door");
  assert.deepEqual(piece.parts, ["mirror", "door"]);
  assert.deepEqual(piece.meshes, [1, 2]);
  near(piece.centre[2], 0.25);
  assert.deepEqual(mirror.positions, dentedShape);
  assert.deepEqual(piece.dents.map(({ part }) => part), ["mirror"]);
  assert.deepEqual(target.dentList, []);
  assert.equal(target.detachPart("mirror"), null);
  assert.deepEqual(target.unmatchedParts(), []);
  assert.equal(target.partAt([3, 0, 0.6], INTO, 0.5), null);
});

test("deformable mesh: a part on another part's node can still leave alone", () => {
  const { sources, parts } = doorWithMirror();
  const target = new DentTarget(sources, { parts });
  const piece = target.detachPart("mirror")!;
  assert.deepEqual(piece.parts, ["mirror"]);
  assert.deepEqual(piece.meshes, [2]);
  assert.deepEqual(target.meshes().map(({ source }) => source), [0, 1]);
  assert.equal(target.lastPart, null);
  assert.deepEqual(target.detachPart("door")!.meshes, [1]);
});

test("deformable mesh: a removed part takes the parts on its node with it", () => {
  const { sources, parts } = doorWithMirror();
  const target = new DentTarget(sources, { parts });
  target.hit([3, 0, 0.6], INTO, 0.05, params);
  assert.equal(target.lastPart, "mirror");
  target.removePart("door");
  assert.deepEqual(new Set(target.detached), new Set(["door", "mirror"]));
  target.removePart("mirror");
  assert.deepEqual(target.meshes().map(({ source }) => source), [0]);
  target.restore([{ point: [3, 0, 0.5], direction: INTO, depth: 0.1, part: "mirror" }], params);
  assert.deepEqual(target.dentList, []);
  assert.deepEqual(target.unmatchedParts(), []);
});

test("deformable mesh: a removed part leaves the object and its old dents stay off the body", () => {
  const target = new DentTarget(twoPiece(), { parts: [DOOR] });
  target.removePart("door");
  target.restore([{ point: [-0.1, 0, 0], direction: INTO, depth: 0.1, part: "door" }], params);
  assert.deepEqual(target.meshes().map(({ source }) => source), [0]);
  assert.equal(depthOf(surface(target, 0)), 0);
  assert.deepEqual(target.dentList, []);
  assert.deepEqual(target.unmatchedParts(), []);
});

test("deformable nodes: a wrapper node names its mesh, a shared one does not", () => {
  const sources = [
    grid(["Door_L_Gaz-52_0", "Door_L"]), grid(["Light_L", "Lights"]), grid(["Light_R", "Lights"]),
    grid(["Body"]), grid([""]),
  ];
  const parts = [
    { ...DOOR, id: "assembly", nodes: ["Lights"] },
    { ...DOOR, id: "wrapper", nodes: ["Door_L"] },
    { ...DOOR, id: "left", nodes: ["Light_L"] },
    { ...DOOR, id: "right", nodes: ["Light_R"] },
    { ...DOOR, id: "body-panel", nodes: ["Body"] },
    { ...DOOR, id: "second-left", nodes: ["Light_L"] },
  ];
  const target = new DentTarget(sources, { parts });
  assert.deepEqual(target.meshes().map(({ part }) => part), ["wrapper", "left", "right", "body-panel", null]);
  assert.deepEqual(target.unmatchedParts(), ["assembly", "second-left"]);
});

test("deformable nodes: bounds are in the root's space and cover every named node", () => {
  const { sources } = doorWithMirror();
  assert.deepEqual(nodeBounds(sources, ["Door"]), { min: [0, -2, 0], max: [4, 2, 0.5] });
  assert.deepEqual(nodeBounds(sources, ["Door", "Panel"]), { min: [-4, -2, 0], max: [4, 2, 0.5] });
  assert.equal(nodeBounds(sources, ["Nope"]), null);
});

test("deformable mesh: a saved dent of a removed part stays on the body", () => {
  const target = new DentTarget(twoPiece(), { parts: [DOOR] });
  const dent = { point: [-0.1, 0, 0] as DentVec3, direction: INTO, depth: 0.1, part: "gone" };
  target.restore([dent], params);
  assert.deepEqual(target.dentList, [dent]);
  assert.equal(depthOf(surface(target, 1)), 0);
  assert.ok(depthOf(surface(target, 0)) > 0.05);
});

test("deformable mesh: a part whose nodes are not in the model is reported", () => {
  const target = new DentTarget(twoPiece(), { parts: [DOOR, { ...DOOR, id: "hood", nodes: ["Hood"] }] });
  assert.deepEqual(target.unmatchedParts(), ["hood"]);
  target.removePart("hood");
  assert.deepEqual(target.unmatchedParts(), []);
});

test("deformable mesh: a miss or a skip leaves the shared geometry in place", () => {
  const source = grid();
  const target = new DentTarget([source]);
  assert.equal(target.hit([50, 0, 0.1], INTO, 0.1, params), "missed");
  assert.equal(target.hit([0, 0, 0.1], INTO, 0, params), "skipped");
  assert.deepEqual(surface(target, 0).positions, source.positions);
  assert.deepEqual(target.takeChanged(), new Map());
  assert.deepEqual(target.dentList, []);

  const limited = { ...params, maxDents: 1 };
  assert.equal(target.hit([0, 0, 0.1], INTO, 0.1, limited), "dented");
  target.takeChanged();
  assert.equal(target.hit([1, 0, 0.1], INTO, 0.1, limited), "skipped");
  assert.equal(target.lastMoved, 0);
  assert.deepEqual(target.takeChanged(), new Map());
});

test("deformable mesh: the radius and depth are world metres on a scaled, turned object", () => {
  const target = new DentTarget([grid()], { scale: [2, 2, 2] });
  const hit = worldToDent([10, 0, 0], quatFromAxisAngle([1, 0, 0], Math.PI / 2), [10, -0.1, 0], [0, 1, 0]);
  assert.equal(target.hit(hit.point, hit.direction, 0.1, params), "dented");
  const dented = surface(target, 0);
  near(depthOf(dented), 0.1, 1e-4);
  const movedXs: number[] = [];
  for (let x = 0; x < dented.positions.length; x += 3) {
    if (Math.abs(dented.positions[x + 2]!) > 1e-4) movedXs.push(dented.positions[x]!);
  }
  const width = Math.max(...movedXs) - Math.min(...movedXs);
  assert.ok(width > 0.6 && width <= 1.01, `width ${width}`);
});

test("deformable mesh: replaying a saved list gives the live shape", () => {
  const sources = [grid()];
  const target = new DentTarget(sources);
  target.hit([0, 0, 0.1], INTO, 0.08, params);
  target.hit([0.1, 0, 0.1], INTO, 0.05, params);
  target.hit([1, 0.5, 0.1], INTO, 0.06, params);
  assert.equal(target.dentList.length, 2);

  const saved = JSON.parse(JSON.stringify(target.dentList));
  const replay = new DentTarget(sources);
  replay.restore(saved, params);
  const live = surface(target, 0);
  const loaded = surface(replay, 0);
  live.positions.forEach((value, index) => near(loaded.positions[index]!, value));
  live.normals.forEach((value, index) => near(loaded.normals[index]!, value));

  const limited = new DentTarget(sources);
  limited.removePart("gone");
  limited.restore([{ ...target.dentList[0]!, part: "gone" }, ...target.dentList], { ...params, maxDents: 1 });
  assert.deepEqual(limited.dentList, target.dentList.slice(0, 1));
});

test("deformable mesh: excluded and skinned meshes stay rigid", () => {
  const body = grid(["Body"]);
  const wheel = grid(["WheelMesh", "wheel-front-left"], [0, 0, -0.001]);
  const before = wheel.positions.slice();
  const target = new DentTarget([body, wheel], { exclude: (nodes) => nodes.some((node) => node.startsWith("wheel-")) });
  assert.equal(target.hit([0, 0, 0.1], INTO, 0.1, params), "dented");
  assert.deepEqual(target.meshes().map(({ source }) => source), [0]);
  assert.ok(depthOf(surface(target, 0)) > 0);
  assert.deepEqual(wheel.positions, before);
});

test("dent target: missing normals use face areas and the inverse actor scale", () => {
  const positions = Float32Array.of(0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 1, 1, 0, 0);
  const source = { ...grid(), positions, normals: null, indices: Uint32Array.of(0, 1, 2, 0, 3, 4) };
  const target = new DentTarget([source], { scale: [3, 2, 4] });
  const { rest, restNormals } = surface(target, 0);
  assert.deepEqual(rest.slice(3, 6), Float32Array.of(6, 0, 0));
  // The shared corner sums [0, 1, 4], then transforms to [0, 0.5, 1].
  near(restNormals[0]!, 0);
  near(restNormals[1]!, 1 / Math.sqrt(5));
  near(restNormals[2]!, 2 / Math.sqrt(5));
});

test("dent target: takeChanged drains a sorted union and drops detached meshes", () => {
  const target = new DentTarget([grid([], [0, 0, 0], 2, 1), grid(["Door"], [3, 0, 0], 2, 2)], { parts: [DOOR] });
  target.hit([1, 1, 0.1], INTO, 0.05, params);
  assert.equal(target.lastMoved, 1);
  assert.deepEqual(target.takeChanged(), new Map([[0, Uint32Array.of(1, 2, 3)]]));

  target.hit([1, 1, 0.1], INTO, 0.05, params);
  target.hit([-1, -1, 0.1], INTO, 0.05, params);
  target.hit([3, 0, 0.1], INTO, 0.05, params);
  assert.equal(target.lastPart, "door");
  target.detachPart("door");
  assert.deepEqual(target.takeChanged(), new Map([[0, Uint32Array.of(0, 1, 2, 3)]]));
  assert.deepEqual(target.takeChanged(), new Map());
});
