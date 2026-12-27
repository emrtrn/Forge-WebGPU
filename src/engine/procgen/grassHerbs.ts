import { MeshBuilder } from "./mesh.ts";
import { createStream, type RandomStream } from "./random.ts";

import type { Vec3 } from "./vector.ts";

export interface HerbShape {
  readonly height: number;
  readonly width: number;
  readonly bend: number;
  readonly shoots: number;
}

export type CropStage = "ripe" | "green";

const TAU = 2 * Math.PI;
const spread = (bend: number) => 0.52 + bend * 0.8;
const green: Vec3 = [0.126, 0.251, 0.032];
const stemGreen: Vec3 = [0.118, 0.205, 0.025];

export const add = (point: Vec3, angle: number, reach: number, rise = 0): Vec3 => [
  point[0] + Math.cos(angle) * reach,
  point[1] + rise,
  point[2] + Math.sin(angle) * reach,
];

export const color = (rgb: Vec3, shade: number) => [rgb[0] * shade, rgb[1] * shade, rgb[2] * shade, 1] as const;

/** COLOR_0.a is the opening threshold for the whole flower, including its centre. */
export class FlowerMeshBuilder extends MeshBuilder {
  private threshold = 1;

  flower(stream: RandomStream, draw: () => void): void {
    // Fork by flower identity so detail and draw order never change its threshold.
    this.threshold = stream.fork("blossom").range(0.1, 0.8);
    draw();
    this.threshold = 1;
  }

  override addVertex(position: Vec3, normal?: Vec3, rgba?: readonly [number, number, number, number]): number {
    if (this.threshold === 1) return super.addVertex(position, normal, rgba);
    const [r, g, b] = rgba ?? [1, 1, 1];
    return super.addVertex(position, normal, [r, g, b, this.threshold]);
  }
}

export function strip(builder: MeshBuilder, rows: number[][]) {
  let previous = rows[0]!;
  for (const row of rows.slice(1)) {
    for (let side = 0; side + 1 < Math.max(previous.length, row.length); side++) {
      if (previous.length === 1) builder.addTriangle(previous[0]!, row[side + 1]!, row[side]!);
      else if (row.length === 1) builder.addTriangle(previous[side]!, previous[side + 1]!, row[0]!);
      else {
        builder.addTriangle(previous[side]!, previous[side + 1]!, row[side]!);
        builder.addTriangle(previous[side + 1]!, row[side + 1]!, row[side]!);
      }
    }
    previous = row;
  }
}

export function stem(builder: MeshBuilder, root: Vec3, angle: number, reach: number, height: number, halfWidth: number, detailed: boolean, pigment = stemGreen,
  sections = detailed ? [0, 0.35, 0.72, 1] : [0, 0.60, 1]) {
  // Crossed ribbons keep a narrow stem visible when viewed from the side.
  for (const axis of [angle + Math.PI / 2, angle]) {
    strip(builder, sections.map((t) => {
      const point = add(root, angle, reach * t ** 1.6, height * t);
      const width = halfWidth * (1 - 0.46 * t);
      return [-1, 1].map((side) => builder.addVertex(add(point, axis, side * width), undefined,
        color(pigment, 0.55 + 0.53 * t)));
    }));
  }
  return add(root, angle, reach, height);
}

export function blade(builder: MeshBuilder, root: Vec3, angle: number, length: number, width: number, rise: number, shade: number, shape: "leaflet" | "petal" | "stem-leaf", detailed: boolean) {
  const sections = detailed ? [0, 0.23, 0.44, 0.58, 0.74, 0.88, 1] : [0, 0.48, 0.79, 1];
  const lateral = angle + Math.PI / 2;
  strip(builder, sections.map((t) => {
    const edge = shape === "leaflet" ? Math.sin(Math.PI * t) ** 0.62 * (0.78 + 0.34 * t)
      : shape === "petal" ? Math.sin(Math.PI * t) ** 0.55 * (0.54 + 0.68 * t)
        : Math.sin(Math.PI * t) * (1.16 - 0.36 * t);
    const center = add(root, angle, length * t, rise * t + length * 0.11 * Math.sin(Math.PI * t));
    const rgb: Vec3 = shape === "petal" ? [0.87 + 0.07 * t, 0.43 + 0.27 * t, 0.013 + 0.022 * t] : green;
    if (t === 0 || t === 1) return [builder.addVertex(center, undefined, color(rgb, shade * (0.82 + 0.18 * t)))];
    return [-1, 0, 1].map((side) => {
      const crease = shape === "leaflet" ? 0.0018 : 0.0006;
      const mark = shape === "leaflet" && detailed && (side === 0 ? t === 0.44 : t === 0.58);
      const tint: Vec3 = mark ? [0.223, 0.345, 0.078] : rgb;
      return builder.addVertex(add(center, lateral, width * edge * side, -Math.abs(side) * crease), undefined,
        color(tint, shade * (side === 0 ? 1.09 : 0.88)));
    });
  }));
}

