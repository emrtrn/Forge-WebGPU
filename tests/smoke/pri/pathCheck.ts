/** Independent measurements of the finished polylines, shared by Vitest and the contact sheet. */
import { bridgeRoute } from "../../../src/engine/worldbuilder/bridges.ts";
import { sourceDistance } from "../../../src/engine/worldbuilder/field.ts";
import type { WorldPoint } from "../../../src/engine/worldbuilder/normalize.ts";
import type { PathNetworkRequest, PlannedPaths } from "../../../src/engine/worldbuilder/pathNetwork.ts";
import { checkRoadNetwork, roadNetworkIssues } from "../../../src/engine/worldbuilder/roadNetworkCheck.ts";
import { length } from "../../../src/engine/worldbuilder/roadNetworkGraph.ts";
import { distance, mix } from "../../../src/engine/worldbuilder/roadNetworkGrid.ts";
import { circumradius } from "../../../src/engine/worldbuilder/route.ts";
import { line } from "../../../src/engine/worldbuilder/settlementNetwork.ts";

export function checkPaths(q: PathNetworkRequest, { graph, notes }: PlannedPaths) {
  const { land, bounds, band, landmarks, settlements, rivers, limits } = q;
  const purposes = [...landmarks.map(l => ({ at: l.at, radius: 0 })), ...settlements.map(s => ({ at: s.at, radius: s.core }))];
  const edges = graph.edges.map(e => ({ ...e, points: line(graph, e) }));
  const original = q.graph.edges.map(e => ({ ...e, points: line(q.graph, e) }));
  const before = checkRoadNetwork({ bounds, band, purposes, nodes: q.graph.nodes, edges: original });
  const baseline = roadNetworkIssues(before);
  const report = checkRoadNetwork({ bounds, band, purposes, nodes: graph.nodes, edges });
  // A trail can turn one of two existing dead ends into a junction.
  // Compare individual ids before grouping issues for display.
  const added = (now: string[], old: string[]) => now.filter(id => !old.includes(id));
  const issues = new Set([...notes, ...roadNetworkIssues({
    ...report,
    components: report.components > before.components ? report.components : 1,
    bandEdges: added(report.bandEdges, before.bandEdges),
    borderEnds: added(report.borderEnds, before.borderEnds),
    purposelessEnds: added(report.purposelessEnds, before.purposelessEnds),
    mainCutEdges: added(report.mainCutEdges, before.mainCutEdges),
    crossings: report.crossings.filter(c => !before.crossings.some(b => b.first === c.first && b.second === c.second)),
  }).filter(issue => !baseline.includes(issue))]);
  const roads = edges.filter(e => e.roadClass !== "path"), paths = edges.filter(e => e.roadClass === "path");
  const decks = original.flatMap(e => {
    // A long course can have thousands of legs. Keep only those close
    // enough to contribute to the deck, even at a glancing crossing.
    const nearby = rivers.flatMap(({ points, halfWidth }) => {
      const parts: { points: WorldPoint[]; halfWidth: number }[] = [];
      let part: WorldPoint[] | undefined;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!, b = points[i]!, pad = halfWidth + 15;
        const lo = Math.min(a[0], b[0]) - pad, hi = Math.max(a[0], b[0]) + pad;
        const top = Math.min(a[1], b[1]) - pad, bottom = Math.max(a[1], b[1]) + pad;
        if (!e.points.some((p, j, ps) => j && Math.max(p[0], ps[j - 1]![0]) >= lo && Math.min(p[0], ps[j - 1]![0]) <= hi
          && Math.max(p[1], ps[j - 1]![1]) >= top && Math.min(p[1], ps[j - 1]![1]) <= bottom)) {
          part = undefined;
          continue;
        }
        if (!part) parts.push({ points: part = [a], halfWidth });
        part.push(b);
      }
      return parts;
    });
    const bridge = bridgeRoute(e.points, nearby, land.height, e.id);
    return bridge.spans.map(s => bridge.points.slice(s.start, s.start + 2));
  });
  const gap = (p: WorldPoint, points: WorldPoint[]) => sourceDistance(p, { kind: "polyline", points });
  const lake = (p: WorldPoint) => Math.min(...q.lakes.map(l => sourceDistance(p, { kind: "polygon", polygon: l.polygon })));
  const sea = (p: WorldPoint) => land.shore?.(...p) ?? Infinity;
  const river = (p: WorldPoint) => Math.min(...rivers.map(r => sourceDistance(p, { kind: "polyline", points: r.points }) - r.halfWidth));
  function reach(from: string, skip = "") {
    const seen = new Set([from]);
    for (const id of seen) for (const edge of edges) {
      if (edge.id === skip) continue;
      if (edge.from === id) seen.add(edge.to);
      if (edge.to === id) seen.add(edge.from);
    }
    return seen;
  }
  const connected = reach(q.graph.nodes[0]?.id ?? "");
  const ids = graph.nodes.map(n => n.id);
  if (new Set(ids).size !== ids.length || new Set(edges.map(e => e.id)).size !== edges.length) issues.add("duplicate id");
  for (const [i, n] of graph.nodes.entries()) {
    if (!n.id.startsWith("trail-")) continue;
    if (edges.filter(e => e.from === n.id || e.to === n.id).length < 2) issues.add("dangling trail");
    if (graph.nodes.slice(0, i).some(m => distance(n.at, m.at) < 30)) issues.add("short split");
  }
  const kinds = { summit: 0, viewpoint: 0, clearing: 0, riverside: 0, lakeshore: 0 };
  for (const [i, { at, kind, id, facingDeg }] of landmarks.entries()) {
    kinds[kind]++;
    const water = kind === "riverside" || kind === "lakeshore";
    if (id !== `landmark-${i + 1}` || !connected.has(id) || !graph.nodes.some(n => n.id === id && !distance(at, n.at))) issues.add("unreached " + id);
    if (settlements.some(s => distance(at, s.at) < s.core + 60) || landmarks.slice(0, i).some(l => distance(at, l.at) < 70)
      || roads.some(e => gap(at, e.points) < (water ? 25 : 60))) issues.add("landmark clearance " + id);
    if (land.floods?.(...at) || Math.min(river(at), lake(at), sea(at)) <= 0) issues.add("wet site " + id);
    if (kind === "viewpoint" && !Number.isFinite(facingDeg)) issues.add("missing bearing");
    if (kind === "clearing" && !["forest", "meadow", "farmland", "alpine"].includes(q.cover ?? "")) issues.add("treeless clearing");
    if (water) {
      const bank = kind === "riverside" ? river : lake(at) <= 12 ? lake : sea;
      if (bank(at) < 4 || bank(at) > 12) issues.add("bank distance");
      // Follow the shoreline through any intermediate trail junctions.
      const walk = (node: string, seen: Set<string>): number => {
        let best = 0;
        for (const e of paths) {
          if (seen.has(e.id) || (e.from !== node && e.to !== node)) continue;
          const ps = e.from === node ? e.points : [...e.points].reverse();
          let d = 0, along = true;
          for (let j = 1; j < ps.length && along; j++) {
            const a = ps[j - 1]!, b = ps[j]!, n = Math.ceil(distance(a, b) / 3);
            for (let k = 1; k <= n; k++) {
              const off = bank(mix(a, b, k / n));
              if (off < 5 || off > 12) { along = false; break; }
              d += distance(a, b) / n;
            }
          }
          if (along) d += walk(e.from === node ? e.to : e.from, new Set([...seen, e.id]));
          best = Math.max(best, d);
        }
        return best;
      };
      if (walk(id, new Set()) < (bank === lake ? 150 : bank === sea ? 95 : 65)) issues.add("short bank walk " + id);
    }
  }
  let total = 0, loop = 0, steep = 0, peak = 0;
  for (const e of paths) {
    const { points, id, from, to } = e;
    if (e.guide.length > 118) issues.add("guide count");
    total += length(points);
    if (reach(from, id).has(to)) loop += length(points);
    const away = roads.filter(r => ![r.from, r.to].some(n => n === from || n === to));
    let walked = 0, previous = land.height(...points[0]!);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!, d = distance(a, b);
      if (d < 8 - 1e-6 || d > 25) issues.add("guide spacing " + id);
      if (i > 1 && circumradius(points[i - 2]!, a, b) < limits.minTurnRadius) issues.add("radius " + id);
      for (let j = 1; j < i - 1; j++) {
        const c = points[j - 1]!, f = points[j]!;
        if (Math.min(gap(a, [c, f]), gap(b, [c, f]), gap(c, [a, b]), gap(f, [a, b])) < 8 - 1e-6) issues.add("hairpin " + id);
      }
      for (let at = 0; at < d - 1e-7;) {
        const step = Math.min(4 - walked, d - at);
        walked += step;
        at += step;
        const p = mix(a, b, at / d);
        if (Math.min(lake(p), river(p), sea(p)) < limits.width / 2) issues.add("water " + id);
        if (decks.some(deck => gap(p, deck) < 25)) issues.add("bridge " + id);
        if (settlements.some(s => distance(p, s.at) < s.core)) issues.add("settlement " + id);
        if (away.some(r => gap(p, r.points) < 12)) issues.add("road clearance " + id);
        if (walked < 3.999999 && (i < points.length - 1 || at < d - 1e-7)) continue;
        const y = land.height(...p);
        const grade = Math.atan(Math.abs(y - previous) / walked) * 180 / Math.PI;
        peak = Math.max(peak, grade);
        if (grade > 18) steep += walked;
        previous = y;
        walked = 0;
      }
    }
  }
  if (peak > limits.maxSlopeDeg || steep > .1 * total) issues.add("grade");
  return { ...kinds, km: total / 1000, loop: total ? loop / total : 0, peak, steep: total ? steep / total : 0,
    issues: [...issues], baseline, decks };
}
