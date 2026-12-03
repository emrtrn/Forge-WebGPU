import { Bone, Matrix4, Quaternion, Vector3, type Object3D } from "three/webgpu";
import { isJsonObject } from "../../core/index.ts";
import type { ModelSocket } from "../../core/assets/modelSockets.ts";

const unitScale = new Vector3(1, 1, 1);

/** Settings from the normalized asset index or from the asset editor's draft. */
export function modelSocketsOf(settings: unknown): readonly ModelSocket[] {
  return isJsonObject(settings) && Array.isArray(settings.sockets) ? settings.sockets as unknown as ModelSocket[] : [];
}

export function modelBones(root: Object3D): ReadonlyMap<string, Bone> {
  const bones = new Map<string, Bone>();
  root.traverse((node) => {
    if (node instanceof Bone && node.name && !bones.has(node.name)) bones.set(node.name, node);
  });
  return bones;
}

/** Socket matrices in the common parent space of an imported rig and its attachments. */
export function createSocketPose(rig: Object3D, bone: Bone, socket: ModelSocket) {
  const parentInverse = new Matrix4(), offset = new Matrix4();
  const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3();
  offset.compose(position.fromArray(socket.local.p), rotation.fromArray(socket.local.r), scale.fromArray(socket.local.s));
  return (target: Matrix4): void => {
    bone.updateWorldMatrix(true, false);
    target.copy(bone.matrixWorld);
    // Keep the actor's transform and strip the rig's unit conversion. Socket
    // offsets and attached models are authored in metres even for cm exports.
    if (rig.parent) target.premultiply(parentInverse.copy(rig.parent.matrixWorld).invert());
    target.decompose(position, rotation, scale);
    target.compose(position, rotation.normalize(), unitScale).multiply(offset);
  };
}
