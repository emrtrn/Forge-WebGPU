// Rewrites Forge WebGL tests/engine/terrainTrackDetail.test.ts and
// terrainWetTrail.test.ts checks on its TerrainDeformationTexture (R: three
// there); the packing, halo and displacement are the engine's here, the
// checks and their labels Forge's.
import { test } from "vitest";
import assert from "node:assert/strict";
import { DeformationField } from "./deformationField.ts";
import {
  TerrainTrackTexels,
  terrainDeformationDepthAt,
  terrainDeformationDisplacement,
  TERRAIN_DEFORMATION_BERM_MAX,
  TERRAIN_DEFORMATION_DEPTH_RANGE,
} from "./terrainTrackTexels.ts";
import { TerrainWetTrail } from "./terrainWetTrail.ts";
import { terrainSnowTrackOffset } from "../environment/terrainSnow.ts";

test("terrain deformation texture: filtering softens edges without changing physics and partial halos match full copies", () => {
  const field = new DeformationField({ windowSize: 8, cellSize: 0.125 });
  const texels = new TerrainTrackTexels();
  texels.attach(field);
  field.takeDirty();
  const copy = new TerrainTrackTexels();
  const compareFullCopy = () => {
    const depths = field.depth.slice();
    const disturbance = field.disturbance.slice();
    texels.update(field.takeDirty());
    copy.attach(field);
    assert.deepEqual(texels.data, copy.data);
    assert.deepEqual(field.depth, depths, "render filtering preserves physical depth");
    assert.deepEqual(field.disturbance, disturbance, "render filtering preserves physical disturbance");
  };
  field.stampDisc([0.0625, 0.0625], 0.01, 0.2, 1, 240);
  compareFullCopy();
  // The single cell crosses both toroidal texture seams: the filter must
  // also update its eight neighbours, including the diagonally wrapped one.
  assert.equal(texels.data![1], 60, "one-cell impulse: tent centre has one quarter of the disturbance");
  assert.equal(texels.data![(63 * 64 + 63) * 4 + 1], 15, "wrapped diagonal has one sixteenth");
  assert.equal(field.sample(0.0625, 0.0625).depth, 0.2);
  field.stampWheel({ from: [-3.8, -3], to: [3.8, 3], width: 0.4, contactLength: 0.5, targetDepth: 0.18, compaction: 1, disturbance: 255 });
  compareFullCopy();
  field.decay(0.04, 1);
  compareFullCopy();
  field.recenter(0.25, -0.375);
  compareFullCopy();
  field.recenter(20, 20);
  compareFullCopy();
  assert.ok(texels.data!.every((value) => value === 0), "large recentre clears the filtered field too");
});

test("diagonal travel packs only changed strips and overlapping soil/snow halos once", () => {
  const options = { windowSize: 8, cellSize: 0.125 };
  const soil = new DeformationField(options), snow = new DeformationField(options);
  const texture = new TerrainTrackTexels();
  const drain = () => [...soil.takeDirty(), ...snow.takeDirty()];
  const move = (x: number, z: number) => {
    soil.recenter(x, z);
    snow.recenter(x, z);
  };
  texture.attach(soil, null, snow);
  drain();
  move(0.125, -0.125);
  assert.deepEqual(texture.update(drain()), [], "empty storage needs no upload");
  assert.deepEqual(texture.window(), { minX: -3.875, minZ: -4.125, size: 8 });

  for (const field of [soil, snow]) {
    field.stampDisc([-3.8125, 0.0625], 0.01, 0.1);
    field.stampDisc([0.0625, 3.8125], 0.01, 0.1);
  }
  texture.update(drain());
  move(0.25, -0.25);
  move(0.375, -0.375);
  soil.stampDisc([0.0625, 0.0625], 0.01, 0.2);
  snow.stampDisc([0.1875, 0.0625], 0.01, 0.1);
  const uploads = texture.update(drain());
  const covered = new Set<number>();
  for (const rect of uploads) {
    for (let y = rect.y; y < rect.y + rect.height; y++) {
      for (let x = rect.x; x < rect.x + rect.width; x++) {
        const index = y * texture.size + x;
        assert.ok(!covered.has(index), "no duplicated upload");
        covered.add(index);
      }
    }
  }
  // Two one-cell strips with halos, their intersection, and a wrapped 4x3 stamp.
  assert.equal(covered.size, 2 * 3 * texture.size - 3 * 3 + 4 * 3);
  const reference = new TerrainTrackTexels();
  reference.attach(soil, null, snow);
  assert.deepEqual(texture.data, reference.data);
  assert.deepEqual(drain(), []);
});

