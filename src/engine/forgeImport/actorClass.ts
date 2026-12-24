/**
 * Forge WebGL actor scripts (`*.actor.json`, manifest type `prefab`) as actor
 * classes (architecture A1). Pure.
 *
 * Only what the actor shows is converted: static and skeletal mesh
 * components, with their transform. A bare `Transform` component has no
 * counterpart, so its offset is folded into the meshes under it. A mesh under
 * a mesh keeps it as its parent.
 *
 * An actor that would look or stand wrong is not converted at all, with the
 * reason: a component kind or a component property without a counterpart, a
 * model the target does not have, script bindings, nothing to show. Its
 * variables (gameplay values of the old scripts) are dropped and named.
 */
import { isJsonObject, type AssetId, type JsonObject, type Transform } from "../../core/index.ts";
import { eulerXyzQuaternion } from "./placements.ts";
import { multiplyQuat } from "../math/affine.ts";

type Vec3 = [number, number, number];
const ACTOR_CLASS_SCHEMA = "forge.actorClass/1";
const TRANSFORM_PROPS = ["position", "rotation", "scale"];
const SCRIPT_FIELDS = ["interfaces", "references", "dispatchers", "eventBindings", "messageBindings"];

export interface ActorClassTargets {
  /** GUID of a Forge model id, when the target has it as a model. */
  readonly model: (forgeId: string) => AssetId | null;
  /** The clip a skeletal model stands in (its Forge animation set's idle); empty when it names none. */
  readonly idleClip: (forgeId: string) => string;
}

export type ActorClassConversion =
  | { readonly document: JsonObject; readonly variables: readonly string[] }
  | { readonly reason: string };

interface Part {
  readonly id: string;
  readonly kind: string;
  readonly props: JsonObject;
  readonly parent: string | null;
  readonly local: Transform;
}

const vector = (value: unknown, fallback: Vec3): Vec3 =>
  (Array.isArray(value) && value.length === 3 && value.every(Number.isFinite) ? [...value] as Vec3 : fallback);
const scaleOf = (value: unknown): Vec3 => (typeof value === "number" && Number.isFinite(value) ? [value, value, value] : vector(value, [1, 1, 1]));
const tidy = (value: number): number => {
  const rounded = Number(value.toFixed(7));
  return rounded === 0 ? 0 : rounded;
};

/** `child` in the space `parent` stands in. A rotated child under an uneven scale would shear; Forge's actors have none. */
function compose(parent: Transform, child: Transform): Transform {
  const scaled = child.p.map((value, axis) => value * parent.s[axis]!) as Vec3;
  const [x, y, z, w] = parent.r;
  const rotated = multiplyQuat(multiplyQuat([x, y, z, w], [...scaled, 0]), [-x, -y, -z, w]);
  return {
    p: parent.p.map((value, axis) => tidy(value + rotated[axis]!)) as Vec3,
    r: multiplyQuat(parent.r, child.r).map(tidy) as Transform["r"],
    s: parent.s.map((value, axis) => tidy(value * child.s[axis]!)) as Vec3,
  };
}

export function convertForgeActorClass(raw: unknown, id: AssetId, targets: ActorClassTargets): ActorClassConversion {
  if (!isJsonObject(raw) || !Array.isArray(raw.components)) return { reason: "not a Forge actor" };
  const scripted = SCRIPT_FIELDS.filter((field) => Array.isArray(raw[field]) && raw[field].length > 0);
  if (isJsonObject(raw.construction)) scripted.push("construction");
  if (scripted.length > 0) return { reason: `script: ${scripted.join(", ")}` };

  const parts = new Map<string, Part>();
  for (const component of raw.components) {
    if (!isJsonObject(component) || typeof component.id !== "string" || typeof component.component !== "string") return { reason: "unreadable component" };
    const props = isJsonObject(component.props) ? component.props : {};
    parts.set(component.id, {
      id: component.id, kind: component.component, props,
      parent: typeof component.parent === "string" ? component.parent : null,
      local: {
        p: vector(props.position, [0, 0, 0]),
        r: eulerXyzQuaternion(...vector(props.rotation, [0, 0, 0])),
        s: scaleOf(props.scale),
      },
    });
  }

  const isMesh = (part: Part): boolean => part.kind === "StaticMeshComponent" || part.kind === "SkeletalMeshComponent";
  const keyOf = (part: Part): string => part.id.replace(/\W/g, "_");
  const components: Record<string, JsonObject> = {};
  for (const part of parts.values()) {
    if (part.kind !== "Transform" && !isMesh(part)) return { reason: `component ${part.kind}` };
    const known = part.kind === "Transform" ? TRANSFORM_PROPS : ["assetId", ...TRANSFORM_PROPS];
    const unknown = Object.keys(part.props).filter((key) => !known.includes(key));
    if (unknown.length > 0) return { reason: `${part.id}: ${unknown.join(", ")}` };
    if (!isMesh(part)) continue;
    const source = typeof part.props.assetId === "string" ? part.props.assetId : "";
    const model = targets.model(source);
    if (model === null) return { reason: `${part.id}: no model ${source || "named"}` };

    let local = part.local;
    let above = part.parent === null ? undefined : parts.get(part.parent);
    for (let depth = 0; above && !isMesh(above); depth += 1) {
      if (depth > parts.size) return { reason: `${part.id}: its parents loop` };
      local = compose(above.local, local);
      above = above.parent === null ? undefined : parts.get(above.parent);
    }
    const shared = { parent: above ? keyOf(above) : null, local: local as unknown as JsonObject };
    components[keyOf(part)] = part.kind === "StaticMeshComponent"
      ? { type: "forge.staticMesh@2", ...shared, mesh: model }
      : { type: "forge.skeletalMesh@1", ...shared, model, clip: targets.idleClip(source) };
  }
  if (Object.keys(components).length === 0) return { reason: "nothing to show" };
  const variables = (Array.isArray(raw.variables) ? raw.variables : []).flatMap((entry) => (isJsonObject(entry) && typeof entry.key === "string" ? [entry.key] : []));
  return {
    document: { schema: ACTOR_CLASS_SCHEMA, id, name: typeof raw.name === "string" ? raw.name : "Actor Class", components },
    variables,
  };
}
