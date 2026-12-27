// PRE-07c. +X downstream, origin on the bed. In the two surface-reaching
// forms the recipe height is the waterline, not the highest petal.
import { color, FlowerMeshBuilder, strip } from "./grassHerbs.ts";
import { palette, type WetlandShape } from "./grassWetland.ts";
import { createStream } from "./random.ts";
import { cross, sub, unit, type Vec3 } from "./vector.ts";

const tau = Math.PI * 2;
const root: Vec3 = [0, 0, 0];
const up: Vec3 = [0, 1, 0];
const move = (p: Vec3, v: Vec3, d: number): Vec3 => [p[0] + v[0] * d, p[1] + v[1] * d, p[2] + v[2] * d];

function streamPlant(form: "crowfoot" | "watercress" | "starwort" | "pondweed" | "eelgrass" | "water-moss") {
  return (shape: WetlandShape, seed: number, lod: number) => {
    const mesh = new FlowerMeshBuilder(), rng = createStream(seed, "stream/" + form);
    const { height: h, width: w, shoots, bend } = shape, fine = lod === 0;
    const pigment = palette(shape, "#fffdf4");
    // Rows run from the left to the right bank. A second, upright strip keeps
    // the thread-like stems visible at the waterline.
    function ribbon(points: Vec3[], widths: number[], tint: Vec3, axis: Vec3, shade = 1) {
      strip(mesh, points.map((p, i) => {
        const width = widths[i]!;
        const rgba = color(tint, shade * (0.64 + 0.36 * i / (points.length - 1)));
        return (width ? [-width, width] : [0]).map(d => mesh.addVertex(move(p, axis, d), undefined, rgba));
      }));
    }
    function stem(points: Vec3[], thickness: number, tint: Vec3) {
      const widths = points.map(() => thickness * (fine ? 1 : 1.55));
      ribbon(points, widths, tint, [0, 0, 1]);
      if (fine) ribbon(points, widths, tint, unit(cross([0, 0, 1], sub(points.at(-1)!, points[0]!))));
    }
    function oval(p: Vec3, a: number, length: number, width: number, rise: number, tint: Vec3, rounded = false) {
      const dx = Math.cos(a), dz = Math.sin(a);
      const steps = fine ? [0, 0.32, 0.68, 0.91, 1] : [0, 0.62, 1];
      const points = steps.map((t): Vec3 => [p[0] + length * dx * t,
        p[1] + rise * t + length * 0.085 * Math.sin(Math.PI * t), p[2] + length * dz * t]);
      ribbon(points, (fine ? rounded ? [0, 0.65, 1, 0.71, 0] : [0, 0.85, 1, 0.38, 0] : [0, 1.2, 0]).map(v => width * v),
        tint, [-dz, 0, dx]);
    }
    function flower(p: Vec3, radius: number, phase: number) {
      for (let i = 0; i < 5; i++) {
        const a = phase + tau * i / 5;
        oval(p, a, radius, radius * 0.43, radius * (0.24 + 0.19 * Math.sin(phase + a)), pigment.head, true);
      }
      const centre = mesh.addVertex(move(p, up, radius * 0.32), up, color([1, 0.7, 0.045], 1));
      const ring = Array.from({ length: fine ? 10 : 5 }, (_, i) => {
        const a = tau * i / (fine ? 10 : 5);
        return mesh.addVertex(move(move(p, up, radius * 0.13), [Math.cos(a), 0, Math.sin(a)], radius * 0.32),
          up, color([1, 0.45, 0.01], 1));
      });
      ring.forEach((v, i) => mesh.addTriangle(centre, ring[(i + 1) % ring.length]!, v));
    }
    const moss = form === "water-moss", cress = form === "watercress";
    const n = moss ? shoots * 3 : shoots;
    for (let i = 0; i < n; i++) {
      const r = rng.fork(String(i)), a = i * 2.4 + r.range(-0.4, 0.4);
      const young = r.next() < (shape.youngShoots ?? 0);
      const tint = pigment.leaf(r, r.next() < (shape.dryBlades ?? 0), young);
      const fan = (i + r.range(0.15, 0.85)) / n - 0.5;
      const length = h * r.range(0.78, 1.25) * (0.55 + 1.76 * bend);
      const waterline = form === "crowfoot" || form === "starwort";
      const height = waterline ? h * (young ? 0.67 : 1) : h * r.range(0.63, 1);
      const path = (t: number): Vec3 => {
        if (moss || cress) return [h * (Math.cos(a) * 0.88 + bend) * t,
          height * t * (1.3 - 0.45 * t), h * Math.sin(a) * t];
        return [length * t * (0.44 + 0.56 * t),
          height * (1 - (1 - t) ** 3) - (waterline ? h * 0.055 * t : 0),
          h * t * (fan * 1.24 + 0.09 * Math.sin(a + t * 6))];
      };
      const steps = fine ? 12 : 5;
      const points = Array.from({ length: steps + 1 }, (_, j) => path(j / steps));
      if (form === "eelgrass") {
        ribbon(points, points.map((_, k) => w * 0.5 * (1 - (k / steps) ** 6)), tint, [0, 0, 1]);
        continue;
      }
      if (!fine && moss && i % 2) continue;
      stem(moss || cress ? [root, path(0.5), path(1)] : points, moss ? 0.0011 : 0.00165, tint);
      const count = moss ? 5 : cress ? 4 : form === "starwort" ? 3 : 8;
      for (let j = fine ? 0 : 1; j < count; j += fine ? 1 : 2) {
        const t = 0.22 + 0.76 * j / count, p = path(t), sign = j % 2 ? 1 : -1;
        if (form === "crowfoot" || moss) {
          // A submerged compound leaf forks twice. The final filaments trail
          // downstream even when the petiole starts almost across the flow.
          const d = w * (0.82 + 0.18 * Math.sin(a + j));
          const fork = move(p, [1, 0.08, sign * 0.64], d * 0.45);
          if (fine) stem([p, fork], moss ? 0.0006 : 0.001, tint);
          for (const k of fine ? [-1, 1] : [0]) {
            const joint = move(fork, [1, -0.06, sign * 0.32 + k * 0.42], d * 0.48);
            if (fine) ribbon([fork, joint], [0.00125, 0.001], tint, [0, 0, 1]);
            for (const l of fine && !moss ? [-1, 1] : [0]) {
              const tip = move(joint, [1, 0.1 * Math.sin(j + k), sign * 0.12 + k * 0.24 + l * 0.18], d);
              ribbon([fine ? joint : p, tip], fine ? [0.0015, 0.0004] : [moss ? 0.003 : 0.009, 0], tint, [0, 0, 1]);
            }
          }
        } else {
          const broad = cress || form === "starwort";
          for (const s of broad ? [-1, 1] : [sign]) {
            oval(p, cress ? a + s * 1.15 : s * (broad ? 0.88 : 0.49), w, w * (broad ? 0.42 : 0.18), w * 0.18, tint, broad);
          }
        }
      }
      if (waterline && !young) {
        const p = path(1), head = move(p, [0.28, 1, 0.16 * Math.sin(a)], h - p[1] + (form === "crowfoot" ? r.range(0.012, 0.034) : 0));
        stem([p, head], 0.0014, tint);
        if (form === "crowfoot") mesh.flower(r, () => flower(head, w * r.range(0.123, 0.17), a));
        else for (let j = 0; j < 8; j++) oval(head, a + j * tau / 8, w * (j % 2 ? 0.9 : 1.28), w * 0.31, 0.002, tint, true);
      }
    }
    return mesh.build();
  };
}

export const streamForms = {
  crowfoot: streamPlant("crowfoot"), watercress: streamPlant("watercress"), starwort: streamPlant("starwort"),
  pondweed: streamPlant("pondweed"), eelgrass: streamPlant("eelgrass"), "water-moss": streamPlant("water-moss"),
};
