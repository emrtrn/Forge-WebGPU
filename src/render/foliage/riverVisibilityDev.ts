// Dev smoke only. One hand-specified transform per owner, with the world's normal foliage drawing.
import { float, mat3, modelWorldMatrixInverse, positionGeometry, positionWorld, uint, uniform, varying, vec4 } from "three/tsl";
import * as THREE from "three/webgpu";
import type { ActorId } from "../../core/index.ts";
import { terrainHeightAt } from "../../engine/terrain/terrainHeightQuery.ts";
import { lakeShapes } from "../../engine/water/ecosystem/lakeShapes.ts";
import { createFoliageWind } from "./foliageWind.ts";
import { riverMotionPadding, riverShoot } from "./riverPlantMotion.ts";
import { riverSurfaceAnchor, type RiverSurfaceAnchor } from "../../engine/water/ecosystem/riverFloating.ts";
import { riverShapes } from "../../engine/water/ecosystem/riverShapes.ts";
import { RiverSurfaceQuery } from "../../engine/water/riverSurface.ts";
import type { RiverWaveSettings } from "../../engine/water/riverWaves.ts";
import type { GpuBatchPart } from "../gpu/gpuDrivenBatch.ts";
import type { InstanceShading } from "../gpu/instanceShading.ts";
import type { RenderHost } from "../host/renderHost.ts";
import { plantWorld } from "../plant/plantDrawing.ts";
import { readFamilyPrototype, type PlantFamilyFieldsRead } from "../plant/plantFamilies.ts";
import { resourceKey } from "../resources/resourceCache.ts";
import { taggedTerrainViews } from "../sync/debugTags.ts";
import { ownActorOf } from "../sync/pickTags.ts";
import type { RenderBindingContext } from "../sync/renderBinding.ts";
import { readTerrainHeights } from "../sync/terrainHeightProbe.ts";
import type { TerrainView } from "../sync/terrainView.ts";
import { createFoliageBatches, type FoliageTypeDraw } from "./foliageBatches.ts";
import { foliageTypeDraw, type FoliageTypeFieldsRead } from "./foliageTypeDraw.ts";
import { createRiverFloatingWaves } from "./riverFloatingFoliage.ts";

interface Piece {
  id: string; kind: "leaf" | "stem" | "stone" | "stream"; type: string;
  waterline?: number;
  rock?: string;
  x: number; z: number; yaw: number; scale: number;
  /** Shown and hidden with this piece (a clump's other plants). */
  group?: string;
}
export interface RiverPiecesInput {
  river: ActorId; pieces: readonly Piece[];
  /** Isolate the current and wind the plants receive, keeping the water and time identical. */
  current?: -1 | 0 | 1; windX?: number;
}
interface Request { id: string; size: number; pixels: number; bed?: boolean; root?: boolean; motion?: boolean }
interface Model { parts: readonly GpuBatchPart[]; radius: number }
interface Placed extends Piece {
  matrix: THREE.Matrix4; seed: number | undefined; draw: FoliageTypeDraw; hook: InstanceShading | undefined;
}
export type DevRiverPieces = ReturnType<typeof createDevRiverPieces>;

