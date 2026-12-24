import { AnimationClip, Group, Object3D, QuaternionKeyframeTrack, VectorKeyframeTrack } from "three/webgpu";
import { expect, test } from "vitest";
import { applyRootMotion } from "./rootMotion.ts";

/** A Mixamo rig: Z up inside an armature that turns it upright, so the run goes along the hips' Y. */
function rig(): Object3D {
  const root = new Group(), armature = new Group(), hips = new Object3D();
  armature.rotation.x = -Math.PI / 2;
  hips.name = "mixamorigHips";
  root.add(armature.add(hips));
  return root;
}
const clip = (name: string, values = [1, 0, 90, 2, 100, 95, 3, 200, 90]) => new AnimationClip(name, 1, [
  new VectorKeyframeTrack("mixamorigHips.position", [0, 0.5, 1], values),
  new VectorKeyframeTrack("mixamorigSpine.position", [0, 0.5, 1], values),
  new QuaternionKeyframeTrack("mixamorigHips.quaternion", [0, 1], [0, 0, 0, 1, 0, 1, 0, 0]),
]);
const values = ({ tracks }: AnimationClip, track = 0) => [...tracks[track]!.values];

test("a locked clip holds its root where it starts and leaves the rest, and the source, as they were", () => {
  const run = clip("run"), idle = clip("idle");
  const [locked, other] = applyRootMotion([run, idle], [{ clip: "run", mode: "lockXYZ", rootNode: "" }], rig());
  expect(values(locked!)).toEqual([1, 0, 90, 1, 0, 90, 1, 0, 90]);
  expect(locked).toMatchObject({ name: "run", duration: 1 });
  expect([values(locked!, 1), values(locked!, 2)]).toEqual([values(run, 1), values(run, 2)]);
  expect(values(run)[4]).toBe(100);
  expect(other).toBe(idle);
});

test("a horizontal lock keeps the rise and fall, on the axis that is up in the rig", () => {
  const [locked] = applyRootMotion([clip("jump")], [{ clip: "jump", mode: "lockXZ", rootNode: "mixamorigHips" }], rig());
  expect(values(locked!)).toEqual([1, 0, 90, 1, 0, 95, 1, 0, 90]);
});

test("a cubic spline loses the held axes' tangents too", () => {
  const source = clip("run");
  source.tracks[0]!.times = new Float32Array([0, 1]);
  source.tracks[0]!.values = new Float32Array([9, 9, 9, 1, 2, 3, 9, 9, 9, 8, 8, 8, 4, 5, 6, 8, 8, 8]);
  const [locked] = applyRootMotion([source], [{ clip: "run", mode: "lockXYZ", rootNode: "" }], rig());
  expect(values(locked!)).toEqual([0, 0, 0, 1, 2, 3, 0, 0, 0, 0, 0, 0, 1, 2, 3, 0, 0, 0]);
});
