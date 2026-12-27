import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { Line3, Vector3 } from "three";
import type { RiverData } from "../../src/features/water/schema.ts";
import type { RenderHost } from "../../src/render/host/renderHost.ts";
import { evaluate, type Pose } from "./lakeMeasurePage.ts";
import { RIVER_PROJECT, riverSeasonLevel, type RiverSeasonLevel } from "./riverEcosystemScene.ts";
import { RIVER_WORLDS } from "./riverReference.ts";
import type { riverLayerGroups } from "./riverSeasonsPage.ts";
import { RIVER_PLANT_GROUPS, type RiverPlantGroup } from "./riverSeasonsShots.ts";
import { riverSurface } from "./riverSurvey.ts";

type Vec = Pose["position"];
type XZ = [number, number];
interface Instance { batch: string; type: string; root: Vec; center: Vec; radius: number }
interface Target { batch: string; foliageType: string; layerIds: string[]; root: Vec }
type Closeup = { group: RiverPlantGroup; inReach: number } & (
  { status: "found"; pose: Pose; instances: Target[] } | { status: "missing" | "blocked" }
);
interface Hooks {
  host(): RenderHost;
  terrainHeights(points: XZ[]): Promise<(number | null)[]>;
}

const REACH = 45, CLUSTER_RADIUS = 1.2;
const SIGHT_STEPS = [0, 0.2, 0.4, 0.6, 0.8, 0.95];
const horizontalDistance = ([x, , z]: Vec, [tx, , tz]: Vec) => Math.hypot(x - tx, z - tz);
const pointAt = (from: Vec, to: Vec, t: number): Vec =>
  [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t];
const average = (points: Vec[]): Vec => {
  const sum = points.reduce<Vec>(([x, y, z], point) => [x + point[0], y + point[1], z + point[2]], [0, 0, 0]);
  return [sum[0] / points.length, sum[1] / points.length, sum[2] / points.length];
};

function settledInstances(page: Page, focus: Vec): Promise<Instance[]> {
  return evaluate(page, (dev, { focus: [x, , z], reach }) => {
    const { gpuDriven } = (dev as unknown as Hooks).host();
    const result: Instance[] = [];
    for (const { name, instances, cullBatch } of gpuDriven.lastBatches) {
      if (!name.startsWith("foliage/") && !/(^|\/)staticMesh\//.test(name)) continue;
      const type = name.split("foliage/")[1]?.split("#")[0] ?? "";
      const matrices = instances.matrices();
      const [cx, cy, cz] = cullBatch.center;
      for (let i = 0; i < instances.count; i += 1) {
        const m = i * 16;
        const root: Vec = [matrices[m + 12]!, matrices[m + 13]!, matrices[m + 14]!];
        const scale = Math.max(Math.hypot(matrices[m]!, matrices[m + 1]!, matrices[m + 2]!),
          Math.hypot(matrices[m + 4]!, matrices[m + 5]!, matrices[m + 6]!),
          Math.hypot(matrices[m + 8]!, matrices[m + 9]!, matrices[m + 10]!));
        const radius = cullBatch.radius * scale;
        const center: Vec = [
          root[0] + matrices[m]! * cx + matrices[m + 4]! * cy + matrices[m + 8]! * cz,
          root[1] + matrices[m + 1]! * cx + matrices[m + 5]! * cy + matrices[m + 9]! * cz,
          root[2] + matrices[m + 2]! * cx + matrices[m + 6]! * cy + matrices[m + 10]! * cz,
        ];
        // Include blockers within reach of the outermost camera positions.
        if (Math.hypot(root[0] - x, root[2] - z) <= reach || Math.hypot(center[0] - x, center[2] - z) <= reach + 3.5 + radius) {
          result.push({ batch: name, type, root, center, radius });
        }
      }
    }
    return result;
  }, { focus, reach: REACH });
}

function* rankedClusters(instances: Instance[], focus: Vec) {
  const buckets = new Map<string, Instance[]>();
  const cell = (n: number) => Math.floor(n / CLUSTER_RADIUS);
  for (const instance of instances) {
    const [x, , z] = instance.root;
    const key = `${cell(x)},${cell(z)}`;
    const bucket = buckets.get(key) ?? [];
    bucket.push(instance);
    buckets.set(key, bucket);
  }
  const neighbors = ({ root }: Instance) => {
    const members: Instance[] = [];
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        const bucket = buckets.get(`${cell(root[0]) + dx},${cell(root[2]) + dz}`) ?? [];
        members.push(...bucket.filter((instance) => horizontalDistance(instance.root, root) <= CLUSTER_RADIUS));
      }
    }
    return members;
  };
  const ranked = instances.map((instance) => ({ instance, count: neighbors(instance).length }))
    .sort((a, b) => b.count - a.count || horizontalDistance(a.instance.root, focus) - horizontalDistance(b.instance.root, focus)
      || a.instance.root[0] - b.instance.root[0] || a.instance.root[2] - b.instance.root[2] || a.instance.root[1] - b.instance.root[1]);
  for (const { instance } of ranked) yield neighbors(instance);
}

