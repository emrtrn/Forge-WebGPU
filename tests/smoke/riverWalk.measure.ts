// PRE-13b: the whole profile in Play, `npm run measure:river-ecosystem -- -g walk` and `-g solid`.
//
// - walk: the starter pack's third person character goes 24 m down one bank, through the river and back up the
//   other, on real key events in real time, over the cells the physics leaves free. Where it was held up all the
//   same, how high it stood over the ground and the frame intervals over 50 ms. It fails when a stop cannot be reached.
// - solid: rays at the colliding boulders, logs and branches near the pose, through the physics and through the
//   drawn LOD 0 triangles: an invisible wall or a surface that does not hold shows as a difference. Also two
//   shots with the camera 25 cm over the water. (Trees have no bodies yet: PLE plan, "gövde collider'ı ayrı iş".)
// Record: render-refs/runs/<stamp>-river-{walk,solid}-<seed>-<profile>.json, shots candidates/pre13b-*.png.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { Matrix4, Ray, Triangle, Vector3 } from "three";
import { glbAccessor, readGlb } from "../../src/engine/procgen/glb.ts";
import type { RiverData } from "../../src/features/water/schema.ts";
import { evaluate, frames, settle } from "./lakeMeasurePage.ts";
import { RENDER_REFS, REPO_ROOT } from "./renderPaths.ts";
import { RIVER_PROFILES, RIVER_PROJECT, RIVER_SEEDS, riverLevel, WALK_START, WALKER, walkLevel, type RiverProfile } from "./riverEcosystemScene.ts";
import { RIVER_CAMERA, RIVER_POSES, RIVER_WORLDS } from "./riverReference.ts";
import { riverSurface } from "./riverSurvey.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

type XZ = [number, number];
const round = (value: number) => Math.round(value * 1000) / 1000;
const at = (values: readonly number[], share: number) => values.length ? round([...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))]!) : null;

function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !isOptionalHlodMiss(message) || /Device lost|not drawn|not read|validation error/i.test(message.text())) errors.push(message.text().slice(0, 300));
  });
  return errors;
}

function record(kind: string, seed: number, profile: RiverProfile, value: object): void {
  const date = new Date().toISOString();
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  const file = join(RENDER_REFS, "runs", `${date.replace(/[:.]/g, "-")}-river-${kind}-${seed}-${profile}.json`);
  writeFileSync(file, `${JSON.stringify({ date, commit: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain"]) !== "", seed, profile, ...value }, null, 1)}\n`);
  console.log(`record: ${file}`);
}

/** The river round a pose: cross-sections every 4 m downstream from 4 m above its middle passage point. */
function reach(seed: number) {
  const world = RIVER_WORLDS.find((entry) => entry.seed === seed)!;
  const pose = RIVER_POSES.find((entry) => entry.seed === seed && (entry.id === "G1" || entry.id === "G2"))!;
  const level = JSON.parse(readFileSync(join(RIVER_PROJECT, world.level, "level.json"), "utf8")) as { actors: { components: Record<string, RiverData> }[] };
  const water = level.actors.flatMap(({ components }) => Object.values(components)).find(({ spline }) => spline === "river-1")!;
  const { query, bed } = riverSurface(RIVER_PROJECT, world.level, water);
  const sections: { banks: [XZ, XZ]; level: number }[] = [];
  let [x, z] = pose.passage[1]!;
  for (let step = 0; step < 7; step += 1) {
    const hit = query.sampleAt(x, z);
    if (!hit) break;
    const length = Math.hypot(hit.flowX, hit.flowZ) || 1, fx = hit.flowX / length, fz = hit.flowZ / length;
    const edge = (side: number): XZ => {
      let d = 0;
      while (d < 16 && query.sampleAt(x - fz * side * d, z + fx * side * d)) d += 0.05;
      return [x - fz * side * d, z + fx * side * d];
    };
    const left = edge(-1), right = edge(1);
    // 1.2 m from the water's edge, on the bank.
    const dry = ([ex, ez]: XZ, side: number): XZ => [ex - fz * side * 1.2, ez + fx * side * 1.2];
    sections.push({ banks: [dry(left, -1), dry(right, 1)], level: hit.level });
    x = (left[0] + right[0]) / 2 + fx * 4;
    z = (left[1] + right[1]) / 2 + fz * 4;
  }
  if (sections.length < 4) throw new Error(`World ${seed}: ${sections.length} sections of river`);
  return { pose, sections, bed, water: query };
}

