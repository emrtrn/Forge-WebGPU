import { Box3, Box3Helper, BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, Vector3 } from "three/webgpu";
import type { AssetDeformableDef } from "../../engine/physics/deformable/deformableTypes.ts";
import type { AssetFractureDef } from "../../engine/physics/fracture/fractureTypes.ts";
import { bakeFractureModel } from "../../engine/physics/fracture/fractureModel.ts";
import type { FractureBakeResult } from "../../engine/physics/fracture/fractureBake.ts";
import { anchoredChunks } from "../../engine/physics/fracture/fractureSupport.ts";
import { fractureChunkGeometry } from "../damage/fractureGeometry.ts";
import { damageMeshes } from "../resources/damageGeometry.ts";
import type { WorldResources } from "../resources/worldResources.ts";
import { resourceKey } from "../resources/resourceCache.ts";

type Draft = Readonly<Record<string, unknown>>;
export type DamagePreviewConfig =
  | { kind: "deformable"; read(draft: Draft): { model: string; def: AssetDeformableDef } | null }
  | { kind: "fracture"; read(draft: Draft): { model: string; def: AssetFractureDef; interiorMaterial: string | null } | null };

export function createDamagePreview(container: HTMLElement, resources: WorldResources, config: DamagePreviewConfig) {
  const ui = container.ownerDocument.createElement("div");
  ui.className = "asset-preview-damage";
  ui.dataset.previewUi = "1";
  Object.assign(ui.style, { position: "absolute", bottom: "8px", left: "8px", right: "8px", padding: "6px", background: "var(--kit-surface, #22252b)" });
  const summary = container.ownerDocument.createElement("div");
  summary.dataset.testid = "damage-preview-summary";
  ui.append(summary);
  const slider = container.ownerDocument.createElement("input");
  slider.type = "range"; slider.min = "0"; slider.max = "1"; slider.step = "0.01"; slider.value = "0.35";
  slider.dataset.testid = "fracture-explosion";
  const showSupport = container.ownerDocument.createElement("input");
  showSupport.type = "checkbox";
  if (config.kind === "fracture") {
    const label = container.ownerDocument.createElement("label");
    label.append("Explode ", slider);
    const supportLabel = container.ownerDocument.createElement("label");
    supportLabel.append(showSupport, " Show support");
    ui.append(label, supportLabel);
  }
  container.append(ui);
  let applyExplosion = () => {};
  slider.addEventListener("input", () => applyExplosion());
  showSupport.addEventListener("change", () => applyExplosion());
  const interior = new MeshStandardMaterial({ color: 0x9e8268, roughness: 0.9 });
  const exterior = new MeshStandardMaterial({ color: 0xc0c6cf, roughness: 0.8 });
  const anchorSurface = new MeshStandardMaterial({ color: 0x80abc4, roughness: 0.8 });
  const connections = new LineBasicMaterial({ color: 0x8dddec, depthTest: false });
  let prior: { model: object; settings: string; bake: FractureBakeResult } | null = null;
  return {
    async build(
      doc: Readonly<Record<string, unknown>>, keys: string[], disposable: { dispose(): void }[],
    ): Promise<{ object: Group; label: string; frameBounds?: Box3; ready(): void }> {
      const root = new Group();
      if (config.kind === "deformable") {
        const values = config.read(doc);
        if (!values) return { object: root, label: "Select a model to preview its parts.", ready() {} };
        keys.push(resourceKey.model(values.model));
        const template = await resources.model(values.model);
        root.add(template.scene.clone(true));
        const parts = values.def.parts ?? [];
        for (const part of parts) {
          const box = new Box3Helper(new Box3(new Vector3(...part.zone.min), new Vector3(...part.zone.max)), 0xffb15c);
          root.add(box);
          disposable.push(box);
        }
        const nodes = new Set(damageMeshes(template).flatMap(mesh => mesh.nodes.filter(Boolean)));
        const missing = parts.flatMap(part => part.nodes.filter(name => !nodes.has(name)));
        const label = [`${parts.length} part region${parts.length === 1 ? "" : "s"}`, missing.length ? `Unknown nodes: ${[...new Set(missing)].join(", ")}` : "",
          nodes.size ? `Mesh nodes: ${[...nodes].join(", ")}` : ""].filter(Boolean).join(" · ");
        return { object: root, label, ready() {} };
      }
      const values = config.read(doc);
      if (!values) return { object: root, label: "Select a model to preview its fracture.", ready() {} };
      keys.push(resourceKey.model(values.model));
      const template = await resources.model(values.model);
      if (values.interiorMaterial) keys.push(resources.materialKey(values.interiorMaterial));
      const inside = values.interiorMaterial ? await resources.material(values.interiorMaterial) : interior;
      const { def } = values;
      const settings = JSON.stringify([def.seed, def.cellCount, def.density, def.interiorUvScale, def.pattern, def.grainAxis, def.grainStretch]);
      if (prior?.model !== template || settings !== prior.settings) {
        prior = { model: template, settings, bake: bakeFractureModel(damageMeshes(template), def) };
      }
      const { chunks, links } = prior.bake;
      const anchors = def.support.mode === "anchored" ? def.support.anchors : [];
      const anchored = anchoredChunks(chunks, anchors);
      const center = new Box3().setFromObject(template.scene).getCenter(new Vector3());
      const frameBounds = new Box3();
      const children = chunks.map(chunk => {
        const geometry = fractureChunkGeometry(chunk);
        geometry.computeBoundingBox();
        const pivot = new Vector3(...chunk.pivot);
        frameBounds.union(geometry.boundingBox!.clone().translate(pivot.clone().multiplyScalar(2).sub(center)));
        disposable.push(geometry);
        const mesh = new Mesh(geometry, [template.slots[0] ?? exterior, inside]);
        root.add(mesh);
        return { mesh, pivot };
      });
      const graph = new Group();
      const connectionGeometry = new BufferGeometry();
      const points = new BufferAttribute(new Float32Array(links.length * 6), 3);
      connectionGeometry.setAttribute("position", points);
      const edges = new LineSegments(connectionGeometry, connections);
      edges.frustumCulled = false;
      graph.add(edges);
      disposable.push(connectionGeometry);
      for (const anchor of anchors) {
        const box = new Box3Helper(new Box3(new Vector3(...anchor.min), new Vector3(...anchor.max)), 0x8dddec);
        graph.add(box);
        disposable.push(box);
      }
      root.add(graph);
      const explode = () => {
        const split = Number(slider.value);
        children.forEach(({ mesh, pivot }, index) => {
          mesh.position.copy(pivot).sub(center).multiplyScalar(split).add(pivot);
          mesh.material[0] = showSupport.checked && anchored[index] ? anchorSurface : template.slots[0] ?? exterior;
        });
        graph.visible = showSupport.checked;
        if (!graph.visible) return;
        links.forEach(({ a, b }, index) => {
          const from = children[a]!.mesh.position, to = children[b]!.mesh.position;
          points.setXYZ(index * 2, from.x, from.y, from.z);
          points.setXYZ(index * 2 + 1, to.x, to.y, to.z);
        });
        points.needsUpdate = true;
      };
      return { object: root, label: `${chunks.length} fracture pieces`, frameBounds, ready() { applyExplosion = explode; explode(); } };
    },
    show(label: string) { summary.textContent = label; },
    dispose() { ui.remove(); interior.dispose(); exterior.dispose(); anchorSurface.dispose(); connections.dispose(); prior = null; applyExplosion = () => {}; },
  };
}
