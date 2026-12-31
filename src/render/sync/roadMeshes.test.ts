import { describe, expect, test } from "vitest";
import { BufferAttribute, BufferGeometry } from "three/webgpu";
import { generateRoadModule } from "../../engine/procgen/road/roadModule.ts";
import { ROAD_MODULE_ROLE } from "../../engine/procgen/road/roadRecipe.ts";
import type { RoadTops } from "../../engine/terrain/roadTops.ts";
import { Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, Vector3 } from "three/webgpu";
import { createServices, type ActorId } from "../../core/index.ts";
import { resolveQualitySettings } from "../../engine/perf/qualityProfiles.ts";
import type { WorldTerrainSpline } from "../../engine/terrain/terrainTypes.ts";
import { createFlatWorldTerrain } from "../../engine/terrain/worldTerrainCreate.ts";
import { captureSplineTerrain } from "../../engine/terrain/terrainSplineMeshes.ts";
import { modelMaterialSlots } from "../resources/modelSetup.ts";
import type { ModelTemplate, WorldResources } from "../resources/worldResources.ts";
import { instanceActorsOf } from "./pickTags.ts";
import type { RenderBindingContext } from "./renderBinding.ts";
import { createRoadMeshes, roadMeshPart } from "./roadMeshes.ts";
import { buildRoadGeometry } from "./roadGeometry.ts";
import { roadGeometryKey } from "./roadGeometryCache.ts";

const ROAD = "ast_00000000000000000000000000000001";

/** A 4 m wide, 10 m long road model, its length along +Z. */
function roadModel(): ModelTemplate {
  const scene = new Group();
  scene.add(new Mesh(new BoxGeometry(4, 0.2, 10, 1, 1, 4), new MeshStandardMaterial({ name: "Asphalt" })));
  return { scene, slots: modelMaterialSlots(scene), slotMaterials: [] };
}

