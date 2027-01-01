// Snow lying on static models (KAR-04): one world's shells (materials/snowCap.ts), drawn with the batches they lie on.
//
// - An instance batch registers its parts and placements (`add`); it need not know what is drawn over it.
// - Nothing is built or drawn while no snow lies: a dry world pays one comparison a frame. Shells are built on a worker
//   (snowCapBuilder.ts), one after another; what a changed batch had stays until its new shells are there.
// - Where it may snow (the level has a World Environment) a one-triangle sample compiles the shells' pipeline ahead,
//   off the frame: the first snow compiles nothing.
// - Only placements near the camera are drawn: each batch lists its own again once the camera has gone `RESORT`
//   metres. The shader sinks a shell before its placement leaves the list.
// - A template's shell is shared by its batches; placements of other sizes and tilts have their own.
// - Shells cast no shadow (the model does), cover nothing from rain and are not picked.

import {
  InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBuffer, InterleavedBufferAttribute, BufferAttribute, DynamicDrawUsage, Mesh, Sphere, Vector3,
  type BufferGeometry, type Camera, type Material, type Matrix4, type Object3D,
} from "three/webgpu";
import { sharedSnowCapPlacement, SNOW_CAP_MAX_DEPTH, SNOW_CAP_STRIDE, snowCapPlacement, type SnowCapMesh, type SnowCapPlacement } from "../../engine/environment/snowCap.ts";
import { snowCoverDepth } from "../../engine/environment/snowSurface.ts";
import type { BuiltSnowCap, SnowCapRequest } from "./snowCapBuild.ts";
import { createSnowCapBuilder } from "./snowCapBuilder.ts";
import { SCENE_SOURCE_KEY } from "../../engine/perf/sceneCost.ts";
import { hasMovingCloth, materialCloth } from "../materials/clothWind.ts";
import { LAMP_ATTRIBUTE } from "../materials/placementColor.ts";
import { SNOW_CAP_EDGE, SNOW_CAP_END, SNOW_CAP_HOLD, SNOW_CAP_RANGE, SNOW_CAP_ROWS } from "../materials/snowCap.ts";
import { materialWeatherOf, type SurfaceWeather } from "../materials/surfaceWeather.ts";

export interface SnowCapSourcePart {
  readonly geometry: BufferGeometry;
  readonly material: Material | Material[];
  readonly local: Matrix4;
}

/** What a batch shows now; read when it says it changed, and `visible` / `reach` each frame. */
export interface SnowCapSource {
  readonly parent: Object3D;
  parts(): readonly SnowCapSourcePart[] | null;
  matrices(): Iterable<Matrix4>;
  /** The batch itself is drawn. */
  visible(): boolean;
  /** Distance at which a placement of size 1 fades out; Infinity: never. */
  reach(): number;
}

export interface SnowCapUse {
  /** Its parts or placements are not what they were. */
  changed(): void;
  dispose(): void;
}

export interface SnowCaps {
  add(source: SnowCapSource): SnowCapUse;
  /** After the batches' own flush. */
  update(camera: Camera | null): void;
  /** Shells still to be built near the camera, drawn ones, and the longest `update` (tests, measurement). */
  readonly stats: { readonly pending: number; readonly meshes: number; readonly instances: number; readonly triangles: number; readonly longestUpdateMs: number };
  dispose(): void;
}

const RESORT = 4;
/** Written-in-place vertices (a dragged fence) are read again at most this often. */
const REBUILD_MS = 250;
const ROW_FLOATS = 13;
/** Metres the deepest snow and its lean reach past a model. */
const MARGIN = SNOW_CAP_MAX_DEPTH + 0.1;

interface Shape { readonly mesh: SnowCapMesh | null; readonly vertices: InterleavedBuffer | null; readonly index: BufferAttribute | null; readonly radius: number }

/** One template's shells, by placement kind. */
interface Template { readonly parts: readonly SnowCapSourcePart[]; readonly versions: readonly number[]; /** null: being built. */
  readonly shapes: Map<string, Shape | null>; uses: number }

interface Group { readonly shape: Shape; readonly mesh: Mesh<InstancedBufferGeometry>; readonly buffer: InstancedInterleavedBuffer }

