// Ground pieces that never move and stand in one place (a terrain's road chunks): every piece of a material is one
// mesh. Their geometry shares buffers and each piece's level of detail has a fixed indirect command; a view draws the
// commands of the pieces it sees. A piece drawn alone cost a scene object, a draw of three's and a GPU cull each, for
// every view (L01 drive: a third of a road's submission).
//
// - The pieces draw as the single placement of the automatic LOD path does (gpuDrivenBatch.ts): the source material
//   itself, one matrix, the level by the distance from the shared origin.
// - Three renders a reflection from inside another view's draw: the list a view chose is put back when the inner one ends.

import {
  BufferAttribute, Frustum, IndirectStorageBufferAttribute, Matrix4, Mesh, Sphere, Vector2, Vector3,
  type BufferGeometry, type Camera, type Material, type Object3D, type WebGPURenderer,
} from "three/webgpu";
import { SCENE_SOURCE_KEY } from "../../engine/perf/sceneCost.ts";
import { projectedLodStarts, type TriangleData } from "../../engine/geometry/triangleData.ts";
import { markCover } from "../gpu/gpuDrivenBatch.ts";
import { buildGeometryPool, describeGroupPiece, geometryForPool, groupSurfaceKey, type GroupGeometryPiece } from "../gpu/groupGeometry.ts";

/** Vertices one mesh's buffers hold at most: an attribute stays far under WebGPU's default buffer limit. */
const MAX_VERTICES = 2 ** 21;
const IDENTITY = new Matrix4();

export interface PlacedChunk {
  /** Owned by the drawing from here on. */
  readonly geometry: BufferGeometry;
  readonly material: Material;
  /** Its automatic levels, the geometry itself first; null draws it whole at every distance. */
  readonly lods: TriangleData["lods"] | null;
}

interface Piece {
  readonly sphere: Sphere;
  readonly errors: readonly number[];
  /** Index count and byte offset of each level's command. */
  readonly counts: readonly number[];
  readonly offsets: readonly number[];
}

const viewProjection = new Matrix4(), frustum = new Frustum(), eye = new Vector3(), origin = new Vector3();
const sphere = new Sphere(), size = new Vector2();

/** The level of a piece `away` metres from the shared origin (projectedLodStarts gives each level's first metre). */
function levelAt(starts: readonly number[], away: number): number {
  let level = 0;
  for (const start of starts) if (away >= start) level += 1;
  return level;
}

export class PlacedChunkMesh extends Mesh<BufferGeometry, Material> {
  private readonly pieces: readonly Piece[];
  /** One list a view, by how deep it is nested in another's draw. */
  private readonly lists: number[][] = [];
  private depth = 0;

  constructor(geometry: BufferGeometry, material: Material, pieces: readonly Piece[]) {
    super(geometry, material);
    this.pieces = pieces;
  }

  private sees(view: { intersectsSphere(sphere: Sphere): boolean }, piece: Piece): boolean {
    return view.intersectsSphere(sphere.copy(piece.sphere).applyMatrix4(this.matrixWorld));
  }

  override intersectsFrustum(view: Parameters<Mesh["intersectsFrustum"]>[0]): boolean {
    return this.pieces.some((piece) => this.sees(view, piece));
  }

  override onBeforeRender = (renderer: unknown, _scene: unknown, camera: Camera): void => {
    const list = this.lists[this.depth] ??= [];
    this.depth += 1;
    list.length = 0;
    this.geometry.indirectOffset = list;
    const { info } = renderer as { info: { update(object: Object3D, count: number, instances: number): void } };
    const target = (renderer as WebGPURenderer).getRenderTarget();
    const height = target ? target.height : (renderer as WebGPURenderer).getDrawingBufferSize(size).y;
    const pixelScale = Math.abs(camera.projectionMatrix.elements[5]!) * Math.max(1, height) / 2;
    const perspective = (camera as { isPerspectiveCamera?: boolean }).isPerspectiveCamera === true;
    const { reversedDepth } = camera as { reversedDepth?: boolean };
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, reversedDepth);
    const away = eye.setFromMatrixPosition(camera.matrixWorld).distanceTo(origin.setFromMatrixPosition(this.matrixWorld));
    for (const piece of this.pieces) {
      if (!this.sees(frustum, piece)) continue;
      const level = piece.errors.length === 1 ? 0
        : levelAt(projectedLodStarts(piece.errors, piece.sphere.radius + piece.sphere.center.length(), pixelScale, perspective, 1), away);
      list.push(piece.offsets[level]!);
      info.update(this, piece.counts[level]!, 1);
    }
  };

  override onAfterRender = (): void => {
    this.depth -= 1;
    if (this.depth > 0) this.geometry.indirectOffset = this.lists[this.depth - 1]!;
  };

  /** A click goes through it, as through the road below. */
  override raycast(): void {}
}

