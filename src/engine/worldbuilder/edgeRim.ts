/** The boundary ridge is part of the ground, before drainage and carving. */
import { oceanLandDistance, type OceanContext } from "./island.ts";
import { gradientNoise } from "./noise.ts";
import { briefWorldBounds, type WorldBrief } from "./worldBrief.ts";

type Height = (x: number, z: number) => number;
type Bounds = ReturnType<typeof briefWorldBounds>;
const grade = Math.tan(24 * Math.PI / 180);
const clamp = (t: number) => Math.min(1, Math.max(0, t));
function smooth(value: number): number {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
}

function band(brief: WorldBrief, ocean?: OceanContext) {
  const rim = brief.terrain.relief?.rim;
  if (!rim?.height || brief.terrain.island) return;
  const { min, max } = briefWorldBounds(brief);
  const width = Math.min(rim.width, (max[0] - min[0]) / 2, (max[1] - min[1]) / 2);
  const seed = brief.seed ^ 0x4f319ad7;
  // Distance from the inset rectangle gives circular contours at the corners.
  const reach = (x: number, z: number) => {
    const dx = Math.max(0, min[0] + width - x, x - (max[0] - width));
    const dz = Math.max(0, min[1] + width - z, z - (max[1] - width));
    return dx && dz ? Math.sqrt(dx * dx + dz * dz) : dx + dz;
  };
  // Bends the ridge along its length: none at the band's inner line or the map's edge, most between them.
  const bent = (x: number, z: number, t: number) => {
    const wander = .75 * gradientNoise(x / 210, z / 210, seed + 6) + .3 * gradientNoise(x / 85, z / 85, seed + 7);
    // Gentle enough that `t` still grows outwards everywhere.
    return clamp(t + .24 * Math.tanh(wander / .24) * 4 * t * (1 - t));
  };
  const land = (x: number, z: number) => ocean ? smooth(oceanLandDistance(ocean, x, z) / width) : 1;
  return { width, height: rim.height, seed, min, max, reach, bent, land };
}

export function rimForest(brief: WorldBrief, ocean?: OceanContext): Height | undefined {
  const edge = band(brief, ocean);
  if (!edge) return;
  const { width, seed, reach, bent, land } = edge;
  return (x, z) => {
    const t = bent(x, z, reach(x, z) / width);
    if (!t) return 0;
    const fringe = .2 * gradientNoise(x / 160, z / 160, seed + 4) + .08 * gradientNoise(x / 48, z / 48, seed + 5);
    return smooth((t + fringe) / .28) * land(x, z);
  };
}

interface Gate {
  vertical: boolean;
  along: number;
  edge: number;
  bend: number;
  start: number;
  drop: number;
  score: number;
}

// The notch bends before the crest, leaving the final reach pointed outward.
const turn = (t: number) => smooth((t - .13) / .58);

function lowPasses({ min, max }: Bounds, width: number, ground: Height, count: number): Gate[] {
  if (!count) return [];
  const candidates: Gate[] = [];
  for (const vertical of [true, false]) {
    const cross = vertical ? 0 : 1, axis = vertical ? 1 : 0;
    for (const edge of [min[cross], max[cross]]) {
      const inward = edge === min[cross] ? width : -width;
      for (let along = min[axis] + 1.5 * width; along <= max[axis] - 1.5 * width; along += 32) {
        for (const bend of [-.38 * width, .38 * width]) {
          const sample = (t: number) => {
            const a = along + bend * turn(t), b = edge + inward * (1 - t);
            return vertical ? ground(b, a) : ground(a, b);
          };
          const start = sample(0), end = sample(1);
          const drop = Math.max(width * .018, Math.min(width * .16, start - end));
          // Prefer a low saddle with little excavation all along its length.
          let score = start;
          for (let i = 1; i <= 6; i++) score = Math.max(score, sample(i / 6) + drop * i / 6);
          candidates.push({ vertical, along, edge, bend, start, drop, score });
        }
      }
    }
  }
  const gates: Gate[] = [];
  for (const gate of candidates.sort((a, b) => a.score - b.score)) {
    if (gates.some(g => g.vertical === gate.vertical && g.edge === gate.edge
      && Math.abs(g.along - gate.along) < Math.max(360, 2 * width))) continue;
    gates.push(gate);
    if (gates.length >= count) break;
  }
  return gates;
}

export function rimmedGround(brief: WorldBrief, base: Height, ocean?: OceanContext, rivers?: number): Height {
  const edge = band(brief, ocean);
  if (!edge) return base;
  const { min, max, width, height, reach, bent, land, seed } = edge;
  // Ocean drainage already has an open outlet. Else reproduce the passes from the bare terrain.
  const gates = lowPasses(edge, width, base, ocean ? 0 : rivers ?? brief.water.filter(w => w.line).length);
  return (x, z) => {
    const h = base(x, z);
    const t = bent(x, z, reach(x, z) / width);
    if (!t) return h;
    const fade = land(x, z);
    if (!fade) return h;
    const u = Math.max(min[0] + width, Math.min(max[0] - width, x));
    const v = Math.max(min[1] + width, Math.min(max[1] - width, z));
    const foot = .35 * clamp(.5 + 1.3 * gradientNoise(u / 170, v / 170, seed));
    if (t <= foot && !gates.length) return h;
    const crest = .65 + .2 * clamp(.4 + gradientNoise(u / 185, v / 185, seed + 1));
    const reference = base(u, v);
    const rise = Math.min(grade * width * (crest - foot), height * (.65 + .55 * clamp(.5 + 1.2 * gradientNoise(u / 240, v / 240, seed + 2))));
    // Spurs and hollows run down the inner slope; the crest itself stays closed.
    const climb = clamp((t - foot) / (crest - foot));
    const hollow = 2.6 * gradientNoise(x / 110, z / 110, seed + 8) ** 2 * 16 * (climb * (1 - climb)) ** 2;
    let y = h + Math.max(0, reference + rise - h) * smooth(climb) * (1 - .45 * hollow / (.45 + hollow));
    if (t > crest) {
      // Carry an existing mountain's shoulder over the crest too. Otherwise its
      // uphill continuation is itself a visible cut at the boundary.
      const shoulder = base(u + (x - u) * crest / t, v + (z - v) * crest / t);
      const fall = .1 + .15 * clamp(.9 + gradientNoise(u / 175, v / 175, seed + 3));
      const out = (t - crest) / (1 - crest);
      const peak = Math.max(shoulder, reference + rise);
      const drop = Math.min(.5 * width * (1 - crest), fall * Math.max(rise, peak + brief.frame.elevation));
      y = peak - drop * 2 * out * out / (1 + out * out);
    }
    for (const gate of gates) {
      const across = Math.abs((gate.vertical ? x : z) - gate.edge);
      if (across >= width) continue;
      const out = 1 - across / width;
      const gap = Math.abs((gate.vertical ? z : x) - gate.along - gate.bend * turn(out));
      const blend = smooth((gap - Math.max(14, .09 * width)) / (.38 * width));
      if (blend === 1) continue;
      const floor = gate.start - out * gate.drop;
      y += (floor - y) * (1 - blend) * smooth(out / .18);
    }
    return h + fade * (y - h);
  };
}
