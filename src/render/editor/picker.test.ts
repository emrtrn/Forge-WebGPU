import { Box3, BoxGeometry, Group, InstancedMesh, Matrix4, MeshBasicNodeMaterial, PerspectiveCamera, Sprite, SpriteNodeMaterial, Vector2, Vector3 } from "three/webgpu";
import { describe, expect, test } from "vitest";
import { tagActorObject, tagInstanceActors, tagPickPieces, tagPickSurface } from "../sync/pickTags.ts";
import { instancedCasterLayer } from "../sync/shadowCasterLayers.ts";
import { createScenePicker } from "./picker.ts";

/** A camera at (0, 5, 10) looking at the origin. */
function camera(): PerspectiveCamera {
  const made = new PerspectiveCamera(44, 1, 0.1, 2000);
  made.position.set(0, 5, 10);
  made.lookAt(0, 0, 0);
  made.updateMatrixWorld();
  return made;
}

function scene() {
  const root = new Group();
  // Two instances of one batch: act_a at the origin, act_b 4 m to the right.
  const batch = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicNodeMaterial(), 2);
  batch.setMatrixAt(0, new Matrix4().makeTranslation(0, 0.5, 0));
  batch.setMatrixAt(1, new Matrix4().makeTranslation(4, 0.5, 0));
  batch.computeBoundingSphere();
  tagInstanceActors(batch, ["act_a", "act_b"]);
  root.add(batch);
  // A flat "terrain" at y = 0 answering rays itself; its own triangles are not its surface.
  const ground = new Group();
  tagActorObject(ground, "act_t");
  tagPickSurface(ground, {
    raycast: (origin, direction, far) => {
      if (direction.y >= 0) return null;
      const distance = -origin.y / direction.y;
      return distance <= far ? distance : null;
    },
    bounds: () => new Box3(new Vector3(-50, 0, -50), new Vector3(50, 0, 50)),
  });
  root.add(ground);
  const helpers = new Group();
  return { root, helpers, picker: createScenePicker(() => root, () => helpers) };
}

/** The device coordinates of a world point seen by the camera. */
const ndcOf = (point: Vector3, view: PerspectiveCamera): Vector2 => {
  const projected = point.clone().project(view);
  return new Vector2(projected.x, projected.y);
};

