// node tests/smoke/pri/pathSheet.mjs [--sizes=2km,1km,4km] [--seeds=2]
//   [--landforms=hills,island] [--covers=forest,meadow] [--settlements=village,hamlet]
//   [--no-png] [--out=<dir>] [--briefs=<saved random briefs>]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { planLandmarks } from "../../../src/engine/worldbuilder/landmarkSites.ts";
import { planPathNetwork } from "../../../src/engine/worldbuilder/pathNetwork.ts";
import { LANDFORMS, oceanWorldSizeSupported } from "../../../src/engine/worldbuilder/randomWorld.ts";
import { resolveRoadClass } from "../../../src/engine/worldbuilder/roadClass.ts";
import { line } from "../../../src/engine/worldbuilder/settlementNetwork.ts";
import { REPO_ROOT } from "../renderPaths.ts";
import { document, drawMap, legend, networkBrief, networkWorld, percent, stroke, terrain as shading } from "./networkSheet.mjs";
import { checkPaths } from "./pathCheck.ts";

const { values } = parseArgs({ options: {
  ...Object.fromEntries(["out", "sizes", "landforms", "seeds", "covers", "settlements", "briefs"].map(k => [k, { type: "string" }])),
  "no-png": { type: "boolean" },
} });
const out = resolve(values.out ?? join(REPO_ROOT, ".forge-cache", "pri", "paths"));
await mkdir(out, { recursive: true });
const sizes = (values.sizes ?? "2km,1km,4km").split(",");
const covers = (values.covers ?? "forest,meadow").split(",");
const places = values.settlements !== undefined ? [values.settlements.split(",").filter(Boolean)] : [[], ["village", "hamlet"]];
const forms = values.landforms?.split(",") ?? LANDFORMS;
const sheets = [], rows = [], skipped = [];
const ink = "#85174d";
const backgrounds = new Map();

function overlay(graph, landmarks, settlements, scale) {
  return (point, path) => {
    const trails = graph.edges.filter(e => e.roadClass === "path").map(e => path(line(graph, e)));
    const positions = landmarks.map(l => point(l.at));
    const labels = settlements.map(s => {
      const [x, y] = point(s.at);
      return { start: x - 32, end: x + 32, mid: y - s.radius * scale - 9 };
    });
    const marks = landmarks.map(({ id, kind, facingDeg }, i) => {
      const [x, y] = positions[i];
      const width = kind.length * 7.4 + 20;
      const slots = [0, -15, 15, -28, 28].flatMap(dy => [false, true].map(left => {
        const start = x + (left ? -width - 8 : 8);
        return { left, dy, start, end: start + width, mid: y + dy };
      }));
      const place = slots.find(s => s.start > 4 && s.end < 636
        && labels.every(l => l.start > s.end || s.start > l.end || Math.abs(l.mid - s.mid) > 16)
        && positions.every(([u, v]) => u < s.start - 6 || u > s.end + 6 || Math.abs(v - s.mid) > 13)) ?? slots[0];
      labels.push(place);
      const { left, dy } = place;
      const arrow = facingDeg === undefined ? "" :
        `<path d="M-5 -7 L0 -19 L5 -7Z" transform="rotate(${facingDeg})" fill="${ink}" stroke="white"/>`;
      return `<g transform="translate(${x} ${y})">${arrow}
        <circle r="5" stroke="white" stroke-width="2" fill="${ink}"/>
        <text x="${left ? -8 : 8}" y="${4 + dy}" text-anchor="${left ? "end" : "start"}"
          fill="#501032" stroke="#fffdf1" stroke-width="3.5" paint-order="stroke"
          font-family="system-ui" font-weight="700" font-size="12">${id.slice(9)} ${kind}</text></g>`;
    });
    return trails.map(p => stroke(p, "#fff9e1", 3.6) + stroke(p, ink, 2.4, "4 4")).join("") + marks.join("");
  };
}

