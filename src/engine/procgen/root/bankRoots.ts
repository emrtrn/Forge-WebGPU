import { MeshBuilder, meshBounds, type ProcMesh } from "../mesh.ts";
import { createStream, type RandomStream } from "../random.ts";
import { addScaled, arcLengths } from "../tree/stems.ts";
import { cross, sub, unit, type Vec3 } from "../vector.ts";

interface Root {
  points: Vec3[];
  radii: number[];
  phase: number;
}

interface Guide {
  radius: number;
  path: [x: number, z: number][];
  forks: [knot: number, reach: number, spread: number][];
}

// Uneven gaps and shared bends keep the large negative spaces stable across seeds and LODs.
const guides: Guide[] = [
  {
    radius: 0.066,
    path: [[-0.08, -0.1], [0.15, -0.21], [0.26, -0.48], [0.52, -0.63],
      [0.72, -0.86], [0.96, -0.89], [1.12, -1]],
    forks: [[2, 0.12, -0.49]],
  },
  {
    radius: 0.076,
    path: [[-0.04, -0.08], [0.18, -0.18], [0.46, -0.34], [0.81, -0.31],
      [1.07, -0.56], [1.43, -0.61], [1.72, -0.83], [1.97, -0.81]],
    forks: [[2, 0.57, -0.36], [4, 0.88, 0.19], [5, 0.27, -0.39]],
  },
  {
    radius: 0.071,
    path: [[-0.05, -0.02], [0.21, -0.05], [0.53, -0.18], [0.88, -0.07],
      [1.22, -0.25], [1.65, -0.19], [2.03, -0.32], [2.29, -0.26]],
    forks: [[3, 0.62, 0.13], [5, 0.55, 0.23]],
  },
  {
    radius: 0.055,
    path: [[-0.08, 0.03], [0.16, 0.02], [0.45, 0.01], [0.63, 0.15],
      [0.78, 0.35], [1.03, 0.29], [1.23, 0.15]],
    forks: [[2, 0.51, -0.02]],
  },
  {
    radius: 0.077,
    path: [[-0.06, 0.08], [0.16, 0.16], [0.41, 0.38], [0.79, 0.45],
      [1.07, 0.59], [1.42, 0.36], [1.8, 0.32], [2.06, 0.43]],
    forks: [[2, 0.53, 0.36], [5, 0.64, 0.4]],
  },
  {
    radius: 0.059,
    path: [[-0.11, 0.1], [0.11, 0.23], [0.22, 0.56], [0.44, 0.69],
      [0.78, 0.87], [1.26, 0.81], [1.57, 0.99]],
    forks: [[2, 0.21, 0.48]],
  },
];

export function bankRootGround(x: number): number {
  const t = Math.max(0, Math.min(1, x / 2.2));
  return 0.4 * t * (1 - t);
}

function growMain(guide: Guide, mirror: number, rng: RandomStream): Root {
  const base = guide.radius * rng.range(0.94, 1.03);
  const tip = rng.range(0.01, 0.015);
  const lean = rng.range(-0.075, 0.075);
  const knots = guide.path.map(([x, z]) => [
    x + rng.range(-0.035, 0.035), 0,
    mirror * (z + rng.range(-0.033, 0.033) + lean * Math.sin(x * 2.7)),
  ] as Vec3);
  const rough: Vec3[] = [];
  for (let i = 0; i < knots.length; i++) {
    const p = knots[i]!;
    if (i > 0) {
      const a = knots[i - 1]!, span = sub(p, a);
      const mid = addScaled(a, span, rng.range(0.38, 0.62));
      rough.push(addScaled(mid, [-span[2], 0, span[0]], rng.range(-0.24, 0.24)));
    }
    rough.push(p);
  }
  const points = rough.map((p, i) => {
    if (!i || i === rough.length - 1) return p;
    const mid = addScaled(rough[i - 1]!, sub(rough[i + 1]!, rough[i - 1]!), 0.5);
    return addScaled(p, sub(mid, p), i % 2 ? 0.31 : 0.43);
  });
  const distances = arcLengths(points);
  const hollow = 2 * rng.int(2, guide.path.length - 3) + 1;
  const phase = rng.next();
  const radii = points.map((p, i) => {
    const t = distances[i]! / distances.at(-1)!;
    const swelling = guide.forks.some(([k]) => k * 2 === i) ? 1.13 : 1;
    const radius = i === 0 ? base : tip + (base - tip) * (1 - t) ** 1.24 * swelling * rng.range(0.9, 1.08);
    let lift = radius * (0.28 + 0.22 * Math.sin(phase * 6 + t * 13) + rng.range(-0.06, 0.06));
    if (i === hollow) {
      // Keep the clustered forks legible where the soil covers the outer roots.
      lift = -radius * rng.range(0.14, Math.abs(p[2]) > 0.62 ? 1.04 : 0.64);
    }
    if (i === 0) lift = -base - 0.025;
    if (i === points.length - 1) lift = -rng.range(0.044, 0.046);
    p[1] = bankRootGround(p[0]) + lift;
    return radius;
  });
  return { points, radii, phase };
}

