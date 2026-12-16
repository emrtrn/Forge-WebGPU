// node tests/smoke/pri/networkSheet.mjs [--out=<dir>] [--sizes=1km,2km]
//   [--landforms=plain,hills,mountains,valley,island,coast] [--seeds=1,2,3] [--cover=<name>]
//   [--settlements=town,village,hamlet] [--dry-islands] [--no-png]
// Plan maps of the road networks and settlements the World Builder window would write.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { crc32, deflateSync } from "node:zlib";
import { bridgeRoute } from "../../../src/engine/worldbuilder/bridges.ts";
import { GEOLOGY_PROFILES, normalizeGeologyProfile } from "../../../src/engine/worldbuilder/geologyProfile.ts";
import { COVERS, LANDFORMS, WORLD_SIZES, randomWorldBrief } from "../../../src/engine/worldbuilder/randomWorld.ts";
import { planningCore } from "../../../src/engine/worldbuilder/macroRelief.ts";
import { DEFAULT_RANDOM_WORLD_CHOICES, randomWorldRequest } from "../../../src/engine/worldbuilder/randomWorldChoices.ts";
import { roadEdgeBand } from "../../../src/engine/worldbuilder/roadNetwork.ts";
import { checkRoadNetwork, roadNetworkIssues } from "../../../src/engine/worldbuilder/roadNetworkCheck.ts";
import { siteLandscape } from "../../../src/engine/worldbuilder/settlementSite.ts";
import { briefToWorld, briefWorldBounds, normalizeWorldBrief } from "../../../src/engine/worldbuilder/worldBrief.ts";
import { REPO_ROOT } from "../renderPaths.ts";

const geologyProfile = normalizeGeologyProfile(JSON.parse(await readFile(join(REPO_ROOT, GEOLOGY_PROFILES.granite.slice(7)), "utf8")).data);
const classes = ["collector", "local", "track", "path"];
const grid = 320, side = 640;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const percent = value => `${(100 * value).toFixed(1)}%`;
const detour = ({ detour }) => detour ? `${detour.ratio.toFixed(2)}×` : "—";

function terrainPng(rows) {
  // RGB scanlines, each with a zero PNG filter byte.
  const header = Buffer.alloc(13);
  header.writeUInt32BE(grid, 0);
  header.writeUInt32BE(grid, 4);
  header.set([8, 2], 8);
  const chunk = (name, data) => {
    const bytes = Buffer.concat([Buffer.from(name), data]), frame = Buffer.alloc(bytes.length + 8);
    frame.writeUInt32BE(data.length);
    bytes.copy(frame, 4);
    frame.writeUInt32BE(crc32(bytes), frame.length - 4);
    return frame;
  };
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}