/** One mesh for each material and vertex layout of `chunks`. */
export function placedChunkMeshes(chunks: readonly PlacedChunk[], name: string): PlacedChunkMesh[] {
  interface Surface { readonly material: Material; readonly chunks: { chunk: PlacedChunk; piece: GroupGeometryPiece }[]; vertices: number }
  const surfaces: Surface[] = [], open = new Map<string, Surface>();
  for (const [index, chunk] of chunks.entries()) {
    const { geometry, material, lods } = chunk;
    if (lods && lods.length > 1) {
      // The levels share the piece's vertices: their indices follow one another.
      const all = new Uint32Array(lods.reduce((sum, { indices }) => sum + indices.length, 0));
      let at = 0;
      for (const { indices } of lods) { all.set(indices, at); at += indices.length; }
      geometry.setIndex(new BufferAttribute(all, 1));
    }
    const piece = describeGroupPiece(geometry, IDENTITY), key = groupSurfaceKey(piece, material.uuid, String(index));
    const vertices = geometry.attributes.position!.count;
    let surface = open.get(key);
    if (!surface || surface.vertices + vertices > MAX_VERTICES) {
      surfaces.push(surface = { material, chunks: [], vertices: 0 });
      open.set(key, surface);
    }
    surface.chunks.push({ chunk, piece });
    surface.vertices += vertices;
  }
  return surfaces.map(({ material, chunks: own }) => {
    const pool = buildGeometryPool(own.map(({ piece }) => piece));
    const commands: number[] = [];
    const pieces = own.map(({ chunk: { geometry, lods }, piece }): Piece => {
      const { firstIndex, baseVertex } = pool.pieces.get(piece.key)!;
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      const counts = lods && lods.length > 1 ? lods.map(({ indices }) => indices.length) : [geometry.index?.count ?? geometry.attributes.position!.count];
      let first = firstIndex;
      const offsets = counts.map((count) => {
        const offset = commands.length * Uint32Array.BYTES_PER_ELEMENT;
        commands.push(count, 1, first, baseVertex, 0);
        first += count;
        return offset;
      });
      return { sphere: geometry.boundingSphere!, errors: lods && lods.length > 1 ? lods.map(({ error }) => error) : [0], counts, offsets };
    });
    const geometry = geometryForPool(pool);
    geometry.setIndirect(new IndirectStorageBufferAttribute(new Uint32Array(commands), 1), []);
    const mesh = new PlacedChunkMesh(geometry, material, pieces);
    mesh.name = `${name}/${material.name || "material"}`;
    return mesh;
  });
}

export interface PlacedChunks {
  /** Compiled and in the scene. */
  readonly ready: boolean;
  readonly meshes: readonly PlacedChunkMesh[];
  dispose(): void;
}

export interface PlacedChunksOptions {
  readonly name: string;
  /** The scene-cost bucket its meshes count in (`SCENE_SOURCE_KEY`). */
  readonly source: string;
  readonly parent: Object3D;
  readonly matrix: Matrix4;
  readonly prepare?: (objects: readonly Object3D[], signal?: AbortSignal) => Promise<void>;
  /** They block rain and snow; called once they are drawn. */
  readonly covers?: () => void;
}

/** Draws `chunks` under `parent` once their pipelines are ready. */
export function createPlacedChunks(chunks: readonly PlacedChunk[], options: PlacedChunksOptions): PlacedChunks {
  const meshes = placedChunkMeshes(chunks, options.name);
  const preparation = new AbortController();
  let ready = false, disposed = false;
  for (const mesh of meshes) {
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(options.matrix);
    mesh.matrixWorldNeedsUpdate = true;
    mesh.userData[SCENE_SOURCE_KEY] = options.source;
    if (options.covers) markCover(mesh);
  }
  const show = (): void => {
    if (disposed) return;
    for (const mesh of meshes) options.parent.add(mesh);
    ready = true;
    options.covers?.();
  };
  const work = options.prepare?.(meshes, preparation.signal);
  if (work) work.then(show, (error: unknown) => {
    if (disposed) return;
    console.warn(`forge render: ${options.name} warmup failed`, error);
    show();
  });
  else show();
  return {
    get ready() { return ready; },
    meshes,
    dispose() {
      if (disposed) return;
      disposed = true;
      preparation.abort();
      const release = (): void => {
        for (const mesh of meshes) {
          mesh.geometry.indirect?.dispose();
          mesh.geometry.dispose();
        }
      };
      for (const mesh of meshes) mesh.removeFromParent();
      // The renderer may still be compiling them.
      if (work && !ready) void work.then(release, release);
      else release();
    },
  };
}