export function cloverMesh(shape: HerbShape, seed: number, lod: number) {
  const builder = new MeshBuilder();
  const detailed = lod === 0;
  const random = createStream(seed, "pg8/clover");
  const origin = random.range(0, TAU);
  for (let index = 0; index < shape.shoots; index++) {
    const shoot = random.fork(String(index));
    if (!detailed && index % 2 === 1) continue;
    const heading = origin + index * TAU / shape.shoots + shoot.range(-0.27, 0.27);
    const height = shoot.range(0.079, 0.142) * shape.height / 0.14;
    const petiole = stem(builder, add([0, 0, 0], heading, 0.009), heading,
      shoot.range(0.034, 0.066) * spread(shape.bend), height, 0.00105, detailed);
    for (let leaflet = 0; leaflet < 3; leaflet++) {
      const angle = heading + (leaflet - 1) * 1.27 + shoot.range(-0.10, 0.10);
      const length = shoot.range(0.031, 0.052) * (leaflet === 1 ? 1.13 : 0.88);
      blade(builder, petiole, angle, length, length * 0.39 * shape.width / 0.02, shoot.range(-0.005, 0.012),
        shoot.range(0.69, 1.18), "leaflet", detailed);
    }
  }
  return builder.build();
}

function flowerCenter(builder: MeshBuilder, top: Vec3, radius: number, shade: number) {
  const core = builder.addVertex([top[0], top[1] + 0.003, top[2]], undefined, color([0.82, 0.39, 0.019], shade));
  const rim = Array.from({ length: 8 }, (_, index) => builder.addVertex(add(top, TAU * index / 8, radius), undefined,
    color([0.61, 0.234, 0.008], shade)));
  for (let index = 0; index < rim.length; index++) builder.addTriangle(core, rim[(index + 1) % rim.length]!, rim[index]!);
}

export function yellowFlowerMesh(shape: HerbShape, seed: number, lod: number) {
  const builder = new MeshBuilder();
  const detailed = lod === 0;
  const random = createStream(seed, "pg8/yellow-flower");
  const origin = random.range(0, TAU);
  for (let index = 0; index < shape.shoots; index++) {
    const shoot = random.fork(String(index));
    const heading = origin + index * TAU / shape.shoots + shoot.range(-0.38, 0.38);
    const height = shoot.range(0.215, 0.365) * shape.height / 0.31;
    const reach = shoot.range(0.037, 0.088) * spread(shape.bend);
    const top = stem(builder, [0, 0, 0], heading, reach, height, 0.0014, detailed);
    for (let leaf = 0; leaf < 3; leaf++) {
      const at = (0.16 + 0.13 * leaf) * height;
      const base = add([0, 0, 0], heading, reach * (at / height) ** 1.6, at);
      const length = shoot.range(0.043, 0.075);
      if (detailed || leaf === 0) blade(builder, base, heading + 1.4 + leaf * 2.27, length,
        0.012, 0.015, 0.83, "stem-leaf", detailed);
    }
    const size = shoot.range(0.013, 0.019);
    const phase = shoot.range(0, TAU);
    for (let petal = 0; petal < 5; petal++) {
      const angle = phase + petal * TAU / 5;
      const base = add(top, angle, 0.003, -0.001);
      blade(builder, base, angle, size, size * 0.48 * shape.width / 0.009, 0.004, shoot.range(0.90, 1), "petal", detailed);
    }
    flowerCenter(builder, top, size * 0.32, 1);
  }
  return builder.build();
}

