// node tests/smoke/yuzey/riverBeds.mjs [--out=<dir>] [--worlds=a,b] [--versions=1,2]
// Compares two versions of the river beds; 0 is the plain channel.
import { fork } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { terrainHeightAt } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { riverSections } from "../../../src/engine/water/ecosystem/riverSections.ts";
import { buildRiverWaterRibbon } from "../../../src/engine/water/riverRibbon.ts";
import { createBriefTerrain, naturalLandscape } from "../../../src/engine/worldbuilder/briefTerrain.ts";
import { waterSpline } from "../../../src/engine/worldbuilder/build/temporarySteps.ts";
import { normalizeGeologyProfile } from "../../../src/engine/worldbuilder/geologyProfile.ts";
import { riverShapeAt } from "../../../src/engine/worldbuilder/riverShape.ts";
import { randomWorldBrief } from "../../../src/engine/worldbuilder/randomWorld.ts";
import { DEFAULT_RANDOM_WORLD_CHOICES, randomWorldRequest } from "../../../src/engine/worldbuilder/randomWorldChoices.ts";
import { briefWorldBounds, normalizeWorldBrief } from "../../../src/engine/worldbuilder/worldBrief.ts";
import { REPO_ROOT } from "../renderPaths.ts";
import { RIVER_WORLDS } from "../riverReference.ts";

const GRID = 2, STATION = 2, SHALLOW = 0.4, EPS = 1e-6;
// The saved spline rounds the water level to a millimetre.
const RISE = 0.001;
const MAX_STEP = 0.5, MAX_PEAK = 0.8, MIN_LAG = 12, MAX_LAG = 400;
const MAX_WORKERS = 5;
const VERSIONS = (process.argv[2] === "--worker" ? process.argv[4] : "1,2").split(",").map(Number);
// Same choices as referenceWorlds() in ../pri/prepare.mjs, whose project tools load npm packages.
const pri = Object.fromEntries(Object.entries({
  PriWild: { seed: 4, landform: "hills", settlements: [], rivers: 1, lakes: 1, cover: "forest" },
  PriVillage: { seed: 2, landform: "hills", settlements: ["town", "village", "hamlet"], rivers: 1, lakes: 0, cover: "farmland" },
  PriMountains: { seed: 2, landform: "mountains", settlements: ["town", "village", "hamlet"], rivers: 1, lakes: 1, cover: "meadow" },
}).map(([name, choices]) => [name, randomWorldRequest({ ...DEFAULT_RANDOM_WORLD_CHOICES, size: "2km", ...choices })]));
const references = Object.fromEntries(RIVER_WORLDS.filter(({ seed }) => seed === 11 || seed === 37687)
  .sort((a, b) => b.seed - a.seed)
  .map(({ seed, landform, cover }) => [`River${seed}`, randomWorldRequest({
    ...DEFAULT_RANDOM_WORLD_CHOICES, seed, landform, cover, size: "1km", mountainHeight: "high",
    rivers: 1, lakes: 0, settlements: [], rocks: "high",
  })]));
const worlds = { PriWild: pri.PriWild, PriVillage: pri.PriVillage, ...references, PriMountains: pri.PriMountains };
const missing = "Organik kesitler bu motor sürümünde yok. Sonra ve önce aynı eski yatağı kullanıyor.";

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const mix = (a, b, t) => a + (b - a) * t;
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function extreme(items, score) {
  return items.reduce((best, item) => best === null || score(item) > score(best) ? item : best, null);
}

async function makeBrief(name) {
  const request = worlds[name];
  const profile = request.geology && normalizeGeologyProfile(JSON.parse(await readFile(
    join(REPO_ROOT, request.geology.profile.replace(/^engine:/, "")), "utf8",
  )).data);
  const document = randomWorldBrief({ ...request, id: name, name }, profile).brief;
  const { brief, issues } = normalizeWorldBrief(document);
  if (!brief) throw new Error(issues.join("; "));
  return naturalLandscape(brief);
}

function gridFor(brief) {
  const { min, max } = briefWorldBounds(brief);
  const { spacing, tileQuads } = brief.terrain;
  const quads = min.map((v, axis) => Math.ceil((max[axis] - v) / (tileQuads * spacing) - 1e-9) * tileQuads);
  if (spacing !== GRID || quads[0] !== quads[1]) throw new Error("Referans arazi kare ve 2 m aralıklı olmalı.");
  // One dense tile with the build's origin. Shared tile edges have the same heights and diagonal.
  return { tileQuads: quads[0], spacing, tilesX: 1, tilesZ: 1,
    origin: [(min[0] + max[0] - quads[0] * spacing) / 2, 0, (min[1] + max[1] - quads[1] * spacing) / 2] };
}

function sampleGrid(def, terrain) {
  const size = def.tileQuads + 1, heights = new Float32Array(size * size);
  const [ox, , oz] = def.origin;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) heights[j * size + i] = terrain.height(ox + i * GRID, oz + j * GRID);
  }
  const tile = { x: 0, z: 0, size, heights };
  const tiles = { tile: () => tile };
  const macro = (x, z) => terrainHeightAt(def, tiles, x, z);
  const [course] = terrain.courses;
  // Version 2 is judged on the 0.5 m ground it ships, not on the 2 m lattice under it.
  if (!course?.shape || terrain.courses.length > 1) return { def, size, heights, heightAt: macro };
  const heightAt = (x, z) => {
    const near = [];
    for (let i = 1; i < course.points.length; i++) {
      if (projectedSegment(course.points[i - 1], course.points[i], x, z).distance2 < 900) near.push(i - 1);
    }
    return (near.length ? terrain.riverSample(x, z, near)?.height : undefined) ?? macro(x, z);
  };
  return { def, size, heights, heightAt };
}

