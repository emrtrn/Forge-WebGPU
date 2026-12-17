// PRI.0 camera poses, derived from a level's road splines so every phase shoots the same places.
//
// Input: the terrain's splines, which of them are water, each road's class (or null), a height
// sampler and the settlement centre (null in a world without settlements: no village pose, the walk
// is on the road nearest the middle). Output: six still poses (walk, vehicle, village, junction, slope,
// river) and a drive along the vehicle road for the frame-time sample. A pose the level cannot give
// (no river crossing, no junction) is left out and listed in `missing`. `networkPoses` adds the
// road network's own (PRI.3): overview, the ring from 40 m, its point nearest the map edge, the lake
// shore and the highest embankment. `trailPoses` is the generated footpaths' (PRI.4), `surfacePoses`
// each road class's surface from close and from a car (PRI.5).

const EYE = 1.65;
const flat = ([x, , z]) => [x, z];
const dist2 = ([ax, az], [bx, bz]) => Math.hypot(bx - ax, bz - az);
const lift = ([x, y, z], h) => [x, y + h, z];

/** The road's centre line as world points on the ground (the road deforms the terrain to its height). */
function line(spline, sampleHeight) {
  return spline.points.map(({ position: [x, , z] }) => [x, sampleHeight(x, z) ?? 0, z]);
}

function lengths(points) {
  const acc = [0];
  for (let i = 1; i < points.length; i++) acc.push(acc[i - 1] + dist2(flat(points[i - 1]), flat(points[i])));
  return acc;
}

/** Point and unit direction at distance `s` along a polyline. */
function at(points, acc, s) {
  const total = acc.at(-1);
  const d = Math.max(0, Math.min(total, s));
  let i = 1;
  while (i < acc.length - 1 && acc[i] < d) i++;
  const a = points[i - 1], b = points[i];
  const span = acc[i] - acc[i - 1] || 1;
  const f = (d - acc[i - 1]) / span;
  const p = a.map((v, k) => v + (b[k] - v) * f);
  const len = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
  return { point: p, dir: [(b[0] - a[0]) / len, (b[2] - a[2]) / len] };
}

function ground(sampleHeight, x, z, fallback) {
  return sampleHeight(x, z) ?? fallback;
}

/** Looking along the road from `s`, `ahead` metres forward. */
function alongRoad(id, road, s, sampleHeight, { back = 0, height = EYE, ahead = 25, aim = 1 } = {}) {
  const { point, dir } = at(road.points, road.acc, s);
  const [x, z] = [point[0] - dir[0] * back, point[2] - dir[1] * back];
  const eye = [x, ground(sampleHeight, x, z, point[1]) + height, z];
  const t = at(road.points, road.acc, s + ahead).point;
  return { id, road: road.id, position: eye, target: lift(t, aim) };
}

function nearestOnRoad(road, p) {
  let best = { d: Infinity, s: 0 };
  for (let i = 0; i < road.points.length; i++) {
    const d = dist2(flat(road.points[i]), p);
    if (d < best.d) best = { d, s: road.acc[i], index: i };
  }
  return best;
}

