import { expect, test } from "vitest";
import { InstancedBufferGeometry, Matrix4, Mesh, PerspectiveCamera, Quaternion, Scene, Vector3 } from "three/webgpu";
import { createServices, type ActorId, type WorldActor } from "../../core/index.ts";
import { actorId } from "../../core/level/testKit.ts";
import { createLateLayer } from "../../render/pipeline/lateLayer.ts";
import { groundMarkerData, writeGroundMarker } from "../../render/sync/groundMarkers.ts";
import type { RenderBindingContext } from "../../render/sync/renderBinding.ts";
import binding from "./render.ts";
import type { GroundMarkerData } from "./schema.ts";

const LOOK: GroundMarkerData = { shape: "rectangle", size: [6, 4], thickness: 0.1, fill: 0, color: "#ffffff", opacity: 1, height: 1 };

test("a marker lies where its matrix puts it: spot, turn and scale", () => {
  const matrix = new Matrix4().compose(new Vector3(100, 5, -20), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.7), new Vector3(2, 1, 3));
  const data = groundMarkerData(2);
  writeGroundMarker(data, 1, matrix, LOOK);
  const [x, , z, turn] = data.markerAt.slice(4), [halfWidth, halfDepth] = data.markerSize.slice(4);
  // The corner as the shader turns it (groundMarkers.ts `turned`).
  const corner = new Vector3(3, 0, 2).applyMatrix4(matrix);
  expect(x! + Math.cos(turn!) * halfWidth! + Math.sin(turn!) * halfDepth!).toBeCloseTo(corner.x, 3);
  expect(z! + Math.cos(turn!) * halfDepth! - Math.sin(turn!) * halfWidth!).toBeCloseTo(corner.z, 3);
});

test("markers share one drawing that follows the live components", () => {
  const late = createLateLayer(), actors = new Map<ActorId, WorldActor>();
  const marker = (name: string, x: number): WorldActor => {
    const actor = { id: actorId(name), name, parent: null, origin: "spawned", transform: { p: [x, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }, components: { marker: { type: "forge.groundMarker@1", ...LOOK } } } as unknown as WorldActor;
    actors.set(actor.id, actor);
    return actor;
  };
  const instance = binding.create({
    root: new Scene(), late, output: { exposure: 0.2 }, world: { actor: (id: ActorId) => actors.get(id), services: createServices() },
  } as unknown as RenderBindingContext);
  const camera = new PerspectiveCamera(), frame = { dt: 0, camera, cullCamera: camera };
  expect(late.root.children).toEqual([]);
  const many = Array.from({ length: 20 }, (_, index) => marker(index.toString(16).padStart(2, "0"), index));
  instance.actorsAdded!(many);
  const mesh = late.root.children[0] as Mesh<InstancedBufferGeometry>;
  late.prepared.add(mesh);
  instance.sync!(frame);
  expect(late.root.children).toHaveLength(1);
  expect(mesh.visible).toBe(true);
  expect(mesh.geometry.instanceCount).toBe(20);

  many[0]!.components.marker!.opacity = 0;
  many[1]!.transform = { ...many[1]!.transform, p: [50, 0, 0] };
  instance.sync!(frame);
  expect(mesh.geometry.instanceCount).toBe(19);
  expect(mesh.geometry.getAttribute("markerAt").getX(0)).toBe(50);

  instance.actorsRemoved!(many);
  instance.sync!(frame);
  expect(mesh.visible).toBe(false);
});