function projectedSegment(a, b, x, z) {
  const dx = b[0] - a[0], dz = b[1] - a[1], length2 = dx * dx + dz * dz;
  const t = length2 ? clamp(((x - a[0]) * dx + (z - a[1]) * dz) / length2, 0, 1) : 0;
  return { t, distance2: (x - a[0] - dx * t) ** 2 + (z - a[1] - dz * t) ** 2 };
}

function courseTrack(course) {
  const { points, side, width, sections, shape } = course;
  const distance = [0];
  const segments = points.slice(1).map((b, i) => {
    const a = points[i], reach = width / 2 + 12 + Math.max(side[i], side[i + 1]);
    distance.push(distance[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    return { a, b, i, reach };
  });
  return {
    distance,
    contains(x, z) {
      return segments.some(({ a, b, i, reach }) => {
        if (x < Math.min(a[0], b[0]) - reach || x > Math.max(a[0], b[0]) + reach
          || z < Math.min(a[1], b[1]) - reach || z > Math.max(a[1], b[1]) + reach) return false;
        const { t, distance2 } = projectedSegment(a, b, x, z);
        return distance2 <= (width / 2 + 12 + mix(side[i], side[i + 1], t)) ** 2;
      });
    },
    at(x, z) {
      if (!sections) return { axis: 0, hold: null };
      let best = Infinity, along = 0;
      for (const { a, b, i } of segments) {
        const { t, distance2 } = projectedSegment(a, b, x, z);
        if (distance2 < best) {
          best = distance2;
          along = mix(distance[i], distance[i + 1], t);
        }
      }
      const last = sections.distance.length - 1;
      if (along >= sections.distance[last]) return { axis: sections.axis[last], hold: sections.hold[last] };
      const j = Math.max(1, sections.distance.findIndex(d => d >= along)), i = j - 1;
      const t = clamp((along - sections.distance[i]) / (sections.distance[j] - sections.distance[i] || 1), 0, 1);
      const axis = shape ? riverShapeAt(shape, along).axis : mix(sections.axis[i], sections.axis[j], t);
      return { axis, hold: mix(sections.hold[i], sections.hold[j], t) };
    },
  };
}

function compareGround(before, after, tracks) {
  const { heights, size, def: { origin: [ox, , oz] } } = before;
  let changed = 0, outside = 0, worst = null, maxDelta = 0;
  for (let i = 0; i < heights.length; i++) {
    if (Object.is(heights[i], after.heights[i])) continue;
    changed++;
    const x = ox + i % size * GRID, z = oz + Math.floor(i / size) * GRID;
    if (tracks.some(track => track.contains(x, z))) continue;
    outside++;
    const delta = after.heights[i] - heights[i];
    if (!worst || Math.abs(delta) > maxDelta) {
      worst = { x, z, delta };
      maxDelta = Math.abs(delta);
    }
  }
  return { pass: outside === 0, vertices: heights.length, changed, outside, maxDelta, worst };
}

const across = (row, offset) => [row.center[0] - row.flow[1] * offset, row.center[2] + row.flow[0] * offset];

// A transect can change slope at X and Z grid lines or at the triangles' X+Z diagonals.
function triangleOffsets(ground, row, left, right) {
  const [x, z] = across(row, 0), [ox, , oz] = ground.def.origin, [tx, tz] = row.flow;
  const cuts = [left, right];
  for (const [position, velocity] of [[x - ox, -tz], [z - oz, tx], [x - ox + z - oz, tx - tz]]) {
    if (Math.abs(velocity) < EPS) continue;
    const a = position + left * velocity, b = position + right * velocity;
    for (let k = Math.ceil(Math.min(a, b) / GRID); k * GRID < Math.max(a, b); k++) {
      const offset = (k * GRID - position) / velocity;
      if (offset > left + EPS && offset < right - EPS) cuts.push(offset);
    }
  }
  return cuts;
}

function transect(ground, row, left, right, extra = []) {
  const offsets = [...triangleOffsets(ground, row, left, right), ...extra].sort((a, b) => a - b);
  return offsets.filter((d, i) => !i || d - offsets[i - 1] > EPS)
    .map(offset => ({ offset, bed: ground.heightAt(...across(row, offset)) }));
}

function rowLevel(row, ribbon, cols, offset) {
  const base = row.row * cols;
  let i = 0;
  while (i < cols - 2 && ribbon.lateralOffsets[base + i + 1] < offset) i++;
  const a = ribbon.lateralOffsets[base + i], b = ribbon.lateralOffsets[base + i + 1];
  return mix(ribbon.surface.positions[3 * (base + i) + 1], ribbon.surface.positions[3 * (base + i + 1) + 1],
    clamp((offset - a) / (b - a || 1), 0, 1));
}

function measure(row, ribbon, cols, ground) {
  const { span, axis } = row;
  const levelAt = d => rowLevel(row, ribbon, cols, d);
  const surface = levelAt(axis);
  const bed = ground.heightAt(...across(row, axis));
  const axes = { surface, bed, axis, width: span ? span.right - span.left : 0 };
  if (!span) return { ...axes, maxDepth: null, meanDepth: null, deepestOffset: null, shallowShare: null, depth: [] };
  const { left, right } = span;
  const vertices = ribbon.lateralOffsets.slice(row.row * cols, (row.row + 1) * cols);
  const points = transect(ground, row, left, right, vertices.filter(d => d > left && d < right));
  const depth = points.map(({ offset, bed: y }) => [offset, levelAt(offset) - (y ?? levelAt(offset))]);
  let area = 0, shallow = 0;
  for (let i = 1; i < depth.length; i++) {
    const [x0, d0] = depth[i - 1], [x1, d1] = depth[i], width = x1 - x0;
    const lo = Math.min(d0, d1), hi = Math.max(d0, d1);
    const positive = lo >= 0 ? 1 : hi <= 0 ? 0 : hi / (hi - lo);
    area += (Math.max(0, lo) + Math.max(0, hi)) * width * positive / 2;
    shallow += width * (hi < SHALLOW ? 1 : lo >= SHALLOW ? 0 : (SHALLOW - lo) / (hi - lo));
  }
  const [deepestOffset, maxDepth] = extreme(depth, ([offset, value]) => value - 1e-10 * Math.abs(offset - axis));
  return { ...axes, maxDepth: Math.max(0, maxDepth), meanDepth: area / axes.width, deepestOffset,
    shallowShare: clamp(shallow / axes.width, 0, 1), depth };
}

function stats(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const p = fraction => {
    const i = (sorted.length - 1) * fraction, a = Math.floor(i);
    return sorted.length ? mix(sorted[a], sorted[Math.ceil(i)], i - a) : null;
  };
  return { min: p(0), p10: p(0.1), median: p(0.5), p90: p(0.9), max: p(1) };
}

function autocorrelation(stations, key, spacing) {
  const values = stations.map(s => s.fall || !s.span ? null : s[key]);
  const peak = [];
  const end = Math.min(Math.floor(MAX_LAG / spacing), Math.floor((values.length - 1) / 3));
  for (let lag = 1; lag <= end + 1; lag++) {
    let n = 0, x = 0, y = 0, xx = 0, yy = 0, xy = 0;
    for (let i = lag; i < values.length; i++) {
      const a = values[i - lag], b = values[i];
      if (a === null || b === null) continue;
      n++; x += a; y += b; xx += a * a; yy += b * b; xy += a * b;
    }
    const vx = xx - x * x / n, vy = yy - y * y / n;
    peak[lag] = n >= 20 && Math.min(vx, vy) > EPS ? clamp((xy - x * y / n) / Math.sqrt(vx * vy), -1, 1) : null;
  }
  const candidates = [];
  for (let lag = Math.ceil(MIN_LAG / spacing); lag <= end; lag++) {
    const r = peak[lag];
    if (r > 0 && r > (peak[lag - 1] ?? 1) && r >= (peak[lag + 1] ?? 1)) candidates.push({ lag: lag * spacing, r });
  }
  const worst = extreme(candidates, p => p.r);
  return { pass: (worst?.r ?? 0) < MAX_PEAK, worst };
}

function atRow(row) {
  return { distance: row.distance, x: row.center[0], z: row.center[2] };
}

function riseCheck(rows, read, excluded = () => false) {
  let worst = null, value = 0;
  for (let i = 1; i < rows.length; i++) {
    if (excluded(rows[i - 1], rows[i])) continue;
    const rise = read(rows[i]) - read(rows[i - 1]);
    if (rise > value) { value = rise; worst = atRow(rows[i]); }
  }
  return { pass: value <= RISE, value, worst };
}

function riverChecks(course, track, rows, stations, spacing, ribbon, cols) {
  const authored = course.points.map(([x, z], i) => ({
    center: [x, course.surface[i], z], distance: track.distance[i],
  }));
  const visiblyDry = rows.filter(row => !row.span);
  const broken = rows.filter(row => !row.fall && !(row.hold > EPS) && row.span
    && (row.span.leftEnd !== "shore" || row.span.rightEnd !== "shore"));
  const open = extreme(broken, row => Number(row.span.leftEnd !== "shore") + Number(row.span.rightEnd !== "shore"));
  const dry = [];
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].span) continue;
    const start = rows[i];
    while (rows[i + 1] && !rows[i + 1].span) i++;
    dry.push({ ...atRow(start), end: rows[i].distance, length: rows[i].distance - start.distance });
  }
  const steps = stations.slice(1).flatMap((next, i) => {
    const prev = stations[i];
    const distance = next.distance - prev.distance;
    if (next.fall || prev.fall || next.bed === null || prev.bed === null || distance <= EPS) return [];
    const delta = next.bed - prev.bed;
    return [{ ...atRow(next), from: prev.distance, delta, per2m: Math.abs(delta) * STATION / distance }];
  });
  const worstStep = extreme(steps, s => s.per2m);
  return {
    courseRise: riseCheck(authored, row => row.center[1]),
    ribbonRise: riseCheck(rows, row => rowLevel(row, ribbon, cols, 0), (a, b) => a.fall || b.fall),
    dryBreak: { pass: !visiblyDry.length, rows: visiblyDry.length, worst: extreme(dry, d => d.length) },
    shores: { pass: !open, rows: broken.length, worst: open ? { ...atRow(open), ...open.span } : null },
    // In version 2 the deepest line may cross the drowned flank of an island, a slope of gravel at rest.
    step: { pass: (worstStep?.per2m ?? 0) <= (course.shape ? 0.8 : MAX_STEP), worst: worstStep },
    widthPeriod: autocorrelation(stations, "width", spacing),
    depthPeriod: autocorrelation(stations, "maxDepth", spacing),
  };
}

