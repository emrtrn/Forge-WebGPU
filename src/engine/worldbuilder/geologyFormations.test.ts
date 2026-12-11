import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import type { AssetId } from "../../core/index.ts";
import { createFormationSampler, normalizeTerrainGeology } from "../terrain/terrainGeology.ts";
import { createTerrainSurfaceQuery } from "../terrain/terrainSurface.ts";
import { moveWorldTerrain } from "../terrain/worldTerrainMove.ts";
import { buildWorldFromBrief, worldRecipes } from "./build/worldBuild.ts";
import { worldLevel } from "./build/worldLevel.ts";
import { FORMATION_FRONT, formationPoint, planFormations, seatFormations, type FormationModule } from "./geologyFormations.ts";
import { createClearance } from "./geologyLandforms.ts";
import { normalizeGeologyProfile, worldGeologySelection } from "./geologyProfile.ts";
import { normalizeGroundCover } from "./groundCover.ts";
import { randomWorldBrief, type RandomWorldOptions } from "./randomWorld.ts";
import { randomWorldPreview } from "./randomWorldPreview.ts";
import { normalizeRegionProfile } from "./regionProfile.ts";
import { briefWorldBounds, normalizeWorldBrief } from "./worldBrief.ts";

const data = (label: string): unknown => JSON.parse(readFileSync(label.slice(7), "utf8")).data;
const models = (recipe: AssetId): string[] => [0, 1, 2].map((i) => recipe.slice(0, -1) + i);

const scenes = [
  ["Coast", "coast", 1203, "rugged", "granite", [32, 68], 15, 5],
  ["Valley", "valley", 37687, "terraced", "sandstone", [55, 102], 8, 5],
  ["Control", "coast", 91, "rugged", "granite", [18, 36], 10, 5],
] as const;

