import { createCoastSampler } from "../terrain/coastSampler.ts";
import { terrainTileLayerWeight } from "../terrain/terrainTypes.ts";
import { smoothstep as ease, unit } from "./geologyLandformMath.ts";
import { createClearance } from "./geologyLandforms.ts";
import { gradientNoise } from "./noise.ts";
import { briefWorldBounds } from "./worldBrief.ts";
import type { TerrainPass } from "./naturalCover.ts";
import type { OceanContext } from "./island.ts";

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const bump = (t: number) => Math.max(0, 1 - t * t) ** 2;
const ramp = (x: number, a: number, b: number) => ease((x - a) / (b - a));

interface Beach {
  d: number;
  safe: number;
  bay: number;
  exposure: number;
  ridge: number;
  drift: number;
  grain: number;
  fetch: number;
  width: number;
  s: number;
  cross?: number;
}

/** The reviewed sandy profile. Work in metres along the shore and inland, for all four sea sides. */
/** The sand a terrain version 3 island gets: roads and buildings start past it. */
export const ISLAND_SAND = { beachWidth: 48, landClearance: 60 } as const;

export function createSandyCoast(): TerrainPass {
  const openLayers = ["meadow", "steppe", "sand"];
  let preserveCape = false;
  let beach: (x: number, z: number) => Beach | undefined;
  return {
    shape(brief, ground, geology) {
      const { ocean: base, ...land } = ground;
      if (!base) throw new Error("Sandy shore requires an ocean");
      const c = geology.coast, seed = geology.seed;
      const clear = createClearance(brief, land, briefWorldBounds(brief));
      const island = !!brief.terrain.island;
      const n = (s: number, length: number, key: number, cross = 0) => gradientNoise(s / length, 1.39 + cross / length, seed + key);
      preserveCape = island;
      let distance = base.distance;
      if (island) {
        // Use continuous world-space fields around the closed outline. An angular
        // coordinate would leave a seam and stretch dunes across narrow inlets.
        beach = (x, z) => {
          const d = base.distance(x, z);
          if (d < -85 || d > 110) return;
          const cape = base.headlandWeight?.(x, z) ?? 0;
          const safe = (1 - ramp(cape, 0, .25)) * ramp(clear(x, z), 0, 28);
          if (!safe) return;
          const s = .8 * x + .6 * z, cross = .8 * z - .6 * x;
          const bay = unit(.5 + n(s, 130, 17, cross));
          const fetch = unit(.54 + n(s, 112, 1, cross) + .41 * n(s, 51, 2, cross));
          const exposure = fetch * (1 - .68 * bay);
          const width = mix(19 + 23 * fetch, 14 + 12 * fetch, bay);
          const grain = gradientNoise((s - .58 * d) / 16, (cross + d) / 22, seed + 11);
          const wind = n(s + .32 * d, 31, 6, cross) + .45 * grain;
          return { d, safe, bay, exposure, ridge: width + 9 * wind, drift: unit(.53 + wind), grain, fetch, width, s, cross };
        };
      } else {
        if (!c) throw new Error("Sandy Coast requires a v5 coastline");
        const { frame } = createCoastSampler(brief.seed, c, geology.offset);
        const mouths = ground.courses.filter(k => k.water.outlet === "ocean").map(k => frame.along(...k.points.at(-1)!));

        // Persist the new shoreline as ordinary v5 beach and cove records. Protect outlets.
        c.segments = c.segments.map(({ kind, from, to, indent }) => {
          if (kind !== "cove") return { kind: "beach", from, to };
          const fixed = mouths.some(s => s > from - 100 && s < to + 100);
          return { kind, from, to, horn: 0, indent: fixed ? indent! : Math.max(15, indent! * .59) };
        });
        for (const [i, b] of c.segments.entries()) {
          if (b.kind !== "cove" || mouths.some(s => s > b.from - 120 && s < b.to + 120)) continue;
          // Normalized coves are always flanked by two non-cove segments.
          const a = c.segments[i - 1]!, z = c.segments[i + 1]!;
          b.from = a.to = b.from - Math.min(31, (a.to - a.from) * .22);
          b.to = z.from = b.to + Math.min(54, (z.to - z.from) * .34);
        }
        const shore = createCoastSampler(brief.seed, c, geology.offset);
        distance = shore.distance;
        const bays = c.segments.filter(p => p.kind === "cove");
        const sample = (x: number, z: number): Beach | undefined => {
          const d = shore.distance(x, z);
          if (d < -85 || d > 200) return;
          const s = frame.along(x, z);
          let safe = 1;
          for (const m of mouths) safe = Math.min(safe, ramp(Math.abs(s - m), 65, 130));
          if (brief.water.length || brief.settlements.length || brief.roads.nodes.length || brief.landmarks.length) {
            safe *= ramp(clear(x, z), 0, 28);
          }
          if (!safe) return;
          const bay = bays.reduce((w, b) => Math.max(w, bump((s - (b.from + b.to) / 2) / (.72 * (b.to - b.from)))), 0);
          const fetch = unit(.54 + n(s, 112, 1) + .41 * n(s, 51, 2));
          const exposure = fetch * (1 - .68 * bay);
          const width = mix(21 + 40 * fetch, 14 + 13 * fetch, bay);
          const grain = gradientNoise((s - .58 * d) / 16, d / 22, seed + 11);
          const wind = n(s + .32 * d, 31, 6) + .45 * grain;
          return { d, safe, bay, exposure, ridge: width + 9 * wind, drift: unit(.53 + wind), grain, fetch, width, s };
        };
        beach = sample;
      }
      const sample = beach;
      const height = (x: number, z: number) => {
        const h = ground.height(x, z), point = sample(x, z);
        if (!point) return h;
        const { d, safe, bay, exposure, grain, width, s, fetch, cross } = point;
        const join = d < 0 ? ramp(-d, 36, 85) : island ? ramp(d, width + 9, 110) : ramp(d, 92 + 18 * fetch, 200);
        let y: number;
        if (d < 0) {
          const a = -d;
          y = -(.034 + .028 * exposure - .011 * bay) * a - .36 * ramp(a, 11, 32)
            + .26 * exposure * bump((a - 17 - 3 * grain) / 7);
        } else {
          const berm = .35 + .39 * (1 - exposure) + .28 * bay;
          const sand = .019 * d + berm * (1 - Math.exp(-d / (5 + 4 * exposure)));
          const back = (3.6 + 4.6 * fetch + 1.8 * bay) * ramp(d, width + 6, width + 49 + 24 * exposure);
          // Oblique dune groups with a shorter lee face and gaps between ridges.
          const lobe = (offset: number, scale: number, key: number) => {
            const arc = n(s, scale, key, cross), along = unit(.5 + arc * 1.7);
            const delta = d - width - offset - arc * 10 - 4 * n(s, 13, key + 4, cross);
            return along * bump(delta / (delta < 0 ? 10 + 3 * along : 5 + 3 * along));
          };
          const ridges = 1.85 * lobe(-6, 32, 51) + 1.16 * lobe(4, 20, 65) + 1.44 * lobe(15, 49, 78);
          const basin = .38 * bump((d - width - 5) / 10);
          y = sand + back * (.82 + .3 * n(s, 60, 84, cross)) + (ridges - basin + .27 * grain) * ramp(d, 5, 17);
        }
        return mix(h, base.surfaceLevel + y, safe * (1 - join));
      };
      const ocean: OceanContext = { ...base, distance,
        ...(island ? ISLAND_SAND : {}),
        headlandWeight(x, z) {
          const prior = base.headlandWeight?.(x, z) ?? 0, point = sample(x, z);
          if (!point) return prior;
          const { d, ridge, safe, grain, drift } = point;
          return mix(prior, ramp(d + 6 * grain, ridge - 11, ridge + 11) * (.54 + .46 * drift)
            + ramp(d, ridge + 8, ridge + 18) * (.46 - .46 * drift), safe);
        }
      };
      return { ...ground, height, ocean, ...(island ? {} : { coastRockMask: () => 0 }) };
    },
    orient(modules) {
      if (preserveCape) return;
      modules.splice(0, modules.length, ...modules.filter(m => !m.coastal));
    },
    paint(def, tiles, write) {
      const index = (id: string) => def.layers.findIndex(l => l.id === id);
      const rock = index("rock"), open = def.layers.findIndex(l => openLayers.includes(l.id)), sand = index("seabed");
      if (Math.min(rock, open, sand) < 0) throw new Error("Missing coastal ground layers");
      for (const t of tiles.values()) for (let i = 0; i < t.size * t.size; i++) {
        const x = def.origin[0] + (t.x * def.tileQuads + i % t.size) * def.spacing;
        const z = def.origin[2] + (t.z * def.tileQuads + Math.floor(i / t.size)) * def.spacing;
        const point = beach(x, z);
        if (!point || point.d > 82) continue;
        const { d, ridge, safe } = point;
        const transfer = terrainTileLayerWeight(t, rock, i) * safe * (1 - ramp(d, 65, 82));
        if (!transfer) continue;
        const w = def.layers.map((_, l) => terrainTileLayerWeight(t, l, i));
        const grass = ramp(d, ridge - 7, ridge + 8);
        w[rock]! -= transfer;
        w[open]! += transfer * grass;
        w[sand]! += transfer * (1 - grass);
        write(t, i, w);
      }
    },
  };
}