export function createDevRiverPieces(
  ctx: RenderBindingContext, host: RenderHost,
  readType: (raw: unknown) => (FoliageTypeFieldsRead & { sink: number }) | null,
  readFamily: (raw: unknown) => PlantFamilyFieldsRead | null,
) {
  const { world, resources, scene } = ctx;
  const plants = plantWorld(world);
  const clock = lakeShapes(world.services);
  // Render and dev reads happen after shapes.tick(frame, seconds). No prediction, even on a paused frame.
  const seconds = () => clock.seconds(host, 0);
  const eye = new THREE.Vector3();
  const camera = () => host.camera.getWorldPosition(eye);
  let active: Awaited<ReturnType<typeof build>> | undefined;
  let generation = 0;

  async function build({ river, pieces, current = 1, windX }: RiverPiecesInput, settings: RiverWaveSettings) {
    const shape = riverShapes(world.services).get(river);
    if (!shape) throw new Error(`River ${river} has no ribbon`);
    const terrain = taggedTerrainViews(scene).find(t => t.actor === shape.terrain);
    if (!terrain) throw new Error(`${pieces[0]?.id}: no drawn terrain for ${river}`);
    const query = new RiverSurfaceQuery(shape.ribbon.surface, shape.origin);
    const group = new THREE.Group();
    group.name = "riverPieces";
    const wind = windX === undefined ? null : createFoliageWind();
    const floating = createRiverFloatingWaves(settings, { seconds, camera }, wind ?? plants.wind);
    const anchors: RiverSurfaceAnchor[] = [];
    const hooks = new Map<string, InstanceShading>();
    const models = new Map<string, Model>();
    const placed = new Map<string, Placed>();
    const probes = new Map<string, ReturnType<typeof createProbe>>();
    const keys: string[] = [];
    const batches = createFoliageBatches({
      parent: group, resources, plants, wind: plants.wind, floating: floating.shading,
      ...(ctx.surfaceWeather ? { weather: ctx.surfaceWeather } : {}),
      ...(ctx.terrainSurfaceCache ? { sampleGround: ctx.terrainSurfaceCache.sample } : {}),
      quality: { cullScale: ctx.quality().foliageCullDistanceScale, verticalFov: (host.camera as THREE.PerspectiveCamera).fov ?? 60 },
      gpuDriven: {
        createBatch(options) {
          const batch = host.gpuDriven.createBatch(options);
          // Borrow the exact LOD 0 parts, including each slot's local transform, for the lifetime of the batch.
          models.set(options.name, { parts: options.lods[0]!, radius: options.bounds.radius });
          return batch;
        },
        removeBatch: batch => host.gpuDriven.removeBatch(batch),
      },
    });
    const remove = () => {
      for (const probe of probes.values()) probe.dispose();
      probes.clear();
      group.removeFromParent();
      batches.dispose();
      floating.dispose();
      for (const key of keys) resources.release(key);
    };
    const get = (id: string) => {
      const piece = placed.get(id);
      if (!piece) throw new Error(`Unknown river piece ${id}`);
      return piece;
    };
    const model = (piece: Placed) => {
      const result = models.get(`foliage/${piece.draw.id}`);
      if (!result?.parts.length) throw new Error(`${piece.id}: missing LOD 0`);
      return result;
    };
    const show = (id: string, visible: boolean) => {
      get(id);
      for (const [key, { draw, matrix, seed, group: owner }] of placed) {
        if (key !== id && owner !== id) continue;
        if (visible) batches.set(draw, key, matrix.elements, seed === undefined ? undefined : [seed]);
        else batches.remove(key);
      }
    };
    const sync = () => wind?.update({ strength: Math.abs(windX!), gust: 0, direction: [Math.sign(windX!), 0],
      directionDeg: windX! < 0 ? 270 : 90 }, seconds(), camera());
    try {
      const info = [];
      for (const piece of pieces) {
        const { id, kind, type, x, z, yaw, scale } = piece;
        if (placed.has(id)) throw new Error(`${id}: duplicate river piece`);
        if (![x, z, yaw, scale].every(Number.isFinite) || scale <= 0) throw new Error(`${id}: invalid transform`);
        const anchor = riverSurfaceAnchor(shape.ribbon, query, x, z, shape.calm);
        if (!anchor) throw new Error(`${id}: dry or off ribbon`);
        const terrainHeight = terrainHeightAt(terrain.def, terrain.view.source, x, z);
        if (terrainHeight === null) throw new Error(`${id}: missing terrain height`);
        const { level, depth: ribbonDepth, travel, lateral, speed } = anchor;
        const terrainDepth = level - terrainHeight;
        keys.push(resourceKey.json(type));
        const data = readType(await resources.json(type));
        if (!data) throw new Error(`${id}: unreadable foliage type ${type}`);
        const family = data.family ? await readFamilyPrototype(resources, data.family, data.prototype, keys, readFamily) : null;
        if (data.family && !family) throw new Error(`${id}: missing plant prototype`);
        const base = foliageTypeDraw(type, data, family);
        if (!base) throw new Error(`${id}: missing foliage model`);
        const shoot = kind === "stream" || kind === "stem" ? riverShoot(base, piece.waterline) : undefined;
        if (kind === "stem" && !base.underwater) throw new Error(`${id}: type has no underwater sway`);
        if (shoot && !hooks.has(type)) hooks.set(type, floating.rootedShading(shoot));
        const draw: FoliageTypeDraw = { ...base, floating: hooks.get(type) ?? kind === "leaf",
          motionPadding: kind === "stone" ? 0 : riverMotionPadding(shoot, settings.waveHeight, scale) };
        let y = terrainHeight, seed: number | undefined, hook: InstanceShading | undefined;
        if (shoot) {
          seed = anchors.push({ ...anchor, speed: current ? speed : 0,
            flowX: anchor.flowX * current, flowZ: anchor.flowZ * current }) - 1;
          hook = hooks.get(type);
        } else if (kind === "leaf") {
          y = level;
          seed = anchors.push(anchor) - 1;
          hook = floating.shading;
        } else if (kind === "stone") y -= data.sink * scale;
        else throw new Error(`${id}: unknown piece kind`);
        const matrix = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3().setScalar(scale)).setPosition(x, y, z);
        placed.set(id, { ...piece, matrix, seed, draw, hook });
        info.push({ id, x, y, z, level, ribbonDepth, terrainHeight, terrainDepth, travel, lateral, speed,
          flowX: anchor.flowX, flowZ: anchor.flowZ });
      }
      floating.setAnchors(anchors);
      for (const id of placed.keys()) show(id, true);
      await batches.ready();
      const result = info.map(item => {
        const piece = get(item.id);
        // Sample the actual upper envelope of the cobble, including the instance
        // and primitive transforms. A missed ray is a failed attachment.
        if (piece.rock) {
          const rock = get(piece.rock);
          const ray = new THREE.Raycaster(new THREE.Vector3(piece.x, item.level + 2, piece.z), new THREE.Vector3(0, -1, 0));
          const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
          const targets = model(rock).parts.map(part => {
            const mesh = new THREE.Mesh(part.geometry, material);
            mesh.matrixWorld.multiplyMatrices(rock.matrix, part.local);
            return mesh;
          });
          const hit = ray.intersectObjects(targets, false)[0];
          material.dispose();
          if (!hit || hit.point.y < item.terrainHeight) throw new Error(piece.id + ": no exposed rock");
          item.y = hit.point.y;
          piece.matrix.setPosition(piece.x, item.y, piece.z);
          show(piece.id, true);
        }
        return { ...item, radius: model(piece).radius * piece.scale };
      });
      sync();
      scene.add(group);
      return {
        result, sync, remove, show, mode: floating.setMode,
        probe(request: Request) {
          const piece = get(request.id);
          const key = JSON.stringify([request.id, request.size, request.pixels]);
          let probe = probes.get(key);
          if (!probe) {
            probe = createProbe(host, terrain.view, riverMesh(scene, river), piece, model(piece).parts, request);
            probes.set(key, probe);
          }
          return probe.sample(request);
        },
      };
    } catch (error) { remove(); throw error; }
  }

  const current = () => {
    if (!active) throw new Error("No river pieces installed");
    return active;
  };
  const remove = () => { generation++; active?.remove(); active = undefined; };
  return {
    async install(input: RiverPiecesInput, settings: RiverWaveSettings) {
      remove();
      const start = generation;
      const next = await build(input, settings);
      if (generation !== start) { next.remove(); throw new Error("River trial cancelled during load"); }
      active = next;
      return active.result;
    },
    sync: () => active?.sync(), remove,
    mode: (mode: "ride" | "crest") => current().mode(mode),
    show: (id: string, visible: boolean) => current().show(id, visible),
    probe: (request: Request) => current().probe(request),
  };
}