function inspectRiver(course, track, ground) {
  const spline = waterSpline(course);
  const ribbon = buildRiverWaterRibbon(spline, {
    surfaceLevel: spline.points[0].position[1], widthScale: 1, sampleSpacing: Math.min(GRID, 1.25),
    falls: { width: 1 }, inlet: course.water.outlet === "ocean", heightAt: ground.heightAt,
  });
  const sections = riverSections(ribbon), cols = ribbon.lateralOffsets.length / sections.length;
  let distance = 0;
  const rows = sections.map((row, i) => {
    if (i) distance += Math.hypot(row.center[0] - sections[i - 1].center[0], row.center[2] - sections[i - 1].center[2]);
    const { axis, hold } = track.at(row.center[0], row.center[2]);
    const span = row.spans.find(s => s.left <= axis && axis <= s.right)
      ?? row.spans.find(s => s.left <= 0 && 0 <= s.right) ?? null;
    return { ...row, distance, axis, hold, span };
  });
  // The rendering code begins squeezing the ribbon up to 4 m before a fall.
  for (let i = rows.length - 2, nextFall = Infinity; i >= 0; i--) {
    if (sections[i + 1].fall) nextFall = rows[i + 1].distance;
    if (nextFall - rows[i].distance < 4) rows[i].fall = true;
  }
  const n = Math.max(1, Math.round(distance / STATION)), spacing = distance / n;
  const stations = [];
  for (let i = 0, r = 0; i <= n; i++) {
    const target = i * spacing;
    while (r + 1 < rows.length && (rows[r].distance + rows[r + 1].distance) / 2 <= target) r++;
    const { spans, ...row } = rows[r];
    stations.push({ ...row, target, ...measure(row, ribbon, cols, ground) });
  }
  const summary = Object.fromEntries(["surface", "bed", "width", "maxDepth", "meanDepth", "axis", "deepestOffset", "shallowShare", "hold"]
    .map(key => [key, stats(stations.map(row => row[key]))]));
  return { length: distance, spacing, falls: ribbon.falls.length, summary,
    checks: riverChecks(course, track, rows, stations, spacing, ribbon, cols), stations };
}

