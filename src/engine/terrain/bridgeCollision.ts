// Collision of a bridge from its parts' own prepared shapes (PRI.10f): the boxes and hulls of the models' metas, laid
// out as the parts are. Boxes that meet face to face become one, so a railing is one long wall that a wheel slides
// along without catching on a joint, and a deck is one slab.
import type { Vec3 } from "../../core/index.ts";
import type { ColliderPrimitive } from "../physics/colliderTypes.ts";
import { bridgeFrame, bridgePartMatrix, type BridgePartPlacement, type BridgeRun } from "./bridgeLayout.ts";
import type { BridgePart } from "./roadStructureSet.ts";
import { transformPoint } from "../math/affine.ts";

/** What this reads of a model's collision settings (`forge.model`); the kits' boxes are upright. */
export interface PartCollision {
  readonly enabled?: boolean;
  readonly physicalMaterial?: string;
  readonly primitives?: readonly { readonly shape: string; readonly size: readonly number[]; readonly center: readonly number[] }[];
  readonly convex?: readonly { readonly points: readonly number[] }[];
}

export interface BridgeCollider {
  readonly primitive: ColliderPrimitive;
  readonly material?: string;
}

/** Faces this near each other touch, metres. */
const TOUCH = 0.002;

/** Extents in the bridge's own frame. */
interface Box { readonly min: Vec3; readonly max: Vec3 }

/** Joins boxes with the same section that meet along `axis`. */
function joined(boxes: readonly Box[], axis: 0 | 2): Box[] {
  const others = ([0, 1, 2] as const).filter((one) => one !== axis);
  const out: Box[] = [];
  for (const box of [...boxes].sort((a, b) => a.min[axis] - b.min[axis])) {
    const at = out.findIndex((one) => Math.abs(one.max[axis] - box.min[axis]) < TOUCH
      && others.every((k) => Math.abs(one.min[k] - box.min[k]) < TOUCH && Math.abs(one.max[k] - box.max[k]) < TOUCH));
    if (at < 0) out.push(box);
    else {
      const max: Vec3 = [...out[at]!.max];
      max[axis] = box.max[axis];
      out[at] = { min: out[at]!.min, max };
    }
  }
  return out;
}

function hull(points: Vec3[]): ColliderPrimitive {
  const min = [0, 1, 2].map((axis) => Math.min(...points.map((point) => point[axis]!)));
  const max = [0, 1, 2].map((axis) => Math.max(...points.map((point) => point[axis]!)));
  return {
    shape: "convex", points,
    size: [max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!],
    center: [(max[0]! + min[0]!) / 2, (max[1]! + min[1]!) / 2, (max[2]! + min[2]!) / 2],
  };
}

export function bridgeColliders(run: BridgeRun, parts: readonly BridgePartPlacement[], collisionOf: (part: BridgePart) => PartCollision | null): BridgeCollider[] {
  const frame = bridgeFrame(run), { direction: [dx, dz], slope } = frame;
  const world = bridgePartMatrix(frame, { part: "BayMid", x: 0, z: 0, scaleX: 1, scaleZ: 1, back: false });
  const boxes = new Map<string | undefined, Box[]>();
  const colliders: BridgeCollider[] = [];
  const add = (primitive: ColliderPrimitive, material: string | undefined): void => void colliders.push({ primitive, ...(material ? { material } : {}) });
  for (const placement of parts) {
    const collision = collisionOf(placement.part);
    if (!collision || collision.enabled === false) continue;
    const material = collision.physicalMaterial, turn = placement.back ? -1 : 1;
    let own = boxes.get(material);
    if (!own) boxes.set(material, (own = []));
    for (const { shape, size, center } of collision.primitives ?? []) {
      if (shape !== "box") continue;
      const x = placement.x + turn * placement.scaleX * center[0]!, z = placement.z + turn * placement.scaleZ * center[2]!;
      const half = [size[0]! * placement.scaleX / 2, size[1]! / 2, size[2]! * placement.scaleZ / 2] as const;
      own.push({ min: [x - half[0], center[1]! - half[1], z - half[2]], max: [x + half[0], center[1]! + half[1], z + half[2]] });
    }
    const matrix = bridgePartMatrix(frame, placement);
    for (const { points } of collision.convex ?? []) {
      add(hull(Array.from({ length: Math.floor(points.length / 3) }, (_, i) => transformPoint(matrix, [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!]))), material);
    }
  }
  const yaw = Math.atan2(dx, dz) * 180 / Math.PI;
  for (const [material, own] of boxes) for (const { min, max } of joined(joined(own, 2), 0)) {
    const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    // A box cannot lean with a sloping bridge and stay plumb.
    add(slope === 0
      ? { shape: "box", size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], center: transformPoint(world, center), rotation: [0, yaw, 0] }
      : hull([min, max].flatMap(([x]) => [min, max].flatMap(([, y]) => [min, max].map(([, , z]) => transformPoint(world, [x, y, z]))))), material);
  }
  return colliders;
}
