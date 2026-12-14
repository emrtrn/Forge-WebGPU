import { roadSplineId } from "../../../src/engine/worldbuilder/stages/roads.ts";
import { streetSplinePrefix } from "../../../src/engine/worldbuilder/stages/streets.ts";

// Walk from the closest usable point towards the core along a real spline.
function walk(splines, [cx, cz], sampleHeight, outward = false) {
  let best;
  for (const { points, id } of splines) {
    for (let i = 1; i < points.length; i++) {
      const [x0, , z0] = points[i - 1].position, [x1, , z1] = points[i].position;
      const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 4);
      if (!n) continue;
      for (let j = 0; j <= n; j++) {
        const x = x0 + (x1 - x0) * j / n, z = z0 + (z1 - z0) * j / n;
        for (const sign of [-1, 1]) {
          for (let k = sign > 0 ? i : i - 1; points[k]; k += sign) {
            const [u, , v] = points[k].position;
            const distance = Math.hypot(u - x, v - z);
            if (distance < 12) continue;
            const t = Math.min(1, 22 / distance), a = x + (u - x) * t, b = z + (v - z) * t;
            const from = Math.hypot(x - cx, z - cz), to = Math.hypot(a - cx, b - cz);
            const score = outward ? from + .3 * to : to + .3 * from;
            if (!best || score < best.score) best = { score, road: id,
              position: [x, sampleHeight(x, z) + 1.65, z], target: [a, sampleHeight(a, b) + 1.2, b] };
            break;
          }
        }
      }
    }
  }
  return best;
}

export function settlementPoses(build, { def, sampleHeight }) {
  const poses = [], missing = [];
  const main = new Set(build.recipe.plan.roadGraph.edges.map(edge => roadSplineId(edge.id)));
  for (const { settlement, center, coreRadius } of build.recipe.generated.sites) {
    const [x, z] = center, y = sampleHeight(x, z);
    const dx = x > 0 ? -1 : 1, dz = z > 0 ? -1 : 1;
    for (const [label, height, offset] of [["overview", 150, 225], ["near", 40, 52]]) {
      poses.push({ id: settlement + "-" + label, position: [x + dx * offset, y + height, z + dz * offset], target: [x, y, z] });
    }
    for (const label of ["main", "street"]) {
      const id = settlement + "-" + label;
      const roads = def.splines.filter(s => label === "main" ? main.has(s.id) : s.id.startsWith(streetSplinePrefix(settlement) + "-"));
      const pose = walk(roads, center, sampleHeight);
      if (pose && pose.score < 2 * coreRadius) poses.push({ id, ...pose });
      else {
        missing.push(id);
        // A hamlet may have only the main street. Record its outward
        // street view explicitly, never borrow another settlement's branch.
        if (label === "street") {
          const front = walk(def.splines.filter(s => main.has(s.id)), center, sampleHeight, true);
          if (front && front.score < coreRadius) poses.push({ id: id + "-frontage", ...front });
        }
      }
    }
  }
  return { poses, missing };
}