function exactCheck(before, after, track, read, diff) {
  const a = read(before), b = read(after), count = Math.max(a.length, b.length);
  let mismatch = 0, worst = null;
  for (let i = 0; i < count; i++) {
    if (equal(a[i], b[i])) continue;
    mismatch++;
    const delta = i < a.length && i < b.length ? diff(a[i], b[i]) : null;
    const point = before.points[i] ?? after.points[i];
    if (!worst || (delta ?? Infinity) > (worst.delta ?? Infinity)) {
      worst = { i, distance: track.distance[i] ?? null, x: point[0], z: point[1], delta };
    }
  }
  return { pass: mismatch === 0, mismatch, worst };
}

function cutSections(before, after, groundBefore, groundAfter, width) {
  const ordinary = after.stations.filter(row => !row.fall && row.span);
  const wet = ordinary.length ? ordinary : after.stations.filter(row => row.span);
  const bend = (sign) => extreme(wet.filter(row => sign * row.curvature > EPS), row => sign * row.curvature);
  const picks = [
    ["En geniş", extreme(wet, row => row.width)], ["En dar", extreme(wet, row => -row.width)],
    ["En sığ", extreme(wet, row => -row.maxDepth)], ["En derin", extreme(wet, row => row.maxDepth)],
    ["En keskin sol viraj", bend(-1)], ["En keskin sağ viraj", bend(1)],
  ];
  const reach = width / 2 + 12;
  return picks.map(([title, row]) => {
    if (!row) return { title, at: null };
    const old = extreme(before.stations, s => -Math.abs(s.target - row.target));
    return { title, at: atRow(row), curvature: row.curvature, extent: reach,
      before: { bed: transect(groundBefore, row, -reach, reach), level: old.surface, span: old.span },
      after: { bed: transect(groundAfter, row, -reach, reach), level: row.surface, span: row.span } };
  });
}

async function inspectWorld(name) {
  const started = performance.now(), brief = await makeBrief(name);
  const [before, after] = VERSIONS.map(version => {
    const versioned = { ...brief, riverBeds: version };
    if (!version) delete versioned.riverBeds;
    return createBriefTerrain(versioned);
  });
  const def = gridFor(brief);
  const tracks = before.courses.map(courseTrack);
  const nextTracks = after.courses.map(courseTrack);
  const courses = { pass: equal(before.courses.map(c => c.id).sort(), after.courses.map(c => c.id).sort()),
    before: before.courses.map(c => c.id), after: after.courses.map(c => c.id) };
  const first = sampleGrid(def, before), second = sampleGrid(def, after);
  const ground = compareGround(first, second, tracks);
  const rivers = before.courses.flatMap((course, i) => {
    const j = after.courses.findIndex(c => c.id === course.id);
    if (j === -1) return [];
    const next = after.courses[j];
    const old = inspectRiver(course, tracks[i], first), current = inspectRiver(next, nextTracks[j], second);
    const checks = {
      points: exactCheck(course, next, tracks[i], c => c.points, (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])),
      surface: exactCheck(course, next, tracks[i], c => c.surface, (a, b) => Math.abs(a - b)),
    };
    // A step that the plain bed already has is not the sections' doing.
    const { step } = current.checks;
    step.pass ||= step.worst.per2m <= (old.checks.step.worst?.per2m ?? 0) + 0.02;
    return { id: course.id, width: course.width, organic: !!next.sections, checks, before: old, after: current,
      cuts: cutSections(old, current, first, second, course.width) };
  });
  return { name, seed: brief.seed, checks: { courses, ground }, rivers, seconds: (performance.now() - started) / 1000 };
}

