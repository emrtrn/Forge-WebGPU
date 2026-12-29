// PRE-13c. Bump the version if the track, timing or station selection changes.
import type { Pose } from "./lakeMeasurePage.ts";
import { RIVER_CAMERA, RIVER_POSES } from "./riverReference.ts";

type Vec = Pose["position"];
type Camera = Pick<Pose, "position" | "target">;
const g0 = RIVER_POSES.find(p => p.seed === 11 && p.id === "G0")!;
const g1 = RIVER_POSES.find(p => p.seed === 11 && p.id === "G1")!;
export const ROUTE_VERSION = 2;
export const SPEED = 12;
export const PASSAGE = g1.passage[1]!;

// Surveyed against the saved bed. Stay high over the bend, follow the open
// channel over the falls, then pan right to look back upriver from the bank.
// G0's height makes the polyline 225 m (an integral number of steps).
export const ROUTE_POINTS: Camera[] = [
  { position: g0.position, target: g0.target },
  { position: [-279.67, 186.4, 381.62], target: [-322.33, 141.76, 391.52] },
  { position: [-317.12, 159.42, 394.14], target: [-358.86, 123.47, 382.1] },
  { position: [-348.73, 135.93, 383.19], target: [-377.69, 116.99, 381.81] },
  { position: [-367.31, 127.77, 381.56], target: [-383.17, 116.07, 375.36] },
  { position: [-382.12, 122.04, 380.86], target: [-377.88, 116.63, 377.23] },
  { position: g1.position, target: g1.target },
];

const lengths = ROUTE_POINTS.slice(1).map(({ position: [x, y, z] }, i) => {
  const [a, b, c] = ROUTE_POINTS[i]!.position;
  return Math.hypot(x - a, y - b, z - c);
});
export const ROUTE_METRES = lengths.reduce((a, b) => a + b, 0);
export const LAST_FRAME = Math.ceil(ROUTE_METRES * RIVER_CAMERA.hz / SPEED - 1e-9);

/** Arc length along the camera track. Targets follow the same segment fraction. */
export function routePose(metres: number): Camera {
  if (metres <= 0) return ROUTE_POINTS[0]!;
  if (metres >= ROUTE_METRES) return ROUTE_POINTS.at(-1)!;
  for (const [i, length] of lengths.entries()) {
    if (metres > length) { metres -= length; continue; }
    const a = ROUTE_POINTS[i]!, b = ROUTE_POINTS[i + 1]!, t = metres / length;
    const mix = (u: Vec, v: Vec): Vec => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, u[2] + (v[2] - u[2]) * t];
    return { position: mix(a.position, b.position), target: mix(a.target, b.target) };
  }
  return ROUTE_POINTS.at(-1)!;
}

export function routeFrame(frame: number) {
  const metres = frame === LAST_FRAME ? ROUTE_METRES : frame * SPEED / RIVER_CAMERA.hz;
  const pose = routePose(metres);
  const [x, , z] = pose.position;
  return { frame, metres, ...pose, passageMetres: Math.hypot(x - PASSAGE[0], z - PASSAGE[1]) };
}

// Passage coordinates are world XZ. Take the first inward crossing, since
// the camera passes the passage and G1 itself is 13.16 m beyond it.
function approach(distance: number) {
  for (let i = 1; i <= LAST_FRAME; i++) {
    const next = routeFrame(i);
    if (next.passageMetres > distance) continue;
    const prev = routeFrame(i - 1);
    return { id: `M${distance}`, ...(prev.passageMetres - distance < distance - next.passageMetres ? prev : next) };
  }
  throw new Error(`Route misses the ${distance} m station`);
}

export const STATIONS = [
  { id: "G0", ...routeFrame(0) },
  ...[100, 60, 35, 20, 10].map(approach),
  { id: "G1", ...routeFrame(LAST_FRAME) },
];