/** 2D segment intersection parameter on a, or null. */
function cross(a0, a1, b0, b1) {
  const r = [a1[0] - a0[0], a1[1] - a0[1]], q = [b1[0] - b0[0], b1[1] - b0[1]];
  const den = r[0] * q[1] - r[1] * q[0];
  if (Math.abs(den) < 1e-9) return null;
  const w = [b0[0] - a0[0], b0[1] - a0[1]];
  const t = (w[0] * q[1] - w[1] * q[0]) / den, u = (w[0] * r[1] - w[1] * r[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}

function roadLines(splines, isWater, classOf, sampleHeight) {
  // A settlement's footpaths carry their steps beside the road network; no pose stands on one.
  // The generated trails have their own poses, so the roads' stay where earlier phases shot them.
  return pathLines(splines.filter((s) => !isWater(s) && !s.id.startsWith("wb-path-") && !TRAIL.test(s.id)), classOf, sampleHeight)
    .filter((r) => r.acc.at(-1) > 40);
}

const TRAIL = /^wb-road-trail-e\d+$/;

function pathLines(splines, classOf, sampleHeight) {
  return splines.filter((s) => s.points.length > 1).map((s) => {
    const points = line(s, sampleHeight);
    return { id: s.id, cls: classOf(s), width: s.points[0].width, points, acc: lengths(points), spline: s };
  });
}

const round = (v) => Array.isArray(v) ? v.map((n) => Number(n.toFixed(3))) : v;
const tidy = (pose) => ({ ...pose, position: round(pose.position), target: round(pose.target) });

/**
 * The network's poses: `overview` (the whole map from the south), `ring` and `ring2` (40 m over the
 * collector at opposite sides, looking along it), `edge` (walking height where a road comes nearest the
 * map edge), `lake` (the road nearest a lake, looking over it) and `fill` (the side of the highest
 * embankment; `natural` is the ground before the roads).
 */
export function networkPoses({ splines, isWater, classOf, sampleHeight, natural, bounds: { min, max }, lakes }) {
  const roads = roadLines(splines, isWater, classOf, sampleHeight), poses = [], missing = [];
  const extent = max[0] - min[0], middle = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2];
  const height = (x, z) => ground(sampleHeight, x, z, 0);
  // World Builder's own opening view, higher: the camera draws to 2,000 m.
  const reach = Math.min(0.8 * extent, 1500), pitch = (60 * Math.PI) / 180, base = height(...middle);
  poses.push({ id: "overview", position: [middle[0], base + reach * Math.sin(pitch), middle[1] + reach * Math.cos(pitch) - 0.04 * extent],
    target: [middle[0], base, middle[1] - 0.04 * extent] });

  const every = (road, step) => Array.from({ length: Math.floor(road.acc.at(-1) / step) + 1 }, (_, i) => ({ road, s: i * step, ...at(road.points, road.acc, i * step) }));
  const samples = roads.flatMap((r) => every(r, 10));
  const ring = samples.filter(({ road }) => road.cls === "collector");
  const extreme = (sign) => ring.reduce((best, p) => (!best || sign * (p.point[0] - p.point[2]) > sign * (best.point[0] - best.point[2]) ? p : best), null);
  for (const [id, sign] of [["ring", -1], ["ring2", 1]]) {
    const p = extreme(sign);
    if (!p) { missing.push(id); continue; }
    poses.push(alongRoad(id, p.road, p.s, sampleHeight, { back: 30, height: 40, ahead: 60 }));
  }

  const edgeGap = ([x, , z]) => Math.min(x - min[0], z - min[1], max[0] - x, max[1] - z);
  const edge = samples.reduce((best, p) => (!best || edgeGap(p.point) < edgeGap(best.point) ? p : best), null);
  if (edge) poses.push({ ...alongRoad("edge", edge.road, edge.s, sampleHeight), edgeGap: Math.round(edgeGap(edge.point)) });
  else missing.push("edge");

  let shore = null;
  for (const p of samples) for (const polygon of lakes) for (const q of polygon) {
    const d = dist2(flat(p.point), q);
    if (!shore || d < shore.d) shore = { d, p, polygon };
  }
  if (shore && shore.d < 150) {
    const { p, polygon } = shore, c = polygon.reduce(([x, z], q) => [x + q[0] / polygon.length, z + q[1] / polygon.length], [0, 0]);
    const len = dist2(flat(p.point), c) || 1, dir = [(c[0] - p.point[0]) / len, (c[1] - p.point[2]) / len];
    const [x, z] = [p.point[0] - dir[0] * 14, p.point[2] - dir[1] * 14];
    poses.push({ id: "lake", road: p.road.id, metres: Math.round(shore.d), position: [x, Math.max(height(x, z), p.point[1]) + 5, z],
      target: [p.point[0] + dir[0] * 30, p.point[1], p.point[2] + dir[1] * 30] });
  } else missing.push("lake");

  const fill = samples.reduce((best, p) => {
    const metres = p.point[1] - (natural(p.point[0], p.point[2]) ?? p.point[1]);
    return !best || metres > best.metres ? { ...p, metres } : best;
  }, null);
  if (fill && fill.metres > 1) {
    // From the side the ground falls to, where the bank is tallest, from under the canopy.
    const side = [-fill.dir[1], fill.dir[0]], off = (sign, d) => [fill.point[0] + sign * side[0] * d, fill.point[2] + sign * side[1] * d];
    const sign = height(...off(1, 15)) < height(...off(-1, 15)) ? 1 : -1, [x, z] = off(sign, 20);
    const from = [x - fill.dir[0] * 12, z - fill.dir[1] * 12];
    poses.push({ id: "fill", road: fill.road.id, fill: Number(fill.metres.toFixed(2)),
      position: [from[0], Math.max(height(...from), fill.point[1]) + 8, from[1]], target: fill.point });
  } else missing.push("fill");
  return { poses: poses.map(tidy), missing };
}

/**
 * Per road class (`collector`, `local`, `street`, `track`), on its longest road: `near-<class>` looks down at the
 * surface from walking height, `car-<class>` is the chase camera. Both stand on an open stretch (off bridges and
 * 25 m from the road's ends, where another road may cross it), the straightest of it.
 */
export function surfacePoses({ splines, isWater, classOf, sampleHeight }) {
  const roads = roadLines(splines, isWater, classOf, sampleHeight), poses = [], missing = [];
  for (const cls of ["collector", "local", "street", "track"]) {
    let best = null;
    for (const r of roads.filter((road) => road.cls === cls)) {
      const total = r.acc.at(-1);
      for (let s = 25; s + 45 <= total; s += 5) {
        // A bridge's segments carry no road mesh.
        if (r.spline.segments.some(({ mesh }, i) => !mesh?.enabled && r.acc[i + 1] > s - 15 && r.acc[i] < s + 45)) continue;
        const a = at(r.points, r.acc, s).dir, b = at(r.points, r.acc, s + 30).dir;
        const score = a[0] * b[0] + a[1] * b[1] + Math.min(total, 400) / 4000;
        if (!best || score > best.score) best = { score, r, s };
      }
    }
    if (!best) { missing.push(`near-${cls}`, `car-${cls}`); continue; }
    poses.push(alongRoad(`near-${cls}`, best.r, best.s, sampleHeight, { ahead: 5, aim: 0 }));
    poses.push(alongRoad(`car-${cls}`, best.r, best.s, sampleHeight, { back: 7, height: 2.6, ahead: 25 }));
  }
  return { poses: poses.map(tidy), missing };
}

/**
 * The generated footpaths' poses, at walking height: `trailhead` (from the road onto a trail),
 * `trail` (the middle of the longest one), `trailsteep` (up its steepest 10 m) and, per kind of natural
 * landmark, the last 20 m to it.
 * `landmarks`: the plan's natural ones, `{ kind, position }`; `heads`: the road nodes trails may leave.
 */
export function trailPoses({ splines, classOf, sampleHeight, landmarks, heads }) {
  const trails = pathLines(splines.filter((s) => TRAIL.test(s.id)), classOf, sampleHeight), poses = [], missing = [];
  const reversed = (r) => { const points = [...r.points].reverse(); return { ...r, points, acc: lengths(points) }; };
  const long = [...trails].sort((a, b) => b.acc.at(-1) - a.acc.at(-1));
  // A trail ends at the road's edge, a road's half width from the node.
  const near = (p, q, reach) => dist2(flat(p), q) < reach;
  let head = null;
  for (const r of long) for (const t of [r, reversed(r)]) if (!head && heads.some((h) => near(t.points[0], h, 8))) head = t;
  if (head) poses.push(alongRoad("trailhead", head, 0, sampleHeight, { back: 5, ahead: 20 }));
  else missing.push("trailhead");
  if (long[0]) poses.push(alongRoad("trail", long[0], long[0].acc.at(-1) / 2, sampleHeight, { ahead: 18 }));
  else missing.push("trail");
  let steep = null;
  for (const r of trails) for (const t of [r, reversed(r)]) for (let s = 0; s + 10 <= t.acc.at(-1); s += 2) {
    const grade = (at(t.points, t.acc, s + 10).point[1] - at(t.points, t.acc, s).point[1]) / 10;
    if (!steep || grade > steep.grade) steep = { grade, t, s };
  }
  if (steep) poses.push({ ...alongRoad("trailsteep", steep.t, steep.s, sampleHeight, { back: 6, ahead: 12 }), grade: Number(steep.grade.toFixed(3)) });
  for (const kind of new Set(landmarks.map((l) => l.kind))) {
    const id = kind.replace(/^.*\./, "");
    const found = landmarks.filter((l) => l.kind === kind).flatMap(({ position }) =>
      long.flatMap((r) => [r, reversed(r)]).filter((t) => near(t.points.at(-1), position, 3)))[0];
    if (!found) { missing.push(id); continue; }
    const length = found.acc.at(-1);
    poses.push(alongRoad(id, found, Math.max(0, length - 20), sampleHeight, { ahead: 20 }));
  }
  return { poses: poses.map(tidy), missing };
}

/**
 * @param {{ splines: any[], isWater: (s: any) => boolean, classOf: (s: any) => string | null,
 *   sampleHeight: (x: number, z: number) => number | null, center: [number, number] | null }} input
 */
export function roadPoses({ splines, isWater, classOf, sampleHeight, center: settlement }) {
  const roads = roadLines(splines, isWater, classOf, sampleHeight);
  const center = settlement ?? [0, 0];
  const water = splines.filter(isWater).map((s) => line(s, sampleHeight));
  const poses = [];
  const missing = [];
  const byLength = [...roads].sort((a, b) => b.acc.at(-1) - a.acc.at(-1));

  // Walk: the road passing closest to the settlement centre, streets and local roads first.
  const prefer = (r) => (r.cls === "street" ? 0 : r.cls === "local" ? 1 : r.cls === null ? 1 : 2);
  const walkRoad = [...roads].sort((a, b) => prefer(a) - prefer(b) || nearestOnRoad(a, center).d - nearestOnRoad(b, center).d)[0];
  if (walkRoad) {
    const { s } = nearestOnRoad(walkRoad, center);
    poses.push(alongRoad("walk", walkRoad, Math.min(Math.max(s, 15), walkRoad.acc.at(-1) - 30), sampleHeight));
  } else missing.push("walk");

  // Vehicle: chase camera on the longest track, else the longest road, 40 % along.
  const vehicleRoad = byLength.find((r) => r.cls === "track") ?? byLength[0];
  let drive = null;
  if (vehicleRoad) {
    const s0 = vehicleRoad.acc.at(-1) * 0.4;
    poses.push(alongRoad("vehicle", vehicleRoad, s0, sampleHeight, { back: 7, height: 2.6, ahead: 25 }));
    // The drive: the same chase camera at 25 m/s for up to 600 m of that road.
    const start = vehicleRoad.acc.at(-1) * 0.15;
    const span = Math.min(600, vehicleRoad.acc.at(-1) * 0.8);
    const frames = [];
    for (let s = 0; s <= span; s += 10) {
      const pose = alongRoad("drive", vehicleRoad, start + s, sampleHeight, { back: 7, height: 2.6, ahead: 25 });
      frames.push({ s, position: pose.position, target: pose.target });
    }
    drive = { road: vehicleRoad.id, metres: span, durationMs: Math.round((span / 25) * 1000), frames };
  } else missing.push("vehicle");

  // Village from 40 m: over the centre from the south-west.
  const cy = ground(sampleHeight, center[0], center[1], 0);
  if (settlement) poses.push({ id: "village", position: [center[0] - 55, cy + 40, center[1] - 55], target: [center[0], cy, center[1]] });

  // Junction: a road end that meets another road; the most arms, then the nearest the centre.
  const meets = [];
  for (const a of roads) {
    for (const end of [a.points[0], a.points.at(-1)]) {
      const arms = roads.filter((b) => b !== a && nearestOnRoad(b, flat(end)).d <= Math.max(a.width, b.width) * 1.5);
      if (arms.length) meets.push({ point: end, arms: arms.length + 1, road: a });
    }
  }
  meets.sort((p, q) => q.arms - p.arms || dist2(flat(p.point), center) - dist2(flat(q.point), center));
  const junction = meets[0];
  if (junction) {
    const r = junction.road;
    const startEnd = dist2(flat(r.points[0]), flat(junction.point)) < 1;
    const { point: from } = at(r.points, r.acc, startEnd ? 16 : r.acc.at(-1) - 16);
    const [x, z] = [from[0], from[2]];
    poses.push({ id: "junction", road: r.id, arms: junction.arms,
      position: [x, ground(sampleHeight, x, z, junction.point[1]) + 6, z], target: junction.point });
  } else missing.push("junction");

  // Slope: the steepest 20 m of any road, looking uphill from its foot.
  let steep = null;
  for (const r of roads) {
    for (let s = 0; s + 20 <= r.acc.at(-1); s += 5) {
      const a = at(r.points, r.acc, s).point, b = at(r.points, r.acc, s + 20).point;
      const grade = Math.abs(b[1] - a[1]) / 20;
      if (!steep || grade > steep.grade) steep = { grade, r, s, up: b[1] > a[1] };
    }
  }
  if (steep && steep.grade > 0.03) {
    const { r, s, up } = steep;
    const pose = up ? alongRoad("slope", r, s - 5, sampleHeight, { ahead: 30 })
      : (() => { // walk the road backwards: stand at the foot, look up.
        const foot = at(r.points, r.acc, s + 25).point, top = at(r.points, r.acc, s - 5).point;
        return { id: "slope", road: r.id, position: lift(foot, EYE), target: lift(top, 1) };
      })();
    poses.push({ ...pose, grade: Number(steep.grade.toFixed(3)) });
  } else missing.push("slope");

  // River crossing: where a road meets a water course, seen from 30 m along the water.
  let crossing = null;
  for (const r of roads) for (const w of water) {
    for (let i = 1; i < r.points.length && !crossing; i++) for (let j = 1; j < w.length && !crossing; j++) {
      const hit = cross(flat(r.points[i - 1]), flat(r.points[i]), flat(w[j - 1]), flat(w[j]));
      if (hit) {
        const p = r.points[i - 1].map((v, k) => v + (r.points[i][k] - v) * hit.t);
        const len = dist2(flat(w[j - 1]), flat(w[j])) || 1;
        const dir = [(w[j][0] - w[j - 1][0]) / len, (w[j][2] - w[j - 1][2]) / len];
        const roadAt = r.spline.points[i - 1].position[1];
        crossing = { r, p: [p[0], Math.max(p[1], roadAt), p[2]], dir };
      }
    }
  }
  if (crossing) {
    const { r, p, dir } = crossing;
    const [x, z] = [p[0] - dir[0] * 30, p[2] - dir[1] * 30];
    poses.push({ id: "river", road: r.id, position: [x, Math.max(ground(sampleHeight, x, z, p[1]), p[1]) + 6, z], target: p });
  } else missing.push("river");

  return {
    roads: roads.map((r) => ({ id: r.id, class: r.cls, width: r.width, metres: Math.round(r.acc.at(-1)) })),
    poses: poses.map(tidy), missing,
    drive: drive && { ...drive, frames: drive.frames.map(tidy) },
  };
}