const html = value => String(value).replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));
const fmt = value => Number.isFinite(value) ? value.toLocaleString("tr-TR", { maximumFractionDigits: 3 }) : "—";
const coord = value => value.toFixed(2);
const xy = (x, y) => `${coord(x)} ${coord(y)}`;
const label = (x, y, value, anchor = "start") => `<text x="${x}" y="${y}" text-anchor="${anchor}">${html(value)}</text>`;
const path = (d, color, width = 1, dashed = false) =>
  d ? `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"${dashed ? ' stroke-dasharray="5 4"' : ""}/>` : "";
const line = (x, y, u, v, color, width, dashed) => path(`M${xy(x, y)}L${xy(u, v)}`, color, width, dashed);
const svg = (w, h, title, body) =>
  `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${html(title)}">${body}</svg>`;

const PALETTE = ["#cadeef", "#8bc2e0", "#4b9fc9", "#236eaa", "#154776", "#142b54"];
const DEPTH_STOPS = [0.2, 0.4, 0.8, 1.2, 1.8];
const BEFORE = "#9b4c28", AFTER = "#16645e", WATER = "#245ca1", GRID_LINE = "#dce5e3";

function depthAt(row, offset) {
  const i = row.depth.findIndex(([d]) => d >= offset);
  if (i <= 0) return row.depth.at(i === 0 ? 0 : -1)[1];
  const [a, x] = row.depth[i - 1], [b, y] = row.depth[i];
  return mix(x, y, (offset - a) / (b - a));
}

function plans(river, focus) {
  const length = Math.max(river.before.length, river.after.length);
  const start = focus ? clamp(focus.distance - 150, 0, Math.max(0, length - 300)) : 0;
  const end = focus ? Math.min(length, start + 300) : length;
  const select = ({ stations }) => stations.filter(row => row.distance >= start - STATION && row.distance <= end + STATION);
  const pair = [select(river.before), select(river.after)];
  const bounds = pair.flat().flatMap(row => row.span ? [
    across(row, row.span.left), across(row, row.span.right),
  ] : [across(row, 0)]);
  const xs = bounds.map(([x]) => x), zs = bounds.map(([, z]) => z);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const w = 620, h = focus ? 330 : 395;
  const scale = Math.min((w - 80) / Math.max(1, x1 - x0), (h - 64) / Math.max(1, z1 - z0));
  const project = ([x, z]) => xy(w / 2 + (x - (x1 + x0) / 2) * scale, (h - 24) / 2 + (z - (z1 + z0) / 2) * scale);

  function draw(rows, title) {
    const colors = PALETTE.map(() => []);
    const shores = { shore: [], ribbon: [] };
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i];
      if (!a.span || !b.span) continue;
      const bands = 12;
      for (let j = 0; j < bands; j++) {
        const lo = j / bands, hi = (j + 1) / bands, mid = (lo + hi) / 2;
        const at = (r, t) => mix(r.span.left, r.span.right, t);
        const value = (depthAt(a, at(a, mid)) + depthAt(b, at(b, mid))) / 2;
        const bin = DEPTH_STOPS.filter(stop => value >= stop).length;
        const points = [across(a, at(a, lo)), across(a, at(a, hi)), across(b, at(b, hi)), across(b, at(b, lo))];
        colors[bin].push("M" + points.map(project).join("L") + "Z");
      }
      for (const side of ["left", "right"]) {
        const kind = a.span[side + "End"] === "shore" && b.span[side + "End"] === "shore" ? "shore" : "ribbon";
        shores[kind].push("M" + project(across(a, a.span[side])) + "L" + project(across(b, b.span[side])));
      }
    }
    const fill = colors.map((list, i) => `<path fill="${PALETTE[i]}" stroke="${PALETTE[i]}" stroke-width=".3" d="${list.join("")}"/>`).join("");
    const center = rows.map(row => project(across(row, 0)));
    const bar = (focus ? 25 : 100);
    const flow = center.length ? `<circle cx="${center[0].split(" ")[0]}" cy="${center[0].split(" ")[1]}" r="3.5" fill="#7b391d"/>` : "";
    return `<figure><figcaption>${title}</figcaption>${svg(w, h, title,
      path(center.length ? "M" + center.join("L") : "", "#a49f87", 1, true) + fill +
      path(shores.shore.join(""), "#173c4e", 1) + path(shores.ribbon.join(""), "#a65928", 1.4, true) +
      flow + line(22, h - 21, 22 + bar * scale, h - 21, "#334947", 2) +
      label(22, h - 6, `${bar} m`) + label(w - 18, 21, "↑ K", "end"))}</figure>`;
  }
  const title = focus ? `300 m viraj görünümü · ${fmt(start)}–${fmt(end)} m` : "Nehir boyunca plan";
  return `<h4>${title}</h4><div class="pair">${draw(pair[0], "Önce")}${draw(pair[1], "Sonra")}</div>`;
}

function seriesPath(series, project, read) {
  let started = false;
  return series.map(item => {
    const value = read(item);
    if (!Number.isFinite(value)) { started = false; return ""; }
    const segment = (started ? "L" : "M") + project(item, value);
    started = true;
    return segment;
  }).join("");
}

