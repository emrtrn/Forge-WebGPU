import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "vitest";
import type { AssetId } from "../../core/index.ts";
import { stableHex } from "../forgeImport/ids.ts";
import { createFormationSampler, normalizeTerrainGeology, type GeologyFormation } from "../terrain/terrainGeology.ts";
import { createTerrainSurfaceQuery } from "../terrain/terrainSurface.ts";
import { moveWorldTerrain } from "../terrain/worldTerrainMove.ts";
import { buildWorldFromBrief, worldRecipes } from "./build/worldBuild.ts";
import { worldLevel } from "./build/worldLevel.ts";
import { naturalLandscape } from "./briefTerrain.ts";
import { benchFootprint } from "./geologyBench.ts";
import { createLandformBuckets, nearestGully } from "./geologyFootprints.ts";
import { formationSeat, insideBench } from "./geologyFormationGeometry.ts";
import { FORMATION_FRONT, formationCorners, formationPoint, planFormations, seatFormations, type FormationModule } from "./geologyFormations.ts";
import { createClearance } from "./geologyLandforms.ts";
import { normalizeGeologyProfile, worldGeologySelection } from "./geologyProfile.ts";
import { normalizeGroundCover } from "./groundCover.ts";
import { randomWorldBrief, type RandomWorldOptions } from "./randomWorld.ts";
import { randomWorldPreview } from "./randomWorldPreview.ts";
import { PACK_ROAD_RECIPES, resolvedRegionProfile } from "./regionProfileTestFixture.ts";
import { briefWorldBounds, normalizeWorldBrief } from "./worldBrief.ts";

const data = (label: string): unknown => JSON.parse(readFileSync(label.slice(7), "utf8")).data;
const roadRecipes = (): unknown[] => readdirSync(PACK_ROAD_RECIPES).filter((file) => file.endsWith(".roadrecipe.json"))
  .map((file) => JSON.parse(readFileSync(`${PACK_ROAD_RECIPES}/${file}`, "utf8")));
const models = (recipe: AssetId): string[] => [0, 1, 2].map((i) => recipe.slice(0, -1) + i);

const scenes = [
  ["Coast", "coast", 1203, "rugged", "granite", [32, 68], 15, 5, "82c4b04196cd9a7926d37fba92a30a55", [3, 10, 2, 8], [16, 36, 6, 13]],
  ["Valley", "valley", 37687, "terraced", "sandstone", [55, 102], 8, 5, "70bd33bebdd5a95f095554b4acd6ea0b", [4, 16, 3, 12], [16, 40, 6, 14]],
  // Few outcrops: rocks are planned beside the planned roads, and the built ones stray onto eight of them (PRI.3f).
  ["Control", "coast", 111, "rugged", "granite", [38, 57], 4, 5, "e14d081cecbd0289a224cf83fae6686b", [2, 8, 1, 7], [8, 30, 4, 12]],
] as const;

const acceptedLedges = {
  Coast: ["7c1bc2a67b42023fc9d6a98979256d51", "06c871ac268ef4591b43da53896773a3"],
  Valley: ["bde4b48d382942a5d30bd37ee039cd2d", "b948bfc9a30d2697dc7e15e99baf889b"],
  Control: ["46d21344f57c5d36200eb23511ec6f39", "052ec30178ec13955f5acdbdeef8a196"],
} as const;

function edgeClearance(a: GeologyFormation, b: GeologyFormation): number {
  const point = (x: number, z: number) => {
    const [dx, dz] = [x - b.center[0], z - b.center[1]];
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    return Math.hypot(Math.max(0, Math.abs(c * dx - s * dz) - b.halfExtents[0]),
      Math.max(0, Math.abs(s * dx + c * dz) - b.halfExtents[1]));
  };
  const [u, v] = a.halfExtents;
  let nearest = Infinity;
  for (let i = 0; i <= 30; i += 1) {
    const f = i / 15 - 1;
    for (const p of [[u * f, -v], [u * f, v], [-u, v * f], [u, v * f]] as const) {
      nearest = Math.min(nearest, point(...formationPoint(a, ...p)));
    }
  }
  return nearest;
}