for (const [name, landform, seed, character, rock, [minModules, maxModules], minOutcrops, longest] of scenes) {
  test(`${name} seats structural formations over the shaped ground`, () => {
    const geology = worldGeologySelection(character, rock);
    const options: RandomWorldOptions = {
      id: name, name, landform, seed, size: "1km", cover: "meadow", mountainHeight: "medium", settlements: [],
      roads: "between", rivers: 0, lakes: 0, ...(landform === "coast" ? { seaSide: "west" } : {}), geology,
      ...(name === "Control" ? { mountainHeight: "high", settlements: [{ type: "village" }], roads: "exits", rivers: 1, lakes: 1 } : {}),
    };
    const normalized = normalizeWorldBrief(randomWorldBrief(options).brief);
    assert.deepEqual(normalized.issues, []);
    const brief = normalized.brief!;
    const profile = normalizeGeologyProfile(data(geology.profile));
    const cover = normalizeGroundCover(data(brief.cover!.file)).cover!;
    const recipes = profile.formations!.models;
    const build = buildWorldFromBrief({ brief, geologyProfile: profile,
      profile: normalizeRegionProfile(data(brief.regionProfile!)).profile, cover, assetIdForFile: () => null,
      generated: (recipe) => ({ recipe, name: recipe, state: "built", approval: null, placements: models(recipe), foliageTypes: [], youngFoliageTypes: [] }),
    });
    const { def, ground } = build;
    const boxes = def.geology!.formations!;
    assert.deepEqual(normalizeTerrainGeology(def.geology), def.geology);
    assert.throws(() => normalizeTerrainGeology({ ...def.geology, selection: { ...geology, generatorVersion: 3 } }), /formations/);
    assert.deepEqual(worldRecipes(brief, cover, profile).slice(-4), Object.values(recipes));
    const geologyPlacements = build.groups.flatMap(({ assetId, placements }) =>
      placements.filter(({ role }) => role?.startsWith("geology.")).map((placement) => ({ ...placement, assetId })));
    const placements = geologyPlacements.filter(({ role }) => role !== "geology.talus");
    const talus = geologyPlacements.filter(({ role }) => role === "geology.talus");
    const outcrops = placements.filter(({ role }) => role === "geology.outcrop");
    assert.equal(placements.length, boxes.length);
    assert.equal(build.recipe.protectedRegions.filter(({ kind }) => kind === "geology.cliff" || kind === "geology.outcrop").length, boxes.length);
    assert.ok(outcrops.length >= minOutcrops, `${name} outcrops: ${outcrops.length}`);
    const chains = new Map<string, typeof placements>();
    for (const placement of placements) {
      if (placement.role !== "geology.cliff") continue;
      const chain = build.recipe.generatedBy.placements[placement.id!]!.stage;
      const entries = chains.get(chain) ?? [];
      entries.push(placement);
      chains.set(chain, entries);
    }
    const lengths = [...chains.values()].map(({ length }) => length).sort((a, b) => b - a);
    const modules = lengths.reduce((sum, length) => sum + length, 0);
    assert.ok(modules >= minModules && modules <= maxModules, `${name} cliff modules: ${modules}`);
    const clearance = createClearance(brief, ground, briefWorldBounds(brief));
    assert.ok(lengths[0]! >= longest, `${name} longest chain: ${lengths[0]}`);
    assert.ok(lengths.length > 1 && new Set(lengths).size > 1);
    for (const entries of chains.values()) {
      entries.sort((a, b) => Number(a.id!.split("-")[3]) - Number(b.id!.split("-")[3]));
      assert.ok(entries.length >= 2 && entries.length <= 12);
      for (const [i, part] of entries.entries()) {
        const model = i === 0 ? "cliffLeft" : i === entries.length - 1 ? "cliffRight" : "cliff";
        assert.ok(models(recipes[model]).includes(part.assetId));
        const [x, y, z] = part.position;
        assert.ok(clearance(x, z) >= Math.hypot(4, 5) + 1.999);
        const next = entries[i + 1];
        if (!next) continue;
        const [xx, yy, zz] = next.position;
        const turn = (next.rotationYDeg! - part.rotationYDeg!) * Math.PI / 180;
        assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) <= 12 * Math.PI / 180 + 1e-8);
        const yaw = part.rotationYDeg! * Math.PI / 180;
        assert.ok((xx - x) * Math.cos(yaw) - (zz - z) * Math.sin(yaw) > 7);
        assert.ok(Math.abs(Math.hypot(xx - x, zz - z) - 7.2) < 0.002);
        const end = entries.length > 2 && (i === 0 || i === entries.length - 2);
        assert.ok(Math.abs(yy - y) <= (end ? 1.401 : 0.301));
        if (i > 0 && i + 1 < entries.length - 1) assert.notEqual(part.assetId, next.assetId);
      }
    }
    const outcropIds = new Set(outcrops.map(({ id }) => id));
    assert.ok(outcrops.some(({ id }) => id!.endsWith("-2") && outcropIds.has(`${id!.slice(0, -1)}1`)));
    for (const part of placements) {
      const [x, y, z] = part.position;
      const cliff = part.role === "geology.cliff";
      const half = cliff ? 4 : 3.5, depth = cliff ? 5 : 4;
      const frame = { center: [x, z] as [number, number], yaw: part.rotationYDeg! * Math.PI / 180 };
      for (const side of [-half, -half / 2, 0, half / 2, half]) {
        const height = (forward: number) => {
          const ground = build.sampleHeight(...formationPoint(frame, side, forward));
          assert.notEqual(ground, null);
          return ground!;
        };
        const face = y - height(FORMATION_FRONT), mid = height(-depth / 2) - y, back = height(-depth) - y;
        assert.ok(face >= (cliff ? 1.5 : 1.2) - 1e-8 && face <= (cliff ? 7 : 3.2) + 1e-8
          && mid <= (cliff ? 0.35 : -0.1) + 1e-8 && (!cliff || back <= 2 + 1e-8),
        `${name} ${part.id} at ${side} m: face ${face}, mid ${mid}, back ${back}`);
      }
    }
    const parents = new Map(placements.map((part) => [part.id, part]));
    const angular = brief.models.find((model) => model.role === "prop.rock" && model.variant === "high");
    assert.ok(angular?.source === "generated" && talus.length > 0);
    for (const stone of talus) {
      const [, parentId, ordinal] = /^(geo-.*)-talus-([12])$/.exec(stone.id!)!;
      const parent = parents.get(parentId!)!;
      assert.ok(parent.role === "geology.cliff" || ordinal === "1");
      const stage = build.recipe.generatedBy.placements[parent.id!]!.stage;
      assert.equal(build.recipe.generatedBy.placements[stone.id!]!.stage, stage);
      assert.equal(stone.name, `${parent.name!.slice(0, parent.name!.lastIndexOf(" - "))} - talus`);
      assert.ok(models(angular.recipe).includes(stone.assetId));
      const yaw = parent.rotationYDeg! * Math.PI / 180;
      const [x, y, z] = stone.position;
      const forward = (x - parent.position[0]) * Math.sin(yaw) + (z - parent.position[2]) * Math.cos(yaw);
      assert.ok(forward >= FORMATION_FRONT + 0.899 && forward <= FORMATION_FRONT + 3.201);
      assert.ok(typeof stone.scale === "number" && stone.scale >= 0.35 && stone.scale <= 0.9);
      const ground = build.sampleHeight(x, z)!;
      assert.ok(y <= ground + 0.002 && y >= ground - 0.6 * stone.scale - 0.002);
    }
    if (name === "Coast") {
      const first = planFormations(brief, ground, def.geology!, profile);
      assert.deepEqual(first, planFormations(brief, ground, def.geology!, profile));
      const level = worldLevel(build, { levelId: "lvl_0123456789abcdef0123456789abcdef", terrainId: brief.terrain.id }).level;
      assert.ok(level.actors.some((actor) => /^World\/Geology\/Cliff \d{2,}$/.test(actor.folder ?? "")));
      const preview = randomWorldPreview(options, cover, 24, profile);
      assert.deepEqual(preview.geology?.landforms, def.geology!.landforms);
    }
    const tiles = { tile: (x: number, z: number) => build.tiles.get(`${x}_${z}`) };
    const sample = createTerrainSurfaceQuery("ground", def, tiles);
    const box = boxes[0]!;
    const ready = sample("ground", ...box.center);
    assert.ok(ready.status === "ready" && ready.formation === box.kind && ready.excludesPlacement);
    assert.equal(ready.height, build.sampleHeight(...box.center));
    const rockLayer = def.layers.findIndex(({ id }) => id === cover.roles.rock);
    assert.ok(ready.weights[rockLayer]! > 0.5, `${name} rock under a formation: ${ready.weights[rockLayer]}`);
    const [x, z] = box.center;
    const reach = box.halfExtents[1] - 0.05;
    assert.equal(box.halfExtents[1], 2.75);
    const front = sample("ground", x + Math.sin(box.yaw) * reach, z + Math.cos(box.yaw) * reach);
    assert.ok(front.status === "ready" && front.formation === "cliff" && front.excludesPlacement);
    const outside = sample("ground", def.origin[0] + 2, def.origin[2] + 2);
    assert.ok(outside.status === "ready" && !("formation" in outside));
    const delta = [14, 3, -23] as const;
    const movement = moveWorldTerrain(def, [...delta]);
    const moved = { ...def, origin: movement.origin, geology: movement.geology! };
    const positioned = createTerrainSurfaceQuery("ground", moved, tiles)("ground", box.center[0] + delta[0], box.center[1] + delta[2]);
    assert.ok(positioned.status === "ready" && positioned.formation === box.kind && positioned.excludesPlacement);
    assert.ok(Math.abs(positioned.height - ready.height - delta[1]) < 1e-6);
    assert.equal(createFormationSampler(def.geology)(def.origin[0] + 2, def.origin[2] + 2), undefined);
  }, 20_000);
}