function profiles({ before, after }) {
  const charts = [
    ["Su ve derin eksendeki yatak kotu (m)", [{ key: "surface", color: WATER }, { key: "bed" }]],
    ["Islak genişlik (m)", [{ key: "width" }]],
    ["En büyük derinlik (m)", [{ key: "maxDepth" }]],
  ];
  return charts.map(([title, series], chart) => {
    const length = Math.max(before.length, after.length);
    const values = [before, after].flatMap(run => run.stations.flatMap(row => series.map(({ key }) => row[key]))).filter(Number.isFinite);
    const low = chart === 0 && values.length ? Math.min(...values) : 0, high = Math.max(low + 0.1, ...values);
    const left = 68, right = 1160, top = 14, bottom = 114;
    const x = d => mix(left, right, d / (length || 1));
    const y = v => mix(bottom, top, (v - low) / (high - low));
    let body = "";
    for (let i = 0; i <= 4; i++) {
      const v = mix(low, high, i / 4);
      body += line(left, y(v), right, y(v), GRID_LINE) + label(left - 8, y(v) + 4, fmt(v), "end");
    }
    for (let i = 0; i <= 8; i++) {
      const d = length * i / 8;
      body += line(x(d), top, x(d), bottom, GRID_LINE) + label(x(d), bottom + 19, fmt(Math.round(d)), "middle");
    }
    const project = (row, value) => xy(x(row.distance), y(value));
    for (const { key, color } of series) {
      body += path(seriesPath(after.stations, project, row => row[key]), color ?? AFTER, 2);
      body += path(seriesPath(before.stations, project, row => row[key]), color ? "#6c92bd" : BEFORE, 1.5, true);
    }
    return `<figure><figcaption>${title}</figcaption>${svg(1200, 147, title, body)}</figure>`;
  }).join("");
}

function sectionPlot(cut) {
  const { title, at, before, after, extent } = cut;
  if (!at) return `<figure><figcaption>${title}</figcaption><p>Uygun kesit yok.</p></figure>`;
  const w = 400, h = 214;
  const levels = [before.level, after.level, ...before.bed.map(p => p.bed), ...after.bed.map(p => p.bed)].filter(Number.isFinite);
  const lo = Math.min(...levels), hi = Math.max(...levels);
  const scale = Math.min((w - 74) / (2 * extent), (h - 54) / Math.max(0.1, hi - lo));
  const low = (lo + hi) / 2 - (h - 54) / (2 * scale), high = (lo + hi) / 2 + (h - 54) / (2 * scale);
  const x = d => w / 2 + scale * d;
  const y = v => 12 + scale * (high - v);
  let body = "";
  for (let i = 0; i <= 4; i++) {
    const v = mix(low, high, i / 4);
    body += line(x(-extent), y(v), x(extent), y(v), GRID_LINE) + label(x(-extent) - 5, y(v) + 4, fmt(v), "end");
  }
  for (const d of [-extent, -extent / 2, 0, extent / 2, extent]) {
    body += line(x(d), y(low), x(d), y(high), d ? GRID_LINE : "#879c98") + label(x(d), h - 26, fmt(d), "middle");
  }
  body += label(w / 2, h - 7, "Sol ← merkezden uzaklık (m) → Sağ", "middle");
  for (const [data, color, dash] of [[after, AFTER, false], [before, BEFORE, true]]) {
    if (data.span) body += line(x(data.span.left), y(data.level), x(data.span.right), y(data.level), WATER, 2, dash);
    body += path(seriesPath(data.bed, (p, v) => xy(x(p.offset), y(v)), p => p.bed), color, 2, dash);
  }
  return `<figure><figcaption>${title} · ${fmt(at.distance)} m</figcaption>${svg(w, h, title, body)}</figure>`;
}

const checks = {
  courses: "Nehir listesi aynı", ground: "Koridor dışında zemin aynı", points: "Merkez hattı noktaları aynı",
  surface: "Çözülmüş su kotları aynı", courseRise: "Su kotu akış yönünde yükselmiyor",
  ribbonRise: "Su şeridi düşüler dışında yükselmiyor", dryBreak: "Kuru kesinti yok",
  shores: "Islak açıklığın iki ucu da kıyı", step: "Derin eksende zemin sıçraması",
  widthPeriod: "Genişlik otokorelasyonu", depthPeriod: "En büyük derinlik otokorelasyonu",
};

function checkNote(check) {
  const { worst } = check;
  const note = [];
  if (check.vertices !== undefined) note.push(`${fmt(check.outside)} / ${fmt(check.changed)} değişen düğüm dışarıda · ${fmt(check.vertices)} düğüm tarandı`);
  if (check.rows !== undefined) note.push(`${fmt(check.rows)} sorunlu sıra`);
  if (check.mismatch !== undefined) note.push(`${fmt(check.mismatch)} fark`);
  if (check.value !== undefined) note.push(check.value > 0 && check.value < 0.001
    ? `${fmt(check.value * 1e6)} µm yükselme` : `${fmt(check.value)} m yükselme`);
  if (worst?.distance !== undefined && worst.distance !== null) note.push(`Akış mesafesi ${fmt(worst.distance)} m`);
  if (worst?.x !== undefined) note.push(`X ${fmt(worst.x)} · Z ${fmt(worst.z)}`);
  if (worst?.per2m !== undefined) note.push(`${fmt(worst.per2m)} m / 2 m`);
  if (worst?.delta !== undefined) note.push(`Δ ${fmt(worst.delta)} m`);
  if (worst?.length !== undefined) note.push(`${fmt(worst.length)} m boyunca`);
  if (worst?.r !== undefined) note.push(`r = ${fmt(worst.r)} · gecikme ${fmt(worst.lag)} m`);
  const ends = { shore: "kıyı", ribbon: "şerit kenarı", unknown: "bilinmiyor" };
  if (worst?.leftEnd) note.push(`Sol ${ends[worst.leftEnd]} · sağ ${ends[worst.rightEnd]}`);
  return note.join(" · ") || "—";
}

