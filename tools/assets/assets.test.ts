// Node side of the asset model, on a temporary copy of tests/fixtures/assets.
// The fixture itself is never written (A9).

import { cp, mkdir, mkdtemp, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { buildAssetIndex, createSchemaRegistry, LevelAssetType, planDelete } from "../../src/core/index.ts";
import { createAssetTestRegistry, MeshRenderer, Texture } from "../../src/core/assets/testKit.ts";
import {
  assetIndexCachePath,
  readAssetIndexCache,
  toAssetIndexCache,
  writeAssetIndexCache,
} from "./cache.ts";
import { loadEngineRegistry, registerExports } from "./engineRegistry.ts";
import { createContentScanner, projectContentRoots, scanContentRoots, scanRoots } from "./scan.ts";
import { defaultContentRoots, verifyAssets } from "./verify.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const fixture = join(repoRoot, "tests/fixtures/assets");

const TEX = "ast_11111111111111111111111111111111";
const MESH = "ast_22222222222222222222222222222222";
const CAR = "ast_33333333333333333333333333333333";

let project: string;

beforeEach(async () => {
  project = await mkdtemp(join(tmpdir(), "forge-assets-"));
  await cp(fixture, project, { recursive: true });
});

afterEach(async () => {
  await rm(project, { recursive: true, force: true });
});

async function index(roots: string[] = ["content"]) {
  const scan = await scanContentRoots(project, roots);
  return buildAssetIndex(scan.files, { strict: true, registry: createAssetTestRegistry() });
}

async function move(from: string, to: string): Promise<void> {
  await mkdir(dirname(join(project, to)), { recursive: true });
  await rename(join(project, from), join(project, to));
}

async function editJson(path: string, edit: (json: Record<string, unknown>) => void): Promise<void> {
  const absolute = join(project, path);
  const json = JSON.parse(await readFile(absolute, "utf8")) as Record<string, unknown>;
  edit(json);
  await writeFile(absolute, JSON.stringify(json));
}

function summary(issues: readonly { severity: string; code: string; file: string; path: string }[]): string[] {
  return issues.map((issue) => `${issue.severity} ${issue.code} ${issue.file} ${issue.path}`.trimEnd());
}

describe("createContentScanner", () => {
  const roots = () => projectContentRoots(project, ["content"]);
  /** A scanner whose clock runs `ahead` ms ahead of the disk's, and the files it read since `reads.length = 0`. */
  const scanner = (ahead: number) => {
    const reads: string[] = [];
    const scan = createContentScanner({
      now: () => Date.now() + ahead,
      read: (absolute) => {
        reads.push(absolute.slice(project.length + 1).replaceAll("\\", "/"));
        return readFile(absolute);
      },
    });
    return { reads, scan: () => scan(roots()) };
  };

  test("reads only what changed, and follows files added, removed and rewritten", async () => {
    const { reads, scan } = scanner(60_000);
    const first = await scan();
    expect(reads).toContain("content/classes/car.json");
    reads.length = 0;

    const again = await scan();
    expect(reads).toEqual([]);
    expect(again).toEqual(first);
    expect(again.files.every((file, at) => file === first.files[at])).toBe(true);

    await writeFile(join(project, "content/new.json"), "{}");
    await rm(join(project, "content/classes/car.json"));
    await editJson("content/levels/main/level.json", (json) => (json.name = "changed"));
    await writeFile(join(project, "content/textures/paint.png"), "other bytes");
    reads.length = 0;
    const changed = await scan();
    expect(reads.sort()).toEqual(["content/levels/main/level.json", "content/new.json"]);
    expect(changed).toEqual(await scanRoots(roots()));
    expect(changed.stamps).not.toEqual(first.stamps);
  });

  test("sees a file rewritten with the same size and its old modification time", async () => {
    const { scan } = scanner(60_000);
    const path = join(project, "content/same.json");
    await writeFile(path, '{"a":1}');
    const { atime, mtime } = await stat(path);
    await scan();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await writeFile(path, '{"a":2}');
    await utimes(path, atime, mtime);
    expect((await scan()).files.find((file) => file.path === "same.json")?.json).toEqual({ a: 2 });
  });

  test("a file written moments ago is read again, its times being no proof yet", async () => {
    const { reads, scan } = scanner(0);
    await writeFile(join(project, "content/fresh.json"), "{}");
    const first = await scan();
    reads.length = 0;
    const second = await scan();
    expect(reads).toContain("content/fresh.json");
    // The same content is still the same file.
    expect(second.files.every((file, at) => file === first.files[at])).toBe(true);
  });
});

describe("scanContentRoots", () => {
  test("lists files in path order, parses JSON and skips dot entries", async () => {
    await mkdir(join(project, "content/.hidden"), { recursive: true });
    await writeFile(join(project, "content/.hidden/x.png"), "");
    await writeFile(join(project, "content/.DS_Store"), "");
    await writeFile(join(project, "content/broken.json"), "{");
    const scan = await scanContentRoots(project, ["content", "samples/none/content"]);
    expect(scan.roots).toEqual(["content"]);
    expect(scan.missing).toEqual(["samples/none/content"]);
    expect(scan.files.map((file) => file.path)).toEqual([
      "broken.json",
      "classes/car.json",
      "levels/main/cells/0_0.json",
      "levels/main/cells.json",
      "levels/main/level.json",
      "meshes/car.glb",
      "meshes/car.glb.meta.json",
      "textures/paint.png",
      "textures/paint.png.meta.json",
    ]);
    expect(scan.files[0]?.parseError).toBeTypeOf("string");
    expect(scan.files[5]).toEqual({ root: "content", path: "meshes/car.glb" });
    expect(scan.files[6]?.json).toMatchObject({ id: MESH });
    expect(scan.files[6]?.revision).toMatch(/^[0-9a-f]{16}$/);
  });

  test("roots must not nest or repeat", async () => {
    await expect(scanContentRoots(project, ["content", "content/packs/starter"])).rejects.toThrow(/nest/);
    await expect(scanContentRoots(project, ["content", "content/"])).rejects.toThrow(/twice/);
  });

  test("a labelled root outside the project; README files are not assets", async () => {
    const engine = await mkdtemp(join(tmpdir(), "forge-engine-"));
    try {
      await mkdir(join(engine, "content/packs/starter"), { recursive: true });
      await writeFile(join(engine, "content/packs/starter/README.md"), "# Starter\n");
      await writeFile(join(engine, "content/packs/starter/thing.json"), "{}");
      await writeFile(join(project, "content/README.md"), "# Content\n");
      const pack = { label: "engine:content/packs/starter", dir: join(engine, "content/packs/starter") };
      const scan = await scanRoots([...projectContentRoots(project, ["content"]), pack]);
      expect(scan.roots).toEqual(["content", "engine:content/packs/starter"]);
      expect(scan.files.filter((file) => file.path.endsWith(".md"))).toEqual([]);
      expect(scan.files.at(-1)).toMatchObject({ root: "engine:content/packs/starter", path: "thing.json", json: {} });
      const whole = { label: "engine:content", dir: join(engine, "content") };
      await expect(scanRoots([whole, pack])).rejects.toThrow(/"engine:content\/packs\/starter" is inside "engine:content"/);
      await expect(scanRoots([pack, { ...pack, label: "other" }])).rejects.toThrow(/twice/);
    } finally {
      await rm(engine, { recursive: true, force: true });
    }
  });
});

describe("the index on disk", () => {
  test("the fixture is a clean project", async () => {
    const built = await index();
    expect(summary(built.issues)).toEqual([]);
    expect([...built.entries.keys()].sort()).toEqual([CAR, TEX, MESH, "lvl_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"].sort());
    expect(built.referrersOf(MESH).map((reference) => reference.path)).toEqual([
      "components.body.mesh",
      "actors[1].components.mesh.mesh",
    ]);
  });

  test("moving and renaming files on disk breaks no reference", async () => {
    const before = await index();
    await move("content/meshes/car.glb", "content/vehicles/body/car-body.glb");
    await move("content/meshes/car.glb.meta.json", "content/vehicles/body/car-body.glb.meta.json");
    await move("content/classes/car.json", "content/prefabs/reference-car.json");
    await move("content/levels/main", "content/maps/first");
    const after = await index();
    expect(summary(after.issues)).toEqual([]);
    expect(after.entries.get(MESH)?.path).toBe("vehicles/body/car-body.glb");
    expect(after.entries.get(CAR)?.path).toBe("prefabs/reference-car.json");
    const targets = (built: typeof after) =>
      built.references.map((reference) => `${reference.from} ${reference.path} ${reference.target}`).sort();
    expect(targets(after)).toEqual(targets(before));
  });

  test("deleting: the reverse index warns first, a dangling reference fails after", async () => {
    const plan = planDelete(await index(), TEX);
    expect(plan.allowed).toBe(false);
    expect(plan.referrers.map((reference) => reference.file)).toEqual(["content/meshes/car.glb.meta.json"]);
    await rm(join(project, "content/textures"), { recursive: true });
    expect(summary((await index()).issues)).toEqual([
      "error dangling-reference content/meshes/car.glb.meta.json import.textures[0]",
    ]);
  });
});

describe("verifyAssets (the gate)", () => {
  test("passes the fixture and reports what it saw", async () => {
    const result = await verifyAssets(project, { registry: createAssetTestRegistry() });
    expect(result.ok).toBe(true);
    expect(result.lines).toEqual(["4 asset(s), 8 file(s), 1 root(s): content; 0 error(s)."]);
  });

  test("refuses an asset without type, licence or source (D16)", async () => {
    await editJson("content/textures/paint.png.meta.json", (json) => {
      json.license = "Unknown";
    });
    await editJson("content/meshes/car.glb.meta.json", (json) => {
      delete json.type;
      delete json.source;
    });
    const result = await verifyAssets(project, { registry: createAssetTestRegistry() });
    expect(result.ok).toBe(false);
    expect(summary(result.index.issues)).toEqual([
      "error missing-required content/meshes/car.glb.meta.json type",
      "error missing-required content/meshes/car.glb.meta.json source.origin",
      "error invalid-value content/textures/paint.png.meta.json license",
    ]);
    expect(result.lines.at(-1)).toBe("4 asset(s), 8 file(s), 1 root(s): content; 3 error(s).");
  });

  test("refuses a level file that no longer matches its index (A11)", async () => {
    await editJson("content/levels/main/cells/0_0.json", (json) => {
      (json.actors as { name: string }[])[0]!.name = "Edited by hand";
    });
    const result = await verifyAssets(project, { registry: createAssetTestRegistry() });
    expect(result.ok).toBe(false);
    expect(summary(result.index.issues)).toEqual([
      "error revision-mismatch content/levels/main/cells.json cells.0_0",
    ]);
  });

  test("engine content refers to no pack, a pack to no other pack (A9)", async () => {
    await move("content/classes/car.json", "content/engine/classes/car.json");
    await move("content/meshes", "content/packs/vehicles/meshes");
    await move("content/textures", "content/packs/paint/textures");
    const result = await verifyAssets(project, { registry: createAssetTestRegistry() });
    expect(summary(result.index.issues)).toEqual([]);
    expect(result.ok).toBe(false);
    expect(result.lines.slice(0, -1)).toEqual([
      expect.stringMatching(/^error dangling-reference engine:content\/engine\/classes\/car\.json components\.body\.mesh \(engine content alone\): /),
      expect.stringMatching(/^error dangling-reference engine:content\/engine\/classes\/car\.json components\.body\.mesh \(pack paint with engine content\): /),
      expect.stringMatching(/^error dangling-reference engine:content\/packs\/vehicles\/meshes\/car\.glb\.meta\.json import\.textures\[0\] \(pack vehicles with engine content\): /),
    ]);
  });

  test("refuses a binary without its meta file", async () => {
    await writeFile(join(project, "content/textures/new.png"), "");
    const result = await verifyAssets(project, { registry: createAssetTestRegistry() });
    expect(result.ok).toBe(false);
    expect(result.lines[0]).toMatch(/^error missing-meta content\/textures\/new\.png: /);
  });

  test("default roots: content/ and samples/*/content/; none present passes on nothing", async () => {
    await mkdir(join(project, "samples/starter/content"), { recursive: true });
    await mkdir(join(project, "samples/.git"), { recursive: true });
    expect(defaultContentRoots(project)).toEqual(["content", "samples/starter/content"]);
    await rm(join(project, "content"), { recursive: true });
    await rm(join(project, "samples"), { recursive: true });
    const result = await verifyAssets(project, { registry: createAssetTestRegistry() });
    expect(result.ok).toBe(true);
    expect(result.lines).toEqual(["0 asset(s), 0 file(s), no content root yet; 0 error(s)."]);
  });
});

describe("the cache", () => {
  test("round-trips through .forge-cache/asset-index.json", async () => {
    const cache = toAssetIndexCache(await index(), ["content"]);
    const path = await writeAssetIndexCache(project, cache);
    expect(path).toBe(assetIndexCachePath(project));
    expect(path.replaceAll("\\", "/").endsWith(".forge-cache/asset-index.json")).toBe(true);
    expect(await readAssetIndexCache(project)).toEqual(cache);
    expect(cache.assets[MESH]).toEqual({
      type: "test.mesh",
      storage: "binary",
      root: "content",
      path: "meshes/car.glb",
      meta: "meshes/car.glb.meta.json",
    });
    expect(cache.references[TEX]).toEqual([
      { from: MESH, file: "content/meshes/car.glb.meta.json", path: "import.textures[0]" },
    ]);
    expect(Object.keys(cache.assets)).toEqual(Object.keys(cache.assets).sort());
  });

  test("a missing, corrupt or foreign cache reads as null and is rebuilt", async () => {
    expect(await readAssetIndexCache(project)).toBeNull();
    await mkdir(join(project, ".forge-cache"));
    await writeFile(assetIndexCachePath(project), "{ half");
    expect(await readAssetIndexCache(project)).toBeNull();
    await writeFile(assetIndexCachePath(project), JSON.stringify({ schema: "forge.assetIndexCache/0" }));
    expect(await readAssetIndexCache(project)).toBeNull();
    // A cache directory inside a content root is skipped by the scan.
    await cp(join(project, ".forge-cache"), join(project, "content/.forge-cache"), { recursive: true });
    expect(summary((await index()).issues)).toEqual([]);
  });
});

describe("engine registry", () => {
  test("loads the feature schemas of this repo", async () => {
    const registry = await loadEngineRegistry(repoRoot);
    expect(registry.getComponent("forge.heightFog")).toBeDefined();
    expect(registry.getAssetType("forge.level")?.storage).toBe("document");
  });

  test("registers components and binary asset types, nothing else", () => {
    const registry = createSchemaRegistry();
    // A document type is built in: registering it again would throw.
    registerExports(registry, [{ Texture, MeshRenderer, LevelAssetType, helper: () => 1, value: 3 }]);
    expect(registry.components()).toEqual([MeshRenderer]);
    expect(registry.getAssetType("test.texture")).toBe(Texture);
  });
});