function riverMesh(scene: THREE.Scene, river: ActorId) {
  const mesh = scene.getObjectsByProperty("isMesh", true).find(obj =>
    obj instanceof THREE.Mesh && obj.material.name === "river" && ownActorOf(obj) === river);
  if (!(mesh instanceof THREE.Mesh) || !mesh.material.positionNode) throw new Error(`No live mesh for river ${river}`);
  mesh.updateWorldMatrix(true, false);
  return mesh as THREE.Mesh<THREE.BufferGeometry, THREE.NodeMaterial>;
}

function bottom(data: Float32Array, offsets: Float32Array | null, lowestRest: number) {
  let y = Infinity, x = 0, z = 0, count = 0, slip = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! > 0.5) y = Math.min(y, data[i + 1]!);
  }
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! <= 0.5) continue;
    if (offsets) {
      const alpha = offsets[i + 3]!;
      if (alpha <= 0.5 || alpha > 1 + lowestRest + 0.002) continue;
      slip = Math.max(slip, Math.hypot(offsets[i]!, offsets[i + 2]!));
    } else if (data[i + 1]! > y + 0.01) continue;
    x += data[i]!; z += data[i + 2]!; count++;
  }
  if (offsets && !count) throw new Error("Stem root probe: no live pixel within 2 mm of the lowest rest vertex");
  return count ? { y, x: x / count, z: z / count, slip } : null;
}

