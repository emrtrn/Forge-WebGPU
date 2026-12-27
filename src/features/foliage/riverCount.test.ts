import assert from "node:assert/strict";
import { test } from "vitest";
import { createJsonAsset, normalizeComponent, type ActorId } from "../../core/index.ts";
import { createLakeFixture } from "../../engine/water/lakeTestFixture.ts";
import { riverEcosystemRules } from "../../engine/water/ecosystem/riverEcosystemRules.ts";
import { bed, grass, set } from "../../engine/water/ecosystem/riverTestFixture.ts";
import type { FoliageTypeDraw } from "../../render/foliage/foliageBatches.ts";
import type { GpuDrivenBatch } from "../../render/gpu/gpuDrivenBatch.ts";
import { RiverEcosystem } from "../water/schema.ts";
import { countRiver, type RiverCountSource } from "./riverCount.ts";
import { FoliageTypeAssetType } from "./schema.ts";

const actor = "act_brook", terrain = "act_land";
function fixture() {
  const { def, tiles } = createLakeFixture([0, 0, 0]);
  for (const tile of tiles.values()) for (let i = 0; i < tile.heights.length; i++) {
    tile.heights[i] = bed(tile.x * 64 + i % tile.size, tile.z * 64 + Math.floor(i / tile.size));
  }
  const waters = new Map<ActorId, typeof set>([[actor, { ...set, body: actor, terrain }]]);
  const data = normalizeComponent(RiverEcosystem, { type: "forge.riverEcosystem@1" }, { strict: true }).value!;
  const profile = [grass, { ...grass, id: "fern" }, { ...grass, id: "off", density: 0 }];
  const compiled = riverEcosystemRules(actor, data, profile);
  const eco = { data, profile, compiled, loading: null as symbol | null, rulesChanged: false, waterVersion: 1,
    kind: { shape: () => ({ version: 1, terrain: terrain as ActorId }) } };
  const ring = { pending: 0, queued: 0 };
  const entry = {
    eco, ring, filling: false, busy: null,
    surface: { def, tiles: { tile: () => undefined }, generatedGround: () => undefined },
    types: new Map([["grass", { data: createJsonAsset(FoliageTypeAssetType).value! }]]),
    far: { pending: 0, snapshot: () => ({ instances: 18, blocks: 2, pending: 0 }) },
  };
  const batch = (name: string) => ({ name } as GpuDrivenBatch);
  const clearings: never[] = [];
  const source: RiverCountSource = {
    placed: new Map([[actor, entry]]), waters, obstacleSets: new Map(), clearings: () => clearings, revision: () => 0,
    async readTiles(id, _surface, keys) {
      assert.equal(id, terrain);
      assert.deepEqual(keys, new Set(tiles.keys()));
      return tiles;
    },
    batches: {
      batches: [batch("foliage/grass"), batch("foliage/other")],
      visitOwners(prefix, visit) {
        const add = (owner: string, n: number) => {
          if (owner.startsWith(prefix)) visit(owner, { id: "grass" } as FoliageTypeDraw, new Float32Array(16 * n));
        };
        const owner = (index: number) => actor + "/ring:" + compiled.rules[index]!.id;
        add(owner(0) + ":0_0", 2);
        add(owner(0) + ":1_0", 3);
        add(owner(1) + ":0_0", 4);
        add(actor + "/ring:old:1_0", 7);
        add("painted:0_0", 10);
      },
    },
    farBatches: [batch("foliage-far/grass")],
    readMainCount: async batch => {
      assert.ok(batch.name.endsWith("/grass"));
      return batch.name.startsWith("foliage-far/") ? 2 : 11;
    },
  };
  const count = (signal = new AbortController().signal) => countRiver(source, actor, signal);
  return { count, source, entry, eco, ring, waters };
}

test("counts this river's nonempty owners by layer, far blocks separately and shared draws once per type", async () => {
  const { count, eco } = fixture();
  const result = await count();
  assert.ok("estimate" in result);
  assert.ok(result.estimate.totals.placed > 0);
  assert.deepEqual(result.estimate.skipped, [{ layer: "off", reason: "zero density" }]);
  assert.deepEqual(result.generated, {
    instances: 9, cells: 3, layers: new Map([["grass", 5], ["fern", 4]]), far: { instances: 18, blocks: 2 },
  });
  assert.deepEqual(result.drawn, { instances: 13, sharedTypes: 1 });
  assert.equal(result.current(), true);
  eco.compiled = { ...eco.compiled };
  assert.equal(result.current(), false);
});

test("counts the rooted river batch without another placement of the same asset", async () => {
  const { count, source, entry } = fixture();
  const id = "grass#stream/0.32@" + actor;
  Object.assign(entry, { ringDraws: new Map([[id, {}]]) });
  Object.assign(source.batches!, { batches: [{ name: "foliage/" + id }, { name: "foliage/grass" }] });
  source.readMainCount = async batch => {
    assert.equal(batch.name, "foliage/" + id);
    return 7;
  };
  const result = await count();
  assert.ok("drawn" in result);
  assert.deepEqual(result.drawn, { instances: 7, sharedTypes: 0 });
});

test("an edit during tile loading, a replacement during readback and explicit cancellation discard the count", async () => {
  const { count, source, eco, waters } = fixture();
  const pending = count();
  eco.compiled = { ...eco.compiled };
  await assert.rejects(pending, { name: "AbortError" });
  const changed = count();
  waters.set(actor, { ...waters.get(actor)! });
  await assert.rejects(changed, { name: "AbortError" });
  source.readMainCount = async () => { eco.kind.shape = () => ({ version: 2, terrain }); return 0; };
  await assert.rejects(count(), { name: "AbortError" });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(count(controller.signal), { name: "AbortError" });
});

test("loading rules, a dry river and unfinished cells explain why there are no numbers without reading tiles", async () => {
  const { count, source, ring, eco, waters } = fixture();
  source.readTiles = async () => assert.fail("read before ready");
  const reason = async () => {
    const result = await count();
    assert.ok("reason" in result);
    return result.reason;
  };
  eco.loading = Symbol();
  assert.match(await reason(), /kuralları/);
  eco.loading = null;
  ring.pending = 1;
  assert.match(await reason(), /hücreler/);
  ring.pending = 0;
  ring.queued = 1;
  assert.match(await reason(), /hücreler/);
  waters.clear();
  assert.match(await reason(), /su yüzeyi/);
});
