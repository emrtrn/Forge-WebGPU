// node tests/smoke/pri/edgeView.mjs [--sizes=1km,2km] [--landforms=plain,hills]
//   [--seeds=2,3] [--cover=meadow] [--settlements=village,hamlet] [--no-rim]
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { GEOLOGY_PROFILES, normalizeGeologyProfile } from "../../../src/engine/worldbuilder/geologyProfile.ts";
import { COVERS, LANDFORMS, WORLD_SIZES, oceanWorldSizeSupported, randomWorldBrief } from "../../../src/engine/worldbuilder/randomWorld.ts";
import { DEFAULT_RANDOM_WORLD_CHOICES, randomWorldRequest } from "../../../src/engine/worldbuilder/randomWorldChoices.ts";
import { siteLandscape } from "../../../src/engine/worldbuilder/settlementSite.ts";
import { briefToWorld, briefWorldBounds, normalizeWorldBrief } from "../../../src/engine/worldbuilder/worldBrief.ts";
import { REPO_ROOT } from "../renderPaths.ts";

const profile = normalizeGeologyProfile(JSON.parse(await readFile(join(REPO_ROOT, GEOLOGY_PROFILES.granite.slice(7)), "utf8")).data);
const directions = Array.from({ length: 72 }, (_, i) => [Math.cos(i * Math.PI / 36), Math.sin(i * Math.PI / 36)]);

function* viewpoints(brief) {
  const world = p => briefToWorld(brief, p);
  const nodes = new Map(brief.roads.nodes.map(n => [n.id, world(n.at)]));
  for (const edge of brief.roads.edges) {
    let [x, z] = nodes.get(edge.from), next = 0;
    for (const [u, v] of [...(edge.corridor ?? []).map(world), nodes.get(edge.to)]) {
      const length = Math.hypot(u - x, v - z);
      for (; next < length; next += 40) yield [x + (u - x) * next / length, z + (v - z) * next / length];
      next -= length;
      x = u;
      z = v;
    }
  }
}

function measure(request, rim) {
  const { brief: raw } = randomWorldBrief({ ...request, rim, id: "test", name: "Test" }, profile);
  const { brief, issues } = normalizeWorldBrief(raw);
  assert(brief, issues.join(", "));
  const { min, max } = briefWorldBounds(brief);
  const { height, ocean } = siteLandscape(brief, profile).terrain;
  const exit = (p, d, axis) => d === 0 ? Infinity : ((d > 0 ? max : min)[axis] - p) / d;
  let total = 0, seen = 0;
  const sides = [0, 0, 0, 0];
  for (const [x, z] of viewpoints(brief)) {
    const eye = height(x, z) + 2;
    rays: for (const [dx, dz] of directions) {
      const tx = exit(x, dx, 0), tz = exit(z, dz, 1), end = Math.min(tx, tz);
      const u = x + end * dx, v = z + end * dz;
      if (ocean && ocean.distance(u, v) <= 0) continue;
      total++;
      const slope = (height(u, v) - eye) / end;
      // Start at the far end to find the crest early. Test the same sight line every terrain spacing.
      for (let t = end - brief.terrain.spacing; t > 0; t -= brief.terrain.spacing) {
        if (height(x + t * dx, z + t * dz) > eye + t * slope) continue rays;
      }
      seen++;
      sides[tx < tz ? dx < 0 ? 0 : 1 : dz < 0 ? 2 : 3]++;
    }
  }
  return total ? `${(100 * seen / total).toFixed(3)}% (${seen}/${total}, W-E-N-S ${sides.join("/")})` : "n/a (no land rays)";
}

const { values } = parseArgs({ options: { sizes: { type: "string" }, landforms: { type: "string" },
  seeds: { type: "string" }, cover: { type: "string" }, settlements: { type: "string" }, "no-rim": { type: "boolean" } } });
const cover = values.cover ?? "meadow", settlements = values.settlements?.split(",").filter(Boolean) ?? [];
assert(Object.hasOwn(COVERS, cover), "Unknown cover");
for (const size of (values.sizes ?? "2km").split(",")) for (const landform of values.landforms?.split(",") ?? LANDFORMS) {
  assert(Object.hasOwn(WORLD_SIZES, size) && LANDFORMS.includes(landform), "Unknown size or landform");
  if ((landform === "island" || landform === "coast") && !oceanWorldSizeSupported(size, landform)) {
    console.log(size, landform, "unsupported ocean size");
    continue;
  }
  for (const token of (values.seeds ?? "2,3").split(",")) {
    const seed = Number(token);
    assert(/^\d+$/.test(token) && seed <= 0xffffffff, "Seeds must be uint32 integers");
    const count = landform === "island" ? 0 : 1;
    const request = randomWorldRequest({ ...DEFAULT_RANDOM_WORLD_CHOICES, size, landform, seed, cover, settlements, rivers: count, lakes: count });
    const before = measure(request, false);
    console.log(size, landform, seed, "open", before, ...(values["no-rim"] ? [] : ["rim", count ? measure(request, true) : before]));
  }
}
