// Paint a dent scrapes off (plan phase 8g; Forge WebGL's dentWear.ts, its GLSL
// patch rewritten in TSL).
//
// A dent writes how far each vertex went, as a share of the asset's wear depth,
// into the `forgeDentWear` attribute of the actor's own copy of the mesh
// (render/damage/dentedModel.ts). The materials the asset's `wear` names are
// drawn with a worn copy that reads it: bare metal where it is high, broken up
// by noise, a dark rim where the paint let go, the bare roughness there. The
// copy goes on when the actor's model is set up, with the attribute at zero,
// so the program compiles at load and never in a crash; an undented actor
// looks as before. Only the dented copies carry the attribute: the shared
// model's materials and meshes are never touched.
//
// The worn class keeps itself through `clone()` / `copy()`, so the surface
// weather's copy of a worn material (a dented static mesh, plan phase W4)
// stays worn.

import { Color, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, type Material, type NodeMaterial } from "three/webgpu";
import * as TSLTyped from "three/tsl";

type Node = any;
const TSL = TSLTyped as unknown as Record<string, any>;

export const DENT_WEAR_ATTRIBUTE = "forgeDentWear";

export interface DentWearLook {
  /** Bare surface, linear RGB 0..1. */
  readonly color: readonly [number, number, number];
  readonly roughness: number;
}

interface WearHook {
  /** Darkens the rim and mixes in bare metal; sets the mask the roughness reads. */
  diffuse(): void;
}

type Worn = NodeMaterial & { forgeDentWear: WearHook | null };
type NodeMaterialClass = new () => NodeMaterial;

const wornClasses = new WeakMap<NodeMaterialClass, NodeMaterialClass>();

function wornClass(Base: NodeMaterialClass): NodeMaterialClass {
  const existing = wornClasses.get(Base);
  if (existing) return existing;
  const WornMaterial = class extends (Base as new () => NodeMaterial) {
    forgeDentWear: WearHook | null = null;
    override setupDiffuseColor(builder: Parameters<NodeMaterial["setupDiffuseColor"]>[0]): void {
      super.setupDiffuseColor(builder);
      this.forgeDentWear?.diffuse();
    }
    override customProgramCacheKey(): string {
      return `${super.customProgramCacheKey()}|forge-dent-wear-v1`;
    }
    override copy(source: Material): this {
      super.copy(source);
      this.forgeDentWear = (source as unknown as { forgeDentWear?: WearHook | null }).forgeDentWear ?? null;
      return this;
    }
  };
  wornClasses.set(Base, WornMaterial as unknown as NodeMaterialClass);
  return WornMaterial as unknown as NodeMaterialClass;
}

/** Keys three's node library skips when it turns a plain material into a node material (as surfaceWeather.ts). */
const NOT_COPIED = new Set(["uuid", "id", "type", "version", "_listeners"]);

/** A worn node-material copy of `source`; null when it is not a standard / physical material. */
function wornCopy(source: Material): Worn | null {
  const s = source as Material & Record<string, unknown>;
  if (s.isNodeMaterial === true) {
    if (s.isMeshStandardNodeMaterial !== true) return null;
    const copy = new (wornClass(source.constructor as NodeMaterialClass))() as Worn;
    copy.copy(source);
    return copy;
  }
  if (s.isMeshStandardMaterial !== true) return null;
  const Base = (s.isMeshPhysicalMaterial === true ? MeshPhysicalNodeMaterial : MeshStandardNodeMaterial) as unknown as NodeMaterialClass;
  const copy = new (wornClass(Base))() as Worn;
  for (const key in s) {
    if (NOT_COPIED.has(key) || key.startsWith("is")) continue;
    (copy as unknown as Record<string, unknown>)[key] = s[key];
  }
  copy.name = source.name;
  return copy;
}

let noiseNodes: { noise: (p: Node) => Node } | null = null;