/** The planner's cells, metres. Its capsule (0.46 m) covers the corners of the character's 0.32 m movement box. */
const CELL = 0.4;
interface Field { minX: number; minZ: number; columns: number; rows: number; ground: (number | null)[] }

/**
 * Walks the stops on key events; the camera keeps the start's heading, so W is −Z and D is +X. The way between two
 * stops is planned over the cells where the physics lets a capsule wider than the character down to the ground.
 * `held`: where the character was stopped on such a way all the same; it then plans round that spot. Either nothing
 * is drawn there, or a low edge the capsule's round underside passes over: look before calling it an invisible wall.
 */
const walk = (page: Page, stops: XZ[], field: Field) => page.evaluate(async ({ stops, field, walker, CELL }) => {
  interface Dev {
    actor(id: string): { transform: { p: [number, number, number] } };
    physics(): Promise<{ capsule(o: number[], d: number[], reach: number, radius: number, half: number): { component: string } | null }>;
  }
  const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev, physics = await dev.physics();
  const { minX, minZ, columns, rows, ground } = field;
  const free = new Map<number, boolean>();
  const open = (cell: number): boolean => {
    let known = free.get(cell);
    if (known === undefined) {
      const y = ground[cell]!;
      known = y !== null && physics.capsule([minX + (cell % columns) * CELL, y + 6, minZ + Math.floor(cell / columns) * CELL], [0, -1, 0], 8, 0.46, 0.5)?.component === "terrain";
      free.set(cell, known);
    }
    return known;
  };
  const cellAt = (x: number, z: number) => Math.round((z - minZ) / CELL) * columns + Math.round((x - minX) / CELL);
  const spot = (cell: number): [number, number] => [minX + (cell % columns) * CELL, minZ + Math.floor(cell / columns) * CELL];
  const around = (cell: number, radius: number): number[] => {
    const out: number[] = [], column = cell % columns, row = Math.floor(cell / columns);
    for (let r = Math.max(0, row - radius); r <= Math.min(rows - 1, row + radius); r += 1)
      for (let c = Math.max(0, column - radius); c <= Math.min(columns - 1, column + radius); c += 1) if (r !== row || c !== column) out.push(r * columns + c);
    return out;
  };
  const length = (a: number, b: number) => { const [ax, az] = spot(a), [bx, bz] = spot(b); return Math.hypot(ax - bx, az - bz); };
  const nearestOpen = (cell: number): number => open(cell) ? cell : around(cell, 8).filter(open).sort((a, b) => length(a, cell) - length(b, cell))[0] ?? -1;
  const plan = (from: number, to: number): number[] | null => {
    const cost = new Map([[from, 0]]), came = new Map<number, number>(), queue = new Set([from]), done = new Set<number>();
    while (queue.size) {
      let best = -1, least = Infinity;
      for (const cell of queue) { const total = cost.get(cell)! + length(cell, to); if (total < least) { least = total; best = cell; } }
      queue.delete(best);
      if (best === to) { const way = [to]; while (came.has(way[0]!)) way.unshift(came.get(way[0]!)!); return way; }
      done.add(best);
      for (const next of around(best, 1)) {
        if (done.has(next) || !open(next)) continue;
        const total = cost.get(best)! + length(best, next);
        if (total < (cost.get(next) ?? Infinity)) { cost.set(next, total); came.set(next, best); queue.add(next); }
      }
    }
    return null;
  };
  const keys = new Set<string>();
  const hold = (wanted: string[]) => {
    for (const code of keys) if (!wanted.includes(code)) { keys.delete(code); window.dispatchEvent(new KeyboardEvent("keyup", { code, bubbles: true })); }
    for (const code of wanted) if (!keys.has(code)) { keys.add(code); window.dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true })); }
  };
  const toward = (dx: number, dz: number) => {
    const turn = ((Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) % 8) + 8) % 8;
    return [["KeyW"], ["KeyW", "KeyD"], ["KeyD"], ["KeyD", "KeyS"], ["KeyS"], ["KeyS", "KeyA"], ["KeyA"], ["KeyA", "KeyW"]][turn]!;
  };
  const path: [number, number, number, number][] = [], intervals: number[] = [], held: [number, number, number][] = [];
  const legs: { to: [number, number]; metres: number | null; seconds: number; reached: boolean }[] = [];
  const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
  const began = await frame();
  let previous = began;
  for (const stop of stops) {
    // A stop that fell on or against a stone: beside it, where the character's box has room.
    const asked = cellAt(...stop), roomy = (cell: number) => open(cell) && around(cell, 1).every(open);
    const here = () => dev.actor(walker).transform.p;
    const goal = [asked, ...around(asked, 5).sort((a, b) => length(a, asked) - length(b, asked))].find(roomy) ?? nearestOpen(asked);
    const route = () => { const [x, , z] = here(), from = nearestOpen(cellAt(x, z)); return goal < 0 || from < 0 ? null : plan(from, goal); };
    let way = route(), index = 0, reached = false, seen = 0;
    const metres = way && way.slice(1).reduce((sum, cell, i) => sum + length(way![i]!, cell), 0);
    // Planning is the driver's time, not a frame of the game.
    await frame();
    previous = await frame();
    const started = previous;
    let last = here(), movedAt = previous;
    while (way && previous - started < 30_000) {
      const now = await frame();
      intervals.push(now - previous);
      previous = now;
      const at = here(), [x, y, z] = at;
      path.push([Math.round(now - began), x, y, z]);
      while (index < way.length - 1 && Math.hypot(spot(way[index]!)[0] - x, spot(way[index]!)[1] - z) < 0.35) index += 1;
      const [tx, tz] = spot(way[index]!);
      if (index === way.length - 1 && Math.hypot(tx - x, tz - z) < 0.35) { reached = true; break; }
      if (Math.hypot(at[0] - last[0], at[2] - last[2]) > 0.2) { last = at; movedAt = now; }
      if (now - movedAt > 700) {
        held.push(at);
        if ((seen += 1) > 8) break;
        for (const cell of [way[index]!, ...around(way[index]!, 1)]) if (cell !== goal && Math.hypot(spot(cell)[0] - x, spot(cell)[1] - z) > 0.3) free.set(cell, false);
        hold([]);
        way = route();
        index = 0;
        previous = await frame();
        movedAt = previous;
        continue;
      }
      hold(toward(tx - x, tz - z));
    }
    hold([]);
    legs.push({ to: stop, metres, seconds: (previous - started) / 1000, reached });
  }
  return { path, intervals, legs, held };
}, { stops, field, walker: WALKER, CELL });

