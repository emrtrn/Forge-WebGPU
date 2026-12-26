import { Color, Matrix3, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PlaneGeometry, Vector3 } from "three/webgpu";
import { dot, float, max, normalView, positionViewDirection, screenUV, uniform } from "three/tsl";
import { parseComponentTypeTag, type ActorId, type WorldActor } from "../../core/index.ts";
import type { PuddleReflection } from "../materials/puddle.ts";
import { tagActorObject } from "../sync/pickTags.ts";
import type { RenderBindingContext } from "../sync/renderBinding.ts";
import { componentWorldMatrix } from "../sync/transforms.ts";

interface MirrorSettings {
  readonly enabled: boolean;
  readonly tint: string;
  readonly quality: "low" | "medium" | "high";
}

interface ReflectiveSettings extends MirrorSettings {
  readonly material: string | null;
  readonly strength: number;
  readonly fresnelPower: number;
  readonly fresnelBias: number;
  readonly distortion: number;
}

export function createReflectiveSurfaces(ctx: RenderBindingContext, mirrorType: string, reflectiveType: string) {
  const entries = new Map<string, { mesh: Mesh<PlaneGeometry, MeshBasicNodeMaterial | MeshStandardNodeMaterial>; dispose(): void }>();
  const geometry = new PlaneGeometry(1, 1);
  const keyOf = (actor: ActorId, component: string) => `${actor}/${component}`;
  const reflections = ctx.planarReflections;

  function replace(actor: WorldActor, key: string) {
    const id = keyOf(actor.id, key);
    entries.get(id)?.dispose();
    entries.delete(id);
    const component = actor.components[key];
    const tag = parseComponentTypeTag(component?.type)?.name;
    if (tag !== mirrorType && tag !== reflectiveType) return;
    const base = component as unknown as MirrorSettings;
    if (!base.enabled) return;
    const pbr = tag === reflectiveType ? component as unknown as ReflectiveSettings : null;
    const material = pbr ? new MeshStandardNodeMaterial({ color: "#44494b", roughness: 0.21 }) : new MeshBasicNodeMaterial({ color: "#30383a" });
    material.userData.forgePlanarReflection = true;
    const mesh = new Mesh<PlaneGeometry, MeshBasicNodeMaterial | MeshStandardNodeMaterial>(geometry, material);
    mesh.name = actor.name;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(componentWorldMatrix(ctx.world, actor, key));
    mesh.updateMatrixWorld(true);
    mesh.receiveShadow = pbr !== null;
    tagActorObject(mesh, actor.id);
    ctx.root.add(mesh);
    const direction = new Vector3(0, 0, 1).applyNormalMatrix(new Matrix3().getNormalMatrix(mesh.matrix));
    const centre = new Vector3().setFromMatrixPosition(mesh.matrix);
    const tint = uniform(new Color(base.tint));
    let reflection: PuddleReflection | null = null;
    let disposed = false;
    let originalEmission = mesh.material instanceof MeshStandardNodeMaterial ? mesh.material.emissiveNode : null;
    const renderReflection = () => {
      if (mesh.material instanceof MeshBasicNodeMaterial) {
        mesh.material.colorNode = reflection ? reflection.node.rgb.mul(tint) : null;
      } else if (pbr) {
        const fresnel = float(1).sub(max(dot(normalView, positionViewDirection), 0)).pow(pbr.fresnelPower)
          .mul(1 - pbr.fresnelBias).add(pbr.fresnelBias).mul(pbr.strength);
        const uv = (reflection?.node.uvNode ?? screenUV.flipX()).add(normalView.xy.mul(pbr.distortion * 0.1));
        mesh.material.emissiveNode = reflection ? reflection.node.sample(uv).rgb.mul(tint).mul(fresnel).add(originalEmission ?? 0) : originalEmission;
      }
      mesh.material.needsUpdate = true;
    };
    const sink = { setReflection(next: PuddleReflection | null) {
      if (reflection === next) return;
      reflection = next;
      renderReflection();
    } };
    if (direction.lengthSq() > 0) reflections?.set(mesh, sink, {
      level: direction.dot(centre), normal: [direction.x, direction.y, direction.z],
      mode: "planar", quality: base.quality, planarStrength: pbr?.strength ?? 1,
    });
    const guid = pbr?.material;
    let releaseMaterial: (() => void) | null = null;
    if (guid) {
      const release = () => ctx.resources.release(ctx.resources.materialKey(guid));
      releaseMaterial = release;
      void ctx.resources.material(guid).then((asset) => {
        if (disposed || !(asset instanceof MeshStandardNodeMaterial)) return;
        const copy = asset.clone();
        copy.userData.forgePlanarReflection = true;
        mesh.material.dispose();
        mesh.material = copy;
        originalEmission = copy.emissiveNode;
        renderReflection();
      }).catch((error: unknown) => console.warn("Reflective surface material could not be loaded", error));
    }
    entries.set(id, { mesh, dispose() {
      disposed = true;
      reflections?.remove(mesh);
      mesh.removeFromParent();
      mesh.material.dispose();
      releaseMaterial?.();
    } });
  }

  return {
    set(actor: WorldActor, previous?: WorldActor) {
      // A moved actor is its own previous: every one that walks comes here each frame.
      const keys = !previous || previous === actor ? Object.keys(actor.components)
        : new Set([...Object.keys(previous.components), ...Object.keys(actor.components)]);
      for (const key of keys) {
        const type = parseComponentTypeTag(actor.components[key]?.type)?.name;
        if (type === mirrorType || type === reflectiveType || (entries.size > 0 && entries.has(keyOf(actor.id, key)))) replace(actor, key);
      }
    },
    remove(actor: WorldActor) {
      for (const key of Object.keys(actor.components)) {
        const id = keyOf(actor.id, key);
        entries.get(id)?.dispose();
        entries.delete(id);
      }
    },
    dispose() {
      for (const entry of entries.values()) entry.dispose();
      entries.clear();
      geometry.dispose();
    },
  };
}
