// Clips that carry their own travel, played in place: the game moves the actor,
// so the clip's root must not run ahead of it and jump back at every loop.
// From Forge WebGL (engine/render-three/rootMotion.ts), its two locking modes.

import { AnimationClip, PropertyBinding, Quaternion, Vector3, type KeyframeTrack, type Object3D } from "three/webgpu";
import type { ModelRootMotion } from "../../core/assets/modelRootMotion.ts";

const ROOT_NODE_CANDIDATES = ["Root", "root", "Armature", "armature", "Hips", "hips", "mixamorigHips", "mixamorig:Hips"];

/** The model's clips, the ones `settings` names with their root held in place. */
export function applyRootMotion(clips: readonly AnimationClip[], settings: readonly ModelRootMotion[], root: Object3D): AnimationClip[] {
  return clips.map((clip) => {
    const setting = settings.find((entry) => entry.clip === clip.name);
    const node = setting && rootNodeOf(clip, setting.rootNode);
    if (!node) return clip;
    const kept = setting.mode === "lockXZ" ? upAxisOf(node, root) : null;
    return new AnimationClip(clip.name, clip.duration, clip.tracks.map((track) => (positionNode(track) === node ? lockTrack(track, kept) : track)));
  });
}

function positionNode(track: KeyframeTrack): string | null {
  const { nodeName, propertyName } = PropertyBinding.parseTrackName(track.name);
  return propertyName === "position" ? nodeName : null;
}

/** The authored node when the clip moves it, else the first root-like one it moves. */
function rootNodeOf(clip: AnimationClip, authored: string): string | null {
  const nodes = clip.tracks.flatMap((track) => positionNode(track) ?? []);
  return [authored, ...ROOT_NODE_CANDIDATES].find((name) => nodes.includes(name)) ?? nodes[0] ?? null;
}

/**
 * The component of the node's position that points up. The track is in its
 * parent's space, and a Z-up rig (Mixamo, Blender) turns upright on a node
 * above it, so Y may be the way forward there.
 */
function upAxisOf(nodeName: string, root: Object3D): number {
  const turn = new Quaternion();
  for (let node = root.getObjectByName(nodeName)?.parent ?? null; node && node !== root; node = node.parent) turn.premultiply(node.quaternion);
  const heights = [0, 1, 2].map((axis) => Math.abs(new Vector3().setComponent(axis, 1).applyQuaternion(turn).y));
  return heights.indexOf(Math.max(...heights));
}

function lockTrack(track: KeyframeTrack, kept: number | null): KeyframeTrack {
  const next = track.clone(), { values } = next;
  // A cubic spline key is [in tangent, value, out tangent]; a held axis has no tangents.
  const stride = values.length / track.times.length, at = stride === 9 ? 3 : 0;
  for (let key = 0; key + stride <= values.length; key += stride) {
    for (let axis = 0; axis < 3; axis++) {
      if (axis === kept) continue;
      values[key + at + axis] = values[at + axis]!;
      if (stride === 9) values[key + axis] = values[key + 6 + axis] = 0;
    }
  }
  return next;
}