for (const seed of RIVER_SEEDS) for (const profile of RIVER_PROFILES) test(`river walk ${seed} ${profile}`, async ({ page }) => {
  const { sections, bed } = reach(seed);
  const route = [...sections.map(({ banks }) => banks[0]), ...[...sections].reverse().map(({ banks }) => banks[1])];
  const [x, z] = route.shift()!, file = join(RIVER_PROJECT, walkLevel(seed, profile), "level.json");
  const level = JSON.parse(readFileSync(file, "utf8")) as { actors: { id: string; transform: { p: number[] } }[] };
  for (const actor of level.actors) if (actor.id === WALKER || actor.id === WALK_START) actor.transform.p = [x, bed(x, z)! + 0.1, z];
  writeFileSync(file, `${JSON.stringify(level, null, 2)}\n`);
  const errors = watch(page);
  await openSmokeLevel(page, walkLevel(seed, profile), {} as Parameters<typeof openSmokeLevel>[2]);
  await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
  await page.bringToFront();
  // The ring round the start has to hold its bodies before the first step.
  await expect.poll(async () => (await evaluate(page, (dev) => dev.gpuDriven.level(), null))?.pending ?? 1, { timeout: 60_000 }).toBe(0);
  await page.waitForTimeout(4000);
  const xs = [x, ...route.map((stop) => stop[0])], zs = [z, ...route.map((stop) => stop[1])], minX = Math.min(...xs) - 10, minZ = Math.min(...zs) - 10;
  const columns = Math.ceil((Math.max(...xs) + 10 - minX) / CELL), rows = Math.ceil((Math.max(...zs) + 10 - minZ) / CELL);
  const ground = Array.from({ length: columns * rows }, (_, i) => bed(minX + (i % columns) * CELL, minZ + Math.floor(i / columns) * CELL));
  const result = await walk(page, route, { minX, minZ, columns, rows, ground });
  mkdirSync(join(RENDER_REFS, "candidates"), { recursive: true });
  await page.getByTestId("forge-canvas").screenshot({ path: join(RENDER_REFS, "candidates", `pre13b-${seed}-${profile}-walk.png`) });
  const over = result.path.map(([, px, py, pz]) => py - (bed(px, pz) ?? py));
  const summary = {
    legs: result.legs.length, unreached: result.legs.filter(({ reached }) => !reached).map(({ to }) => to), metres: round(result.legs.reduce((sum, { metres }) => sum + (metres ?? 0), 0)),
    seconds: round(result.legs.reduce((sum, { seconds }) => sum + seconds, 0)), held: result.held.map((spot) => spot.map(round)),
    overGround: { p50: at(over, 0.5), p95: at(over, 0.95), min: at(over, 0), max: at(over, 1) },
    intervalMs: { p50: at(result.intervals, 0.5), p95: at(result.intervals, 0.95), max: at(result.intervals, 1), over50: result.intervals.filter((ms) => ms > 50).length, frames: result.intervals.length },
  };
  console.log(`${seed} ${profile} walk: ${JSON.stringify(summary)}`);
  record("walk", seed, profile, { summary, route, ...result, errors });
  expect(errors).toEqual([]);
  expect(summary.unreached).toEqual([]);
});

