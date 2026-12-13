import { validIslandOutline } from "./islandOutline.ts";
import { shoreCurve, smoothShoreRing, type IslandForm } from "./islandShape.ts";
import { gradientNoise } from "./noise.ts";
import type { BriefPoint, BriefTerrain } from "./worldBrief.ts";

type Family = Exclude<IslandForm, "shelteredBay">;
interface Shape {
  land: [number, number];
  examples: number[];
  contours: BriefPoint[][];
}

// The reviewed gallery (docs/research/worldbuilder-islands/varied). Anchors are
// in a 100 x 100 drawing frame, north up. Each family cycles four backbones.
// Store only the warp seeds for the twelve examples, never the sampled rings.
const SHAPES: Record<Family, Shape> = {
  broadBody: {
    land: [0.37, 0.45],
    examples: [10906, 11905, 12904, 13905, 14906, 15905, 16910, 17906, 18908, 19911, 20907, 21909],
    contours: [
      [
        [10, 41], [15, 31], [14, 26], [18, 21], [26, 19], [33, 13], [42, 12], [50, 9], [54, 12],
        [51, 17], [52, 22], [62, 25], [67, 23], [72, 15], [79, 14], [79, 24], [75, 31], [76, 39],
        [83, 47], [85, 54], [90, 62], [91, 69], [86, 68], [80, 61], [77, 56], [70, 54], [64, 58],
        [63, 65], [69, 71], [65, 77], [54, 79], [44, 86], [34, 90], [28, 88], [23, 82], [22, 75],
        [18, 70], [12, 65], [11, 59], [17, 54], [16, 48], [9, 46],
      ],
      [
        [9, 47], [17, 27], [32, 24], [45, 11], [63, 9], [65, 17], [58, 24], [71, 33], [84, 32],
        [91, 38], [85, 48], [76, 51], [78, 63], [87, 76], [77, 76], [67, 72], [52, 89], [30, 84],
        [28, 75], [20, 64], [11, 66], [6, 57],
      ],
      [
        [7, 61], [15, 47], [22, 44], [25, 29], [22, 14], [30, 8], [42, 15], [47, 30], [59, 23],
        [68, 10], [78, 14], [87, 33], [83, 45], [92, 56], [84, 75], [65, 85], [45, 84], [29, 73],
        [20, 76], [8, 70],
      ],
      [
        [12, 25], [24, 17], [38, 20], [57, 9], [69, 12], [68, 24], [84, 34], [89, 48], [77, 52],
        [70, 63], [72, 81], [58, 91], [48, 86], [34, 80], [39, 64], [23, 58], [17, 45], [6, 39],
      ],
    ],
  },
  longRidge: {
    land: [0.284, 0.36],
    examples: [110953, 111989, 112918, 113921, 114934, 115914, 116956, 117918, 118915, 119923, 120907, 121914],
    contours: [
      [
        [19, 35], [15, 25], [18, 18], [22, 12], [29, 14], [38, 7], [43, 8], [45, 14], [51, 16],
        [57, 15], [58, 20], [55, 27], [58, 34], [65, 40], [64, 44], [69, 52], [78, 56], [83, 63],
        [82, 70], [85, 76], [90, 81], [88, 92], [82, 87], [73, 84], [69, 81], [66, 74], [58, 70],
        [51, 63], [41, 61], [35, 65], [29, 75], [24, 72], [27, 63], [26, 55], [18, 48], [10, 46],
        [13, 43], [21, 41],
      ],
      [
        [8, 42], [15, 29], [37, 19], [51, 18], [68, 23], [75, 35], [81, 36], [89, 54], [94, 57],
        [90, 71], [79, 66], [67, 55], [62, 42], [50, 41], [40, 49], [25, 52], [18, 66], [9, 60],
      ],
      [
        [9, 65], [20, 57], [22, 45], [32, 30], [44, 27], [54, 30], [62, 23], [69, 13], [79, 13],
        [88, 33], [76, 46], [62, 48], [59, 61], [43, 66], [32, 63], [26, 69], [21, 81], [11, 88],
        [12, 74],
      ],
      [
        [24, 8], [41, 12], [49, 22], [48, 34], [55, 45], [69, 51], [73, 64], [82, 79], [73, 92],
        [56, 84], [49, 69], [37, 62], [37, 52], [22, 42], [15, 21],
      ],
    ],
  },
  twoRegions: {
    land: [0.308, 0.397],
    examples: [210906, 211905, 212911, 213908, 214914, 215905, 216904, 217905, 218933, 219906, 220904, 221910],
    contours: [
      [
        [9, 69], [14, 59], [11, 51], [14, 44], [22, 46], [30, 42], [31, 35], [28, 29], [35, 29],
        [43, 36], [51, 36], [57, 31], [56, 20], [62, 12], [70, 12], [80, 6], [84, 11], [81, 18],
        [87, 25], [94, 28], [92, 34], [84, 38], [80, 47], [71, 48], [65, 50], [59, 57], [61, 65],
        [68, 74], [70, 79], [61, 78], [54, 74], [48, 78], [44, 87], [35, 92], [26, 89], [23, 83],
        [17, 81], [8, 82], [6, 77],
      ],
      [
        [6, 37], [19, 15], [34, 12], [47, 20], [49, 35], [54, 42], [66, 37], [84, 40], [92, 52],
        [87, 68], [74, 80], [60, 77], [48, 60], [36, 59], [26, 68], [16, 63], [12, 51],
      ],
      [
        [16, 16], [31, 9], [55, 17], [58, 29], [49, 45], [53, 52], [66, 53], [76, 48], [86, 58],
        [81, 77], [71, 83], [56, 91], [41, 85], [28, 71], [33, 59], [35, 47], [22, 41], [13, 27],
      ],
      [
        [5, 63], [16, 44], [33, 45], [44, 35], [41, 23], [56, 13], [71, 9], [84, 15], [94, 32],
        [85, 44], [74, 49], [58, 46], [52, 57], [48, 76], [30, 89], [19, 81], [10, 81],
      ],
    ],
  },
  triangular: {
    land: [0.32, 0.414],
    examples: [410904, 411907, 412906, 413907, 414906, 415907, 416904, 417905, 418906, 419906, 420905, 421904],
    contours: [
      [
        [11, 18], [30, 15], [47, 20], [59, 12], [77, 16], [93, 23], [82, 33], [74, 51], [64, 54],
        [63, 66], [54, 87], [44, 91], [39, 78], [25, 61], [15, 51], [16, 38], [7, 27],
      ],
      [
        [5, 63], [21, 44], [46, 33], [58, 16], [80, 7], [81, 21], [74, 36], [83, 49], [82, 70],
        [92, 85], [75, 82], [59, 72], [43, 75], [31, 69], [15, 72],
      ],
      [
        [6, 32], [23, 26], [29, 12], [45, 16], [58, 32], [74, 35], [93, 53], [82, 58], [64, 59],
        [46, 73], [36, 89], [24, 84], [24, 71], [11, 54],
      ],
      [
        [10, 74], [19, 59], [22, 38], [32, 32], [38, 15], [45, 6], [53, 9], [58, 27], [74, 43],
        [75, 55], [91, 79], [80, 85], [64, 78], [55, 84], [43, 92], [27, 85], [17, 86],
      ],
    ],
  },
};