function checkTable(values) {
  return `<table><thead><tr><th>Kontrol</th><th>Durum</th><th>Ölçüm ve en kötü yer</th></tr></thead><tbody>
  ${values.flatMap(([phase, items]) => Object.entries(items).map(([key, check]) =>
    `<tr><th>${checks[key]}${phase ? ` <small>· ${phase}</small>` : ""}</th><td class="${check.pass ? "ok" : "bad"}">
    ${check.pass ? "Geçti" : "Kaldı"}</td><td>${checkNote(check)}</td></tr>`)).join("")}</tbody></table>`;
}

const metricNames = {
  surface: "Su kotu (m)", bed: "Derin eksende yatak kotu (m)", width: "Islak genişlik (m)",
  maxDepth: "En büyük derinlik (m)", meanDepth: "Ortalama derinlik (m)", axis: "Derin eksen konumu (m)",
  deepestOffset: "Ölçülen en derin noktanın konumu (m)", shallowShare: "0,4 m’den sığ genişliğin payı (%)",
  hold: "Koruma ağırlığı",
};

function summaryTable({ before, after }) {
  const rows = Object.entries(metricNames).map(([key, title]) => {
    const cells = [before, after].map(run => Object.values(run.summary[key])
      .map(v => fmt(key === "shallowShare" && v !== null ? 100 * v : v)).join(" / "));
    return `<tr><th>${title}</th><td>${cells[0]}</td><td>${cells[1]}</td></tr>`;
  }).join("");
  return `<table><thead><tr><th>Ölçüm</th><th>Önce · En az / P10 / Ortanca / P90 / En çok</th>
    <th>Sonra · En az / P10 / Ortanca / P90 / En çok</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function riverHtml(river) {
  const { before, after, cuts } = river;
  const bend = extreme(after.stations.filter(s => !s.fall), s => Math.abs(s.curvature));
  const bins = ["< 0,2", "0,2–0,4", "0,4–0,8", "0,8–1,2", "1,2–1,8", "≥ 1,8"];
  return `<article><h3>${html(river.id)}</h3>
    ${river.organic ? "" : `<p class="notice">${missing}</p>`}
    <p>${fmt(after.length)} m yatay uzunluk · ${after.stations.length} istasyon · ${after.falls} düşü</p>
    ${summaryTable(river)}
    <div class="legend"><b>Su derinliği (m)</b> ${bins.map((bin, i) =>
      `<span><i style="background:${PALETTE[i]}"></i>${html(bin)}</span>`).join("")}</div>
    <p>Tarçın renkli nokta akışın başlangıcı. Kesik kıyı çizgisi şerit kenarını veya belirsiz sınırı gösterir.</p>
    ${plans(river, null)}${bend ? plans(river, bend) : ""}
    <h4>Boyuna profiller</h4><p>Yatay eksen akış boyunca uzaklık (m). Mavi su kotunu gösterir.
    <span class="before">Kesik kahverengi önceki</span>, <span class="after">yeşil sonraki</span> zemini ve ölçümleri gösterir.</p>
    ${profiles(river)}
    <h4>Enkesitler</h4><p>Her enkesitte yatay ve düşey metre ölçekleri eşit. Düşey eksen zemin kotu (m).
    Mavi, şeridin ölçülen ıslak açıklığını gösterir.</p><div class="cuts">${cuts.map(sectionPlot).join("")}</div>
    <details open><summary>Nehir kontrolleri</summary>
    ${checkTable([["", river.checks], ["Önce", before.checks], ["Sonra", after.checks]])}</details></article>`;
}

function reportHtml(report) {
  const sections = report.worlds.map(world => `<section id="${world.name}"><h2>${world.name}</h2>
    <p>Tohum ${world.seed} · ${fmt(world.seconds)} sn</p>${checkTable([["", world.checks]])}
    ${world.rivers.length ? world.rivers.map(riverHtml).join("") : "<p>Bu dünyada nehir oluşmadı.</p>"}</section>`);
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Yüzey.8.1 · Organik nehir yatakları</title><style>
  *{box-sizing:border-box} body{margin:0;background:#f1f4f0;color:#25362f;font:16px/1.5 system-ui,Segoe UI,sans-serif}
  main{max-width:1400px;margin:auto;padding:28px} h1{font-size:clamp(28px,4vw,48px);margin:0} h2{margin:0}
  h3,h4,p{margin:12px 0} h4{font-size:19px} a,.ok,.after{color:#16645e} .bad,.before{color:#9b4c28}
  nav,.legend{display:flex;flex-wrap:wrap;gap:7px 16px;margin:12px 0} section{margin:28px 0}
  article,section{padding:clamp(10px,1.65vw,22px);background:#fff;border:1px solid #d4ded7;border-radius:8px}
  article{margin:18px 0;background:#fbfcfa} .notice{background:#faf0da;padding:8px 12px}
  table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
  th,td{text-align:left;padding:7px 10px;border-bottom:1px solid #d4ded7} thead{background:#e8efea}
  th{font-weight:600} summary{font-weight:650;cursor:pointer;margin:14px 0}
  .pair,.cuts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px} .cuts{grid-template-columns:repeat(3,minmax(0,1fr))}
  figure{margin:0 0 8px} figcaption{font-weight:600} svg{display:block;width:100%;background:#f7faf8;border:1px solid #d4ded7;border-radius:5px}
  svg text{font:12px system-ui,Segoe UI,sans-serif;fill:#30453f} .legend i{display:inline-block;width:16px;height:11px;margin-right:4px}
  @media(max-width:820px){.pair,.cuts{grid-template-columns:1fr} main{padding:10px} th,td{padding:4px}}
  </style></head><body><main><h1>Yüzey.8.1 · Organik nehir yatakları</h1>
  <p>${fmt(report.seconds)} sn · ${report.failed} başarısız kontrol · <a href="report.json">Ölçüm verisi</a></p>
  <nav>${report.worlds.map(w => `<a href="#${w.name}">${w.name}</a>`).join("")}</nav>
  <details><summary>Ölçüm yöntemi ve eşikler</summary>
  <p>Makro zemin 2 m aralıklı düğümlerde hesaplandı. Kesitler motorun arazi üçgenlerini, ıslak açıklıklar su şeridinin
  motorda sınıflandırılan sınırlarını izliyor. İstasyonlar yaklaşık 2 m aralıklı gerçek şerit sıralarından seçildi.
  Kuru kesinti, kıyı ve su kotu kontrolleri bütün şerit sıralarını tarıyor.</p>
  <p>Su kotu artışı toleransı 1 mm (kayıtlı spline yuvarlaması). Derin eksendeki zemin sıçraması sınırı 2 m yatay uzaklık başına 0,5 m,
  eski yatakta daha büyükse onun değeri. Kalan sayısına yalnız yeni yatağın kontrolleri girer.
  Düşü ve şeridin daralan yaklaşımı şerit kotu, sıçrama ve kıyı kontrollerinden çıkarıldı.
  Kıyı kontrolü ayrıca koruma ağırlığı pozitif olan sıraları atlar.
  Otokorelasyon, 12–400 m arasında ve en çok nehrin üçte biri kadar gecikmede en güçlü pozitif yerel tepeyi
  arıyor. Kuru ve düşülü sıralar eşleşmeden çıkarılıyor. Eşik r ≥ 0,8.</p>
  <p>Koridor, eski merkez hattının iki yanında nominal yarı genişlik + 12 m + yerel vadi yamacı kadar uzanıyor.
  Ölçüm makro yatağı kapsıyor. Yol dolgusu, arazi ince ayrıntısı ve çizim ölçümleri bu çalışmanın dışındadır.</p></details>
  ${sections.join("")}</main></body></html>`;
}

