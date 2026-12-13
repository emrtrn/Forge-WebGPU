// Sheltered Bay only. Preserve the inlet and the opposite sandy bank.
import { briefToWorld, briefWorldBounds } from "./worldBrief.ts";
import { createClearance } from "./geologyLandforms.ts";
import { smoothstep as ease, unit } from "./geologyLandformMath.ts";
import { formationSeat, footprintEvery } from "./geologyFormationGeometry.ts";
import { gradientNoise } from "./noise.ts";

import type { TerrainPass } from "./naturalCover.ts";
import type { FormationModule } from "./geologyFormationGeometry.ts";
import type { GeologyProfile } from "./geologyProfile.ts";
import type { OceanContext } from "./island.ts";

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function createShelteredCape(profile: GeologyProfile): TerrainPass {
  let anchor: NonNullable<TerrainPass["orient"]>;
  return {
    shape(brief, ground, geology) {
      const headland = brief.terrain.island?.headland;
      const outcrop = profile.formations?.outcrop;
      if (!headland || !outcrop || !ground.ocean) throw new Error("Sheltered cape requires a headland, ocean and outcrop profile");
      const [cx, cz] = briefToWorld(brief, headland.center);
      const { ocean: base, ...land } = ground, seed = geology.seed;
      const bounds = briefWorldBounds(brief);
      const clear = createClearance(brief, land, bounds);
      const { radius, height: peak } = headland;
      const angle = (seed / 2 ** 32) * Math.PI * 2;
      const dx = Math.cos(angle), dz = Math.sin(angle);
      const sample = (x: number, z: number) => {
        const u = x - cx, v = z - cz, r = Math.hypot(u, v) / radius;
        const mask = ease((1.13 - r) / .58) * ease(clear(x, z) / 20);
        const a = dx * u + dz * v, b = dz * u - dx * v;
        const rib = gradientNoise(a / 24, b / 77, seed + 71);
        const fissure = gradientNoise(a / 8, b / 29, seed + 219);
        const mass = unit(.49 + rib + .35 * fissure);
        return { mask, mass, rib, fissure };
      };
      const distance = (x: number, z: number) => {
        const d = base.distance(x, z);
        if (Math.abs(d) > 40) return d;
        const { mask, rib, fissure } = sample(x, z);
        return d + mask * (5 + 19 * rib + 3 * fissure) * ease((40 - Math.abs(d)) / 19);
      };
      const height = (x: number, z: number) => {
        const original = ground.height(x, z);
        const { mask, mass, rib, fissure } = sample(x, z);
        if (!mask) return original;
        const d = distance(x, z);
        let y: number;
        if (d < 0) {
          const depth = -d, bench = 5 + mass * 10;
          y = -(.12 * depth + .68 * ease(depth / 3) + (1.8 + mass) * ease((depth - bench) / 8));
        } else {
          const a = dx * (x - cx) + dz * (z - cz), b = dz * (x - cx) - dx * (z - cz);
          const flank = unit(.47 + .52 * gradientNoise(a / 63, b / 88, seed + 61) + .48 * rib);
          const apron = .075 * d + (.84 + .57 * rib + .45 * fissure) * ease(d / 2.5);
          // Inclined beds alternate with broad saddles. The scarp follows both
          // the original bank and the exposed edge of the new shelf.
          const joint = gradientNoise(a / 43, b / 103, seed + 17);
          const resistant = ease(.56 + 1.1 * joint + .31 * rib);
          const bench = 2 + 12 * (1 - resistant) ** 2;
          const inland = base.distance(x, z);
          const scarp = unit((.64 * inland + .36 * d - bench) / (9 + 10 * (1 - resistant)));
          const shoulder = peak * (.2 + .44 * resistant + .25 * flank + .07 * fissure);
          const upper = peak * (.72 + .3 * flank + .24 * joint + .06 * rib);
          const low = apron + shoulder * (.73 * ease(scarp) + .27 * ease((scarp - .72) / .28));
          y = mix(low, upper, ease((inland - 23) / 35)) * ease(d / 4);
        }
        const weight = mask * (d < 0 ? ease((58 + d) / 24) : ease((86 - d) / 56));
        return original + (y + base.surfaceLevel - original) * weight;
      };
      const ocean: OceanContext = {
        ...base, distance, headlandWeight(x, z) {
          return Math.max(base.headlandWeight?.(x, z) ?? 0, ease(sample(x, z).mask * 1.7));
        }
      };
      const coastRockMask = (x: number, z: number) => {
        const { mask, mass } = sample(x, z);
        const d = distance(x, z);
        return mask * ease((d + 25) / 15) * ease((14 + 10 * mass - d) / 13);
      };
      anchor = (modules, h) => {
        // Samples beyond the terrain must fail seating rather than read as sea level.
        const floor = (x: number, z: number) => h(x, z) ?? NaN;
        const keep = modules.filter(m => !sample(...m.center).mask);
        modules.splice(0, modules.length, ...keep);
        const { length, height, depth } = outcrop;
        const sites: { m: FormationModule; score: number }[] = [];
        let index = Math.max(0, ...modules.filter(m => m.kind === "outcrop").map(m => Number(m.formation.split("-")[1])));
        // Retain the headland grid origin when clipping to the world.
        const start = (v: number, min: number) => v + 2 * Math.max(0, Math.ceil((min - v) / 2));
        const x0 = start(cx - radius, bounds.min[0]), z0 = start(cz - radius, bounds.min[1]);
        for (let x = x0; x <= Math.min(cx + radius, bounds.max[0]); x += 2) for (let z = z0; z <= Math.min(cz + radius, bounds.max[1]); z += 2) {
          const { mask, mass } = sample(x, z);
          if (mask < .48 || mass < .55) continue;
          const d = distance(x, z);
          if (d < -5 || d > 6) continue;
          const yaw = Math.atan2(distance(x - 4, z) - distance(x + 4, z), distance(x, z - 4) - distance(x, z + 4));
          const m: FormationModule = {
            id: "", formation: "", kind: "outcrop", model: "outcrop", length, height, depth, center: [x, z], yaw,
            coastal: { role: d < 0 ? "horn" : "bluff", sea: base.surfaceLevel }
          };
          if (!footprintEvery(m, ([x, z]) => clear(x, z) > 2)) continue;
          const seat = formationSeat(m, floor);
          if (!seat?.fits(seat.top)) continue;
          sites.push({ m, score: mass + .19 * gradientNoise(x / 18, z / 18, seed + 99) - .08 * Math.abs(d + 1) });
        }
        const accepted: FormationModule["center"][] = [];
        for (const { m, score } of sites.sort((a, b) => b.score - a.score)) {
          if (m.coastal!.role === "horn" && score < .62) continue;
          if (accepted.some(([x, z]) => Math.hypot(x - m.center[0], z - m.center[1]) < 8)) continue;
          accepted.push(m.center);
          const formation = "outcrop-" + (++index);
          modules.push({ ...m, formation, id: "geo-" + formation + "-1" });
        }
      };
      return { ...ground, height, ocean, coastRockMask };
    },
    orient(modules, h) { anchor(modules, h); }
  };
}
