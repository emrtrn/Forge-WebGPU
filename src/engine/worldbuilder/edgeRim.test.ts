import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { createBriefTerrain } from "./briefTerrain.ts";
import { coverPaint, DEFAULT_COVER_DENSITIES, normalizeGroundCover } from "./groundCover.ts";
import { COVERS, randomWorldBrief, type RandomWorldOptions } from "./randomWorld.ts";
import { normalizeWorldBrief } from "./worldBrief.ts";

const plain: Omit<RandomWorldOptions, "size"> = { id: "test", name: "Test", landform: "plain", mountainHeight: "medium", seed: 2, settlements: [], rim: true };
const { brief: raw } = randomWorldBrief({ ...plain, size: "1km" });
const world = normalizeWorldBrief(raw).brief!;

test("the rim leaves the interior untouched and rounds the diagonal through a corner", () => {
  const terrain = structuredClone(world.terrain);
  delete terrain.relief!.rim;
  const open = createBriefTerrain({ ...world, terrain });
  assert.deepEqual([open.ground(-512, 40), open.ground(460, 490), open.ground(-300, -251)],
    [0.07873582747042157, -1.2143317527215396, 0.12447373129758409]);
  const { ground } = createBriefTerrain(world);
  for (const x of [-416, -300, 0, 416]) for (const z of [-416, 0, 416]) assert.equal(ground(x, z), open.ground(x, z));
  const d = .001;
  for (const c of [442, 458, 470, 492]) {
    const left = (ground(c, c) - ground(c - d, c + d)) / d;
    const right = (ground(c + d, c - d) - ground(c, c)) / d;
    assert.ok(Math.abs(left - right) < .001);
  }
});

test("the plain crest hides the boundary from the centre and carries forest only on wooded covers", () => {
  const terrain = createBriefTerrain(world);
  const eye = terrain.height(0, 0) + 2;
  for (let i = 0; i < 72; i++) {
    const dx = Math.cos(i * Math.PI / 36), dz = Math.sin(i * Math.PI / 36);
    const end = 512 / Math.max(Math.abs(dx), Math.abs(dz));
    const slope = (terrain.height(dx * end, dz * end) - eye) / end;
    let hidden = false;
    for (let t = end - 2; t > 400; t -= 2) if (terrain.height(dx * t, dz * t) > eye + t * slope) hidden = true;
    assert.ok(hidden, `bearing ${5 * i}`);
  }
  for (const name of ["meadow", "desert", "steppe"] as const) {
    const cover = normalizeGroundCover(JSON.parse(readFileSync(COVERS[name].slice(7), "utf8")).data).cover!;
    const paint = coverPaint(cover, world, terrain, DEFAULT_COVER_DENSITIES, { clearings: [], snowLine: null });
    const forest = cover.layers.findIndex(l => l.id === cover.roles.forest);
    for (let z = -400; z <= 400; z += 20) assert.equal(paint(488, z, 0, terrain.height(488, z))[forest], name === "meadow" ? 1 : 0);
  }
});

test("a river comes in and leaves through passes in an otherwise closed rim", () => {
  const { brief } = randomWorldBrief({ ...plain, size: "2km", rivers: 1, lakes: 1, cover: "meadow" });
  const wet = normalizeWorldBrief(brief).brief!;
  const terrain = createBriefTerrain(wet);
  const closed = structuredClone(wet.terrain);
  assert.deepEqual(closed.relief!.rim!.gates!.map(({ inlet }) => inlet), [true, undefined]);
  delete closed.relief!.rim!.gates;
  const dry = createBriefTerrain({ ...wet, terrain: closed, water: [] });
  const [river] = terrain.courses;
  assert.ok(river);
  for (const end of [river.points[0]!, river.points.at(-1)!]) {
    assert.ok(Math.max(Math.abs(end[0]), Math.abs(end[1])) >= 1022);
    assert.ok(dry.ground(...end) - terrain.ground(...end) > 10);
  }
  // The floor falls with the water, so the way in climbs towards the edge, and both passes hide it behind a bend.
  const { width } = closed.relief!.rim!, inner = (points: typeof river.points) => points.find(([x, z]) => Math.max(Math.abs(x), Math.abs(z)) <= 1024 - width)!;
  assert.ok(terrain.ground(...river.points[0]!) > terrain.ground(...inner(river.points)) + 1);
  assert.ok(terrain.ground(...river.points.at(-1)!) < terrain.ground(...inner([...river.points].reverse())) - 1);
  assert.ok(wet.terrain.relief!.rim!.gates!.every(({ bend }) => Math.abs(bend) > .3 * width));
  for (const [i, p] of river.points.entries()) assert.ok(terrain.ground(...p) - river.level[i]! < 14);
});

test("a brief from before the passes were named opens the lowest saddle for its river", () => {
  const river = { id: "river-1", kind: "river" as const, line: [[0, 0], [0, -900]] as Array<[number, number]>, width: 8, bedDepth: 2.2, surfaceDepth: 1, source: "manual" as const };
  const { brief } = randomWorldBrief({ ...plain, size: "2km" });
  const old = normalizeWorldBrief(brief).brief!;
  const closed = createBriefTerrain(old), open = createBriefTerrain({ ...old, water: [river] });
  let least = Infinity, lowered = 0;
  for (let along = -760; along <= 760; along += 16) {
    for (const at of [[along, -1000], [along, 1000], [-1000, along], [1000, along]] as Array<[number, number]>) {
      const cut = closed.ground(...at) - open.ground(...at);
      least = Math.min(least, cut);
      lowered = Math.max(lowered, cut);
    }
  }
  assert.ok(least === 0 && lowered > 10);
});

test("rim gates name a side, a place and a bend", () => {
  const rim = world.terrain.relief!.rim!;
  const read = (gates: unknown) => normalizeWorldBrief({ ...world, terrain: { ...world.terrain, relief: { rim: { ...rim, gates } } } });
  const gates = [{ side: "west", at: 40, bend: -36.5, inlet: true }, { side: "east", at: -8, bend: 36.5 }];
  assert.deepEqual(read(gates).brief!.terrain.relief!.rim!.gates, gates);
  for (const wrong of [{}, [{ side: "up", at: 0, bend: 0 }], [{ side: "west", at: NaN, bend: 0 }], [{ side: "west", at: 0, bend: 0, inlet: false }], [{ side: "west", at: 0, bend: 0, depth: 2 }]]) {
    assert.equal(read(wrong).brief, null, JSON.stringify(wrong));
  }
});

test("rim dimensions must be finite metres and unknown keys are rejected", () => {
  for (const patch of [{ width: 0 }, { height: -1 }, { width: NaN }, { height: Infinity }, { depth: 2 }]) {
    const rim = { ...world.terrain.relief!.rim, ...patch };
    const result = normalizeWorldBrief({ ...world, terrain: { ...world.terrain, relief: { rim } } });
    assert.equal(result.brief, null);
    assert.ok(result.issues.some(issue => issue.includes("terrain.relief.rim." + Object.keys(patch)[0])));
  }
});
