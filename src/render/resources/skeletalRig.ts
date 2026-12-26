// A skeletal model's drawn copy (crowds). Its bones never enter the scene:
// three would walk every bone in each pass (matrices, render list, shadow
// list), which cost more than posing them. The copy is two parts:
//
// - `figure`, in the scene: the model's meshes and whatever else it draws;
// - `root`, outside it: the nodes and bones clips animate, in the space the
//   figure hangs in. So an actor that moves needs no new pose.
//
// `pose()` works out the bones and moves what hangs on them. Its caller
// decides when; between two poses the figure keeps the last one.
//
// `createSkeletalReach` bounds the figure in any pose of a clip, so culling
// needs no pose: a mesh that comes into view is posed before it draws.

import {
  AnimationClip, Box3, Group, Matrix4, Mesh, Object3D, PropertyBinding, Quaternion, Skeleton, SkinnedMesh, Sphere, Vector3,
  type BufferGeometry,
} from "three/webgpu";
import { clone } from "three/addons/utils/SkeletonUtils.js";

export interface SkeletalRig {
  readonly figure: Group;
  readonly root: Object3D;
  readonly meshes: readonly Mesh[];
  readonly skeletons: ReadonlySet<Skeleton>;
  /** Shows the nodes and bones as they stand now. */
  pose(): void;
}

type Drawn = Object3D & { isMesh?: boolean; isLine?: boolean; isPoints?: boolean; isLight?: boolean };
type Morphed = Object3D & { geometry?: BufferGeometry; morphTargetInfluences?: number[]; morphTargetDictionary?: Record<string, number> };

/** A plain node in a drawn object's place: clips find it by name, and its children stay on it. */
function standIn(object: Object3D): Object3D {
  const node = new Object3D() as Morphed, from = object as Morphed;
  node.name = object.name;
  node.position.copy(object.position);
  node.quaternion.copy(object.quaternion);
  node.scale.copy(object.scale);
  // A clip that moves morph targets writes the mesh's own array.
  if (from.morphTargetInfluences) {
    node.geometry = from.geometry!;
    node.morphTargetInfluences = from.morphTargetInfluences;
    node.morphTargetDictionary = from.morphTargetDictionary!;
  }
  for (const child of [...object.children]) node.add(child);
  const { parent } = object;
  if (parent) {
    const at = parent.children.indexOf(object);
    parent.add(node);
    parent.children.splice(parent.children.indexOf(node), 1);
    parent.children[at] = node;
    object.parent = null;
  }
  return node;
}

export function createSkeletalRig(scene: Object3D): SkeletalRig {
  let root = clone(scene);
  // Nothing reads these nodes' Euler angles; three would work them out for every bone of every pose.
  root.traverse((node) => { node.quaternion._onChange(() => {}); });
  const figure = new Group();
  const drawn: Drawn[] = [];
  root.traverse((object: Drawn) => { if (object.isMesh || object.isLine || object.isPoints || object.isLight) drawn.push(object); });
  root.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  const skeletons = new Set<Skeleton>();
  const followers: { readonly object: Object3D; readonly node: Object3D }[] = [];
  let version = 0;
  for (const object of drawn) {
    const rest = object.matrixWorld.clone();
    const node = standIn(object);
    if (object === root) root = node;
    object.matrixAutoUpdate = false;
    object.matrix.copy(rest);
    figure.add(object);
    if (object instanceof Mesh) meshes.push(object);
    if (object instanceof SkinnedMesh) {
      // Its own matrix cancels out of the skinning; the bones stand in the figure's space, not the world's.
      object.bindMatrixInverse.copy(rest).invert();
      object.updateMatrixWorld = Object3D.prototype.updateMatrixWorld;
      skeletons.add(object.skeleton);
    } else {
      followers.push({ object, node });
    }
  }
  for (const skeleton of skeletons) {
    // three asks every frame it draws; the bones change only with a pose.
    let shown = -1;
    skeleton.update = () => {
      if (shown === version) return;
      shown = version;
      Skeleton.prototype.update.call(skeleton);
    };
  }
  return {
    figure, root, meshes, skeletons,
    pose() {
      root.updateMatrixWorld(true);
      version += 1;
      for (const { object, node } of followers) {
        object.matrix.copy(node.matrixWorld);
        object.matrixWorldNeedsUpdate = true;
      }
    },
  };
}

/** How far a key may be from the rest pose and still be it (a unit quaternion's part; a tenth of a millimetre). */
const AT_REST = 1e-4;

/**
 * The clip without the tracks that only hold a node where it rests: exporters
 * write one for every bone's position and scale, and the mixer reads them all
 * on every pose. It plays, and blends, the same: a node no track moves keeps
 * its rest pose, which is what a blend takes for a clip that lacks it.
 */
export function trimRestTracks(clip: AnimationClip, scene: Object3D): AnimationClip {
  const tracks = clip.tracks.filter((track) => {
    const { nodeName, propertyName } = PropertyBinding.parseTrackName(track.name) as { nodeName?: string; propertyName: string };
    if (!nodeName || (propertyName !== "position" && propertyName !== "quaternion" && propertyName !== "scale")) return true;
    const node = PropertyBinding.findNode(scene, nodeName) as Object3D | null | undefined;
    if (!node) return true;
    const rest = node[propertyName].toArray() as number[], size = track.getValueSize();
    return track.values.some((value, index) => {
      const at = rest[index % size]!;
      return Math.abs(value - at) > AT_REST * Math.max(1, Math.abs(at));
    });
  });
  return tracks.length === clip.tracks.length ? clip : new AnimationClip(clip.name, clip.duration, tracks, clip.blendMode);
}