async function plan(size, landform, cover, settlements, seed) {
  const key = [size, seed, cover, Number(!!settlements.length), landform].join("-");
  const input = values.briefs ? JSON.parse(await readFile(join(values.briefs, key + ".json"), "utf8"))
    : networkBrief(size, landform, seed, cover, settlements, landform === "island" ? 0 : 1, { paths: false });
  const world = networkWorld(input);
  const { bounds, band, land, terrain, rivers, lines, nodes } = world;
  const { lakes, ocean } = terrain;
  const q = { bounds, band, land: { ...land, shore: ocean?.distance }, lakes, rivers, seed, landform, cover,
    graph: { nodes, edges: lines.map(({ id, from, to, roadClass, points }) => ({ id, from, to, roadClass, guide: points.slice(1, -1) })) },
    settlements: world.settlements.map(s => ({ at: s.at, core: s.radius })), limits: resolveRoadClass(null, "path") };
  const start = performance.now();
  const landmarks = planLandmarks(q);
  const request = { ...q, landmarks };
  const result = planPathNetwork(request);
  const ms = performance.now() - start;
  const { decks, ...stats } = checkPaths(request, result);
  const row = { size, landform, seed, cover, settlements: settlements.length, ...stats, ms };
  rows.push(row);
  const { km, loop, peak, issues } = row;
  if (issues.length) process.exitCode = 1;
  console.log(key, landmarks.length, km.toFixed(2), percent(loop), peak.toFixed(1), Math.round(ms), issues.join(", "));
  const ground = JSON.stringify({ ...input.raw, roads: undefined, settlements: undefined });
  if (!backgrounds.has(ground)) {
    const masked = { ...land, lake: (x, z) => lakes.some(l => x >= l.min[0] && x <= l.max[0]
      && z >= l.min[1] && z <= l.max[1]) ? land.lake(x, z) : Infinity };
    backgrounds.set(ground, shading(masked, ocean, world.min, world.width, world.height));
  }
  const map = drawMap({ ...world, ocean, decks, background: backgrounds.get(ground), nodes: result.graph.nodes },
    overlay(result.graph, landmarks, world.settlements, 640 / Math.max(world.width, world.height)));
  return `<figure>${map}<figcaption><strong>Seed ${seed}</strong> · ${landmarks.length} sites · ${km.toFixed(2)} km on foot
    · ${percent(loop)} in loops · max ${peak.toFixed(1)}° · ${Math.round(ms)} ms<p>${issues.join(", ")}</p></figcaption></figure>`;
}

for (const size of sizes) for (const form of forms) {
  if (["coast", "island"].includes(form) && !oceanWorldSizeSupported(size, form)) {
    skipped.push(`${form} ${size} exceeds the Ocean terrain budget`);
    continue;
  }
  const seeds = values.seeds?.split(",").map(Number) ?? (size === "2km" ? [1, 2, 3, 4] : [2]);
  for (const cover of covers) for (const settlements of places) {
    const name = [form, size, cover, settlements.join("-") || "unsettled"].join("-");
    const figures = [];
    for (const seed of seeds) figures.push(await plan(size, form, cover, settlements, seed));
    const html = `<section class="sheet"><h2>${form} · ${size} · ${cover} · ${settlements.join(" + ") || "no settlements"}</h2>
      ${legend.replace("</div>", `<span style="color:${ink}">┅ footpath &nbsp; ● landmark</span></div>`)}
      <div class="maps">${figures.join("")}</div></section>`;
    sheets.push({ name, html });
  }
}
const table = rows.map(({ issues, baseline, km, peak, steep, ms, loop, ...rest }) => ({ ...rest,
  km: km.toFixed(2), loops: percent(loop), peak: peak.toFixed(2), steep: percent(steep), ms: Math.round(ms), issues: issues.join(", ") }));
console.table(table);
console.log(skipped);
await writeFile(join(out, "paths.json"), JSON.stringify({ rows, skipped }, null, 2) + "\n");
const metrics = `<table><tr>${Object.keys(table[0]).map(k => `<th>${k}</th>`).join("")}</tr>
  ${table.map(row => `<tr>${Object.values(row).map(v => `<td>${v}</td>`).join("")}</tr>`).join("")}</table>`;
const title = "World Builder walking routes";
await writeFile(join(out, "index.html"), document(title, `<main><h1>${title}</h1><p>${skipped.join(", ")}</p>
  ${sheets.map(s => `<div class="preview">${s.html}</div>`).join("")}${metrics}</main>`));
if (!values["no-png"]) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 2640, height: 830 } });
    for (const { name, html } of sheets) {
      await page.setContent(document(name, html));
      await page.locator(".sheet").screenshot({ path: join(out, name + ".png") });
    }
  } finally {
    await browser.close();
  }
}