describe("the editor's picking (plan phase 4 step 3)", () => {
  test("a merged geometry's face picks its actor, and each actor has its own bounds", () => {
    // Two triangles, one actor each, drawn 10 m up by a one-instance batch.
    const geometry = new BoxGeometry(2, 1, 1), left = new BoxGeometry(0.5, 0.5, 0.5);
    tagPickPieces(geometry, { actors: ["act_a", "act_b"], actorOfFace: (face) => (face % 2 === 0 ? "act_a" : "act_b"), geometryOf: (actor) => (actor === "act_a" ? left : null) });
    const batch = new InstancedMesh(geometry, new MeshBasicNodeMaterial(), 1);
    batch.setMatrixAt(0, new Matrix4().makeTranslation(0, 10, 0));
    const root = new Group();
    root.add(batch);
    const picker = createScenePicker(() => root);
    const down = (x: number) => picker.raycast(new Vector3(x, 20, 0.2), new Vector3(0, -1, 0), 100, new Set())?.actor;
    expect([down(-0.8), down(0.8)].sort()).toEqual(["act_a", "act_b"]);
    expect(picker.bounds(new Set(["act_a"]))!.min.y).toBeCloseTo(9.75);
    expect(picker.bounds(new Set(["act_b"]))).toBeNull();
  });

  test("an instance picks its actor; the height field answers where no mesh is", () => {
    const { picker } = scene();
    const view = camera();
    expect(picker.pick(ndcOf(new Vector3(0, 0.5, 0), view), view)?.actor).toBe("act_a");
    expect(picker.pick(ndcOf(new Vector3(4, 0.5, 0), view), view)?.actor).toBe("act_b");
    const ground = picker.pick(ndcOf(new Vector3(-6, 0, 2), view), view);
    expect(ground?.actor).toBe("act_t");
    expect(ground!.point.y).toBeCloseTo(0);
    // Looking up at the sky: nothing.
    const up = camera();
    up.lookAt(0, 50, 0);
    up.updateMatrixWorld();
    expect(picker.pick(new Vector2(0, 0), up)).toBeNull();
  });

  test("visible caster classes are pickable, including objects too small to cast", () => {
    const { root, picker } = scene();
    const view = camera();
    const batch = root.children[0]!;
    const point = ndcOf(new Vector3(0, .5, 0), view);
    batch.layers.set(instancedCasterLayer("visible", 0));
    expect(picker.pick(point, view)?.actor).toBe("act_a");
    batch.layers.set(instancedCasterLayer("shadow", 3));
    expect(picker.pick(point, view)?.actor).not.toBe("act_a");
  });

  test("a helper icon is drawn over the scene and wins, even behind a mesh", () => {
    const { picker, helpers } = scene();
    const view = camera();
    const icon = new Sprite(new SpriteNodeMaterial());
    icon.position.set(0, 0.5, -3);
    tagActorObject(icon, "act_light");
    helpers.add(icon);
    expect(picker.pick(ndcOf(new Vector3(0, 0.5, -3), view), view)?.actor).toBe("act_light");
  });

  test("bounds cover an actor's instances, its helpers and a surface's own bounds", () => {
    const { picker, helpers } = scene();
    const box = picker.bounds(new Set(["act_b"]))!;
    expect(box.min.toArray()).toEqual([3.5, 0, -0.5]);
    expect(box.max.toArray()).toEqual([4.5, 1, 0.5]);
    expect(picker.bounds(new Set(["act_t"]))!.max.x).toBe(50);
    expect(picker.bounds(new Set(["act_none"]))).toBeNull();
    const icon = new Sprite(new SpriteNodeMaterial());
    icon.position.set(10, 2, 0);
    tagActorObject(icon, "act_light");
    helpers.add(icon);
    expect(picker.bounds(new Set(["act_light"]))!.getCenter(new Vector3()).toArray()).toEqual([10, 2, 0]);
    const parts: number[] = [];
    picker.parts(new Set(["act_a", "act_b", "act_light"]), ({ matrix }) => parts.push(new Vector3().setFromMatrixPosition(matrix).x));
    expect(parts).toEqual([0, 4]);
  });

  test("a world ray hits what the actors draw, leaving out the excluded actors and the helpers (snap to floor / wall)", () => {
    const { picker, helpers } = scene();
    const icon = new Sprite(new SpriteNodeMaterial());
    icon.position.set(4, 3, 0);
    tagActorObject(icon, "act_light");
    helpers.add(icon);
    const down = new Vector3(0, -1, 0);
    // From above act_b: its top (y = 1), then with it left out, the height field (y = 0).
    const top = picker.raycast(new Vector3(4, 5, 0), down, 100, new Set());
    expect(top?.actor).toBe("act_b");
    expect(top!.distance).toBeCloseTo(4);
    const floor = picker.raycast(new Vector3(4, 5, 0), down, 100, new Set(["act_b"]));
    expect(floor?.actor).toBe("act_t");
    expect(floor!.point.y).toBeCloseTo(0);
    // Sideways from act_a towards act_b: its face at x = 3.5; out of reach, nothing.
    const side = picker.raycast(new Vector3(0, 0.5, 0), new Vector3(1, 0, 0), 100, new Set(["act_a"]));
    expect(side?.actor).toBe("act_b");
    expect(side!.distance).toBeCloseTo(3.5);
    expect(picker.raycast(new Vector3(0, 0.5, 0), new Vector3(1, 0, 0), 2, new Set(["act_a"]))).toBeNull();
  });
});