/** Forge's hash value noise, in TSL (built once). */
function wearNoise(): { noise: (p: Node) => Node } {
  if (noiseNodes) return noiseNodes;
  const { Fn, dot, floor, fract, mix, vec3 } = TSL;
  const hash = Fn(([input]: [Node]) => {
    const p = fract(input.mul(vec3(0.1031, 0.103, 0.0973))).toVar();
    p.addAssign(dot(p, p.yxz.add(33.33)));
    return fract(p.x.add(p.y).mul(p.z));
  });
  const noise = Fn(([p]: [Node]) => {
    const i = floor(p);
    const f = fract(p);
    const u = f.mul(f).mul(f.mul(-2).add(3));
    const corner = (x: number, y: number, z: number): Node => hash(i.add(vec3(x, y, z)));
    return mix(
      mix(mix(corner(0, 0, 0), corner(1, 0, 0), u.x), mix(corner(0, 1, 0), corner(1, 1, 0), u.x), u.y),
      mix(mix(corner(0, 0, 1), corner(1, 0, 1), u.x), mix(corner(0, 1, 1), corner(1, 1, 1), u.x), u.y),
      u.z,
    );
  });
  noiseNodes = { noise: (p) => noise(p) };
  return noiseNodes;
}

/**
 * Worn copies of materials, one per source and look; `dispose` frees them.
 * A material that is not standard / physical is drawn as it is.
 */
export function createDentWear() {
  const made = new Map<Material, Map<string, Material>>();

  const worn = (source: Material, look: DentWearLook): Material => {
    const key = `${look.color.join()}:${look.roughness}`;
    let byLook = made.get(source);
    const existing = byLook?.get(key);
    if (existing) return existing;
    const copy = wornCopy(source);
    if (!copy) return source;
    const { attribute, diffuseColor, float, materialRoughness, mix, positionLocal, smoothstep, uniform, vec3, vec4 } = TSL;
    const { noise } = wearNoise();
    const bareColor = uniform(new Color(...look.color));
    const bareRoughness = uniform(look.roughness);
    // Forge's mask: reach grows with the push, the broad noise breaks its edge, the scratches streak it.
    const wear = attribute(DENT_WEAR_ATTRIBUTE, "float");
    const p = positionLocal;
    const broad = noise(p.mul(24)).mul(0.65).add(noise(p.mul(85)).mul(0.35));
    const scratch = noise(p.mul(vec3(150, 16, 150)));
    const reach = wear.mul(1.3).sub(0.32).add(broad.sub(0.5).mul(0.85)).add(scratch.sub(0.5).mul(0.3));
    const touched = wear.greaterThan(0.002).select(float(1), float(0));
    const mask = smoothstep(0, 0.05, reach).mul(touched);
    copy.forgeDentWear = {
      diffuse() {
        const bare = bareColor.mul(broad.mul(0.6).add(0.7));
        // A dark rim where the paint let go.
        const rim = float(1).sub(smoothstep(-0.07, 0, reach).mul(float(1).sub(mask)).mul(touched).mul(0.45));
        diffuseColor.assign(vec4(mix(diffuseColor.rgb.mul(rim), bare, mask), diffuseColor.a));
      },
    };
    const lit = copy as unknown as MeshStandardNodeMaterial;
    lit.roughnessNode = mix(lit.roughnessNode ?? materialRoughness, bareRoughness, mask);
    if (!byLook) {
      byLook = new Map();
      made.set(source, byLook);
    }
    byLook.set(key, copy);
    return copy;
  };

  return {
    worn,
    /** Worn copies made so far. */
    get size(): number {
      let count = 0;
      for (const byLook of made.values()) count += byLook.size;
      return count;
    },
    dispose(): void {
      for (const byLook of made.values()) for (const copy of byLook.values()) copy.dispose();
      made.clear();
    },
  };
}

export type DentWear = ReturnType<typeof createDentWear>;