test("seating splits a chain at an obstruction and closes the new ends", () => {
  const plan: FormationModule[] = Array.from({ length: 5 }, (_, i) => ({
    id: `geo-cliff-1-${i + 1}`, formation: "cliff-1", model: "cliff", kind: "cliff", center: [i * 7.2, 0],
    length: 8, depth: 5, height: 9, yaw: 0,
  }));
  const h = (x: number, z: number) => Math.min(3, Math.max(0, -z)) + x * 0.02;
  const seated = seatFormations(plan, h, h, (module) => module === plan[2]);
  assert.deepEqual(seated.map(({ id, model }) => [id, model]), [
    ["geo-cliff-1-1", "cliffLeft"], ["geo-cliff-1-2", "cliffRight"], ["geo-cliff-1-4", "cliffLeft"], ["geo-cliff-1-5", "cliffRight"],
  ]);
  assert.equal(new Set(seated.map(({ formation }) => formation)).size, 2);
  for (const part of seated) assert.ok(part.y <= h(...formationPoint(part, -4, -5)) - 0.05 + 1e-9);
  assert.equal(seated[0]!.y, seated[1]!.y);
  assert.equal(seated[2]!.y, seated[3]!.y);
});

test("outcrops can stand above the back with 1.2–3.2 m of exposed face", () => {
  const plan: FormationModule[] = [{ id: "geo-outcrop-1-1", formation: "outcrop-1", model: "outcrop", kind: "outcrop",
    center: [0, 0], length: 7, depth: 4, height: 4, yaw: 0, topLift: 0.3 }];
  const seat = (rise: number) => {
    const h = (_x: number, z: number) => Math.min(1, Math.max(0, -z / 4)) * rise;
    return seatFormations(plan, h, h, () => false);
  };
  assert.equal(seat(2).at(0)?.y, 2.3);
  assert.deepEqual(seat(0.7), []);
  assert.deepEqual(seat(3.3), []);
});
