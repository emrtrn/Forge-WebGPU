import { describe, expect, test } from "vitest";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import {
  AnimationClip, AnimationMixer, Bone, BoxGeometry, BufferAttribute, Group, Mesh, MeshBasicMaterial, Object3D, Quaternion, QuaternionKeyframeTrack,
  Skeleton, SkinnedMesh, Vector3, VectorKeyframeTrack,
} from "three/webgpu";
import { createSkeletalReach, createSkeletalRig, trimRestTracks } from "./skeletalRig.ts";

const turn = (x: number, y: number, z: number, angle: number) => new Quaternion().setFromAxisAngle(new Vector3(x, y, z).normalize(), angle).toArray();

/** A centimetre rig like an exporter's: armature > hips > arm, a two-bone skin and a plain box on the arm. */
function model() {
  const scene = new Group(), armature = new Group(), hips = new Bone(), arm = new Bone();
  armature.name = "Armature";
  armature.scale.setScalar(0.01);
  armature.rotation.x = Math.PI / 2;
  hips.name = "hips";
  hips.position.set(0, 0, -100);
  arm.name = "arm";
  arm.position.set(20, 10, 0);
  const geometry = new BoxGeometry(60, 60, 60, 2, 2, 2).translate(20, 0, -90);
  const { count } = geometry.attributes.position!;
  const index = new Uint16Array(count * 4), weight = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1) {
    const share = geometry.attributes.position!.getX(i) > 10 ? 0.7 : 0.2;
    index.set([0, 1, 0, 0], i * 4);
    weight.set([1 - share, share, 0, 0], i * 4);
  }
  geometry.setAttribute("skinIndex", new BufferAttribute(index, 4));
  geometry.setAttribute("skinWeight", new BufferAttribute(weight, 4));
  const skin = new SkinnedMesh(geometry, new MeshBasicMaterial());
  skin.name = "Skin";
  const badge = new Mesh(new BoxGeometry(5, 5, 5), new MeshBasicMaterial());
  badge.name = "Badge";
  badge.position.set(3, 0, 0);
  scene.add(armature);
  armature.add(hips, skin);
  hips.add(arm);
  arm.add(badge);
  scene.updateMatrixWorld(true);
  skin.bind(new Skeleton([hips, arm]));
  const clip = new AnimationClip("Wave", 1, [
    new VectorKeyframeTrack("hips.position", [0, 1], [0, 0, -100, 30, 0, -120]),
    new QuaternionKeyframeTrack("arm.quaternion", [0, 0.5, 1], [...turn(0, 0, 1, 0), ...turn(1, 0, 1, 2), ...turn(0, 1, 0, 3)]),
    new VectorKeyframeTrack("arm.position", [0, 1], [20, 10, 0, 20, 10, 0]),
    new VectorKeyframeTrack("arm.scale", [0, 1], [1, 1, 1, 1, 1, 1]),
  ]);
  return { scene, clip };
}

const at = (root: Object3D, clip: AnimationClip, time: number) => {
  const mixer = new AnimationMixer(root), action = mixer.clipAction(clip).play();
  action.time = time;
  mixer.update(0);
};

/** Every skinned vertex and the box's corner, in the world. */
function points(root: Object3D): Vector3[] {
  const skin = root.getObjectByName("Skin") as SkinnedMesh, badge = root.getObjectByName("Badge")!;
  return [
    ...Array.from({ length: skin.geometry.attributes.position!.count }, (_, vertex) =>
      skin.getVertexPosition(vertex, new Vector3()).applyMatrix4(skin.matrixWorld)),
    new Vector3(2.5, 2.5, 2.5).applyMatrix4(badge.matrixWorld),
  ];
}

describe("a rig whose bones stay out of the scene", () => {
  test("draws each pose where three's own scene graph puts it, and moves with its holder between poses", () => {
    const { scene, clip } = model();
    const plain = new Group(), holder = new Group();
    const classic = clone(scene), rig = createSkeletalRig(scene);
    plain.add(classic);
    holder.add(rig.figure);
    for (const parent of [plain, holder]) {
      parent.position.set(5, 1, -3);
      parent.rotation.y = 0.7;
      parent.scale.setScalar(1.5);
    }
    const compare = () => {
      plain.updateMatrixWorld(true);
      holder.updateMatrixWorld(true);
      const expected = points(plain), drawn = points(holder);
      expect(drawn.length).toBe(expected.length);
      drawn.forEach((point, index) => expect(point.distanceTo(expected[index]!)).toBeLessThan(1e-5));
    };
    let bones = 0;
    holder.traverse((object) => { if (object instanceof Bone) bones += 1; });
    expect(bones).toBe(0);
    compare();
    for (const time of [0, 0.3, 0.8]) {
      at(classic, clip, time);
      at(rig.root, clip, time);
      rig.pose();
      compare();
      for (const parent of [plain, holder]) parent.position.x += 2;
      compare();
    }
  });

  test("its reach holds every pose of the clip", () => {
    const { scene, clip } = model();
    const reach = createSkeletalReach(scene)(clip), rig = createSkeletalRig(scene), holder = new Group();
    holder.add(rig.figure);
    let farthest = 0;
    for (let time = 0; time <= 1; time += 0.05) {
      at(rig.root, clip, time);
      rig.pose();
      holder.updateMatrixWorld(true);
      for (const point of points(holder)) farthest = Math.max(farthest, point.distanceTo(reach.center));
    }
    expect(farthest).toBeLessThanOrEqual(reach.radius);
    expect(reach.radius).toBeLessThan(farthest * 2);
  });

  test("tracks that hold the rest pose go, the others and the clip's length stay", () => {
    const { scene, clip } = model();
    const trimmed = trimRestTracks(clip, scene);
    expect(trimmed.tracks.map(({ name }) => name)).toEqual(["hips.position", "arm.quaternion"]);
    expect([trimmed.name, trimmed.duration]).toEqual(["Wave", 1]);
    expect(trimRestTracks(trimmed, scene)).toBe(trimmed);
  });
});
