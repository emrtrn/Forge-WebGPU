// The foliage binding's collision (K-PLE-4, PLE-03): the world's static collision source, made on first use, and
// the model geometry its colliding types block with.
import type { Services } from "../../core/index.ts";
import { FoliageCollision } from "../../engine/foliage/foliageCollision.ts";
import { PreparedPhysicsKey, StaticCollisionSourceKey } from "../../engine/physics/physicsService.ts";
import { isModelTriangleMesh, type ModelTriangleMesh } from "../../engine/physics/triangleMeshCollider.ts";
import type { ModelCollisionSettings } from "../model/schema.ts";

export interface FoliageCollisionHost {
  /** What collides now; null until something asked for it, or in a world without physics. */
  readonly current: FoliageCollision | null;
  /** The same, made if the world has physics. */
  acquire(): FoliageCollision | null;
  /** Reads the collision geometry of a colliding foliage type's model. */
  cache(type: string, mesh: string): void;
  dispose(): void;
}

export function createFoliageCollisionHost(services: Services): FoliageCollisionHost {
  // Model-space convex hulls and triangles of the colliding types, by type GUID (filled as types are read).
  const hullsByType = new Map<string, readonly ArrayLike<number>[]>();
  const surfacesByType = new Map<string, { triangles: readonly ModelTriangleMesh[]; physicalMaterial?: string }>();
  let current: FoliageCollision | null = null;
  return {
    get current() { return current; },
    acquire() {
      if (current) return current;
      const source = services.get(StaticCollisionSourceKey);
      if (!source) return null;
      return current = new FoliageCollision({
        source, hulls: (typeId) => hullsByType.get(typeId.split("@")[0]!) ?? [],
        surface: (typeId) => surfacesByType.get(typeId.split("@")[0]!),
        warn: (message) => console.warn(`forge render: ${message}`),
      });
    },
    cache(type, mesh) {
      const settings = services.get(PreparedPhysicsKey)?.model?.(mesh)?.settings as Partial<ModelCollisionSettings> | undefined;
      if (!settings || settings.enabled === false) return;
      hullsByType.set(type, (settings.convex ?? []).flatMap(({ points }) => (Array.isArray(points) && points.length >= 12 ? [points] : [])));
      const triangles = settings.triangles?.filter(isModelTriangleMesh);
      if (triangles?.length) surfacesByType.set(type, { triangles, ...(settings.physicalMaterial ? { physicalMaterial: settings.physicalMaterial } : {}) });
    },
    dispose() {
      current?.dispose();
      current = null;
    },
  };
}