function assertShelfSeating(part: FormationModule, y: number, ground: (x: number, z: number) => number | null): void {
  const row = (v: number, inset: number) => [-1, -0.5, 0, 0.5, 1].map((f) => {
    const h = ground(...formationPoint(part, f * (part.length / 2 - inset), v));
    assert.notEqual(h, null, part.id);
    return h!;
  });
  const main = y - 0.36, tolerance = 0.001;
  assert.ok(row(-8, 0).every((h) => h - y >= 0.05 - tolerance && h - y <= 1.5 + tolerance), `${part.id} rear`);
  assert.ok([-2.6, -1.2].every((v) => row(v, 0.8).every((h) => h <= main - 0.02 + tolerance)), `${part.id} platform`);
  assert.ok(row(-4.4, 0.8).filter((h) => h <= main - 0.02 + tolerance).length >= 3, `${part.id} mid-platform`);
  const face = row(0.3, 0.8).map((h) => main - 0.35 - h);
  assert.ok(face.every((gap) => gap >= 0.1 - tolerance)
    && face.filter((gap) => gap >= 0.3 - tolerance && gap <= 1.8 + tolerance).length >= 4, `${part.id} face`);
}

for (const [name, landform, seed, character, rock, [minModules, maxModules], minOutcrops, longest, hash, shelfCounts, ledgeCounts] of scenes) {
  test(`${name} seats structural formations over the shaped ground`, () => {
    const geology = worldGeologySelection(character, rock, undefined, 4);
    const options: RandomWorldOptions = {
      id: name, name, landform, seed, size: "1km", cover: "meadow", mountainHeight: "medium", settlements: [],
      rivers: 0, lakes: 0, ...(landform === "coast" ? { seaSide: "west" } : {}), geology,
      ...(name === "Control" ? { mountainHeight: "high", settlements: [{ type: "village", population: 180 }], rivers: 1, lakes: 1 } : {}),
    };
    const normalized = normalizeWorldBrief(randomWorldBrief(options).brief);
    assert.deepEqual(normalized.issues, []);
    // The formations alone: only Control has roads.
    const brief = name === "Control" ? normalized.brief! : naturalLandscape(normalized.brief!);
    const profile = normalizeGeologyProfile(data(geology.profile));
    const cover = normalizeGroundCover(data(brief.cover!.file)).cover!;
    const recipes = profile.formations!.models;
    const build = buildWorldFromBrief({ brief, geologyProfile: profile,
      profile: resolvedRegionProfile(data(brief.regionProfile!), roadRecipes()), cover, assetIdForFile: () => null,
      generated: (recipe) => ({ recipe, name: recipe, state: "built", approval: null, placements: models(recipe), foliageTypes: [], youngFoliageTypes: [] }),
    });
    const { def, ground } = build;
    const plan = planFormations(brief, ground, def.geology!, profile);
    const original = plan.filter(({ kind }) => kind === "cliff" || kind === "outcrop");
    assert.equal(stableHex(JSON.stringify(original)), hash);
    assert.deepEqual(plan.slice(0, original.length), original);
    assert.deepEqual(plan.slice(original.length).map(({ kind }) => kind),
      [...plan.filter(({ kind }) => kind === "ledge"), ...plan.filter(({ kind }) => kind === "shelf")].map(({ kind }) => kind));
    const boxes = def.geology!.formations!;
    assert.deepEqual(normalizeTerrainGeology(def.geology), def.geology);
    assert.throws(() => normalizeTerrainGeology({ ...def.geology, selection: { ...geology, generatorVersion: 3 } }), /formations/);
    assert.deepEqual(worldRecipes(brief, cover, profile).slice(-6), Object.values(recipes));
    const geologyPlacements = build.groups.flatMap(({ assetId, placements }) =>
      placements.filter(({ role }) => role?.startsWith("geology.")).map((placement) => ({ ...placement, assetId })));
    const placements = geologyPlacements.filter(({ role }) => role !== "geology.talus");
    const ledgeHashes = [
      stableHex(JSON.stringify(plan.filter(({ kind }) => kind === "ledge"))),
      stableHex(JSON.stringify(placements.filter(({ role }) => role === "geology.ledge"))),
    ];
    assert.deepEqual(ledgeHashes, acceptedLedges[name]);
    const talus = geologyPlacements.filter(({ role }) => role === "geology.talus");
    const outcrops = placements.filter(({ role }) => role === "geology.outcrop");
    assert.equal(placements.length, boxes.length);
    const reserves = build.recipe.protectedRegions.filter(({ kind }) => kind.startsWith("geology."));
    assert.deepEqual(reserves.map(({ id }) => id).sort(), placements.map(({ id }) => id).sort());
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
      if (part.role !== "geology.cliff" && part.role !== "geology.outcrop") continue;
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
      assert.ok(parent.role === "geology.cliff" || parent.role === "geology.shelf" || ordinal === "1");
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
      assert.deepEqual(plan, planFormations(brief, ground, def.geology!, profile));
      const level = worldLevel(build, { levelId: "lvl_0123456789abcdef0123456789abcdef", terrainId: brief.terrain.id }).level;
      assert.ok(level.actors.some((actor) => /^World\/Geology\/Cliff \d{2,}$/.test(actor.folder ?? "")));
      const preview = randomWorldPreview(options, cover, 24, profile);
      assert.deepEqual(preview.geology?.landforms, def.geology!.landforms);
    }
    const tiles = { tile: (x: number, z: number) => build.tiles.get(`${x}_${z}`) };
    const sample = createTerrainSurfaceQuery("ground", def, tiles);
    const stage = (id: string) => build.recipe.generatedBy.placements[id]!.stage;
    const placementFor = (part: FormationModule) => placements.find(({ position: [x, , z], role, id }) =>
      role === `geology.${part.kind}` && id?.startsWith(`geo-${part.formation}-`)
      && Math.hypot(x - part.center[0], z - part.center[1]) < 0.001);
    const seated = plan.filter((part) => placementFor(part));
    const offset = def.geology!.offset ?? [0, 0];
    const [ox, oz] = offset;
    const forms = def.geology!.landforms!;
    const benches = forms.filter((form) => form.kind === "bench").map(benchFootprint);
    const shapesAt = createLandformBuckets(briefWorldBounds(brief), benches, forms.filter((form) => form.kind === "gully"), ox, oz, 10)!;
    const gullyDistance = ([x, z]: readonly [number, number]) => Math.min(Infinity,
      ...(shapesAt(x - ox, z - oz) ?? []).filter(Array.isArray).map((lines) => {
        const { closest, width } = nearestGully(lines, x - ox, z - oz);
        return Math.sqrt(closest) - width;
      }));
    const local = (frame: FormationModule, a: FormationModule, b: FormationModule) => {
      const [dx, dz] = [b.center[0] - a.center[0], b.center[1] - a.center[1]];
      const c = Math.cos(frame.yaw), s = Math.sin(frame.yaw);
      return [dx * c - dz * s, dx * s + dz * c] as const;
    };
    const ordinal = (part: FormationModule) => Number(part.id.split("-").at(-1));
    const top = (part: FormationModule) => placementFor(part)!.position[1];
    const rockIndex = def.layers.findIndex(({ id }) => id === cover.roles.rock);
    for (const part of plan.filter(({ kind }) => kind === "shelf")) {
      const plannedSeat = formationSeat(part, ground.height);
      assert.ok(plannedSeat, part.id);
      assertShelfSeating(part, plannedSeat.top, ground.height);
    }
    for (const [kind, [min, max, minGroups, maxGroups]] of [["shelf", shelfCounts], ["ledge", ledgeCounts]] as const) {
      const parts = seated.filter((part) => part.kind === kind);
      const stages = new Set(parts.map(({ formation }) => formation));
      const cells = new Set<string>();
      assert.ok(parts.length >= min && parts.length <= max, `${name} ${kind}: ${parts.length} pieces`);
      assert.ok(stages.size >= minGroups && stages.size <= maxGroups, `${name} ${kind}: ${stages.size} groups`);
      for (const group of stages) {
        const planned = plan.filter(({ formation }) => formation === group);
        const members = parts.filter(({ formation }) => formation === group);
        assert.ok(kind === "shelf" ? members.length <= 3 : members.length >= 2 && members.length <= 5);
        const first = planned[0]!;
        const cellSize = profile.formations![kind].cellSize;
        const cell = first.center.map((axis) => Math.floor(axis / cellSize)).join("/");
        assert.ok(!cells.has(cell));
        cells.add(cell);
        for (const [i, part] of members.entries()) {
          const placement = placementFor(part)!;
          const y = top(part);
          assert.equal(stage(placement.id!), group);
          assert.equal(placement.id, `geo-${group}-${i + 1}`);
          assert.ok(models(recipes[kind]).includes(placement.assetId));
          assert.ok(clearance(...part.center) >= Math.hypot(part.length / 2, part.depth) + 2);
          const height = (u: number, v: number) => build.sampleHeight(...formationPoint(part, u, v))!;
          const edge = [-part.length / 2, -part.length / 4, 0, part.length / 4, part.length / 2];
          if (kind === "shelf") {
            assertShelfSeating(part, y, build.sampleHeight);
            const corners = formationCorners(part);
            assert.ok(benches.some((bench) => corners.every((p) => insideBench(bench, p, offset))));
            assert.ok([part.center, ...corners].every((p) => gullyDistance(p) >= 4));
            const previous = members[i - 1];
            if (previous && ordinal(part) === ordinal(previous) + 1) {
              const [u, v] = local(previous, previous, part);
              assert.ok(Math.abs(u) >= 9.499 && Math.abs(u) <= 10.501 && Math.abs(v) <= 1.501);
              assert.ok(Math.abs(top(previous) - y) >= 0.119 && Math.abs(top(previous) - y) <= 0.401);
            }
          } else {
            for (const u of edge) for (const v of [0, FORMATION_FRONT]) {
              const face = y - height(u, v);
              assert.ok(face >= 0.499 && face <= 1.601, `${part.id} face ${face}`);
            }
          }
          assert.ok(edge.every((u) => y - part.height < Math.min(height(u, 0), height(u, FORMATION_FRONT))), part.id);
          const surface = sample("ground", ...formationPoint(part, 0, kind === "shelf" ? -2.6 : -part.depth / 2));
          assert.ok(surface.status === "ready" && surface.formation === kind && surface.excludesPlacement && surface.weights[rockIndex]! > 0.5);
        }
        if (kind !== "ledge") continue;
        const upper = members.filter((part) => !part.ledgeBed);
        assert.ok(upper.length >= 2 && upper.length <= 3);
        for (const [i, part] of upper.entries()) {
          assert.ok(Math.abs(local(first, first, part)[1]) <= 0.801, part.id);
          const previous = upper[i - 1];
          if (!previous) continue;
          const [u, v] = local(first, previous, part);
          assert.ok(Math.abs(u) >= 4.399 && Math.abs(u) <= 5.401 && Math.abs(v) <= 0.801, part.id);
          const turn = part.yaw - previous.yaw;
          assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) <= 12 * Math.PI / 180 + 1e-9);
          for (const other of upper.slice(0, i)) assert.ok(Math.abs(top(part) - top(other)) >= 0.079
            && Math.abs(top(part) - top(other)) <= 0.351, part.id);
        }
        for (const part of members.slice(upper.length)) {
          const anchor = upper.find((p) => ordinal(p) === part.ledgeBed)!;
          const adjacent = upper[upper.indexOf(anchor) + 1]!;
          assert.ok(anchor && adjacent);
          const [u, v] = local(first, anchor, part);
          const [span] = local(first, anchor, adjacent);
          assert.ok(Math.abs(u) >= 1.999 && Math.abs(u) <= 3.201 && v >= 1.999 && v <= 2.601
            && u / span > 0 && u / span < 1, part.id);
          assert.ok(upper.every((p) => top(p) - top(part) >= 0.449), part.id);
        }
        const shoulder = gullyDistance(first.center);
        const fall = ground.height(...formationPoint(first, 0, -5)) - ground.height(...formationPoint(first, 0, 2));
        assert.ok(fall >= profile.formations!.ledge.relief && (shoulder >= 0.5 && shoulder <= 7
          || benches.some((bench) => insideBench(bench, first.center, offset)) && fall < profile.formations!.cliff.relief));
      }
    }
    const platformBoxes = seated.filter(({ kind }) => kind === "shelf" || kind === "ledge").map((part) => {
      const [frontX, frontZ] = formationPoint(part, 0, FORMATION_FRONT);
      const box = boxes.find((candidate) => {
        if (candidate.kind !== part.kind) return false;
        const [x, z] = formationPoint(candidate, 0, candidate.halfExtents[1]);
        return Math.hypot(x + ox - frontX, z + oz - frontZ) < 0.001;
      });
      assert.ok(box, part.id);
      return { part, box };
    });
    for (const { part, box } of platformBoxes) {
      for (const other of boxes) {
        if (Math.hypot(box.center[0] - other.center[0], box.center[1] - other.center[1]) > 23) continue;
        const companion = platformBoxes.some((p) => p.part.formation === part.formation && p.box === other);
        if (!companion) assert.ok(Math.min(edgeClearance(box, other), edgeClearance(other, box)) >= 4 - 1e-9, part.id);
      }
    }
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
  }, 60_000);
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