function createProbe(host: RenderHost, terrain: TerrainView, river: ReturnType<typeof riverMesh>,
  piece: Placed, parts: readonly GpuBatchPart[], { size, pixels }: Request) {
  if (!(size > 0 && Number.isFinite(size) && Number.isInteger(pixels) && pixels > 0)) throw new Error("Invalid river probe grid");
  const { renderer } = host, { x, z, matrix, hook } = piece;
  const half = size / 2, ppm = pixels / size;
  // Increasing X across columns and Z down rows, independent of the backend's readback orientation.
  const grid = (data: Float32Array, stride: 3 | 4 = 4) => {
    const result = Array<number | null>(pixels * pixels).fill(null);
    for (let i = 0; i < data.length; i += stride) {
      if (stride === 4 && data[i + 3]! < 0.5) continue;
      const col = Math.floor((data[i]! - x + half) * ppm), row = Math.floor((data[i + 2]! - z + half) * ppm);
      const y = data[i + 1]!;
      if (col >= 0 && col < pixels && row >= 0 && row < pixels && Number.isFinite(y)) result[row * pixels + col] = y;
    }
    return result;
  };
  const materials: THREE.MeshBasicNodeMaterial[] = [];
  const add = (scene: THREE.Scene, geometry: THREE.BufferGeometry, transform: THREE.Matrix4) => {
    const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, depthTest: true, depthWrite: true });
    materials.push(material);
    material.toneMapped = false;
    // Direct fragment output preserves signed world coordinates in the float target.
    material.fragmentNode = vec4(positionWorld, 1);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(transform);
    scene.add(mesh);
    return material;
  };
  const water = new THREE.Scene(), mean = new THREE.Scene(), moving = new THREE.Scene(), rest = new THREE.Scene();
  const offsets = piece.kind === "stem" || piece.kind === "stream" ? new THREE.Scene() : null;
  let lowestRest = Infinity;
  add(water, river.geometry, river.matrixWorld).positionNode = river.material.positionNode;
  add(mean, river.geometry, river.matrixWorld);
  const instance = uniform(matrix), y = matrix.elements[13]!;
  for (const part of parts) {
    const transform = matrix.clone().multiply(part.local);
    add(rest, part.geometry, transform);
    const material = add(moving, part.geometry, transform);
    const offset = hook?.(material, {
      origin: instance.mul(vec4(0, 0, 0, 1)).xyz, basis: mat3(instance),
      scale: float(piece.scale), seed: uint(piece.seed ?? 0),
      template: uniform(part.local).mul(vec4(positionGeometry, 1)).xyz,
    }, "main")?.worldOffset;
    if (offset) material.positionNode = positionGeometry.add(mat3(modelWorldMatrixInverse).mul(offset));
    if (offsets) {
      if (!offset) throw new Error("Stem root probe: missing submerged offset");
      // Anchor the band to the mesh minimum even when the raster misses the thinnest part of the root.
      const vertices = part.geometry.getAttribute("position"), v = new THREE.Vector3();
      for (let i = 0; i < vertices.count; i++) {
        lowestRest = Math.min(lowestRest, v.fromBufferAttribute(vertices, i).applyMatrix4(transform).y - y);
      }
      const motion = add(offsets, part.geometry, transform);
      motion.positionNode = material.positionNode;
      const height = varying(uniform(transform).mul(vec4(positionGeometry, 1)).y.sub(y));
      motion.fragmentNode = vec4(varying(offset), height.add(1));
      material.fragmentNode = vec4(positionWorld, height.add(1));
    }
  }
  const ortho = new THREE.OrthographicCamera(-half, half, half, -half, 1, 40);
  const target = new THREE.RenderTarget(pixels, pixels, { type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: true });
  // A stem's root is a few millimetres wide: from below, look only at its pivot.
  const rootHalf = offsets ? Math.min(half, 0.03) : half;
  const draw = (scene: THREE.Scene, below = false) => {
    ortho.right = ortho.top = below ? rootHalf : half;
    ortho.left = ortho.bottom = -ortho.right;
    ortho.updateProjectionMatrix();
    ortho.position.set(x, y + (below ? -20 : 20), z);
    ortho.up.set(0, 0, -1);
    ortho.lookAt(x, y, z);
    ortho.updateMatrixWorld();
    renderer.clear();
    renderer.render(scene, ortho);
    return renderer.readRenderTargetPixelsAsync(target, 0, 0, pixels, pixels) as Promise<Float32Array>;
  };
  const read = ({ bed: includeBed = true, root: rooted = piece.kind !== "leaf", motion }: Request) => {
    const previous = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    const mrt = renderer.getMRT(), tone = renderer.toneMapping;
    const color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    try {
      // The terrain reader rounds to 16 pixels. Pad outward and retain the same pixel centres even for odd sides.
      const pad = Math.ceil(pixels / 16) * 16, shift = (pixels % 2) * 0.5 / ppm;
      const bed = includeBed ? readTerrainHeights(renderer, terrain, host.camera, [x + shift, z + shift], pad / ppm, false, ppm) : null;
      renderer.setRenderTarget(target);
      renderer.setMRT(null);
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.setClearColor(0, 0);
      // Submit every draw and copy in this turn, before awaiting any map. No frame or clock step between passes.
      return Promise.all([bed, draw(water), draw(mean), draw(moving), draw(rest),
        rooted ? draw(moving, true) : null, rooted && offsets ? draw(offsets, true) : null,
        motion && offsets ? draw(offsets) : null]);
    } finally {
      renderer.setRenderTarget(previous, face, mip);
      renderer.setMRT(mrt);
      renderer.setClearColor(color, alpha);
      renderer.toneMapping = tone;
    }
  };
  return {
    async sample(request: Request) {
      const [bed, wet, flat, live, still, below, motion, tips] = await read(request);
      const root = below && bottom(below, motion, lowestRest);
      const movement = tips && tipOffsets(tips);
      const original = piece.waterline ? live.slice() : null;
      if (original) for (let i = 0; i < original.length; i += 4) original[i + 1] = original[i + 3]! - 1 + y;
      return { size, pixels, water: grid(wet), waterMean: grid(flat), piece: grid(live), pieceRest: grid(still),
        bed: bed && grid(bed.points, 3), root, movement, liveRest: original && grid(original) };
    },
    dispose() {
      target.dispose();
      for (const material of materials) material.dispose();
    },
  };
}

/** Mean displacement of the top quarter of the live shoot, selected by its rest height. */
function tipOffsets(data: Float32Array) {
  let top = 0, x = 0, z = 0, count = 0, max = 0;
  for (let i = 3; i < data.length; i += 4) top = Math.max(top, data[i]! - 1);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! - 1 < 0.75 * top) continue;
    count++;
    x += data[i]!;
    z += data[i + 2]!;
    max = Math.max(max, Math.hypot(data[i]!, data[i + 2]!));
  }
  if (!count || top <= 0) throw new Error("No shoot tips in the motion probe");
  return { x: x / count, z: z / count, max, top, count };
}
