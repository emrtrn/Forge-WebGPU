import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorldTerrainSpline } from "../../terrain/terrainTypes.ts";
import type { WorldPoint } from "../normalize.ts";
import { ROCK_TOPS } from "../rockFamilies.ts";
import { PILOT_TUNING } from "./temporarySteps.ts";
import { planTrackRocks, type TrackRock } from "./trackRocks.ts";

const stone = "ast_af883ab74de199deac50a6330a025d8c";
const slate = "ast_93802c3fe6883f46eeba9133676648a0";
const column = "ast_e8fef4f9f2677e4cb9b6d1b0f6c60e88";
const models = [stone, slate, column] as const;
const rocky = new Map([["rocky", { corridor: 5, ground: 6 }], ["wide", { corridor: 6, ground: 8 }]]);
const flat = () => 12;
const options = { rocky, models, tops: ROCK_TOPS, sampleHeight: flat, skip: () => false };
const inRoad = ({ id }: TrackRock) => id.includes("-in-");

function road(points: readonly WorldPoint[], modules: string[], id = "track"): WorldTerrainSpline {
  return {
    id, coordinateSpace: "world", smooth: true,
    points: points.map(([x, z], i) => ({ id: `p${i}`, position: [x, 0, z], width: 6, falloff: 1 })),
    segments: modules.map((assetId, i) => ({
      id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`, mesh: { enabled: true, assetId },
    })),
  };
}

test("track rocks stay in rocky stretches, with safe protrusion, wheel clearance and roadside offsets", () => {
  const track = road([0, 24, 70, 130, 156, 218, 244].map(x => [x, 0]), ["ordinary", "rocky", "wide", "rocky", "rocky", "ordinary"]);
  track.segments[3]!.mesh!.enabled = false;
  const visited = new Set<string>();
  for (const sampleHeight of [flat, (x: number, z: number) => 12 + 0.22 * x + 0.2 * z]) {
    for (let seed = 0; seed < 40; seed += 1) {
      const rocks = planTrackRocks([track], { ...options, seed, sampleHeight });
      const wheels: TrackRock[] = [];
      assert.equal(new Set(rocks.map(({ id }) => id)).size, rocks.length);
      for (const rock of rocks) {
        const { id, assetId, at: [x, z], y, scale, rotationYDeg, collision } = rock;
        const stretch = x >= 28 && x <= 126 ? 1 : x >= 160 && x <= 214 ? 2 : 0;
        assert.ok(stretch > 0, id);
        assert.ok(id.startsWith(`rock-track-${stretch}-`), id);
        assert.equal(scale, Number(scale.toFixed(2)), id);
        assert.ok(Number.isInteger(rotationYDeg) && rotationYDeg >= 0 && rotationYDeg <= 360, id);
        const offset = Math.abs(z);
        const wide = stretch === 1 && x > 70;
        if (inRoad(rock)) {
          const ground = sampleHeight(x, z);
          const top = ROCK_TOPS.get(assetId);
          assert.ok(top !== undefined, id);
          assert.ok(collision, id);
          const show = y + top * scale - ground;
          const zone = offset <= 0.4 ? "middle" : offset <= 1.25 ? "wheel" : "margin";
          visited.add(zone);
          const [minOffset, maxOffset, minShow, maxShow, minScale, maxScale] = zone === "middle" ? [0, 0.4, 0.07, 0.18, 0.14, 0.3]
            : zone === "wheel" ? [0.65, 1.25, 0.05, 0.12, 0.14, 0.3] : [1.5, wide ? 2.5 : 2, 0.10, 0.28, 0.2, 0.4];
          assert.ok(offset >= minOffset && offset <= maxOffset, id);
          assert.ok(show >= minShow && show <= maxShow && show >= 0.1 * top * scale, `${id}: ${show} m`);
          assert.ok(scale >= minScale && scale <= maxScale, id);
          if (zone === "wheel") wheels.push(rock);
        } else {
          const clearance = offset - (wide ? 4 : 3) - 1.4 * scale;
          assert.ok(clearance >= 0.2 && clearance <= 2.5, id);
          assert.ok(scale >= 0.35 && scale <= 1.1, id);
          assert.equal(collision, scale >= PILOT_TUNING.rockCollisionScale, id);
        }
      }
      for (const a of wheels) {
        for (const b of wheels) {
          if (a.at[1] * b.at[1] < 0) assert.ok(Math.abs(a.at[0] - b.at[0]) >= 5, `${a.id}, ${b.id}`);
        }
      }
    }
  }
  assert.deepEqual(visited, new Set(["middle", "wheel", "margin"]));
});

test("steep grades and tight smooth bends admit only roadside boulders", () => {
  const straight = road([[0, 0], [120, 0]], ["rocky"]);
  const arc = (radius: number) => road(Array.from({ length: 17 }, (_, i) => {
    const angle = i * Math.PI / 12;
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  }), Array<string>(16).fill("rocky"), "bend");
  const tight = arc(8);
  const gentle = arc(24);
  for (let seed = 0; seed < 20; seed += 1) {
    for (const grade of [-14.5, 14.5]) {
      const steep = planTrackRocks([straight], { ...options, seed, sampleHeight: x => x * Math.tan(grade * Math.PI / 180) });
      assert.ok(steep.length > 0 && steep.every(rock => !inRoad(rock)));
    }
    const bent = planTrackRocks([tight], { ...options, seed });
    assert.ok(bent.length > 0 && bent.every(rock => !inRoad(rock)));
    assert.ok(planTrackRocks([gentle], { ...options, seed }).some(inRoad));
  }
});

test("track rock ids are deterministic and only roadside candidates can be skipped or use an unmeasured model", () => {
  const track = road([[0, 0], [100, 0]], ["rocky"]);
  const input = { ...options, seed: 45 };
  const rocks = planTrackRocks([track], input);
  assert.deepEqual(planTrackRocks([track], input), rocks);
  assert.ok(rocks.some(inRoad));
  const boulder = rocks.find(rock => !inRoad(rock))!;
  assert.ok(boulder);
  assert.deepEqual(planTrackRocks([track], {
    ...input, skip: ({ at }) => at[0] === boulder.at[0] && at[1] === boulder.at[1],
  }), rocks.filter(({ id }) => id !== boulder.id));
  assert.deepEqual(planTrackRocks([track], { ...input, skip: () => true }), rocks.filter(inRoad));

  const unknown = planTrackRocks([track], { ...input, models: [column] });
  assert.ok(unknown.length > 0 && unknown.every(rock => !inRoad(rock) && rock.assetId === column));
  assert.deepEqual(planTrackRocks([track], { ...input, models: [] }), []);
});

test("a tall model shrinks before it would be buried past ninety percent", () => {
  const track = road([[0, 0], [120, 0]], ["rocky"]);
  const top = 20;
  const rocks = planTrackRocks([track], { ...options, seed: 11, models: [stone], tops: new Map([[stone, top]]) }).filter(inRoad);
  assert.ok(rocks.some(({ scale }) => scale < 0.14));
  for (const { id, y, scale } of rocks) {
    const show = y + top * scale - flat();
    assert.ok(show >= 0.1 * top * scale && show <= 0.28, id);
  }
});