function grain(builder: MeshBuilder, root: Vec3, heading: number, length: number, rise: number, halfWidth: number, pigment: Vec3, detailed: boolean) {
  const tip = add(root, heading, length, rise);
  const center = add(root, heading, length * 0.39, rise * 0.43);
  const rows = [[builder.addVertex(root, undefined, color(pigment, 0.64))]];
  const section = (p: Vec3, width: number, lift: number, shade: number) => [
    builder.addVertex(add(p, heading + Math.PI / 2, -width), undefined, color(pigment, shade)),
    builder.addVertex([p[0], p[1] + lift, p[2]], undefined, color(pigment, shade * 1.19)),
    builder.addVertex(add(p, heading + Math.PI / 2, width), undefined, color(pigment, shade * 0.88)),
  ];
  rows.push(section(center, halfWidth, halfWidth * 0.67, 0.91));
  if (detailed) rows.push(section(add(root, heading, length * 0.78, rise * 0.79), halfWidth * 0.62, halfWidth * 0.40, 0.99));
  rows.push([builder.addVertex(tip, undefined, color(pigment, 0.82))]);
  strip(builder, rows);
  return tip;
}

export function strawHeadMesh(shape: HerbShape, seed: number, lod: number) {
  const detailed = lod === 0;
  const builder = new MeshBuilder();
  const family = createStream(seed, "pg8/straw-head");
  const phase = family.range(0, TAU);
  for (let index = 0; index < shape.shoots; index++) {
    const shoot = family.fork(String(index));
    const heading = phase + index * 0.43 + shoot.range(-0.19, 0.19);
    const root = add([0, 0, 0], phase + index * TAU / shape.shoots, shoot.range(0.008, 0.025));
    const height = shoot.range(0.356, 0.485) * shape.height / 0.50;
    const lean = shoot.range(0.095, 0.177) * spread(shape.bend);
    const pigment: Vec3 = [0.30, 0.218, 0.082];
    const top = stem(builder, root, heading, lean, height, 0.00165, detailed, pigment);
    const leafCount = detailed ? 2 : 1;
    for (let leaf = 0; leaf < leafCount; leaf++) {
      const t = 0.24 + leaf * 0.19;
      const base = add(root, heading, lean * t ** 1.6, height * t);
      grain(builder, base, heading + (leaf === 0 ? 1.7 : -1.48), 0.105 - leaf * 0.021,
        0.059 - leaf * 0.011, 0.0052, [0.35, 0.276, 0.103], detailed);
    }

    const headReach = shoot.range(0.041, 0.074);
    const headHeight = shoot.range(0.055, 0.076);
    const chaff: Vec3 = [0.48, 0.313, 0.139];
    stem(builder, top, heading, headReach, headHeight, 0.00125, detailed, chaff);
    for (let tier = 0; tier < 6; tier++) {
      if (!detailed && tier === 2) continue;
      const t = (tier + 0.22) / 6;
      const base = add(top, heading, headReach * t ** 1.6, headHeight * t);
      const width = (1 - t * 0.54) * shape.width;
      const bend = 0.51 + 0.40 * (1 - t);
      const glume: Vec3 = tier % 2 === 0 ? chaff : [0.565, 0.398, 0.187];
      for (const side of [-1, 1]) {
        const bearing = heading + side * bend;
        const tip = grain(builder, base, bearing, 0.018 - 0.007 * t, 0.022 - 0.008 * t, width, glume, detailed);
        if (detailed && tier >= 2) {
          grain(builder, tip, bearing - side * 0.13, 0.016, 0.012, 0.0006, [0.446, 0.289, 0.112], false);
        }
      }
    }
  }
  return builder.build();
}