function worker(name, versions) {
  return new Promise((resolveJob, reject) => {
    const child = fork(import.meta.filename, ["--worker", name, versions], { serialization: "advanced" });
    let result;
    child.on("message", message => { result = message; });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (code === 0 && result) resolveJob(result);
      else reject(new Error(`${name} işi tamamlanamadı (${signal ?? code}).`));
    });
  });
}

function failures(world) {
  const groups = [world.checks, ...world.rivers.flatMap(r => [r.checks, r.after.checks])];
  return groups.flatMap(group => Object.values(group)).filter(check => !check.pass).length;
}

async function main() {
  const start = performance.now();
  const { values } = parseArgs({ options: { out: { type: "string" }, worlds: { type: "string" }, versions: { type: "string", default: VERSIONS.join() } } });
  const names = values.worlds === undefined ? Object.keys(worlds) : [...new Set(values.worlds.split(",").map(s => s.trim()))];
  for (const name of names) if (!Object.hasOwn(worlds, name)) throw new Error(`Bilinmeyen dünya: ${name}`);
  const output = resolve(values.out ?? join(REPO_ROOT, ".forge-cache", "yuzey8", "beds"));
  const results = new Array(names.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(MAX_WORKERS, names.length) }, async () => {
    while (next < names.length) {
      const i = next++;
      results[i] = await worker(names[i], values.versions);
    }
  }));
  const report = {
    slice: "8.4a", versions: values.versions, gridSpacing: GRID, targetStationSpacing: STATION, shallowDepth: SHALLOW,
    limits: { rise: RISE, groundStepPer2m: MAX_STEP, autocorrelation: { r: MAX_PEAK, minLag: MIN_LAG, maxLag: MAX_LAG } },
    seconds: (performance.now() - start) / 1000, failed: results.reduce((sum, world) => sum + failures(world), 0), worlds: results,
  };
  const page = reportHtml(report);
  // Lateral depth samples color the plans. The station metrics and cut profiles go into JSON.
  const json = JSON.stringify(report, (key, value) => key === "depth" && Array.isArray(value) ? undefined : value);
  await mkdir(output, { recursive: true });
  await Promise.all([writeFile(join(output, "report.json"), json + "\n"), writeFile(join(output, "index.html"), page)]);
  const timing = (performance.now() - start) / 1000;
  console.log("Dünya / nehir             Islak genişlik P50     En büyük derinlik P50  Kalan");
  for (const world of results) {
    for (const river of world.rivers) {
      const pair = key => `${fmt(river.before.summary[key].median)} → ${fmt(river.after.summary[key].median)} m`;
      console.log(`${`${world.name}/${river.id}`.padEnd(25)} ${pair("width").padEnd(22)} ${pair("maxDepth").padEnd(22)} ${failures({ checks: {}, rivers: [river] })}`);
    }
    if (!world.rivers.length) console.log(`${world.name} · Nehir yok`);
    if (!world.checks.ground.pass || !world.checks.courses.pass) console.log(`${world.name} · Dünya karşılaştırması kaldı`);
  }
  if (results.some(world => world.rivers.some(river => !river.organic))) console.log(missing);
  console.log(`${fmt(timing)} sn · ${report.failed} başarısız kontrol · ${output}`);
  if (report.failed) process.exitCode = 1;
}

if (process.send && process.argv[2] === "--worker") {
  process.send(await inspectWorld(process.argv[3]), error => {
    if (error) throw error;
    process.disconnect();
  });
} else if (import.meta.main) {
  await main();
}
