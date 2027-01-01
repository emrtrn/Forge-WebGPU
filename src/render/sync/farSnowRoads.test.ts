import { expect, test } from "vitest";
import { Group, Vector3 } from "three/webgpu";
import { WORLD_ENVIRONMENT_DEFAULTS } from "../../engine/environment/worldEnvironment.ts";
import { buildFarSnowRoads } from "../../engine/terrain/farSnowRoads.ts";
import { createRoadTops } from "../../engine/terrain/roadTops.ts";
import { createSnowOpenings, type SnowOpenings } from "../../engine/terrain/snowOpenings.ts";
import { SnowUseProfiles } from "../../engine/terrain/snowUse.ts";
import { createSurfaceWeather } from "../materials/surfaceWeather.ts";
import { roadSnowBindings } from "../materials/roadSnowFilm.ts";
import { createFarSnowRoads } from "./farSnowRoads.ts";
import { SnowTrackOwner } from "./snowTrackOwner.ts";

test("a streamed entrance opens and closes only its own bank on the distant road", () => {
  const profiles = new SnowUseProfiles();
  const profile = profiles.add({ lanes: 2, laneWidth: 3, half: 3, centre: 0, path: false, walks: [null, null] });
  const chunks = [{ profile, positions: new Float32Array([-3, 0, 0, -3, 0, 12, 3, 0, 0, 3, 0, 12]),
    indices: new Uint32Array([0, 1, 2, 2, 1, 3]), uv: new Float32Array([-3, 0, -3, 12, 3, 0, 3, 12]),
    use: new Float32Array([1, .9, 1, .9, 1, .9, 1, .9]) }];
  const tops = createRoadTops(chunks, [100, 0, 250], profiles.entries);
  const cells = buildFarSnowRoads(chunks, tops, profiles.entries);
  const parent = new Group(), owner = new SnowTrackOwner(1), weather = createSurfaceWeather();
  parent.position.z = 50;
  let openings: SnowOpenings | undefined;
  const view = { maps: owner.bindings, eye: new Vector3(100, 4, 200), range: () => 48, openings: () => openings };
  const roads = createFarSnowRoads(cells, roadSnowBindings(view.maps, profiles.entries), [100, 0, 200], parent, view, weather, undefined);
  weather.update({ state: { snowCoverage: 1, snowDepth: 1, wetness: 0, puddleFill: 0, freshSnow: 0, snowAge: 0, snowThaw: 0 },
    settings: { ...WORLD_ENVIRONMENT_DEFAULTS.surface, snowTraffic: 1 } });
  owner.bindings.active.value = 1;
  const gaps = () => {
    roads.sync();
    const sides = new Set<number>();
    for (const { frame, shape } of cells) for (let i = 0; i < shape.length; i += 4) {
      if (shape[i + 1] === 1 && frame[i + 1] === 6) sides.add(Math.sign(frame[i]!));
    }
    return [...sides];
  };
  expect(gaps()).toEqual([]);
  openings = createSnowOpenings(tops, [{ position: [102.9, 0, 256], width: 2 }]);
  expect(gaps()).toEqual([1]);
  openings = undefined;
  expect(gaps()).toEqual([]);
  roads.dispose();
  weather.dispose();
  owner.dispose();
});

test("far roads prepare once on dry ground and follow the atlas, terrain range and weather", async () => {
  const profiles = new SnowUseProfiles();
  const profile = profiles.add({ lanes: 2, laneWidth: 3, half: 3, centre: 0, path: false, walks: [null, null] });
  const chunks = [{ profile, positions: new Float32Array([1, 0, 1, 1, 0, 5, 4, 0, 1]), indices: new Uint32Array([0, 1, 2]),
    uv: new Float32Array([0, 0, 0, 4, 3, 0]), use: new Float32Array([1, .2, 1, .2, 1, .2]) }];
  const tops = createRoadTops(chunks, [100, 2, 200], profiles.entries);
  const cells = buildFarSnowRoads(chunks, tops, profiles.entries, 2);
  const parent = new Group(), owner = new SnowTrackOwner(1), weather = createSurfaceWeather();
  parent.position.set(0, 0, 50);
  let range = 48, prepared = 0;
  const view = { maps: owner.bindings, eye: new Vector3(100, 2, 225), range: () => range };
  const roads = createFarSnowRoads(cells, roadSnowBindings(view.maps, profiles.entries), [100, 2, 200], parent, view, weather, async () => { prepared++; });
  const mesh = parent.children[0]!;
  const update = (snowTraffic: number, snowDepth: number) => {
    weather.update({ state: { snowCoverage: 1, snowDepth, wetness: 0, puddleFill: 0, freshSnow: 0, snowAge: .2, snowThaw: 0 },
      settings: { ...WORLD_ENVIRONMENT_DEFAULTS.surface, snowTraffic } });
    roads.sync();
    return mesh.visible;
  };
  expect(update(0, .3)).toBe(false);
  expect(prepared).toBe(0);
  expect(update(1, 0)).toBe(false);
  expect(prepared).toBe(1);
  range = 24;
  owner.bindings.active.value = 1;
  expect(update(1, .3)).toBe(false);
  await Promise.resolve();
  expect(update(1, .3)).toBe(true);
  range = 48;
  expect(update(1, .3)).toBe(false);
  view.eye.z -= 50;
  expect(update(1, .3)).toBe(true);
  range = 0;
  expect(update(1, .3)).toBe(false);
  range = 48;
  expect(update(1, 0)).toBe(false);
  expect(update(0, .3)).toBe(false);
  owner.bindings.active.value = 0;
  expect(update(1, .3)).toBe(false);
  expect(prepared).toBe(1);
  roads.dispose();
  expect(parent.children).toHaveLength(0);
  weather.dispose();
  owner.dispose();
});