/** Near-vertical field shoots with long blades and a continuous head silhouette in both LODs. */
export function cropSeedHeadMesh(shape: HerbShape, seed: number, lod: number, stage: CropStage) {
  const builder = new MeshBuilder(), detailed = lod === 0;
  const ripe = stage === "ripe";
  const stalk: Vec3 = ripe ? [0.48, 0.32, 0.10] : [0.17, 0.34, 0.040];
  const leaf: Vec3 = ripe ? [0.46, 0.35, 0.125] : [0.16, 0.36, 0.046];
  const kernel: Vec3 = ripe ? [0.69, 0.48, 0.19] : [0.26, 0.43, 0.081];
  const rng = createStream(seed, "field-crop");
  const origin = rng.range(0, TAU);
  for (let index = 0; index < shape.shoots; index++) {
    const shoot = rng.fork(String(index));
    const heading = origin + index * TAU / shape.shoots + shoot.range(-0.3, 0.3);
    const root = add([0, 0, 0], heading, shoot.range(0.009, 0.029));
    const height = shape.height * shoot.range(0.86, 1.10);
    const reach = height * (0.025 + shape.bend * 0.19);
    const top = stem(builder, root, heading, reach, height * 0.82, shape.width * 0.18, detailed, stalk);
    for (let bladeIndex = 0; bladeIndex < (detailed ? 2 : 1); bladeIndex++) {
      const t = 0.29 + 0.18 * bladeIndex, axis = heading + (bladeIndex === 0 ? 1.45 : -1.8);
      const base = add(root, heading, reach * t ** 1.6, top[1] * t);
      const rim = add(base, axis, height * (ripe ? 0.13 : 0.18), height * 0.095);
      const vertices = [
        builder.addVertex(base, undefined, color(leaf, 0.51)),
        builder.addVertex(add(rim, axis + Math.PI / 2, -shape.width), undefined, color(leaf, 1.05)),
        builder.addVertex(add(rim, axis + Math.PI / 2, shape.width), undefined, color(leaf, 0.8)),
        builder.addVertex(add(rim, axis, height * 0.13, height * (ripe ? 0.035 : 0.09)), undefined, color(leaf, 0.89)),
      ];
      builder.addTriangle(vertices[0]!, vertices[1]!, vertices[2]!);
      builder.addTriangle(vertices[1]!, vertices[3]!, vertices[2]!);
    }
    const headWidth = shape.width * (ripe ? 1.35 : 0.75);
    const headHeight = height * (ripe ? 0.19 : 0.14);
    if (!detailed) {
      grain(builder, top, heading, headWidth * 1.5, headHeight, headWidth, kernel, false);
      continue;
    }
    for (let tier = 0; tier < 4; tier++) {
      const base = add(top, heading, reach * tier / 18, headHeight * tier / 5);
      const width = headWidth * (1 - 0.12 * tier);
      for (const side of [-1, 1]) {
        grain(builder, base, heading + side * 0.88, width * 1.45, headHeight * 0.36, width * 0.72, kernel, false);
      }
    }
  }
  return builder.build();
}

export function rosetteMesh(shape: HerbShape, seed: number, lod: number) {
  const builder = new MeshBuilder();
  const detailed = lod === 0;
  const random = createStream(seed, "rosette");
  const phase = random.range(0, TAU);
  for (let index = 0; index < shape.shoots; index++) {
    if (!detailed && index % 2 !== 0) continue;
    const leaf = random.fork(String(index));
    const heading = phase + index * TAU / shape.shoots + leaf.range(-0.25, 0.25);
    const length = shape.height * leaf.range(0.95, 1.5);
    const rise = shape.height * leaf.range(0.3, 0.72);
    const width = shape.width * leaf.range(0.87, 1.24);
    blade(builder, [0, 0, 0], heading, length * spread(shape.bend), width, rise, leaf.range(0.76, 1.33), "stem-leaf", detailed);
  }
  return builder.build();
}