interface Solid { name: string; layer: string; triangles: Float32Array; points: Float32Array }

/** The profile's colliding types with a hull, by type id, with their LOD 0. */
function solids(profile: RiverProfile): Map<string, Solid> {
  const pack = join(REPO_ROOT, "content", "packs", "starter");
  const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  const models = new Map<string, string>(), types = new Map<string, { mesh: string; collision?: boolean; file: string }>();
  for (const file of readdirSync(pack, { recursive: true }) as string[]) {
    if (file.endsWith(".glb.meta.json")) models.set(read(join(pack, file)).id, join(pack, file));
    if (file.endsWith(".foliagetype.json")) { const type = read(join(pack, file)); types.set(type.id, { ...type, file }); }
  }
  const out = new Map<string, Solid>();
  for (const { id, foliageType } of read(join(pack, "ecosystems", `${profile}.riverecosystem.json`)).layers as { id: string; foliageType: string }[]) {
    const type = types.get(foliageType)!, meta = models.get(type.mesh)!;
    if (!type.collision || !read(meta).import.collision?.convex?.length || out.has(foliageType)) continue;
    const glb = readGlb(readFileSync(meta.slice(0, -".meta.json".length))), corners: number[] = [];
    for (const { attributes, indices } of glb.json.meshes[0].primitives) {
      const positions = glbAccessor(glb, attributes.POSITION);
      for (const index of glbAccessor(glb, indices)) corners.push(positions[index * 3]!, positions[index * 3 + 1]!, positions[index * 3 + 2]!);
    }
    out.set(foliageType, { name: type.file.replace(/^.*[\\/]|\.foliagetype\.json$/g, ""), layer: id.replace(/-.$/, ""), triangles: Float32Array.from(corners), points: Float32Array.from(corners) });
  }
  return out;
}