/** Where a node's origin can be: within `radius` of `pivot`. `frame` is its exact matrix while nothing above it (or itself) turns or scales. */
interface Reach {
  readonly pivot: Vector3;
  readonly radius: number;
  readonly scale: number;
  readonly frame: Matrix4 | null;
}

/** Interpolation and morph targets may pass the keys a little. */
const REACH_MARGIN = 1.05;

/** Spheres, in the space the scene hangs in, that hold a model in every pose of the clips they are asked for. */
export interface SkeletalReach {
  (clip: AnimationClip): Sphere;
}

/** A blend of clips stays inside any sphere that holds the sphere of each. */
export function createSkeletalReach(scene: Object3D): SkeletalReach {
  // How far the geometry on each node or bone is from its origin, in its own units.
  const extents = new Map<Object3D, number>();
  const extend = (node: Object3D, farthest: number): void => { extents.set(node, Math.max(extents.get(node) ?? 0, farthest)); };
  const point = new Vector3();
  scene.traverse((object) => {
    if (object instanceof SkinnedMesh) {
      const { position, skinIndex, skinWeight } = object.geometry.attributes;
      const { bones, boneInverses } = object.skeleton;
      const matrices = boneInverses.map((inverse) => new Matrix4().multiplyMatrices(inverse, object.bindMatrix));
      const farthest = new Float64Array(bones.length).fill(-1);
      for (let vertex = 0; vertex < position!.count; vertex += 1) for (let slot = 0; slot < 4; slot += 1) {
        if (!(skinWeight!.getComponent(vertex, slot) > 0)) continue;
        const bone = skinIndex!.getComponent(vertex, slot);
        if (matrices[bone]) farthest[bone] = Math.max(farthest[bone]!, point.fromBufferAttribute(position!, vertex).applyMatrix4(matrices[bone]).length());
      }
      bones.forEach((bone, index) => { if (farthest[index]! >= 0) extend(bone, farthest[index]!); });
    } else if (object instanceof Mesh) {
      const geometry = object.geometry as BufferGeometry;
      if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
      extend(object, geometry.boundingSphere!.center.length() + geometry.boundingSphere!.radius);
    }
  });
  const known = new WeakMap<AnimationClip, Sphere>();
  return (clip) => {
    let sphere = known.get(clip);
    if (!sphere) known.set(clip, sphere = clipReach(scene, clip, extents));
    return sphere;
  };
}

function clipReach(scene: Object3D, clip: AnimationClip, extents: ReadonlyMap<Object3D, number>): Sphere {
  const tracks = new Map<string, { position?: ArrayLike<number>; scale?: ArrayLike<number>; turns: boolean }>();
  for (const track of clip.tracks) {
    const { nodeName, propertyName } = PropertyBinding.parseTrackName(track.name) as { nodeName?: string; propertyName: string };
    if (!nodeName) continue;
    let entry = tracks.get(nodeName);
    if (!entry) tracks.set(nodeName, entry = { turns: false });
    if (propertyName === "position") entry.position = track.values;
    else if (propertyName === "scale") entry.scale = track.values;
    else if (propertyName === "quaternion" || propertyName === "rotation") entry.turns = true;
  }
  const whole = new Sphere();
  const visit = (node: Object3D, above: Reach): void => {
    const moved = tracks.get(node.name);
    const low = node.position.clone(), high = node.position.clone(), key = new Vector3();
    let farthest = node.position.length();
    const { position = [], scale = [] } = moved ?? {};
    for (let i = 0; i + 2 < position.length; i += 3) {
      key.set(position[i]!, position[i + 1]!, position[i + 2]!);
      low.min(key);
      high.max(key);
      farthest = Math.max(farthest, key.length());
    }
    let grows = Math.max(Math.abs(node.scale.x), Math.abs(node.scale.y), Math.abs(node.scale.z));
    for (let i = 0; i < scale.length; i += 1) grows = Math.max(grows, Math.abs(scale[i]!));
    let reach: Reach;
    if (above.frame) {
      const middle = low.clone().add(high).multiplyScalar(0.5);
      const frame = moved?.turns || scale.length ? null
        : above.frame.clone().multiply(new Matrix4().compose(middle, new Quaternion().copy(node.quaternion), node.scale));
      reach = { pivot: middle.clone().applyMatrix4(above.frame), radius: above.radius + above.scale * high.distanceTo(low) / 2, scale: above.scale * grows, frame };
    } else {
      reach = { pivot: above.pivot, radius: above.radius + above.scale * farthest, scale: above.scale * grows, frame: null };
    }
    const extent = extents.get(node);
    if (extent !== undefined) whole.union(new Sphere(reach.pivot.clone(), reach.radius + reach.scale * extent));
    for (const child of node.children) visit(child, reach);
  };
  visit(scene, { pivot: new Vector3(), radius: 0, scale: 1, frame: new Matrix4() });
  if (whole.isEmpty()) whole.set(new Vector3(), 0);
  whole.radius *= REACH_MARGIN;
  return whole;
}

/** The bounds of a rig's meshes as it stands. */
export function figureBounds({ meshes }: Pick<SkeletalRig, "meshes">): Box3 {
  const bounds = new Box3(), point = new Vector3();
  for (const mesh of meshes) {
    const { position } = mesh.geometry.attributes;
    for (let vertex = 0; vertex < (position?.count ?? 0); vertex += 1) {
      point.fromBufferAttribute(position!, vertex);
      if (mesh instanceof SkinnedMesh) mesh.applyBoneTransform(vertex, point);
      bounds.expandByPoint(point.applyMatrix4(mesh.matrix));
    }
  }
  return bounds.isEmpty() ? bounds.set(new Vector3(), new Vector3()) : bounds;
}
