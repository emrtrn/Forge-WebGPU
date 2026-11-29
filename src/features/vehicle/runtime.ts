import { parseComponentTypeTag, type ComponentData, type SubsystemContext, type Vec3, type WorldActor } from "../../core/index.ts";
import { dot, rotate, sub, transformPoint, type Mat4 } from "../../engine/math/affine.ts";
import {
  DEFAULT_VEHICLE_ROUTE_DRIVER, startVehicleRoute, stepVehicleRouteDriver, type VehicleRoute, type VehicleRouteDriverState,
} from "../../engine/physics/vehicle/vehicleRouteDriver.ts";
import type { VehicleDefinition, VehicleInput } from "../../engine/physics/vehicle/vehicleTypes.ts";
import { buildSplineCurveCache, getSplineDirectionAtDistance, getSplineLocationAtDistance } from "../../engine/spline/splineCurve.ts";
import { actorMatrix, componentMatrix } from "../../engine/world/worldMatrices.ts";
import type { VehicleAiDriver } from "./schema.ts";

type DriverData = ComponentData<typeof VehicleAiDriver>;

export function createVehicleAi(world: SubsystemContext, data: DriverData) {
  let track: { points: unknown; matrix: Mat4; closed: boolean; route: VehicleRoute | null } | null = null;
  let progress: VehicleRouteDriverState | null = null;
  let released = false;
  return {
    release() { released = true; },
    drive(car: WorldActor, speed: number, definition: VehicleDefinition): VehicleInput | null {
      if (released || !data.enabled) return null;
      const actor = data.route ? world.actor(data.route) : undefined;
      const match = actor && Object.entries(actor.components).find(([, component]) => parseComponentTypeTag(component.type)?.name === "forge.spline");
      if (!actor || !match || !Array.isArray(match[1].points)) {
        track = progress = null;
        return null;
      }
      const [key, component] = match;
      const matrix = componentMatrix(actor, key, actorMatrix(actor, world.actor));
      const closed = data.wrapMode === "loop" || (data.wrapMode === "spline" && component.closed === true);
      if (!track || track.points !== component.points || track.closed !== closed ||
          matrix.some((value, index) => track!.matrix[index] !== value)) {
        const points = (component.points as Vec3[]).map((point) => transformPoint(matrix, point));
        track = { points: component.points, matrix, closed, route: buildRoute(points, closed) };
        progress = null;
      }
      const route = track.route;
      if (!route) return null;
      const forward = rotate(car.transform.r, [0, 0, 1]);
      const flat = Math.hypot(forward[0], forward[2]);
      if (flat < 0.001) return null;
      const position = car.transform.p;
      progress ??= startVehicleRoute(route, position, data.entry);
      const result = stepVehicleRouteDriver(route, progress, { position, heading: { x: forward[0] / flat, z: forward[2] / flat } },
        speed, definition, { ...DEFAULT_VEHICLE_ROUTE_DRIVER, targetSpeed: data.targetSpeed, lookAheadDistance: data.lookAheadDistance });
      progress = result.state;
      return result.input;
    },
  };
}

function buildRoute(points: readonly Vec3[], closed: boolean): VehicleRoute | null {
  const cache = buildSplineCurveCache({
    closed,
    reparamStepsPerSegment: 1,
    points: points.map((position, index) => ({ id: String(index), pointType: "linear", position })),
  });
  if (cache.totalLength < 0.01) return null;
  return {
    length: cache.totalLength,
    loop: cache.spline.closed,
    locationAt: (distance) => getSplineLocationAtDistance(cache, distance),
    directionAt: (distance) => getSplineDirectionAtDistance(cache, distance),
    closestDistanceTo(point) {
      let distance = 0;
      let minimum = Infinity;
      for (const segment of cache.segments) {
        const origin = points[segment.index]!;
        const delta = sub(points[(segment.index + 1) % points.length]!, origin);
        const offset = sub(point, origin);
        // Steering and route progress both work in the ground plane.
        delta[1] = offset[1] = 0;
        const squared = dot(delta, delta);
        const fraction = squared > 0 ? Math.max(0, Math.min(1, dot(offset, delta) / squared)) : 0;
        const error = (offset[0] - delta[0] * fraction) ** 2 + (offset[2] - delta[2] * fraction) ** 2;
        if (error < minimum) {
          minimum = error;
          distance = segment.startDistance + fraction * segment.length;
        }
      }
      return distance;
    },
  };
}