function growFork(parent: Root, index: number, dx: number, dz: number, rng: RandomStream): Root {
  const start = parent.points[index]!;
  const base = parent.radii[index]! * rng.range(0.65, 0.86);
  const tip = rng.range(0.008, 0.011);
  const points = [start], radii = [base];
  const steps = dx > 0.5 ? 5 : 4;
  const bow = Math.sign(dz) * rng.range(0.06, 0.2);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const offset = bow * Math.sin(t * Math.PI) + rng.range(-0.043, 0.043);
    const x = start[0] + dx * t - dz * offset;
    const z = start[2] + dz * t + dx * offset;
    const radius = tip + (base - tip) * (1 - t) ** 1.4;
    let lift = radius * rng.range(-0.36, 0.85);
    if (i === steps - 1 && x > 1.6) lift = -0.008;
    if (i === steps) lift = -rng.range(0.042, 0.049);
    points.push([x, bankRootGround(x) + lift, z]);
    radii.push(radius);
  }
  return { points, radii, phase: rng.next() };
}

function tube(mesh: MeshBuilder, uvs: number[], root: Root, sides: number, coarse = false): void {
  const { points, radii, phase } = root;
  const lengths = arcLengths(points);
  let previous = 0;
  const last = points.length - 1;
  // Keep both ground crossings when thinning the spine.
  for (let step = 0; step <= last; step += coarse ? 2 : 1) {
    let i = step;
    if (coarse && step === 2) i = 1;
    if (coarse && step === last - 2) i = last - 1;
    const p = points[i]!, radius = radii[i]!;
    const before = points[Math.max(0, i - 1)]!, after = points[Math.min(last, i + 1)]!;
    const axis = unit(sub(after, before));
    const side = unit(cross(axis, [0, 1, 0]));
    const up = cross(side, axis);
    const ring = uvs.length / 2;
    const flat = 0.84 + 0.06 * Math.sin(phase * 9 + lengths[i]! * 6);
    const twist = 0.23 * Math.sin(phase * 15 + lengths[i]! * 8);
    for (let j = 0; j <= sides; j++) {
      // Put the UV seam underneath, with coincident positions and normals.
      const angle = (j % sides) * 2 * Math.PI / sides + twist;
      const u = -Math.cos(angle), v = -Math.sin(angle);
      const pos = addScaled(addScaled(p, up, radius * flat * u), side, radius * v);
      mesh.addVertex(pos, unit(addScaled([up[0] * u, up[1] * u, up[2] * u], side, flat * v)));
      uvs.push(phase + j / sides * 0.25, phase * 0.13 + lengths[i]! / 2.2);
      if (i && j) {
        mesh.addTriangle(previous + j - 1, previous + j, ring + j - 1);
        mesh.addTriangle(previous + j, ring + j, ring + j - 1);
      }
    }
    if (i === 0 || i === points.length - 1) {
      for (let j = 1; j < sides - 1; j++) {
        if (i === 0) mesh.addTriangle(ring, ring + j + 1, ring + j);
        else mesh.addTriangle(ring, ring + j, ring + j + 1);
      }
    }
    previous = ring;
  }
}

export function generateBankRoots({ seed }: { seed: number }): {
  lods: { mesh: ProcMesh; uvs: Float32Array }[];
  contacts: number[];
} {
  const rng = createStream(seed, "bank-roots");
  const mirror = rng.next() < 0.5 ? -1 : 1;
  const mains = guides.map(guide => growMain(guide, mirror, rng));
  const forks = guides.flatMap((guide, i) => guide.forks.map(([k, dx, dz]) =>
    growFork(mains[i]!, k * 2, dx, dz * mirror, rng)));
  const lods = [false, true].map(coarse => {
    const builder = new MeshBuilder(), uvs: number[] = [];
    for (const root of mains) tube(builder, uvs, root, coarse ? 4 : 6, coarse);
    if (!coarse) for (const root of forks) tube(builder, uvs, root, 4);
    return { mesh: builder.build(), uvs: new Float32Array(uvs) };
  });
  const { min, max } = meshBounds(lods[0]!.mesh);
  return { lods, contacts: [0.1, bankRootGround(0.1), 0, 2.1, bankRootGround(2.1), 0, Math.max(-min[2], max[2])] };
}
