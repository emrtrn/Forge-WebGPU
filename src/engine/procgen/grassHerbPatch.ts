import type { GrassClumpShape } from "./grassClump.ts";
import type { HerbShape } from "./grassHerbs.ts";
import { MeshBuilder, type ProcMesh } from "./mesh.ts";
import { createStream } from "./random.ts";
import { pointAt, unit } from "./vector.ts";

export function herbWind(height: number, plantHeight: number, phase: number) {
  const t = Math.min(1, Math.max(0, height / plantHeight));
  return [t * t, 0.32 * t * t, phase, 0.15 * t ** 3];
}

/** Assemble independent plants in centre-to-rim order, with the same root positions in both LODs. */
export function generateHerbPatch<S extends HerbShape>(shape: S & Pick<GrassClumpShape, "footprint" | "aspect" | "dome">,
  seed: number, count: number, makeMesh: (shape: S, seed: number, lod: number) => ProcMesh,
  [nearBudget, farBudget]: readonly [number, number] = [3000, 400], includeCards = false) {
  const stream = createStream(seed, "herb-patch");
  const turn = stream.range(0, 2 * Math.PI);
  const turnCos = Math.cos(turn), turnSin = Math.sin(turn);
  const aspect = Math.sqrt(shape.aspect ?? 1.6), radius = shape.footprint ?? 0.45;
  const rx = radius * aspect, rz = radius / aspect;
  const dome = shape.dome ?? 0.55;
  const plants = Array.from({ length: count }, (_, index) => {
    const random = stream.fork(String(index));
    const rho = ((index + 0.35) / count) ** 0.66;
    const bearing = index * 2.39996 + random.range(-0.32, 0.32);
    const localX = Math.cos(bearing) * rx, localZ = Math.sin(bearing) * rz;
    const dx = localX * turnCos - localZ * turnSin;
    const dz = localZ * turnCos + localX * turnSin;
    const outward = Math.atan2(dz, dx);
    const twist = random.range(0, 2 * Math.PI);
    const plantSeed = random.int(0, 0xffffffff);
    const heightScale = (1 - 0.75 * dome * rho ** 2) * random.range(0.87, 1.12);
    const lean = 0.32 * dome * rho;
    return { rho, dx, dz, heightScale, leanX: lean * Math.cos(outward), leanZ: lean * Math.sin(outward),
      cos: Math.cos(twist), sin: Math.sin(twist), plantSeed, phase: random.next() };
  });

  const triangles = (mesh: ProcMesh) => mesh.indices.length / 3;
  const fitCoarse = (budget: number) => {
    for (let shoots = shape.shoots; shoots > 1; shoots--) {
      const meshes = plants.map(({ plantSeed }) => makeMesh({ ...shape, shoots }, plantSeed, 1));
      if (meshes.reduce((sum, mesh) => sum + triangles(mesh), 0) <= budget) return { meshes, shoots };
    }
    return { meshes: plants.map(({ plantSeed }) => makeMesh({ ...shape, shoots: 1 }, plantSeed, 1)), shoots: 1 };
  };
  // If even one shoot per plant is too costly, keep an even sample from centre to rim (as the far LOD below).
  const sample = (meshes: ProcMesh[], budget: number): Set<number> | undefined => {
    if (meshes.reduce((sum, mesh) => sum + triangles(mesh), 0) <= budget) return undefined;
    const keep = Math.max(1, Math.min(count, Math.floor(budget / Math.max(...meshes.map(triangles)))));
    return new Set(Array.from({ length: keep }, (_, i) => keep === 1 ? 0 : Math.round(i * (count - 1) / (keep - 1))));
  };
  const { meshes: near } = fitCoarse(nearBudget);
  const nearVisible = sample(near, nearBudget);
  let remaining = nearBudget - near.reduce((sum, mesh, index) => sum + (!nearVisible || nearVisible.has(index) ? triangles(mesh) : 0), 0);
  for (const [index, { plantSeed }] of plants.entries()) {
    if (nearVisible && !nearVisible.has(index)) continue;
    const detailed = makeMesh(shape, plantSeed, 0);
    const cost = triangles(detailed) - triangles(near[index]!);
    if (cost > remaining) break;
    near[index] = detailed;
    remaining -= cost;
  }
  const { meshes: far, shoots } = fitCoarse(farBudget);
  const farCost = Math.max(...far.map(triangles));
  const keep = Math.min(count, Math.floor(farBudget / farCost));
  const visible = new Set(Array.from({ length: keep }, (_, i) => keep === 1 ? 0 : Math.round(i * (count - 1) / (keep - 1))));
  const rootRadii = plants.map((_, index) => {
    let extent = 0;
    for (const mesh of [near[index]!, far[index]!]) {
      for (let i = 0; i < mesh.positions.length; i += 3) {
        if (mesh.positions[i + 1] === 0) extent = Math.max(extent, Math.hypot(mesh.positions[i]!, mesh.positions[i + 2]!));
      }
    }
    return extent;
  });

  const assemble = (meshes: ProcMesh[], selected?: ReadonlySet<number>) => {
    const builder = new MeshBuilder(), wind: number[] = [];
    for (const [index, plant] of plants.entries()) {
      if (selected && !selected.has(index)) continue;
      const mesh = meshes[index]!;
      const { rho, dx, dz, heightScale, leanX, leanZ, cos, sin, phase } = plant;
      const rootRadius = rootRadii[index]!;
      const horizontalScale = rootRadius > rz * 0.95 ? rz * 0.95 / rootRadius : 1;
      const centre = rho * (1 - rootRadius * horizontalScale / rz);
      const vertexOffset = wind.length / 4;
      for (let vertex = 0; vertex < mesh.positions.length / 3; vertex++) {
        const [x, y, z] = pointAt(mesh.positions, vertex);
        const [nx, ny, nz] = pointAt(mesh.normals, vertex);
        const normalX = (nx * cos - nz * sin) / horizontalScale, normalZ = (nx * sin + nz * cos) / horizontalScale;
        const rgba = mesh.colors?.subarray(vertex * 4, vertex * 4 + 4);
        builder.addVertex([
          horizontalScale * (x * cos - z * sin) + dx * centre + y * leanX,
          y * heightScale,
          horizontalScale * (x * sin + z * cos) + dz * centre + y * leanZ,
        ], unit([normalX, (ny - normalX * leanX - normalZ * leanZ) / heightScale, normalZ]),
        rgba ? [rgba[0]!, rgba[1]!, rgba[2]!, rgba[3]!] : undefined);
        wind.push(...herbWind(y, shape.height, phase));
      }
      for (let i = 0; i < mesh.indices.length; i += 3) {
        builder.addTriangle(vertexOffset + mesh.indices[i]!, vertexOffset + mesh.indices[i + 1]!, vertexOffset + mesh.indices[i + 2]!);
      }
    }
    return { mesh: builder.build(), wind: new Float32Array(wind) };
  };
  const lods = [assemble(near, nearVisible), assemble(far, visible)] as const;
  if (!includeCards) return lods;
  // Reuse LOD 1's plant selection, shoot count and root transforms in the card mesh.
  const cards = plants.map(({ plantSeed }) => makeMesh({ ...shape, shoots }, plantSeed, 2));
  return [...lods, assemble(cards, visible)] as const;
}
