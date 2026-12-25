import { createServiceKey, type ActorId, type Services } from "../../core/index.ts";
import type { Ray } from "../../engine/gizmo/transformDrag.ts";
import type { ZoneBox } from "../../engine/world/zones.ts";
import type { LakeEcosystemRule } from "../../engine/water/ecosystem/lakeEcosystemRules.ts";
import type { RiverCount } from "./riverCount.ts";

export interface RiverInstance extends ZoneBox {
  readonly layer: string;
  readonly foliageType: string;
  readonly matrix: readonly number[];
  readonly ground: number;
  readonly lock: string | undefined;
}

export interface RiverQuery {
  readonly actor: ActorId;
  readonly value: Readonly<Record<string, unknown>>;
  readonly ray: Ray;
  readonly far: number;
  visit(instance: RiverInstance): void;
}

export interface RiverInstances {
  near?: (query: RiverQuery) => void;
}

export const RiverInstancesKey = createServiceKey<RiverInstances>("forge.foliage.riverInstances");

export interface RiverCounts {
  count?: (actor: ActorId, signal: AbortSignal, value?: Readonly<Record<string, unknown>>) => Promise<RiverCount>;
}

export const RiverCountsKey = createServiceKey<RiverCounts>("forge.foliage.riverCounts");

export function riverCounts(services: Services) {
  const existing = services.get(RiverCountsKey);
  if (existing) return existing;
  const result: RiverCounts = {};
  services.provide(RiverCountsKey, result);
  return result;
}

export function riverInstances(services: Services) {
  const existing = services.get(RiverInstancesKey);
  if (existing) return existing;
  const result: RiverInstances = {};
  services.provide(RiverInstancesKey, result);
  return result;
}

export function visitRiverInstances(
  { actor, ray, far, visit }: RiverQuery, rules: readonly LakeEcosystemRule[],
  bounds: (model: string) => ZoneBox | null, height: (x: number, z: number) => number | null,
  owners: (prefix: string, each: (owner: string, type: { mesh: string; cullEnd: number }, matrices: Float32Array) => void) => void,
  cullScale: number,
) {
  const prefix = actor + "/ring:";
  const sources = new Map(rules.map(rule => [prefix + rule.id, rule]));
  const { origin: o, direction: d } = ray;
  owners(prefix, (owner, type, matrices) => {
    const source = sources.get(owner.slice(0, owner.lastIndexOf(":")));
    const box = bounds(type.mesh);
    if (!source || !box) return;
    const radius = Math.hypot(...box.min) + Math.hypot(...box.max);
    const end = type.cullEnd > 0 && cullScale > 0 ? type.cullEnd * cullScale : Infinity;
    for (let i = 0; i < matrices.length; i += 16) {
      const x = matrices[i + 12]!, z = matrices[i + 14]!;
      const dx = x - o[0], dy = matrices[i + 13]! - o[1], dz = z - o[2];
      const t = Math.max(0, Math.min(far, dx * d[0] + dy * d[1] + dz * d[2]));
      const r2 = radius ** 2 * (matrices[i]! ** 2 + matrices[i + 1]! ** 2 + matrices[i + 2]! ** 2);
      if (dx * dx + dy * dy + dz * dz > end ** 2 ||
        (dx - t * d[0]) ** 2 + (dy - t * d[1]) ** 2 + (dz - t * d[2]) ** 2 > r2) continue;
      const ground = height(x, z);
      if (ground !== null) visit({ ...box, layer: source.layer, foliageType: source.foliageType,
        lock: source.rule.fixed?.id, matrix: Array.from(matrices.subarray(i, i + 16)), ground });
    }
  });
}
