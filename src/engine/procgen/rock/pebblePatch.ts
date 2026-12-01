import { computeVertexNormals, type ProcMesh } from "../mesh.ts";
import { fbm3 } from "../noise.ts";
import { createStream, streamSeed } from "../random.ts";
import { meshStats, type MeshStats } from "../stats.ts";
import { icosphere } from "./icosphere.ts";
import { colorize } from "./rockGenerator.ts";

export interface PebblePatchParams {
  seed: number;
  count: number;
  radius: number;
  sizeMin: number;
  sizeMax: number;
  flatness: number;
  embed: number;
  noiseAmplitude: number;
  noiseScale: number;
  noiseOctaves: number;
  lods: number[];
}

type PebblePatchResult = { ok: true; lods: ProcMesh[]; stats: MeshStats[]; pebbles: number }
  | { ok: false; report: { code: "vertex-budget"; message: string; lod: number; requestedVertices: number; vertexCap: number } };

function finite(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

export function normalizePebblePatchParams(input: Readonly<Record<string, unknown>> = {}): PebblePatchParams {
  const sizeMin = finite(input.sizeMin, 0.04, 0.005, 2);
  const lods = Array.isArray(input.lods) ? input.lods
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value))
    .map(value => Math.floor(Math.max(0, Math.min(5, value)))) : [];
  return {
    seed: Math.trunc(finite(input.seed, 1, -2147483648, 4294967295)) >>> 0,
    count: Math.floor(finite(input.count, 9, 1, 64)),
    radius: finite(input.radius, 0.35, 0.02, 10),
    sizeMin,
    sizeMax: Math.max(sizeMin, finite(input.sizeMax, 0.12, 0.005, 2)),
    flatness: finite(input.flatness, 0.45, 0, 0.85),
    embed: finite(input.embed, 0.3, 0, 0.9),
    noiseAmplitude: finite(input.noiseAmplitude, 0.05, 0, 0.35),
    noiseScale: finite(input.noiseScale, 2, 0.01, 32),
    noiseOctaves: Math.floor(finite(input.noiseOctaves, 2, 1, 8)),
    lods: lods.length ? [...new Set(lods)].sort((a, b) => b - a).slice(0, 4) : [2, 1, 0],
  };
}

interface Pebble {
  x: number;
  z: number;
  footprintRadius: number;
  halfX: number;
  halfZ: number;
  height: number;
  yaw: number;
  noiseSeed: number;
}

function layout(params: PebblePatchParams): Pebble[] {
  const pebbles: Pebble[] = [];
  const stream = createStream(params.seed, "pebble/layout");
  for (let i = 0; i < params.count; i++) {
    const random = stream.fork(String(i));
    const diameter = random.range(params.sizeMin, params.sizeMax);
    const yaw = random.range(0, 2 * Math.PI);
    const halfX = diameter / 2 * random.range(0.75, 1.25);
    const halfZ = diameter / 2 * random.range(0.75, 1.25);
    // Enclose the stretched surface as well as the placement circle. Each
    // noise gradient has two unit components, so |fBm| is bounded by 2.
    const footprintRadius = Math.max(0.45 * diameter, Math.max(halfX, halfZ) * (1 + 2 * params.noiseAmplitude));
    for (let attempt = 0; attempt < 24; attempt++) {
      const angle = random.range(0, 2 * Math.PI);
      const distance = params.radius * Math.sqrt(random.next());
      const x = distance * Math.cos(angle), z = distance * Math.sin(angle);
      if (pebbles.some(other => Math.hypot(x - other.x, z - other.z) < footprintRadius + other.footprintRadius)) continue;
      pebbles.push({
        x, z, footprintRadius, halfX, halfZ, height: diameter * (1 - params.flatness), yaw,
        noiseSeed: streamSeed(params.seed, `pebble/displacement/${i}`),
      });
      break;
    }
  }
  return pebbles;
}

function patchMesh(level: number, pebbles: Pebble[], params: PebblePatchParams): ProcMesh {
  const { directions, indices } = icosphere(level);
  // Put an antipodal pair at the poles even on the unsubdivided sphere.
  // This gives every unperturbed pebble its full height at every resolution.
  const [sinTilt, cosTilt] = directions[1]!;
  const positions = new Float32Array(pebbles.length * directions.length * 3);
  const mesh: ProcMesh = { positions, normals: new Float32Array(0), indices: new Uint32Array(pebbles.length * indices.length) };
  for (const [i, pebble] of pebbles.entries()) {
    const firstVertex = i * directions.length;
    const cosYaw = Math.cos(pebble.yaw), sinYaw = Math.sin(pebble.yaw);
    const noise = { seed: pebble.noiseSeed, octaves: params.noiseOctaves, lacunarity: 2, gain: 0.5 };
    const halfY = pebble.height / 2;
    const centerY = halfY - pebble.height * params.embed;
    for (const [vertex, [dx, dy, z]] of directions.entries()) {
      const x = dx * cosTilt - dy * sinTilt;
      const y = dx * sinTilt + dy * cosTilt;
      const radius = 1 + params.noiseAmplitude * fbm3(
        x * params.noiseScale + 19.1, y * params.noiseScale + 7.7, z * params.noiseScale - 3.4, noise,
      );
      const scaledX = x * radius * pebble.halfX, scaledZ = z * radius * pebble.halfZ;
      const offset = (firstVertex + vertex) * 3;
      positions[offset] = pebble.x + scaledX * cosYaw + scaledZ * sinYaw;
      positions[offset + 1] = centerY + y * radius * halfY;
      positions[offset + 2] = pebble.z - scaledX * sinYaw + scaledZ * cosYaw;
    }
    for (let index = 0; index < indices.length; index++) {
      mesh.indices[i * indices.length + index] = firstVertex + indices[index]!;
    }
  }
  computeVertexNormals(mesh);
  colorize(mesh);
  return mesh;
}

export function generatePebblePatch(
  input: Readonly<Partial<PebblePatchParams>> | Readonly<Record<string, unknown>> = {},
  options: { vertexCap?: number } = {},
): PebblePatchResult {
  const params = normalizePebblePatchParams({ ...input });
  const vertexCap = Math.floor(finite(options.vertexCap, 20000, 0, 200000));
  for (const [lod, level] of params.lods.entries()) {
    const vertices = params.count * (10 * 4 ** level + 2);
    if (vertices > vertexCap) return { ok: false, report: {
      code: "vertex-budget", message: `LOD${lod} requests ${vertices} vertices; cap is ${vertexCap}`,
      lod, requestedVertices: vertices, vertexCap,
    } };
  }
  const pebbles = layout(params);
  const lods = params.lods.map(level => patchMesh(level, pebbles, params));
  return { ok: true, lods, stats: lods.map(meshStats), pebbles: pebbles.length };
}
