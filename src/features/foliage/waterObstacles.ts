// What stands beside a river already (PRE K3, user decision 2026-12-18): the level's static meshes and shapes are
// fixed obstacles, a river ecosystem fills only the ground they leave free. A footprint comes from the model's
// indexed bounds, so nothing is loaded for it and the order actors arrive in does not change the planting.
import { parseComponentTypeTag, type ActorId, type WorldActor } from "../../core/index.ts";
import {
  diffFoliageObstacles, FOLIAGE_OBSTACLE_STRIDE as STRIDE,
} from "../../engine/foliage/foliageObstacles.ts";
import type { FoliageTouches } from "../../engine/foliage/foliageRingHost.ts";
import type { FoliageRingBounds } from "../../engine/world/foliageRing.ts";
import type { ZoneBox } from "../../engine/world/zones.ts";
import { riverObstacle, type riverObstacles } from "../../engine/water/riverObstacles.ts";
import type { RiverObstacle } from "../../engine/water/riverObstacles.ts";
import { Shape, SHAPE_BASE_SIZE, type ShapeData } from "../shape/schema.ts";
import { StaticMesh, type StaticMeshData } from "../static-mesh/schema.ts";

export interface WaterObstaclesOptions {
  wakes?: ReturnType<typeof riverObstacles>;
  modelBounds(model: string): ZoneBox | null;
  /** Column-major world matrix of the actor's component. */
  worldMatrix(actor: WorldActor, key: string): ArrayLike<number>;
}

export interface WaterObstacles {
  add(actors: readonly WorldActor[]): void;
  remove(actors: readonly WorldActor[]): void;
  /** The body's obstacles inside `area` when they changed since it last asked, with where; null: the same. */
  update(body: ActorId, area: FoliageRingBounds): { readonly obstacles: Float32Array; readonly touches: FoliageTouches } | null;
  /** The body's water is gone or new: the next `update` answers again. */
  forget(body: ActorId): void;
}

const half = SHAPE_BASE_SIZE / 2;

export function createWaterObstacles(options: WaterObstaclesOptions): WaterObstacles {
  const footprints = new Map<ActorId, number[]>();
  const given = new Map<ActorId, { version: number; obstacles: Float32Array }>();
  let version = 0;
  const footprintsOf = (actor: WorldActor): number[] => {
    const out: number[] = [];
    const wakes: RiverObstacle[] = [];
    const add = (key: string, bounds: ZoneBox, round: boolean) => {
      const matrix = options.worldMatrix(actor, key);
      const obstacle = riverObstacle([...bounds.min], [...bounds.max], matrix, round, out);
      if (obstacle) wakes.push(obstacle);
    };
    for (const [key, component] of Object.entries(actor.components)) {
      const type = parseComponentTypeTag(component.type)?.name;
      if (type === StaticMesh.name) {
        const { mesh } = component as unknown as StaticMeshData;
        const bounds = mesh ? options.modelBounds(mesh) : null;
        if (bounds) add(key, bounds, false);
      } else if (type === Shape.name && (component as unknown as ShapeData).primitive !== "plane") {
        const { primitive } = component as unknown as ShapeData;
        add(key, { min: [-half, -half, -half], max: [half, half, half] }, primitive !== "cube");
      }
    }
    options.wakes?.set(actor.id, wakes);
    return out;
  };
  return {
    add(actors) {
      for (const actor of actors) {
        const found = footprintsOf(actor);
        if (!found.length && !footprints.has(actor.id)) continue;
        if (found.length) footprints.set(actor.id, found);
        else footprints.delete(actor.id);
        version += 1;
      }
    },
    remove(actors) {
      for (const { id } of actors) {
        options.wakes?.set(id, []);
        if (footprints.delete(id)) version += 1;
      }
    },
    update(body, { minX, maxX, minZ, maxZ }) {
      const last = given.get(body);
      if (last?.version === version) return null;
      const near: number[] = [];
      for (const all of footprints.values()) {
        for (let at = 0; at < all.length; at += STRIDE) {
          const reach = Math.hypot(all[at + 4]!, all[at + 5]!);
          if (all[at]! + reach < minX || all[at]! - reach > maxX || all[at + 1]! + reach < minZ || all[at + 1]! - reach > maxZ) continue;
          near.push(...all.slice(at, at + STRIDE));
        }
      }
      const obstacles = Float32Array.from(near);
      const touches = diffFoliageObstacles(last?.obstacles ?? null, obstacles);
      given.set(body, { version, obstacles: touches || !last ? obstacles : last.obstacles });
      return touches ? { obstacles, touches } : null;
    },
    forget(body) { given.delete(body); },
  };
}