test("terrain track detail: displacement dents tracks, lifts a capped berm beside them and is zero at the window edge", () => {
  const field = new DeformationField();
  // A straight 0.25 m wide, 0.1 m deep rut along Z at x = 0, plus one running off the window's edge.
  field.stampWheel({ from: [0, -10], to: [0, 10], width: 0.25, contactLength: 0.3, targetDepth: 0.1, compaction: 1, disturbance: 255 });
  field.stampWheel({ from: [-40, 5], to: [40, 5], width: 0.5, contactLength: 0.5, targetDepth: 0.2, compaction: 1, disturbance: 255 });
  const texels = new TerrainTrackTexels();
  texels.attach(field);
  const window = texels.window()!;
  assert.deepEqual(window, { minX: -32, minZ: -32, size: 64 });
  const depthAt = (x: number, z: number) => field.sample(x, z).depth;
  const at = (x: number, z: number) => terrainDeformationDisplacement(depthAt, window, x, z);
  // Inside the rut the ring sees shallower ground: no berm, the full depth.
  const centre = at(0.0625, 0);
  assert.ok(Math.abs(centre.offset + field.sample(0.0625, 0).depth) < 1e-9 && centre.berm === 0, JSON.stringify(centre));
  // Just beside it: undented ground, raised by a berm that never exceeds its cap.
  let berm = 0;
  for (let x = 0.2; x <= 0.45; x += 0.01) berm = Math.max(berm, at(x, 0).berm);
  assert.ok(berm > 0.005 && berm <= TERRAIN_DEFORMATION_BERM_MAX, `berm ${berm}`);
  assert.ok(at(0.3, 0).offset >= 0, "beside the rut the surface only rises");
  assert.deepEqual(at(3, 0), { offset: 0, berm: 0 }, "untouched ground stays put");
  // The crossing rut reaches the window's edge: displacement fades to exactly 0 on and past it.
  assert.ok(at(0, 5).offset < -0.15);
  for (const x of [-32, 32]) {
    assert.equal(terrainDeformationDepthAt(depthAt, window, x, 5), 0);
    assert.equal(at(x, 5).offset, 0);
    assert.equal(at(x + Math.sign(x) * 0.5, 5).offset, 0);
  }
  assert.ok(Math.abs(at(-31.9, 5).offset) < 0.001, "the fade is continuous up to the edge");
  // The drawn surface reads the filtered, quantized texels: the rut's middle within one 8-bit step of the field.
  assert.ok(Math.abs(texels.offsetAt(0, 5) - at(0, 5).offset) < TERRAIN_DEFORMATION_DEPTH_RANGE / 255 + 1e-6, `${texels.offsetAt(0, 5)}`);
  const captured = texels.capture();
  const drawn = texels.offsetAt(0, 5);
  texels.detach();
  assert.equal(texels.window(), null);
  assert.equal(texels.offsetAt(0, 5), 0, "detached: no tracks drawn");
  assert.equal(captured(0, 5), drawn, "a capture keeps the frame it was taken in");
});

