import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { Group, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Raycaster, Scene, Vector3 } from "three/webgpu";
import type { ActorId, ComponentEntry, WorldActor } from "../../core/index.ts";
import type { WorldResources } from "../../render/resources/worldResources.ts";
import { actorOfHit, pickPiecesOf } from "../../render/sync/pickTags.ts";
import type { RenderBindingContext } from "../../render/sync/renderBinding.ts";
import { WEAR_ATTRIBUTE } from "../../render/materials/placementColor.ts";
import binding from "./render.ts";

const read = (path: string): unknown => JSON.parse(readFileSync(`content/packs/anatolian-town/${path}`, "utf8"));
const STONE = `ast_${"a".repeat(32)}`;
const FENCE = read("fences/RenderRailing.fencestyle.json") as { id: string };
const ASSETS = new Map([FENCE, ...["TownStreet", "TownStreetStone"].map((name) => read(`styles/${name}.buildingstyle.json`) as { id: string })].map((asset) => [asset.id, asset]));
const id = (index: number) => `act_${String(index).padStart(32, "0")}` as ActorId;

function harness(structures: { at: [number, number, number]; data?: Record<string, unknown> }[]) {
  const actors = structures.map(({ at, data }, index) => ({
    id: id(index + 1), name: `Wall ${index + 1}`, transform: { p: at, r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { structure: {
      type: "forge.structure@1", parent: null, local: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }, kind: "wall", size: [4, 2, 0.5],
      fillTop: 0.4, fillDrop: 0, material: null, capMaterial: null, seed: index, castShadow: true, collision: true, landmark: false, ...data,
    } },
  })) as unknown as WorldActor[];
  const released: string[] = [];
  const resources = {
    materialKey: (key: string) => `material:${key}`,
    material: async () => new MeshStandardNodeMaterial(),
    json: async (guid: string) => ASSETS.get(guid) ?? null,
    release: (key: string) => released.push(key),
  } as unknown as WorldResources;
  const root = new Group();
  const ctx = {
    world: { services: null, actor: (one: string) => actors.find((actor) => actor.id === one), componentsOf: () => [] as ComponentEntry[] },
    scene: new Scene(), root, resources,
  } as unknown as RenderBindingContext;
  const instance = binding.create(ctx);
  instance.actorsAdded?.(actors);
  return { instance, actors, root, released, frame: () => instance.sync?.({ dt: 0, camera: null, cullCamera: null }) };
}
const meshes = (root: Group) => root.children as InstancedMesh[];
/** The actor a ray down +Z → -Z meets at x. */
const hitAt = (root: Group, x: number): ActorId | null => {
  root.updateMatrixWorld(true);
  const ray = new Raycaster(new Vector3(x, 1, 60), new Vector3(0, 0, -1));
  const hit = ray.intersectObjects(root.children, false)[0];
  return hit ? actorOfHit(hit) : null;
};

describe("structure binding (merged by cell)", () => {
  test("a cell's walls are one draw per material, and a face names its wall", () => {
    const { instance, actors, root, frame } = harness([{ at: [10, 0, 20] }, { at: [30, 0, 20] }, { at: [50, 0, 20], data: { kind: "steps", size: [2, 1, 2] } }, { at: [200, 0, 20] }]);
    frame();
    expect(meshes(root)).toHaveLength(4);
    expect(actors.every((actor) => instance.isActorReady?.(actor.id))).toBe(true);
    expect([10, 30, 50, 200, 40].map((x) => hitAt(root, x))).toEqual([id(1), id(2), id(3), id(4), null]);
  });

  test("a merged geometry gives each wall's own triangles, for its outline and bounds", () => {
    const { root, frame } = harness([{ at: [10, 0, 20] }, { at: [30, 0, 20] }]);
    frame();
    const mesh = meshes(root)[0]!, pieces = pickPiecesOf(mesh)!;
    expect([...pieces.actors]).toEqual([id(1), id(2)]);
    const own = pieces.geometryOf(id(2))!;
    expect(pieces.geometryOf(id(2))).toBe(own);
    own.computeBoundingBox();
    const at = new Matrix4();
    mesh.getMatrixAt(0, at);
    const box = own.boundingBox!.applyMatrix4(at);
    expect([box.min.x, box.max.x]).toEqual([28, 32]);
  });

  test("clean and worn fences of one style are one draw per material, each with its own wear", async () => {
    const data = { kind: "fence", size: [0.05, 1.2, 0.2], fence: FENCE.id, points: [{ at: [0, 0, 0], next: "panel" }, { at: [4, 0, 0], next: "open" }] };
    const { root, frame } = harness([{ at: [10, 0, 20], data: { ...data, wear: 0 } }, { at: [30, 0, 20], data: { ...data, wear: 1 } }]);
    for (let i = 0; i < 8; i += 1) { frame(); await new Promise((done) => setTimeout(done)); }
    expect(meshes(root)).toHaveLength(2);
    expect([10.05, 30.05].map((x) => hitAt(root, x))).toEqual([id(1), id(2)]);
    for (const { geometry, material } of meshes(root)) {
      expect(material).toBeInstanceOf(MeshStandardNodeMaterial);
      const position = geometry.getAttribute("position"), wear = geometry.getAttribute(WEAR_ATTRIBUTE), steps = [new Set<boolean>(), new Set<boolean>()];
      // The cell's middle is at x = 64.
      for (let i = 0; i < position.count; i += 1) steps[position.getX(i) + 64 < 20 ? 0 : 1]!.add(wear.getX(i) >= 8);
      expect(steps.map((seen) => [...seen])).toEqual([[false], [true]]);
    }
  });

  test("moving a wall writes it in place; a new size or cell builds again; the last one gives its materials back", async () => {
    const { instance, actors, root, released, frame } = harness([{ at: [10, 0, 20], data: { material: STONE } }, { at: [30, 0, 20], data: { material: STONE } }]);
    frame();
    expect(meshes(root)).toHaveLength(0);
    await Promise.resolve();
    await Promise.resolve();
    frame();
    const drawn = [...meshes(root)];
    expect(drawn).toHaveLength(2);
    const change = (index: number, transform: object) => {
      const previous = actors[index]!, actor = { ...previous, transform: { ...previous.transform, ...transform } } as WorldActor;
      actors[index] = actor;
      instance.actorsChanged?.([{ actor, previous, transformOnly: true }]);
      frame();
    };
    change(1, { p: [40, 0, 20] });
    expect(meshes(root)).toEqual(drawn);
    expect([30, 40].map((x) => hitAt(root, x))).toEqual([null, id(2)]);
    change(1, { s: [3, 1, 1] });
    expect(meshes(root)).not.toContain(drawn[0]);
    expect(hitAt(root, 45)).toBe(id(2));
    change(1, { p: [200, 0, 20], s: [1, 1, 1] });
    expect(meshes(root)).toHaveLength(4);
    expect([hitAt(root, 40), hitAt(root, 200)]).toEqual([null, id(2)]);
    instance.dispose?.();
    expect(root.children).toEqual([]);
    expect(released).toEqual([`material:${STONE}`]);
  });
});
