// Shared analytic profiles, in world metres over the flat two-tile control.
import { createBrushRegion, createPolygonRegion, createSplineRegion } from "../../../src/engine/terrain/surfaceRegions.ts";

export const GEOMETRY_BOUNDS = { minX: -128, minZ: -64, maxX: 128, maxZ: 64 };
export const BASE_SPACING = 2;
export const GEOMETRY_SPACINGS = [1, 0.5, 0.25];

const trail = {
  id: "trail", source: "trail", version: 1, priority: 0, transition: 2.2,
  points: [
    { x: -46, z: -25, height: -0.32, width: 2.4 },
    { x: 46, z: 25, height: -0.25, width: 2.4 },
  ],
  section: [[0, 0], [0.25, 0.0125], [0.5, 0.05], [0.75, 0.1125], [1, 0.2]],
};
const polygon = {
  id: "polygon", source: "polygon", version: 1, priority: 0, transition: 5,
  polygon: [[-39, 7], [24, 9], [32, 44], [-33, 49]],
  height: 0.38, slopeX: 0.012, slopeZ: 0.006,
};
const brush = {
  id: "brush", source: "brush", version: 1, priority: 0,
  operation: "raise", x: 0.35, z: -28.4, radius: 5.3, strength: 0.48, falloff: 2,
};
const paint = { ...brush, id: "paint", source: "paint", operation: "paint", layer: 1, strength: 0.7 };

function segmentProjection(x, z, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx ** 2 + dz ** 2)));
  return { t, distance: Math.hypot(x - (ax + t * dx), z - (az + t * dz)) };
}

function smoothFalloff(distance, width) {
  const t = Math.max(0, Math.min(1, 1 - distance / width));
  return t ** 2 * (3 - 2 * t);
}

const [trailStart, trailEnd] = trail.points;
const trailHalfWidth = trailStart.width / 2;
const trailProjection = (x, z) => segmentProjection(x, z, trailStart.x, trailStart.z, trailEnd.x, trailEnd.z);

function trailPoint(x, z) {
  const { t, distance } = trailProjection(x, z);
  const u = Math.min(1, distance / trailHalfWidth);
  // The design flattens four chords of the shallow parabolic bowl for the source section.
  const from = Math.min(3, Math.floor(u * 4)) / 4;
  const to = from + 0.25;
  const bowl = 0.2 * (from ** 2 + (u - from) * (to + from));
  return (trailStart.height + (trailEnd.height - trailStart.height) * t + bowl)
    * smoothFalloff(distance - trailHalfWidth, trail.transition);
}

function polygonDistance(x, z) {
  // This fixture is convex and its vertices have the same winding.
  let inside = true;
  let closest = Infinity;
  for (let i = 0; i < polygon.polygon.length; i++) {
    const [ax, az] = polygon.polygon[i];
    const [bx, bz] = polygon.polygon[(i + 1) % polygon.polygon.length];
    inside &&= (bx - ax) * (z - az) - (bz - az) * (x - ax) >= 0;
    closest = Math.min(closest, segmentProjection(x, z, ax, az, bx, bz).distance);
  }
  return inside ? 0 : closest;
}

function polygonPoint(x, z) {
  const [[ox, oz]] = polygon.polygon;
  const plane = polygon.height + polygon.slopeX * (x - ox) + polygon.slopeZ * (z - oz);
  return plane * smoothFalloff(polygonDistance(x, z), polygon.transition);
}

const brushDistance = (x, z) => Math.hypot(x - brush.x, z - brush.z);
const brushPoint = (x, z) => brush.strength * Math.max(0, 1 - brushDistance(x, z) / brush.radius) ** brush.falloff;
const brushContains = (x, z) => brushDistance(x, z) < brush.radius;

export const GEOMETRY_CASES = [
  {
    id: trail.id, input: trail, focus: [0, 0],
    createRegion: geometrySpacing => createSplineRegion({ ...trail, geometrySpacing }),
    profile: trailPoint, contains: (x, z) => trailProjection(x, z).distance < trailHalfWidth + trail.transition,
  },
  {
    id: polygon.id, input: polygon, focus: [0, 26],
    createRegion: geometrySpacing => createPolygonRegion({ ...polygon, geometrySpacing }),
    profile: polygonPoint, contains: (x, z) => polygonDistance(x, z) < polygon.transition,
  },
  {
    id: brush.id, input: brush, focus: [brush.x, brush.z],
    createRegion: geometrySpacing => createBrushRegion({ ...brush, geometrySpacing }),
    profile: brushPoint, contains: brushContains,
  },
  {
    id: paint.id, input: paint, focus: [paint.x, paint.z],
    createRegion: paintSpacing => createBrushRegion({ ...paint, paintSpacing }),
    profile: () => 0, contains: brushContains,
  },
];