function road(deform: boolean): WorldTerrainSpline {
  return {
    id: "road", coordinateSpace: "world",
    points: [[8, 1, 20], [40, 1, 20], [100, 1, 20]].map((position, i) => ({ id: `p${i}`, position: position as [number, number, number], width: 4, falloff: 1 })),
    segments: [0, 1].map((i) => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`, mesh: { enabled: true, assetId: ROAD, deform, alignToTerrain: true } })),
  };
}

function harness(model: () => Promise<ModelTemplate> = async () => roadModel()) {
  const { def, tiles } = createFlatWorldTerrain({ name: "Valley", tilesX: 2, tilesZ: 1, tileQuads: 64, spacing: 1, baseHeight: 0 });
  def.origin = [0, 0, 0];
  const uses = new Map<string, number>();
  let busy = 0;
  const resources = {
    model: (guid: string) => {
      uses.set(`model:${guid}`, (uses.get(`model:${guid}`) ?? 0) + 1);
      return model();
    },
    release: (key: string) => uses.set(key, (uses.get(key) ?? 0) - 1),
    track: <T,>(work: Promise<T>) => work,
    busy: () => {
      busy += 1;
      return () => void (busy -= 1);
    },
  } as unknown as WorldResources;
  const root = new Group();
  const ctx = { root, resources, world: { services: createServices() }, quality: () => resolveQualitySettings("high") } as unknown as RenderBindingContext;
  const make = (onTops?: (tops: RoadTops | null) => void) => createRoadMeshes({
    ctx, actor: "act_00000000000000000000000000000001" as ActorId, name: "Valley", ...(onTops ? { onTops } : {}),
    input: () => ({ def, tiles, load: async (key) => tiles.get(key)! }),
  });
  const meshes = (): InstancedMesh[] => {
    const out: InstancedMesh[] = [];
    root.traverse((object) => { if (object instanceof InstancedMesh) out.push(object); });
    return out;
  };
  return { def, tiles, root, uses, make, meshes, busy: () => busy };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const camera = new PerspectiveCamera();

describe("spline meshes", () => {
  test("legacy road modules publish their frame but never upload roaduse", async () => {
    const { section, parts } = generateRoadModule({
      carriageway: { lanes: 2, laneWidth: 3, centre: 0, crown: 0, material: "asphalt" },
      left: [{ kind: "kerb", width: .15, height: .1, material: "kerb" }], right: [], mirror: true,
      edge: { width: .4, lift: .04, embed: .05 }, module: { length: 8, ringSpacing: 1 }, paintMargin: .5,
    });
    const { lanes: _lanes, ...legacy } = section;
    const scene = new Group();
    scene.userData.forgeGenerated = { role: ROAD_MODULE_ROLE, section: legacy };
    for (const { mesh, uvs, groundBlend, material } of parts) {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(mesh.positions, 3));
      geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
      geometry.setAttribute("_groundblend", new BufferAttribute(groundBlend, 1));
      geometry.setIndex(new BufferAttribute(Uint32Array.from(mesh.indices), 1));
      scene.add(new Mesh(geometry, new MeshStandardMaterial({ name: section.materials[material]! })));
    }
    const { def, make, meshes } = harness(async () => ({ scene, slots: modelMaterialSlots(scene), slotMaterials: [] }));
    def.splines = [road(true)];
    const hit = { strip: false };
    const roads = make(tops => tops?.topAt(30, 21, hit));
    await settle();
    roads.sync(camera);
    expect(roads.stats().problems).toEqual([]);
    expect(hit).toMatchObject({ across: -1, along: 22, framed: true, traffic: .5 });
    expect(meshes().length).toBeGreaterThan(0);
    const signs = new Map<string, number>();
    const frames = new Set<number>();
    for (const { geometry, material } of meshes()) {
      expect(geometry.hasAttribute("roaduse")).toBe(false);
      const wear = geometry.getAttribute("forgeRoadWear");
      expect(wear.itemSize).toBe(4);
      expect(wear.count).toBe(geometry.getAttribute("position").count);
      const name = (Array.isArray(material) ? material[0]! : material).name;
      const uv = geometry.getAttribute("uv");
      for (let i = 0; i < wear.count; i++) {
        expect(wear.getX(i)).toBe(wear.getX(0));
        frames.add(wear.getW(i));
        expect([wear.getY(i), wear.getZ(i)]).toEqual(wear.getW(i) === 3 ? [uv.getX(i), uv.getY(i)] : [0, 0]);
      }
      signs.set(name, wear.getX(0));
    }
    expect(Object.fromEntries(signs)).toEqual({ asphalt: .5, kerb: -.5 });
    expect(frames).toEqual(new Set([2, 3]));
    roads.dispose();
  });
  test("the editor and Play reuse unchanged roads regardless of tile load order, but edits invalidate them", async () => {
    const document = createFlatWorldTerrain({ name: "Valley", tilesX: 2, tilesZ: 1, tileQuads: 64, spacing: 1, baseHeight: 0 });
    document.def.origin = [0, 0, 0];
    document.def.splines = [road(true)];
    const terrain = await captureSplineTerrain(document);
    expect(terrain.tiles.size).toBe(2);
    const part = roadMeshPart({ geometry: new BoxGeometry(4, 0.2, 10), local: new Matrix4() });
    const job = { terrain, models: new Map([[ROAD, { parts: [part] }]]), cellSize: 128, physics: true };
    const key = await roadGeometryKey(job);
    const editor = structuredClone(job);
    editor.physics = false;
    editor.terrain.tiles = new Map([...editor.terrain.tiles].reverse());
    expect(await roadGeometryKey(editor)).toBe(key);
    expect(await roadGeometryKey({ ...job, cellSize: 64 })).not.toBe(key);
    const heights = terrain.tiles.get("0_0")!.heights;
    heights[1] = 0.001;
    expect(await roadGeometryKey(job)).not.toBe(key);
    heights[1] = 0;
    const before = part.indices[0]!;
    part.indices[0] = before + 1;
    expect(await roadGeometryKey(job)).not.toBe(key);
    part.indices[0] = before;
    expect(await roadGeometryKey(job)).toBe(key);
    const spline = terrain.def.splines![0]!;
    spline.points[0]!.position = [8, 1, 21];
    expect(await roadGeometryKey(job)).not.toBe(key);
    spline.segments[0]!.mesh!.collision = false;
    expect(await roadGeometryKey(job)).not.toBe(await roadGeometryKey({ ...job, physics: false }));
  });

  test("a cloned road job keeps visual chunks together while respecting collision opt-outs", async () => {
    const document = createFlatWorldTerrain({ name: "Valley", tilesX: 2, tilesZ: 1, tileQuads: 64, spacing: 1, baseHeight: 0 });
    document.def.origin = [0, 0, 0];
    const spline = road(true);
    document.def.splines = [spline];
    const part = roadMeshPart({ geometry: new BoxGeometry(4, 0.2, 10, 1, 1, 4), local: new Matrix4() });
    const models = new Map([[ROAD, { parts: [part] }]]);
    const build = async () => buildRoadGeometry(structuredClone({
      terrain: await captureSplineTerrain(document), models, cellSize: 128, physics: true,
    }));
    const full = await build();
    expect(full.visible.chunks).toHaveLength(2);
    expect(full.collision).toBe(full.visible);
    spline.segments[1]!.mesh!.collision = false;
    const mixed = await build();
    expect(mixed.visible.chunks).toEqual(full.visible.chunks);
    expect(mixed.collision.chunks).toHaveLength(1);
  });

  test("a bent road draws as chunks around the terrain's centre, its model's material, unpicked; a rebuild swaps and frees", async () => {
    const { def, root, uses, make, meshes, busy } = harness();
    def.splines = [road(true)];
    const roads = make();
    expect(busy()).toBe(1);
    await settle();
    roads.sync(camera);
    expect(busy()).toBe(0);
    // 92 m along x around the centre (64): two cells of 128 m, one mesh each.
    expect(roads.stats()).toMatchObject({ chunks: 2, pieces: 0, problems: [], building: false });
    expect(meshes()).toHaveLength(2);
    expect(meshes().every((mesh) => instanceActorsOf(mesh) === null && (mesh.material as MeshStandardMaterial).name === "Asphalt")).toBe(true);
    const matrix = new Matrix4();
    meshes()[0]!.getMatrixAt(0, matrix);
    expect(new Vector3().setFromMatrixPosition(matrix).toArray()).toEqual([64, 0, 32]);
    expect(uses.get(`model:${ROAD}`)).toBe(1);

    const before = meshes();
    def.splines = [{ ...road(true), segments: road(true).segments.slice(0, 1) }];
    roads.rebuild();
    expect(roads.stats().building).toBe(true);
    // The drawn set stays until the new one is ready.
    expect(meshes()).toEqual(before);
    await settle();
    roads.sync(camera);
    expect(meshes()).toHaveLength(1);
    expect(uses.get(`model:${ROAD}`)).toBe(1);

    def.splines = [];
    roads.rebuild();
    await settle();
    roads.sync(camera);
    expect([meshes().length, root.children.length, uses.get(`model:${ROAD}`)]).toEqual([0, 0, 0]);
    roads.dispose();
  });

  test("walls follow a moved road and new ground, and go when the road is hidden", async () => {
    const { def, tiles, root, make, meshes } = harness();
    const walled = (z: number): WorldTerrainSpline => {
      const spline = road(true);
      for (const point of spline.points) point.position[2] = z;
      for (const segment of spline.segments) segment.structures = [{ kind: "wall", side: 1, style: "stone", span: [0, 1], offset: [2, 2], height: [2, 2] }];
      return spline;
    };
    const walls = () => meshes().filter((mesh) => mesh.name.includes("structures"));
    const box = () => {
      const all = new Box3();
      for (const mesh of walls()) {
        mesh.geometry.computeBoundingBox();
        all.union(mesh.geometry.boundingBox!);
      }
      return all;
    };
    const next = async () => { await settle(); roads.sync(camera); };
    def.splines = [walled(20)];
    const roads = make();
    await next();
    const first = box();
    expect(walls().length).toBeGreaterThan(0);
    def.splines = [walled(30)];
    roads.rebuild();
    await next();
    expect(box().min.z - first.min.z).toBeCloseTo(10, 1);
    for (const tile of tiles.values()) tile.heights.fill(5);
    roads.groundChanged(["0_0"]);
    expect(roads.stats().building).toBe(true);
    roads.rebuild();
    await next();
    expect(box().max.y - first.max.y).toBeCloseTo(5, 1);
    def.splines = [{ ...walled(30), hidden: true }];
    roads.rebuild();
    await next();
    expect([walls().length, root.children.length]).toEqual([0, 0]);
    roads.dispose();
  });

  test("rigid pieces are one batch per model; a dispose while building frees the uses", async () => {
    const { def, uses, make, meshes, root } = harness();
    def.splines = [road(false)];
    const roads = make();
    await settle();
    roads.sync(camera);
    expect(roads.stats()).toMatchObject({ chunks: 0, pieces: 2 });
    expect(meshes().map((mesh) => mesh.count)).toEqual([2]);
    roads.rebuild();
    roads.dispose();
    await settle();
    expect([meshes().length, root.children.length, uses.get(`model:${ROAD}`)]).toEqual([0, 0, 0]);
  });

  test("a model that fails to load is a problem, not an error", async () => {
    const { def, make, meshes } = harness(async () => { throw new Error("gone"); });
    def.splines = [road(true)];
    const roads = make();
    await settle();
    roads.sync(camera);
    expect(meshes()).toEqual([]);
    expect(roads.stats().problems).toEqual([`Model ${ROAD}: gone`]);
    roads.dispose();
  });

  test("a terrain without spline meshes builds nothing", async () => {
    const { uses, make, root, busy } = harness();
    const roads = make();
    expect(busy()).toBe(0);
    await settle();
    roads.sync(camera);
    expect([root.children.length, uses.size]).toEqual([0, 0]);
  });

  test("a mirrored part keeps its winding outward", () => {
    const geometry = new BoxGeometry(1, 1, 1);
    const plain = roadMeshPart({ geometry, local: new Matrix4() });
    const mirrored = roadMeshPart({ geometry, local: new Matrix4().makeScale(-1, 1, 1) });
    expect([...mirrored.indices!.slice(0, 3)]).toEqual([plain.indices![0], plain.indices![2], plain.indices![1]]);
    expect(mirrored.attributes.position!.values[0]).toBe(-plain.attributes.position!.values[0]!);
  });
});