interface Use {
  readonly source: SnowCapSource;
  template: Template | null;
  templateAt: number;
  dirty: boolean;
  stale: boolean;
  readonly listed: Vector3;
  reach: number;
  readonly groups: Map<string, Group>;
}

const versionOf = ({ geometry }: SnowCapSourcePart): number => (geometry.attributes.position as BufferAttribute | undefined)?.version ?? 0;

/** The part's share of the snow; 0 where none lies: cut out, see-through or moving in the wind. */
function acceptOf({ geometry, material }: SnowCapSourcePart): number {
  // The lantern only holds a dusting on the sloped metal (streetLamp.ts).
  if (geometry.hasAttribute(LAMP_ATTRIBUTE)) return 0;
  const own = Array.isArray(material) ? material[0] : material;
  if (!own || !own.visible || own.transparent || own.alphaTest > 0 || own.alphaHash) return 0;
  if (materialCloth(own) && hasMovingCloth(geometry)) return 0;
  const { snowAccept } = materialWeatherOf(own);
  return snowAccept < 0.05 ? 0 : snowAccept;
}

function unpacked(position: BufferAttribute): Float32Array {
  const out = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i += 1) {
    out[i * 3] = position.getX(i); out[i * 3 + 1] = position.getY(i); out[i * 3 + 2] = position.getZ(i);
  }
  return out;
}

function requestOf(parts: readonly SnowCapSourcePart[], { scale, up, mirrored }: SnowCapPlacement): SnowCapRequest {
  return {
    placement: { scale, up, mirrored },
    parts: parts.map((part) => {
      const position = part.geometry.attributes.position as BufferAttribute;
      // Packed (KHR_mesh_quantization) or interleaved positions are read through three.
      const plain = position.array instanceof Float32Array && position.itemSize === 3 && !("isInterleavedBufferAttribute" in position);
      const index = part.geometry.index?.array ?? null;
      return {
        positions: plain ? whole(position.array as Float32Array) : unpacked(position), indices: index && whole(index as Uint32Array),
        local: [...part.local.elements], accept: acceptOf(part),
      };
    }),
  };
}

/** A view into a model's file takes the whole file to the worker: its own part alone. */
const whole = <T extends Float32Array | Uint32Array>(view: T): T => (view.byteLength === view.buffer.byteLength ? view : view.slice() as T);

const shapeOf = ({ mesh, radius }: BuiltSnowCap): Shape => ({
  mesh, vertices: mesh && new InterleavedBuffer(mesh.vertices, SNOW_CAP_STRIDE), index: mesh && new BufferAttribute(mesh.indices, 1), radius,
});

function groupOf(shape: Shape, material: Material, capacity: number): Group {
  const geometry = new InstancedBufferGeometry();
  const own = (name: string, size: number, offset: number): void => { geometry.setAttribute(name, new InterleavedBufferAttribute(shape.vertices!, size, offset)); };
  own("position", 3, 0);
  own("normal", 3, 3);
  own(SNOW_CAP_EDGE, 4, 6);
  own(SNOW_CAP_HOLD, 2, 10);
  geometry.setIndex(shape.index);
  const buffer = new InstancedInterleavedBuffer(new Float32Array(capacity * ROW_FLOATS), ROW_FLOATS);
  buffer.setUsage(DynamicDrawUsage);
  for (const [i, name] of SNOW_CAP_ROWS.entries()) geometry.setAttribute(name, new InterleavedBufferAttribute(buffer, 4, i * 4));
  geometry.setAttribute(SNOW_CAP_END, new InterleavedBufferAttribute(buffer, 1, 12));
  geometry.boundingSphere = new Sphere();
  const mesh = new Mesh(geometry, material);
  mesh.name = "snow cap";
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.raycast = () => {};
  mesh.userData[SCENE_SOURCE_KEY] = "snowCaps";
  return { shape, mesh, buffer };
}

export interface SnowCapOptions {
  readonly weather: SurfaceWeather;
  /** Compiles a detached mesh for the world's passes; the shells wait for it. */
  readonly prepare?: (objects: readonly Object3D[], signal?: AbortSignal) => Promise<void>;
  readonly now?: () => number;
}