function area(points: BriefPoint[]): number {
  return Math.abs(points.reduce((sum, [x, y], i) => {
    const [u, v] = points[(i + 1) % points.length]!;
    return sum + x * v - y * u;
  }, 0)) / 2;
}

/** Warp the whole shore in 2D, so inlets can turn back towards the same side.
 * Fit the entire contour uniformly instead of clipping capes against the frame. */
function candidate(shape: Shape, index: number, seed: number, extent: number): BriefPoint[] | undefined {
  let state = Math.imul(seed, 0x9e3779b1) >>> 0;
  const next = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
  const anchors = shape.contours[index % shape.contours.length]!;
  const angle = next() * 6.28, cos = Math.cos(angle), sin = Math.sin(angle), flip = next() < .5 ? -1 : 1;
  const aspect = .88 + .25 * next(), bend = next() * .54 - .27;
  const amplitude = 6 + next() * 5, grain = 1.4 + next() * 1.45;
  const samples: BriefPoint[] = [];
  const count = anchors.length;
  for (const [i, b] of anchors.entries()) {
    const a = anchors[(i + count - 1) % count]!, c = anchors[(i + 1) % count]!, d = anchors[(i + 2) % count]!;
    const steps = Math.ceil(Math.hypot(b[0] - c[0], b[1] - c[1]) / .86);
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      const x = shoreCurve(a[0], b[0], c[0], d[0], t), y = shoreCurve(a[1], b[1], c[1], d[1], t);
      const warp = (s: number) => amplitude * gradientNoise(x / 27, y / 27, s)
        + 3.6 * gradientNoise(x / 10, y / 10, s + 44) + grain * gradientNoise(x / 5.2, y / 5.2, s + 79)
        + 1.1 * gradientNoise(x / 2.33, y / 2.33, s + 99);
      const u = (x + warp(seed) - 50) * flip * aspect + bend * (y - 50), v = y + warp(seed + 33) - 50;
      samples.push([u * cos - v * sin, u * sin + v * cos]);
    }
  }
  const xs = samples.map(p => p[0]), ys = samples.map(p => p[1]);
  const left = Math.min(...xs), top = Math.min(...ys), width = Math.max(...xs) - left, height = Math.max(...ys) - top;
  const [low, high] = shape.land;
  const fitX = (.854 + .05 * next()) / width, fitY = (.854 + .05 * next()) / height;
  const scale = Math.min(fitX, fitY, Math.sqrt((low + (high - low) * next()) / area(samples)));
  // Quantise in the reference 2 km frame so the 1 km silhouette is identical.
  const metres = (value: number) => Math.round(value * scale * 20480) * extent / 20480;
  const outline: BriefPoint[] = samples.map(([x, y]) => [metres(x - left - width / 2) || 0, -metres(y - top - height / 2) || 0]);
  if (area(outline) < (low - .009) * extent ** 2 || !validIslandOutline(outline, [0, 0])) return;
  if (validIslandOutline(smoothShoreRing(outline), [0, 0])) return outline;
}

export function generateIslandFamily(form: Family, extent: number, seed: number): NonNullable<BriefTerrain["island"]> {
  const shape = SHAPES[form];
  const index = (seed - 1) >>> 0;
  // Retry folds and underfilled frames on a private stream. A reviewed example
  // of this family is the bounded fallback even for the narrowest backbone.
  let outline: BriefPoint[] | undefined;
  if (index >= shape.examples.length) {
    for (let attempt = 0; !outline && attempt < 192; attempt++) {
      outline = candidate(shape, index + attempt, (seed + Math.imul(attempt, 0x9e3779b9)) >>> 0, extent);
    }
  }
  if (!outline) {
    const example = index % shape.examples.length;
    outline = candidate(shape, example, shape.examples[example]!, extent);
    if (!outline) throw new Error(`Invalid island example ${form} ${example + 1}`);
  }
  return { center: [0, 0], radius: Math.round(Math.sqrt(area(outline) / Math.PI) * 1000) / 1000, outline, shoreWidth: 60, landHeight: 12 };
}
