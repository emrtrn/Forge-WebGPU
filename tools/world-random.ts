// npm run world:random -- --project <dir> --out <level folder> [--size 1km|2km|4km|8km|16km]
//   [--landform plain|hills|mountains|valley|island|coast] [--sea-side west|east|north|south] [--mountains low|medium|high]
//   [--island-form broadBody|longRidge|twoRegions|triangular|shelteredBay]
//   [--roads on|off] (off: no roads, footpaths or settlements)
//   [--settlements village:organic,hamlet:auto,...] [--rivers 0-3] [--lakes 0-3] (0-1 at 1km)
//   [--cover forest|meadow|farmland|steppe|desert|alpine] [--forest|--rocks|--fields low|medium|high] [--seed N] [--force] [--json]
//
// Builds a whole greybox world from a few choices into a level folder of a game
// project (plan 2b `tools/world`; Forge WebGL tools/world/build-random-world.mjs).
// The project must pick the `worldbuilder` content pack (ground covers, the
// neutral region profile). The brief stays in the level folder; `npm run
// world:brief` rebuilds from it.
//
// `--request` is the dev server's mode (`/__forge/world-random`): it reads the
// window's request JSON from stdin (tools/world/randomWorldRequest.ts) and
// prints one `@@<json>` event line per build step, then `done` or `error`.

import { writeSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { splineDecks } from "../src/engine/terrain/roadGround.ts";
import { SETTLEMENT_LAYOUTS, type SettlementLayout } from "../src/engine/worldbuilder/settlementLayout.ts";
import { SETTLEMENT_TYPES, type SettlementType, type WorldSize } from "../src/engine/worldbuilder/randomWorld.ts";
import { maxRandomWater } from "../src/engine/worldbuilder/randomWater.ts";
import { DEFAULT_ISLAND_FORM, ISLAND_FORMS, type IslandForm } from "../src/engine/worldbuilder/islandShape.ts";
import { worldGeologySelection } from "../src/engine/worldbuilder/geologyProfile.ts";
import { worldRockFamily } from "../src/engine/worldbuilder/rockFamilies.ts";
import { validateRandomWorldRequest } from "./world/randomWorldRequest.ts";
import { runRandomWorld, type RandomWorldRunResult } from "./world/randomWorldRun.ts";
import { geologyAnalysisSummary, refuseEngineFixture } from "./world/worldCli.ts";

const engineRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const usage = "Usage: npm run world:random -- --project <dir> --out <level folder, e.g. content/levels/My World> [--size 1km|2km|4km|8km|16km] "
  + "[--landform plain|hills|mountains|valley|island|coast] [--sea-side west|east|north|south] [--mountains low|medium|high] [--roads on|off] [--settlements village:organic,city:grid,hamlet:auto] [--rivers 0-3] [--lakes 0-3] (0-1 at 1km) "
  + `[--island-form ${ISLAND_FORMS.join("|")}] `
  + "[--cover forest|meadow|farmland|steppe|desert|alpine] [--forest|--rocks|--fields low|medium|high] [--seed N] "
  + "[--geology on|off] [--geology-density 0..1] [--force] [--json]";
const CHOICES: Record<string, readonly string[]> = {
  size: ["1km", "2km", "4km", "8km", "16km"],
  landform: ["plain", "hills", "mountains", "valley", "island", "coast"],
  "island-form": ISLAND_FORMS,
  "sea-side": ["west", "east", "north", "south"],
  mountains: ["low", "medium", "high"],
  cover: ["forest", "meadow", "farmland", "steppe", "desert", "alpine"],
  forest: ["low", "medium", "high"],
  rocks: ["low", "medium", "high"],
  fields: ["low", "medium", "high"],
  geology: ["on", "off"],
  roads: ["on", "off"],
};

function summary(result: RandomWorldRunResult, started: number) {
  const placements = result.build.groups.flatMap((group) => group.placements);
  return {
    level: result.folder,
    brief: result.brief,
    buildings: placements.filter((placement) => placement.role?.startsWith("building.")).length,
    bridges: splineDecks(result.build.def.splines ?? []).length,
    rivers: result.build.ground.courses.length,
    lakes: result.build.ground.lakes.length,
    actors: result.level.level.actors.length,
    placeholders: result.level.counts.placeholders,
    files: result.written.length,
    seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
    notes: [...result.notes, ...result.build.settlements.flatMap(s => {
      const missing = s.unmet.reduce((sum, line) => sum + line.missing, 0);
      if (!s.center) {
        const reasons = result.build.warnings.filter(w => w.startsWith("settlementSites: settlement " + s.id + ":"));
        return reasons.length ? reasons : [s.id + " (" + s.type + "): no buildable site"];
      }
      const notes = (s.layout?.restrictions ?? []).map(reason => `${s.id}: ${s.layout!.requested} layout adjusted locally (${reason})`);
      if (s.type === "city" || missing) {
        notes.push(`${s.id}: ${s.buildings.built}/${s.buildings.requested} buildings, ${s.households.built}/${s.households.requested} households, population capacity ${s.population.capacity}/${s.population.requested}`);
      }
      if (missing) notes.push(s.id + " (" + s.type + "): " + missing + " of " + s.requested + " program needs could not be placed");
      return notes;
    })],
    deferred: result.build.deferred,
    review: result.build.review,
  };
}

async function request(projectRoot: string): Promise<void> {
  // Synchronous writes: the build is synchronous, and each step must reach the server as it starts.
  const event = (value: unknown) => writeSync(1, `@@${JSON.stringify(value)}\n`);
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    const input = validateRandomWorldRequest(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    const started = Date.now();
    const result = await runRandomWorld({
      engineRoot, projectRoot, out: input.out, force: input.force, world: input.world,
      onProgress: (step) => event({ type: "progress", step }),
    });
    event({ type: "done", ...summary(result, started) });
  } catch (error) {
    event({ type: "error", message: error instanceof Error ? error.message : String(error) });
    process.exitCode = 1;
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const values: Record<string, string> = {
    size: "2km", landform: "hills", "island-form": DEFAULT_ISLAND_FORM, "sea-side": "west", mountains: "medium", roads: "on", settlements: "village,hamlet",
    rivers: "0", lakes: "0", cover: "forest", forest: "medium", rocks: "medium", fields: "medium", seed: String(Date.now() % 100000),
    geology: "on", "geology-density": "",
  };
  let out: string | null = null;
  let project: string | null = null;
  let force = false;
  let json = false;
  let requestMode = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === "--json") { json = true; continue; }
    if (arg === "--force") {
      force = true;
      continue;
    }
    if (arg === "--request") {
      requestMode = true;
      continue;
    }
    const key = arg.startsWith("--") ? arg.slice(2) : null;
    const value = args[index + 1];
    if (!key || value === undefined || value.startsWith("--")) throw new Error(usage);
    index += 1;
    if (key === "out") out = value;
    else if (key === "project") project = value;
    else if (key in values) values[key] = value;
    else throw new Error(usage);
  }
  if (!project) throw new Error(usage);
  const projectRoot = resolve(project);
  refuseEngineFixture(engineRoot, projectRoot);
  if (requestMode) {
    await request(projectRoot);
    return;
  }
  if (!out) throw new Error(usage);
  for (const [key, allowed] of Object.entries(CHOICES)) {
    if (!allowed.includes(values[key]!)) throw new Error(`--${key} must be one of ${allowed.join(", ")}`);
  }
  // Without roads the default settlements are dropped; ones asked for by name are refused by the generator.
  const settlements = (values.roads === "off" && !args.includes("--settlements") ? "" : values.settlements!).split(",").filter(Boolean).map((entry) => {
    const [type, layout, ...extra] = entry.split(":") as [SettlementType, SettlementLayout | undefined, ...string[]];
    if (!Object.hasOwn(SETTLEMENT_TYPES, type)) throw new Error(`--settlements: ${type} is not hamlet, village, town or city`);
    if (extra.length || (layout !== undefined && !SETTLEMENT_LAYOUTS.includes(layout))) {
      throw new Error(`--settlements: layout must be one of ${SETTLEMENT_LAYOUTS.join(", ")}`);
    }
    return { type, ...(layout === undefined ? {} : { layout }) };
  });
  const mostWater = maxRandomWater(values.size as WorldSize);
  const [rivers, lakes] = ["rivers", "lakes"].map((key) => {
    const count = Number(values[key]);
    if (!Number.isInteger(count) || count < 0 || count > mostWater) throw new Error(`--${key} must be a whole number 0–${mostWater} at ${values.size}`);
    return count;
  }) as [number, number];
  const seed = Number(values.seed);
  if (!Number.isInteger(seed) || seed < 0) throw new Error("--seed must be a whole number");
  const geologyDensity = values["geology-density"] ? Number(values["geology-density"]) : undefined;
  if (geologyDensity !== undefined && !(geologyDensity >= 0 && geologyDensity <= 1)) throw new Error("--geology-density must be within 0..1");

  const started = Date.now();
  const level = (key: string) => values[key] as "low" | "medium" | "high";
  const result = await runRandomWorld({
    engineRoot, projectRoot, out, force,
    world: {
      seed, size: values.size as WorldSize, landform: values.landform as "hills",
      ...(values.landform === "island" ? { islandForm: values["island-form"] as IslandForm } : {}),
      mountainHeight: level("mountains"), ...(values.roads === "off" ? { roads: false } : {}), settlements, rivers, lakes,
      seaSide: values["sea-side"] as "west", cover: values.cover as "forest",
      densities: { forest: level("forest"), rocks: level("rocks"), fields: level("fields") },
      terrainVersion: 3,
      rockFamily: worldRockFamily(values.cover as "forest", values.landform as "hills"),
      geology: worldGeologySelection("auto", "granite", values.geology === "on" ? geologyDensity : 0),
    },
  });
  if (json) {
    console.log(JSON.stringify({ ...summary(result, started), seed, settlements: result.build.settlements, roadNetwork: result.build.roadNetwork, warnings: result.build.warnings }));
    return;
  }
  for (const note of result.notes) console.warn(`[world:random] ${note}`);
  for (const warning of result.build.warnings) console.warn(`[world:random] ${warning}`);
  const s = summary(result, started);
  const analysis = await geologyAnalysisSummary(projectRoot, result);
  if (analysis) console.log(`[world:random] ${analysis}`);
  console.log(`[world:random] ${s.level} (seed ${seed}): ${s.buildings} buildings, ${values.cover} cover, ${s.rivers} river(s), ${s.lakes} lake(s), `
    + `${s.bridges} bridge(s), ${s.actors} actors (${s.placeholders} placeholders), ${s.files} files, ${s.seconds} s. Brief: ${s.brief}. Open it from the Content Browser.`);
  for (const item of s.deferred) console.log(`[world:random] not built yet: ${item}`);
}

main().catch((error: unknown) => {
  console.error(`[world:random] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
