import { createServiceKey, type Services, type Vec3 } from "../../core/index.ts";
import { writeFoliageObstacle } from "../foliage/foliageObstacles.ts";

export interface RiverObstacle {
  x: number; z: number;
  bottom: number; top: number;
  /** Oriented footprint, axis and half extents. */
  c: number; s: number; a: number; b: number; round: boolean;
}

/** The same projected box as foliage exclusion, plus its vertical interval to reject decks and sunken stones. */
export function riverObstacle(min: Vec3, max: Vec3, matrix: ArrayLike<number>, round: boolean, footprint: number[] = []): RiverObstacle | null {
  const at = footprint.length;
  writeFoliageObstacle(footprint, min, max, matrix, round);
  if (footprint.length === at) return null;
  let bottom = matrix[13]!, top = bottom;
  for (let i = 0; i < 3; i++) {
    const low = matrix[i * 4 + 1]! * min[i]!, high = matrix[i * 4 + 1]! * max[i]!;
    bottom += Math.min(low, high);
    top += Math.max(low, high);
  }
  return { x: footprint[at]!, z: footprint[at + 1]!, c: footprint[at + 2]!, s: footprint[at + 3]!,
    a: footprint[at + 4]!, b: footprint[at + 5]!, round, bottom, top };
}

class RiverObstacles {
  readonly groups = new Map<string, readonly RiverObstacle[]>();
  revision = 0;

  set(owner: string, items: readonly RiverObstacle[]) {
    if (items.length) this.groups.set(owner, items);
    else if (!this.groups.delete(owner)) return;
    this.revision++;
  }

  clear() {
    this.groups.clear();
    this.revision++;
  }
}

const key = createServiceKey<RiverObstacles>("forge.water.riverObstacles");

export function riverObstacles(services: Services): RiverObstacles {
  const current = services.get(key);
  if (current) return current;
  const created = new RiverObstacles();
  services.provide(key, created);
  return created;
}