function terrain(land, ocean, [x0, z0], width, height) {
  const dx = width / grid, dz = height / grid, stride = grid * 3 + 1;
  const heights = new Float64Array(grid ** 2), water = new Uint8Array(heights.length);
  const pixels = Buffer.alloc(stride * grid);
  let low = Infinity, high = -Infinity;
  for (let z = 0; z < grid; z++) for (let x = 0; x < grid; x++) {
    const wx = x0 + (x + .5) * dx, wz = z0 + (z + .5) * dz, i = z * grid + x;
    const h = heights[i] = land.height(wx, wz);
    water[i] = (ocean?.distance(wx, wz) ?? Infinity) <= 0 || land.lake(wx, wz) === 0;
    if (!water[i]) {
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
  }
  const range = Math.max(1, high - low);
  const target = Math.max(1, range / 13), decade = 10 ** Math.floor(Math.log10(target));
  const interval = decade * [1, 2, 5, 10].find(n => n * decade >= target);
  for (let z = 0; z < grid; z++) for (let x = 0; x < grid; x++) {
    const i = z * grid + x, pixel = z * stride + 1 + 3 * x;
    if (water[i]) {
      pixels.set([101, 155, 186], pixel);
      continue;
    }
    const h = heights[i], east = (heights[i + (x < grid - 1)] - heights[i - (x > 0)]) / 2;
    const south = (heights[i + (z < grid - 1) * grid] - heights[i - (z > 0) * grid]) / 2;
    const sx = east / dx, sz = south / dz;
    const light = (.56 * sx + .56 * sz + .61) / Math.hypot(sx, sz, 1);
    const grade = Math.hypot(east, south);
    // Estimate distance to the nearest contour in grid pixels and fade crowded lines.
    const gap = Math.abs(h - Math.round(h / interval) * interval);
    const contour = grade > .001 ? clamp(.9 - gap / grade, 0, .9) * clamp(2 - 8 * grade / interval, 0, 1) : 0;
    const shade = (.64 + .36 * clamp(light / .61, 0, 1.35)) * (1 - .24 * contour);
    const tint = (h - low) / range;
    pixels.set([161 + 67 * tint, 178 + 33 * tint, 139 + 55 * tint].map(c => clamp(Math.round(c * shade), 0, 255)), pixel);
  }
  return { image: terrainPng(pixels), interval };
}

export function networkBrief(size, landform, seed, cover, settlementTypes, lakes = 1, options = {}) {
  const choices = randomWorldRequest({ ...DEFAULT_RANDOM_WORLD_CHOICES, size, landform, seed, settlements: settlementTypes,
    rivers: landform === "island" ? 0 : 1, lakes, ...(cover ? { cover } : {}) });
  const start = performance.now();
  const { brief: raw, notes } = randomWorldBrief({ ...choices, ...options, id: "test", name: "Test" }, geologyProfile);
  const planningMs = performance.now() - start;
  return { choices, raw, notes, planningMs };
}

export function networkWorld({ choices, raw, notes, planningMs }) {
  const { brief, issues: briefIssues } = normalizeWorldBrief(raw);
  assert(brief, briefIssues.join(", "));
  const bounds = briefWorldBounds(brief), site = siteLandscape(brief, geologyProfile), { terrain } = site, band = roadEdgeBand(bounds);
  const land = { ...site, height: terrain.height };
  const rivers = terrain.courses.map(({ points, width }) => ({ points, halfWidth: width / 2 }));
  const nodes = brief.roads.nodes.map(node => ({ id: node.id, at: briefToWorld(brief, node.at) }));
  const at = new Map(nodes.map(node => [node.id, node.at]));
  const lines = brief.roads.edges.map(edge => ({ ...edge,
    points: [at.get(edge.from), ...(edge.corridor ?? []).map(p => briefToWorld(brief, p)), at.get(edge.to)] }));
  const settlements = brief.settlements.map(s => ({ type: s.type, at: briefToWorld(brief, s.center), radius: planningCore(s) }));
  const landmarks = brief.landmarks.map(l => ({ id: l.id, at: briefToWorld(brief, l.at), radius: 1 }));
  const { min, max } = bounds, width = max[0] - min[0], height = max[1] - min[1];
  return { choices, notes, planningMs, bounds, land, rivers, nodes, lines, settlements, landmarks, min, width, height, band, terrain };
}

function plan(size, landform, seed, cover, settlementTypes, lakes) {
  const { choices, notes, planningMs, bounds, land, rivers, nodes, lines, settlements, landmarks, min, width, height, band, terrain } =
    networkWorld(networkBrief(size, landform, seed, cover, settlementTypes, lakes));
  let total = 0, collector = 0, west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
  for (const { roadClass, points } of lines) for (const [i, [x, z]] of points.entries()) {
    const length = i === 0 ? 0 : Math.hypot(x - points[i - 1][0], z - points[i - 1][1]);
    total += length;
    if (roadClass !== "collector") continue;
    collector += length;
    west = Math.min(west, x); east = Math.max(east, x);
    north = Math.min(north, z); south = Math.max(south, z);
  }
  const report = checkRoadNetwork({ bounds, band, nodes, edges: lines, purposes: [...settlements, ...landmarks] });
  const collectorShare = total ? collector / total : 0;
  const ringExtent = collector ? (east - west) * (south - north) / ((width - 2 * band) * (height - 2 * band)) : 0;
  return { row: { choices, report, issues: roadNetworkIssues(report), notes, planningMs, collectorShare, ringExtent },
    map: drawMap({ land, ocean: terrain.ocean, rivers, nodes, lines, settlements, min, width, height, band }) };
}

const waterColor = "#659bba", trackColor = "#603a28", collectorColor = "#ff9b36", casing = "#302d29";
const roadStyle = {
  collector: [[casing, 7], [collectorColor, 4.5]],
  local: [[casing, 5], ["#fffef6", 2.6]],
  track: [[trackColor, 2, "5 4"]],
  path: [["#fff9e1", 3], ["#85174d", 1.8, "3 3"]],
};
const stroke = (points, color, width, dash) => `<polyline points="${points}" fill="none" stroke="${color}"
  stroke-width="${width}" ${dash ? `stroke-dasharray="${dash}"` : ""} stroke-linejoin="round" stroke-linecap="round"/>`;
const dot = (x, z) => `<circle cx="${x}" cy="${z}" r="2.5" fill="#272522" stroke="#fffef6" stroke-width=".8"/>`;
const svg = (width, height, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"
  viewBox="0 0 ${width} ${height}">${body}</svg>`;

export function drawMap({ land, ocean, rivers, nodes, lines, settlements, min, width, height, band, decks, background }, overlay = () => "") {
  const scale = side / Math.max(width, height), w = width * scale, h = height * scale;
  const left = (side - w) / 2, top = (side - h) / 2, inset = band * scale;
  const point = ([x, z]) => [left + (x - min[0]) * scale, top + (z - min[1]) * scale];
  const path = points => points.map(at => point(at).map(n => n.toFixed(2)).join(",")).join(" ");
  const { image, interval } = background ?? terrain(land, ocean, min, width, height);
  const base = `<image x="${left}" y="${top}" width="${w}" height="${h}" preserveAspectRatio="none"
    href="data:image/png;base64,${image}"/>`;
  const water = rivers.map(r => stroke(path(r.points), waterColor, Math.max(2, 2 * r.halfWidth * scale))).join("");
  const inner = `M${left + inset} ${top + inset}h${w - 2 * inset}v${h - 2 * inset}h${2 * inset - w}Z`;
  const bandShape = `<path d="M${left} ${top}h${w}v${h}h${-w}Z ${inner}" fill="#272e38" opacity=".19" fill-rule="evenodd"/>
    <path d="${inner}" fill="none" stroke="#faf4dc" stroke-width="2" opacity=".75"/>
    <path d="${inner}" fill="none" stroke="#424951" stroke-width="1.4" stroke-dasharray="5 4"/>`;
  const roads = ["path", "track", "local", "collector"].map(cls => {
    const paths = lines.filter(line => line.roadClass === cls).map(line => path(line.points));
    return roadStyle[cls].flatMap(style => paths.map(p => stroke(p, ...style))).join("");
  }).join("");
  const crossings = decks ? decks.map(points => stroke(path(points), "#131311", 3.3)).join("") : lines.map(({ id, points }) => {
    const bridge = bridgeRoute(points, rivers, land.height, id);
    return bridge.spans.map(({ start }) => stroke(path(bridge.points.slice(start, start + 2)), "#131311", 3.3)).join("");
  }).join("");
  const places = settlements.map(({ type, at, radius }) => {
    const [x, y] = point(at);
    return `<circle cx="${x}" cy="${y}" r="${radius * scale}" fill="#fff" fill-opacity=".28" stroke="#a3201a" stroke-width="1.6"/>
      <text x="${x}" y="${y - radius * scale - 4}" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="700" font-size="13"
        fill="#272522" stroke="#faf7ed" stroke-width="3" paint-order="stroke">${type}</text>`;
  }).join("");
  const bar = 200 * scale;
  const key = `<g fill="#272522" font-family="system-ui, sans-serif" font-weight="650" font-size="12">
    <rect x="13" y="13" width="29" height="46" rx="3" fill="#faf7ed"/><text x="27.5" y="29" text-anchor="middle">N</text>
    <path d="M27.5 34l-5 14 5-4 5 4Z"/>
    <rect x="13" y="590" width="${Math.max(bar + 20, 128)}" height="37" rx="3" fill="#faf7ed"/>
    <text x="23" y="605">200 m</text><path d="M23 611v6h${bar}v-6" fill="none" stroke="#272522" stroke-width="2"/>
    <rect x="489" y="603" width="138" height="24" rx="3" fill="#faf7ed"/>
    <text x="617" y="619" text-anchor="end">${interval} m contours</text></g>`;
  return svg(side, side, base + water + bandShape + roads + crossings + nodes.map(n => dot(...point(n.at))).join("") + places + overlay(point, path) + key);
}

const sample = (style, label) => `<span>${svg(27, 14, style)}${label}</span>`;
const legend = `<div class="legend">${classes.map(cls => sample(roadStyle[cls]
  .map(style => stroke("3,7 24,7", ...style)).join(""), cls)).join("")}
  ${sample(stroke("3,7 24,7", waterColor, 6), "water")}
  ${sample(stroke("3,7 24,7", "#424951", 1.4, "5 4"), "edge band")}
  ${sample(dot(13, 7), "node")}${sample(stroke("7,7 20,7", "#131311", 3.3), "river crossing")}</div>`;
const styles = `
  *{box-sizing:border-box}body{margin:0;background:#ece9df;color:#262820;font:15px system-ui,sans-serif}
  h1,h2,p,figure{margin:0}h1{font-size:28px}h2{font-size:21px}svg,img{display:block}
  .sheet{width:max-content;background:#faf7ed;padding:16px}.maps{display:flex;gap:12px}
  .legend,.legend span{display:flex;align-items:center;gap:6px}.legend{gap:18px;margin:9px 0 12px;font-size:13px}
  figure{width:640px;overflow-wrap:anywhere}figcaption{padding:9px 3px 0;font-size:14px}
  figcaption p{margin-top:4px}figcaption ul{margin:5px 0 0;padding-left:17px;font-size:12px}
  main{padding:20px}.preview,.table{overflow:auto;margin:14px 0 22px}
  table{border-collapse:collapse;background:#faf7ed}td,th{text-align:left;vertical-align:top;border:1px solid #d2cdbf;padding:8px}
  th{white-space:nowrap}td pre{margin:0;font:12px ui-monospace,monospace}td details{margin-top:4px}td ul{margin:0;padding-left:18px}
`;
const document = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${styles}</style>${body}</html>`;
const list = values => values.length ? `<ul>${values.map(s => `<li>${escape(s)}</li>`).join("")}</ul>` : "";
const lengths = report => classes.map(cls => `${cls} ${(report.lengthKm[cls] ?? 0).toFixed(2)} km`).join(" · ");

function sheet(name, worlds) {
  return `<section class="sheet"><h2>${name}</h2>${legend}<div class="maps">${worlds.map(({ row, map }) =>
    `<figure>${map}<figcaption><strong>Seed ${row.choices.seed}</strong> · ${lengths(row.report)}
      <p>${row.report.densityKmPerKm2.toFixed(2)} km/km² · detour ${detour(row.report)} · ${row.issues.length} issues
      · ring share ${percent(row.collectorShare)} · ring extent ${percent(row.ringExtent)}</p>${list(row.notes)}</figcaption></figure>`).join("")}</div></section>`;
}

function index(sheets, rows, png) {
  const columns = ["Choices", "Road network report", "Issues", "Notes", "Ring share", "Ring extent", "Brief (ms)"];
  const details = (label, data) => `<details><summary>${label}</summary><pre>${escape(JSON.stringify(data, null, 2))}</pre></details>`;
  const body = rows.map(({ choices, report, issues, notes, collectorShare, ringExtent, planningMs }) => `<tr>
    <td>${choices.landform} · ${choices.size} · seed ${choices.seed}${details("All choices", choices)}</td>
    <td>${lengths(report)}<br>${report.totalKm} km total · ${report.densityKmPerKm2} km/km² · detour ${detour(report)}
    ${details("Full report", report)}</td><td>${issues.length}${list(issues)}</td><td>${list(notes)}</td>
    <td>${percent(collectorShare)}${details("Ratio", collectorShare)}</td><td>${percent(ringExtent)}${details("Ratio", ringExtent)}</td>
    <td>${planningMs.toFixed(2)}${details("Raw time", planningMs)}</td></tr>`).join("");
  return document("World Builder road networks", `<main><h1>World Builder road networks</h1>
    ${sheets.map(({ name, html }) => `<div class="preview">${png ? `<img src="${name}.png" alt="${name} road network contact sheet">` : html}</div>`).join("")}
    <h2>Network metrics</h2><div class="table"><table><thead><tr>${columns.map(c => `<th>${c}</th>`).join("")}
    </tr></thead><tbody>${body}</tbody></table></div></main>`);
}

export { document, legend, stroke, percent, terrain };

if (import.meta.main) await main();

async function main() {
const { values } = parseArgs({ options: { out: { type: "string" }, sizes: { type: "string" },
  landforms: { type: "string" }, seeds: { type: "string" }, cover: { type: "string" }, settlements: { type: "string" },
  "dry-islands": { type: "boolean" }, "no-png": { type: "boolean" } } });
const sizes = (values.sizes ?? "1km,2km").split(","), landforms = values.landforms?.split(",") ?? LANDFORMS;
const seeds = (values.seeds ?? "1,2,3").split(",").map(s => /^\d+$/.test(s) ? Number(s) : NaN);
assert(sizes.every(s => Object.hasOwn(WORLD_SIZES, s)), "Unknown world size");
assert(landforms.every(f => LANDFORMS.includes(f)), "Unknown landform");
assert(seeds.every(s => Number.isInteger(s) && s >= 0 && s <= 0xffffffff), "Seeds must be uint32 integers");
assert(values.cover === undefined || Object.hasOwn(COVERS, values.cover), "Unknown cover");
const out = resolve(values.out ?? join(REPO_ROOT, ".forge-cache", "pri", "network"));
const sheets = [], rows = [];
for (const landform of landforms) for (const size of sizes) {
  const name = `${landform}-${size}`, worlds = seeds.map(seed => plan(size, landform, seed, values.cover,
    values.settlements?.split(",").filter(Boolean) ?? [], landform === "island" && values["dry-islands"] ? 0 : 1));
  sheets.push({ name, html: sheet(name, worlds) });
  rows.push(...worlds.map(({ row }) => row));
  console.log(name, `${worlds.length} worlds`);
}
await mkdir(out, { recursive: true });
await writeFile(join(out, "network.json"), JSON.stringify(rows, null, 2) + "\n");
let png = false;
try {
  if (!values["no-png"]) {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 20 + seeds.length * 652, height: 860 } });
      for (const { name, html } of sheets) {
        await page.setContent(document(name, html));
        await page.locator(".sheet").screenshot({ path: join(out, `${name}.png`) });
      }
      png = true;
    } finally {
      await browser.close();
    }
  }
} catch (error) {
  console.error("PNG capture failed. The HTML includes inline maps. Use --no-png to skip Chrome.", error);
  process.exitCode = 1;
} finally {
  await writeFile(join(out, "index.html"), index(sheets, rows, png));
}
console.log(out);
}