export function createSnowCaps({ weather, prepare, now = () => performance.now() }: SnowCapOptions): SnowCaps {
  const uses = new Set<Use>();
  const templates = new WeakMap<BufferGeometry, Template[]>();
  const eye = new Vector3(), at = new Vector3(), ball = new Sphere();
  const warmup = new AbortController();
  let compiled: "no" | "waiting" | "yes" = prepare ? "no" : "yes";
  /** Kept while the world lives: three drops a pipeline with the last object that uses it. */
  let sample: Group | null = null;
  const builder = createSnowCapBuilder();
  let shown = false, longestUpdateMs = 0;

  const releaseTemplate = (use: Use): void => {
    const { template } = use;
    use.template = null;
    if (!template || (template.uses -= 1) > 0) return;
    const known = templates.get(template.parts[0]!.geometry);
    known?.splice(known.indexOf(template), 1);
    template.shapes.clear();
  };
  const clear = (use: Use): void => {
    for (const { mesh } of use.groups.values()) { mesh.removeFromParent(); mesh.geometry.dispose(); }
    use.groups.clear();
  };

  /** The shells of what the batch draws now; null while it has no parts, or they were just read. */
  const templateOf = (use: Use): Template | null => {
    const parts = use.source.parts(), first = parts?.[0]?.geometry;
    if (!parts || !first) return null;
    const matches = (one: Template): boolean => one.parts.length === parts.length && one.parts.every((part, i) =>
      part.geometry === parts[i]!.geometry && part.material === parts[i]!.material && part.local.equals(parts[i]!.local) && one.versions[i] === versionOf(parts[i]!));
    if (use.template && matches(use.template)) return use.template;
    if (use.template && now() - use.templateAt < REBUILD_MS) { use.stale = true; return use.template; }
    releaseTemplate(use);
    const known = templates.get(first) ?? [];
    templates.set(first, known);
    let template = known.find(matches);
    // The batch's matrices may change after this.
    if (!template) known.push(template = { parts: parts.map(({ geometry, material, local }) => ({ geometry, material, local: local.clone() })), versions: parts.map(versionOf), shapes: new Map(), uses: 0 });
    template.uses += 1;
    use.template = template;
    use.templateAt = now();
    return template;
  };

  const ask = (template: Template, kind: SnowCapPlacement & { readonly key: string }): void => {
    template.shapes.set(kind.key, null);
    builder.build({
      request: () => requestOf(template.parts, kind),
      wanted: () => template.uses > 0,
      done(built) {
        template.shapes.set(kind.key, shapeOf(built));
        for (const use of uses) if (use.template === template) use.dirty = true;
      },
    });
  };

  /** Lists the placements near the eye, and asks for the shells they lack. */
  const list = (use: Use): void => {
    use.stale = false;
    const template = templateOf(use);
    if (!template) { clear(use); return; }
    const near = new Map<string, { shape: Shape; rows: number[]; bounds: Sphere }>();
    let waiting = false;
    for (const matrix of use.source.matrices()) {
      at.setFromMatrixPosition(matrix);
      const size = matrix.getMaxScaleOnAxis();
      const end = Math.min(SNOW_CAP_RANGE, use.reach * size);
      const kind = sharedSnowCapPlacement(snowCapPlacement(matrix.elements));
      const shape = template.shapes.get(kind.key);
      // Its size is not known before it is built: the parts' own spheres tell.
      const radius = size * (shape?.radius ?? Math.max(...template.parts.map(({ geometry, local }) => {
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        const sphere = ball.copy(geometry.boundingSphere!).applyMatrix4(local);
        return sphere.center.length() + sphere.radius;
      })));
      if (at.distanceTo(eye) - radius > end + RESORT) continue;
      if (shape === undefined) ask(template, kind);
      // Built at once where there is no worker: drawn from the next frame on.
      if (!shape) { waiting = true; continue; }
      if (!shape.mesh) continue;
      let entry = near.get(kind.key);
      if (!entry) near.set(kind.key, (entry = { shape, rows: [], bounds: new Sphere().makeEmpty() }));
      const m = matrix.elements;
      entry.rows.push(m[0]!, m[4]!, m[8]!, m[12]!, m[1]!, m[5]!, m[9]!, m[13]!, m[2]!, m[6]!, m[10]!, m[14]!, end);
      entry.bounds.union(ball.set(at, radius + MARGIN));
    }
    for (const [key, group] of use.groups) {
      const entry = near.get(key);
      if (entry ? entry.shape === group.shape && entry.rows.length / ROW_FLOATS <= group.buffer.count : waiting) continue;
      group.mesh.removeFromParent();
      group.mesh.geometry.dispose();
      use.groups.delete(key);
    }
    for (const [key, { shape, rows, bounds }] of near) {
      const count = rows.length / ROW_FLOATS;
      let group = use.groups.get(key);
      if (!group) {
        group = groupOf(shape, weather.snowCap.material, 2 ** Math.ceil(Math.log2(count)));
        use.groups.set(key, group);
        if (compiled === "yes") use.source.parent.add(group.mesh);
      }
      group.buffer.array.set(rows);
      group.buffer.needsUpdate = true;
      group.mesh.geometry.instanceCount = count;
      group.mesh.geometry.boundingSphere!.copy(bounds);
    }
  };

  const compile = (): void => {
    compiled = "waiting";
    const vertices = new InterleavedBuffer(new Float32Array(3 * SNOW_CAP_STRIDE), SNOW_CAP_STRIDE);
    sample = groupOf({ mesh: null, vertices, index: new BufferAttribute(new Uint32Array([0, 1, 2]), 1), radius: 0 }, weather.snowCap.material, 1);
    sample.mesh.frustumCulled = false;
    const ready = (): void => {
      if (warmup.signal.aborted) return;
      compiled = "yes";
      for (const use of uses) for (const { mesh } of use.groups.values()) use.source.parent.add(mesh);
    };
    prepare!([sample.mesh], warmup.signal).then(ready, ready);
  };

  const hide = (): void => {
    if (!shown) return;
    shown = false;
    for (const use of uses) for (const { mesh } of use.groups.values()) mesh.visible = false;
  };

  return {
    add(source) {
      const use: Use = { source, template: null, templateAt: -Infinity, dirty: true, stale: false, listed: new Vector3(Infinity, 0, 0), reach: Infinity, groups: new Map() };
      uses.add(use);
      return {
        changed() { use.dirty = true; },
        dispose() {
          uses.delete(use);
          clear(use);
          releaseTemplate(use);
        },
      };
    },
    update(camera) {
      const input = weather.input;
      if (compiled === "no" && input && uses.size > 0) compile();
      const depth = input ? snowCoverDepth(input.state, input.settings.snowSpread) : 0;
      if (depth <= 0 || !camera) { hide(); return; }
      shown = true;
      camera.getWorldPosition(eye);
      weather.snowCap.eye.copy(eye);
      const began = now();
      for (const use of uses) {
        const visible = use.source.visible();
        if (visible) {
          const reach = use.source.reach();
          if (use.dirty || use.stale || reach !== use.reach || use.listed.distanceTo(eye) > RESORT) {
            use.reach = reach;
            use.dirty = false;
            use.listed.copy(eye);
            list(use);
          }
        }
        for (const { mesh } of use.groups.values()) mesh.visible = visible;
      }
      longestUpdateMs = Math.max(longestUpdateMs, now() - began);
    },
    get stats() {
      let meshes = 0, instances = 0, triangles = 0;
      for (const use of uses) for (const { mesh } of use.groups.values()) {
        if (!mesh.visible || !mesh.parent) continue;
        meshes += 1;
        instances += mesh.geometry.instanceCount;
        triangles += mesh.geometry.instanceCount * mesh.geometry.index!.count / 3;
      }
      return { pending: builder.pending, meshes, instances, triangles, longestUpdateMs };
    },
    dispose() {
      warmup.abort();
      sample?.mesh.geometry.dispose();
      builder.dispose();
      for (const use of uses) { clear(use); releaseTemplate(use); }
      uses.clear();
    },
  };
}