function clearOfInstances(pose: Pose, blockers: Instance[], trees: ReadonlySet<string>, aimed: ReadonlySet<Instance>): boolean {
  const start = new Vector3(...pose.position);
  const end = new Vector3(...pointAt(pose.position, pose.target, 0.85));
  const at = new Vector3(), closest = new Vector3(), ray = new Line3();
  for (const blocker of blockers) {
    const { center, radius, type } = blocker;
    // Tree foliage bounds span the crown. Use a narrower envelope around the trunk.
    const width = trees.has(type) ? Math.max(0.2, radius * 0.22) : radius;
    const scale = Math.max(radius, 0.1) / Math.max(width, 0.1);
    at.set(center[0] * scale, center[1], center[2] * scale);
    ray.start.set(start.x * scale, start.y, start.z * scale);
    ray.end.set(end.x * scale, end.y, end.z * scale);
    if (ray.start.distanceTo(at) <= radius + 0.15) return false;
    if (!aimed.has(blocker) && ray.closestPointToPoint(at, true, closest).distanceTo(at) <= radius) return false;
  }
  return true;
}

function savedRiver(fixture: RiverSeasonLevel) {
  const level = RIVER_WORLDS.find(({ seed }) => seed === fixture.seed)!.level;
  const file = join(RIVER_PROJECT, riverSeasonLevel(fixture), "level.json");
  const { actors } = JSON.parse(readFileSync(file, "utf8")) as { actors: { components: Record<string, RiverData> }[] };
  const water = actors.flatMap(({ components }) => Object.values(components)).find(({ spline }) => spline === "river-1");
  if (!water) throw new Error(`No river-1 in ${file}`);
  return riverSurface(RIVER_PROJECT, level, water).query;
}

export async function riverCloseups(page: Page, fixture: RiverSeasonLevel, reference: Pose,
  layers: ReturnType<typeof riverLayerGroups>): Promise<Closeup[]> {
  // The braided island is downstream of the G2 overview.
  const focus: Vec = fixture.profile === "BraidedRiver" ? [51, 8, 105] : reference.target;
  const nearby = await settledInstances(page, focus);
  const trees = new Set(layers.filter(({ layers }) => layers.some(({ category }) => category === "bankTrees")).map(({ type }) => type));
  const water = savedRiver(fixture);
  const results: Closeup[] = [];
  for (const group of RIVER_PLANT_GROUPS[fixture.profile]) {
    const idsByType = new Map(layers.flatMap(({ type, layers }) => {
      const ids = layers.map(({ id }) => id).filter((id) => group.layerIds.includes(id));
      return ids.length ? [[type, ids] as const] : [];
    }));
    const plants = nearby.filter(({ type, root }) => idsByType.has(type) && horizontalDistance(focus, root) <= REACH)
      .sort((a, b) => a.root[0] - b.root[0] || a.root[2] - b.root[2] || a.root[1] - b.root[1] || a.batch.localeCompare(b.batch));
    let found: Closeup | undefined;
    for (const members of rankedClusters(plants, focus)) {
      const root = average(members.map((member) => member.root));
      const target = average(members.map(({ center }) => center));
      const aimed = new Set(members);
      const blockers = nearby.filter(({ center, radius }) => horizontalDistance(center, root) <= 3.5 + radius);
      const angle = Math.atan2(reference.position[2] - root[2], reference.position[0] - root[0]);
      const attempts = [3, 2.5].flatMap((distance) => Array.from({ length: 8 }, (_, i) => {
        const bearing = angle + i * Math.PI / 4;
        const position: Vec = [root[0] + Math.cos(bearing) * distance, root[1] + 1.45, root[2] + Math.sin(bearing) * distance];
        return { id: group.id, position, target };
      })).filter((pose) => pose.position[1] > (water.sampleAt(pose.position[0], pose.position[2])?.level ?? -Infinity) + 0.2
        && clearOfInstances(pose, blockers, trees, aimed));
      if (!attempts.length) continue;
      const rays = attempts.flatMap(({ position, target }) => SIGHT_STEPS.map((t) => pointAt(position, target, t)));
      const ground = await evaluate(page, (dev, points) => (dev as unknown as Hooks).terrainHeights(points), rays.map(([x, , z]): XZ => [x, z]));
      const pose = attempts.find((_, i) => SIGHT_STEPS.every((t, step) => {
        const index = i * SIGHT_STEPS.length + step;
        const y = ground[index];
        return y != null && rays[index]![1] > y + (t === 0 ? 0.2 : 0.04);
      }));
      if (!pose) continue;
      const instances = members.map(({ batch, type, root }) => ({ batch, foliageType: type, layerIds: idsByType.get(type)!, root }));
      found = { group, inReach: plants.length, status: "found", pose, instances };
      break;
    }
    results.push(found ?? { group, inReach: plants.length, status: plants.length ? "blocked" : "missing" });
  }
  return results;
}