test("wet tyre trail: the track texture carries it filtered in its B channel", () => {
  const N = 128, CELL = 0.125, DT = 1 / 60;
  const mod = (value: number) => ((value % N) + N) % N;
  const field = new DeformationField({ windowSize: N * CELL, cellSize: CELL });
  const trail = new TerrainWetTrail(N, CELL);
  trail.setOrigin(...field.originCell);
  const texels = new TerrainTrackTexels();
  assert.throws(() => texels.attach(field, new TerrainWetTrail(N / 2, CELL * 2)), /share/);
  texels.attach(field, trail);
  assert.equal(texels.data!.length, N * N * 4, "RGBA");
  trail.advance(DT, [{ id: "car:0", x: 0, z: 0.0625, width: 0.3, inWater: true }]);
  for (let x = 0.1; x <= 1 + 1e-9; x += 0.1) trail.advance(DT, [{ id: "car:0", x, z: 0.0625, width: 0.3, inWater: false }]);
  texels.update([...field.takeDirty(), ...trail.takeDirty()]);
  const index = (x: number, z: number) => (mod(Math.floor(z / CELL)) * N + mod(Math.floor(x / CELL))) * 4;
  assert.ok(Math.abs(texels.data![index(0.3, 0.0625) + 2]! - trail.wet[index(0.3, 0.0625) / 4]!) <= 40, "B mirrors the print (tent filtered)");
  assert.equal(texels.data![index(0.3, 0.0625)], 0, "no track depth from a wet print");
  assert.equal(texels.data![index(0.3, 1) + 2], 0, "dry beside it");
});

test("8c: the snow texel channel dents only available snow and leaves the captured puddle bed alone", () => {
  const options = { windowSize: 8, cellSize: .125 };
  const soil = new DeformationField(options), snow = new DeformationField(options);
  const texture = new TerrainTrackTexels();
  texture.attach(soil, null, snow);
  soil.takeDirty(); snow.takeDirty();
  const bedRevision = texture.bedRevision;
  snow.stampDisc([.0625, .0625], .35, .2);
  texture.update(snow.takeDirty());
  const rendered = texture.captureOffsets();
  assert.ok(rendered.snow(.0625, .0625) > .15);
  assert.equal(rendered.base(.0625, .0625), 0);
  assert.equal(texture.bedRevision, bedRevision);
  assert.equal(terrainSnowTrackOffset(0, rendered.snow(.0625, .0625), 0, 1), 0);
  const rise = .08;
  assert.ok(rise + terrainSnowTrackOffset(-.1, rendered.snow(.0625, .0625), rise, 1) > 0);
  assert.equal(terrainSnowTrackOffset(-.1, rendered.snow(.0625, .0625), rise, .15), -.1);
  // Beside the rut the snow piles up: unevenly, never more than its own depth allows.
  let berm = 0;
  for (let x = .2; x <= .6; x += .01) berm = Math.max(berm, rendered.snowBerm(x, .0625));
  assert.ok(berm > .003 && berm <= TERRAIN_DEFORMATION_BERM_MAX, `snow berm ${berm}`);
  assert.equal(terrainSnowTrackOffset(0, 0, rise, 1, berm), Math.min(berm, rise * .4));
  assert.ok(terrainSnowTrackOffset(0, 0, .01, 1, berm) <= .004, "thin snow piles up little");
});

// Forge WebGL tests/engine/puddlePersistence.test.ts (R there: its texture was three's); currentBedOffsetAt is offsetAt here.
test("puddle live bed: filtered immutable snapshots track only depth revisions without consuming wheel dirty rectangles", () => {
  const field = new DeformationField({ windowSize: 16, cellSize: 0.125 }), texture = new TerrainTrackTexels();
  texture.attach(field); field.takeDirty();
  const before = texture.captureBed();
  field.stampWheel({ from: [0, -1], to: [0, 1], width: 0.5, contactLength: 0.5, targetDepth: 0.2, compaction: 1, disturbance: 255 });
  texture.captureBed(); const dirty = field.takeDirty(); assert.ok(dirty.length, "readers leave the upload queue intact");
  texture.update(dirty); const after = texture.captureBed();
  for (let z = -1; z <= 1; z += 0.13) for (let x = -1; x <= 1; x += 0.13) assert.equal(texture.offsetAt(x, z), after.offsetAt(x, z));
  assert.equal(before.offsetAt(0, 0), 0); assert.ok(after.offsetAt(0, 0) < -0.1);
  const changes = texture.bedChangesSince(before.revision)!; assert.ok(changes && changes.minX < 0 && changes.maxX > 0);
  const revision = texture.bedRevision; texture.update([]); assert.equal(texture.bedRevision, revision);
  field.recenter(2, 0); texture.update(field.takeDirty()); assert.equal(texture.bedChangesSince(revision), null);
  texture.detach(); assert.equal(texture.captureBed().offsetAt(0, 0), 0);
});