function bell(builder: MeshBuilder, root: Vec3, heading: number, length: number, width: number, shade: number, detailed: boolean) {
  // The tube tilts out and down. Its open mouth keeps five lobes in both LODs.
  const sections: readonly (readonly [number, number])[] = detailed ? [[0, 0.18], [0.43, 0.63], [0.78, 0.87], [1, 1]]
    : [[0, 0.18], [0.60, 0.72], [1, 1]];
  const sides = 10;
  const rings = sections.map(([t, flare]) => Array.from({ length: sides }, (_, index) => {
    const theta = index * TAU / sides;
    const lobe = index % 2 === 0 ? 1 : 0.72;
    const at = t === 1 ? 0.79 + 0.21 * lobe : t;
    const radius = width * flare * (t === 1 ? lobe : 1);
    const axial = add(root, heading, length * at * 0.8 + Math.sin(theta) * radius * 0.6, -length * at * 0.6 + Math.sin(theta) * radius * 0.8);
    return builder.addVertex(add(axial, heading + Math.PI / 2, Math.cos(theta) * radius), undefined,
      color([0.18 + 0.29 * at, 0.125 + 0.18 * at, 0.52 + 0.23 * at], shade));
  }));
  for (let section = 1; section < rings.length; section++) {
    const a = rings[section - 1]!, b = rings[section]!;
    for (let side = 0; side < sides; side++) {
      const next = (side + 1) % sides;
      builder.addTriangle(a[side]!, b[side]!, a[next]!);
      builder.addTriangle(a[next]!, b[side]!, b[next]!);
    }
  }
}

export function bellflowerMesh(shape: HerbShape, seed: number, lod: number) {
  const builder = new MeshBuilder();
  const detailed = lod === 0;
  const random = createStream(seed, "bellflower");
  const phase = random.range(0, TAU);
  for (let index = 0; index < shape.shoots; index++) {
    const shoot = random.fork(String(index));
    const heading = phase + index * TAU / shape.shoots + shoot.range(-0.33, 0.33);
    const height = shape.height * shoot.range(0.67, 1.13);
    const reach = height * spread(shape.bend) * shoot.range(0.12, 0.26);
    const top = stem(builder, [0, 0, 0], heading, reach, height, 0.00125, detailed);
    const side = heading + shoot.range(0.55, 1.4);
    const leaf = add([0, 0, 0], heading, reach * 0.32 ** 1.6, height * 0.32);
    blade(builder, leaf, side, 0.076, 0.010, 0.022, 0.91, "stem-leaf", detailed);
    if (detailed) blade(builder, [0, 0.008, 0], side - 2.6, 0.085, 0.013, 0.035, 0.81, "stem-leaf", true);
    bell(builder, top, heading, shape.width * shoot.range(1.65, 2.1), shape.width * shoot.range(0.73, 1.04), shoot.range(0.85, 1.07), detailed);
  }
  return builder.build();
}

export function umbelMesh(shape: HerbShape, seed: number, lod: number) {
  const builder = new MeshBuilder();
  const detailed = lod === 0;
  const random = createStream(seed, "umbel");
  const phase = random.range(0, TAU);
  for (let index = 0; index < shape.shoots; index++) {
    const shoot = random.fork(String(index));
    const heading = phase + index * TAU / shape.shoots + shoot.range(-0.25, 0.25);
    const height = shape.height * shoot.range(0.72, 1.08);
    const reach = height * spread(shape.bend) * 0.18;
    const top = stem(builder, [0, 0, 0], heading, reach, height, 0.00155, detailed);
    const fork = add([0, 0, 0], heading, reach * 0.25 ** 1.6, height * 0.25);
    blade(builder, fork, heading + 1, 0.082, 0.013, 0.022, 0.9, "stem-leaf", detailed);
    for (let ray = 0; ray < 5; ray++) {
      const angle = heading + ray * TAU / 5;
      const size = shape.width * shoot.range(0.81, 1.14);
      const head = stem(builder, top, angle, size * 2.4, size * shoot.range(1.8, 2.5), 0.00065, false);
      const cream: Vec3 = [0.76, 0.69, 0.44];
      const center = builder.addVertex(add(head, angle, 0, size * 0.19), undefined, color(cream, 0.76));
      const petals = detailed ? 10 : 6;
      const rim = Array.from({ length: petals }, (_, petal) => {
        const edge = petal % 2 === 0 ? 0.63 : 0.37;
        return builder.addVertex(add(head, angle + petal * TAU / petals, size * edge), undefined, color(cream, 1.12));
      });
      for (let petal = 0; petal < petals; petal++) builder.addTriangle(center, rim[(petal + 1) % petals]!, rim[petal]!);
    }
  }
  return builder.build();
}