for (const seed of RIVER_SEEDS) for (const profile of RIVER_PROFILES) test(`river solid ${seed} ${profile}`, async ({ page }) => {
  const { pose, sections, water } = reach(seed), types = solids(profile), errors = watch(page);
  const [cx, cz] = sections[Math.floor(sections.length / 2)]!.banks[0];
  await openSmokeLevel(page, riverLevel(seed, profile, "full"), pose);
  await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
  await evaluate(page, (dev, camera) => { (dev as unknown as { cameraFov(fov: number): void }).cameraFov(camera.fov); dev.setHour(camera.hour); }, RIVER_CAMERA);
  mkdirSync(join(RENDER_REFS, "candidates"), { recursive: true });
  // The camera low over the open water, down the river and back.
  for (const [id, from, to] of [["down", 1, 4], ["up", sections.length - 2, 1]] as const) {
    const middle = (index: number): XZ => { const [[ax, az], [bx, bz]] = sections[index]!.banks; return [(ax + bx) / 2, (az + bz) / 2]; };
    const [x, z] = middle(from), [tx, tz] = middle(to);
    await settle(page, { id, position: [x, (water.sampleAt(x, z)?.level ?? sections[from]!.level) + 0.25, z], target: [tx, sections[to]!.level + 0.35, tz] });
    await frames(page, 30, 1);
    await page.getByTestId("forge-canvas").screenshot({ path: join(RENDER_REFS, "candidates", `pre13b-${seed}-${profile}-waterline-${id}.png`) });
  }
  await settle(page, pose);
  await evaluate(page, (dev) => dev.resume(), null);
  await page.waitForTimeout(1500);
  const placed = await page.evaluate(async ({ ids, centre }) => {
    const path = "/src/render/sync/debugTags.ts";
    const { foliageProbe } = await import(path) as typeof import("../../src/render/sync/debugTags.ts");
    const { scene } = (window as unknown as { __forgeDev: { host(): { world: { scene: Parameters<typeof foliageProbe>[0] } } } }).__forgeDev.host().world;
    const found = new Map<string, { id: string; matrix: number[] }>();
    for (const { name, instances } of foliageProbe(scene)!.batches()) {
      const id = ids.find((guid) => name.includes(guid));
      const matrices = id && instances.matrices();
      if (!matrices) continue;
      for (let i = 0; i < instances.count; i += 1) {
        const matrix = [...matrices.slice(i * 16, i * 16 + 16)];
        if (Math.hypot(matrix[12]! - centre[0], matrix[14]! - centre[1]) < 45) found.set(`${id}:${matrix[12]}:${matrix[14]}`, { id, matrix });
      }
    }
    return [...found.values()];
  }, { ids: [...types.keys()], centre: [cx, cz] as XZ });
  const bodies = placed.map(({ id, matrix }) => {
    const world = new Matrix4().fromArray(matrix), { triangles, name, layer } = types.get(id)!;
    const corners = Array.from({ length: triangles.length / 3 }, (_, i) => new Vector3().fromArray(triangles, i * 3).applyMatrix4(world));
    const box = { min: new Vector3(Infinity, Infinity, Infinity), max: new Vector3(-Infinity, -Infinity, -Infinity) };
    for (const corner of corners) { box.min.min(corner); box.max.max(corner); }
    return { name, layer, corners, box };
  });
  // The same numbers every run.
  let state = 7;
  const random = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  const rays = bodies.flatMap((body, index) => Array.from({ length: 60 }, (_, i) => {
    const target = body.corners[Math.floor(random() * body.corners.length)]!, jitter = 0.35;
    if (i % 2) return { index, down: true, origin: [target.x + (random() * 2 - 1) * jitter, body.box.max.y + 2, target.z + (random() * 2 - 1) * jitter], direction: [0, -1, 0] };
    const angle = random() * Math.PI * 2, far = 1 + Math.hypot(body.box.max.x - body.box.min.x, body.box.max.z - body.box.min.z);
    return { index, down: false, origin: [target.x - Math.cos(angle) * far, target.y, target.z - Math.sin(angle) * far], direction: [Math.cos(angle), 0, Math.sin(angle)] };
  }));
  const REACH = 14;
  const hits = await page.evaluate(async ({ rays, reach }) => {
    const dev = (window as unknown as { __forgeDev: { physics(): Promise<{ ray(o: number[], d: number[], reach: number): { component: string; distance: number } | null }> } }).__forgeDev;
    const physics = await dev.physics();
    return rays.map(({ origin, direction }) => { const hit = physics.ray(origin, direction, reach); return hit && { component: hit.component, distance: hit.distance }; });
  }, { rays, reach: REACH });
  const ground = new Set<string>(hits.flatMap((hit) => hit && hit.component !== "foliage" ? [hit.component] : []));
  const compared = rays.map((ray, i) => {
    const line = new Ray(new Vector3().fromArray(ray.origin), new Vector3().fromArray(ray.direction)), point = new Vector3();
    let seen = Infinity;
    for (const { corners, box } of bodies) {
      // Boxes are world space: a ray starting inside one still meets it.
      const reachBox = [0, 1, 2].every((axis) => {
        const from = ray.origin[axis]!, to = from + ray.direction[axis]! * REACH;
        return Math.min(from, to) <= box.max.getComponent(axis) && Math.max(from, to) >= box.min.getComponent(axis);
      });
      if (!reachBox) continue;
      for (let c = 0; c < corners.length; c += 3) {
        const hit = line.intersectTriangle(corners[c]!, corners[c + 1]!, corners[c + 2]!, false, point);
        if (hit) seen = Math.min(seen, hit.distanceTo(line.origin));
      }
    }
    const hit = hits[i]!;
    // How far the body's surface is from the drawn one where the ray met it: along a grazing ray the two hits lie
    // metres apart over a gap of centimetres.
    let gap = Infinity;
    if (hit?.component === "foliage") {
      const met = line.at(hit.distance, new Vector3()), near = new Vector3(), triangle = new Triangle();
      for (const { corners, box } of bodies) {
        if (["x", "y", "z"].some((axis) => met[axis as "x"] < box.min[axis as "x"] - 1 || met[axis as "x"] > box.max[axis as "x"] + 1)) continue;
        for (let c = 0; c < corners.length; c += 3) gap = Math.min(gap, triangle.set(corners[c]!, corners[c + 1]!, corners[c + 2]!).closestPointToPoint(met, near).distanceTo(met));
      }
    }
    const solid = hit?.component === "foliage" ? hit.distance : Infinity, other = hit && hit.component !== "foliage" ? hit.distance : Infinity;
    // Something else of the world is in front of both.
    const kind = seen === Infinity && solid === Infinity ? "clear" : other <= seen ? "behind" : solid === Infinity ? "hole" : seen === Infinity ? "phantom" : "both";
    return { ...ray, kind, seen, solid, other, gap };
  });
  const summary = Object.fromEntries([...new Set(bodies.map(({ layer }) => layer))].map((layer) => {
    const of = (down: boolean) => {
      const own = compared.filter((ray) => ray.down === down && bodies[ray.index]!.layer === layer && ray.kind !== "behind" && ray.kind !== "clear");
      const gap = own.filter((ray) => Number.isFinite(ray.gap)).map((ray) => ray.gap);
      return { rays: own.length, both: own.filter(({ kind }) => kind === "both").length, hole: own.filter(({ kind }) => kind === "hole").length, phantom: own.filter(({ kind }) => kind === "phantom").length,
        gap: { p50: at(gap, 0.5), p95: at(gap, 0.95), max: at(gap, 1) } };
    };
    return [layer, { instances: bodies.filter((body) => body.layer === layer).length, side: of(false), top: of(true) }];
  }));
  console.log(`${seed} ${profile} solid: other components ${[...ground].join(",")}`);
  for (const [layer, value] of Object.entries(summary)) console.log(`  ${layer}: ${JSON.stringify(value)}`);
  record("solid", seed, profile, { pose, summary, instances: bodies.map(({ name, box }) => ({ name, box })), rays: compared, errors });
  expect(errors).toEqual([]);
  expect(bodies.length).toBeGreaterThan(0);
  expect(compared.filter(({ kind }) => kind === "both").length).toBeGreaterThan(bodies.length * 5);
});
