// The lake ecosystem's zones in the editor (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-01):
// Show > Lake Ecosystem lays a coloured grid over every lake the water binding built. Each vertex of the
// lake's water field takes the colours of the five zones by their weights (engine/water/ecosystem/lakeZones.ts),
// so the overlap between zones reads as a blend: wet shore ochre, shallow water green, floating leaves cyan,
// submerged plants blue; open water stays faint. Dry ground sits on the terrain, water on its surface.
//
// The shore band is the lake's ecosystem's (`forge.lakeEcosystem.shoreWidth`), else the component default.
// Built only while the flag is on, from the field the ecosystem's foliage shares (engine/water/ecosystem/lakeShapes.ts);
// never picked (a lake-sized grid would swallow the clicks inside it).

import { BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicNodeMaterial, Uint32BufferAttribute } from "three/webgpu";
import { attribute } from "three/tsl";
import { parseComponentTypeTag, type ActorId } from "../../core/index.ts";
import { lakeShapes, type LakeShape } from "../../engine/water/ecosystem/lakeShapes.ts";
import type { LakeWaterField } from "../../engine/water/ecosystem/lakeWaterField.ts";
import { defaultLakeZones, LAKE_ZONE_IDS, lakeZoneWeights, type LakeZoneId } from "../../engine/water/ecosystem/lakeZones.ts";
import { defineEditorRenderBinding, type EditorHelperContext } from "../../render/editor/editorBinding.ts";
import { LakeEcosystem, type LakeEcosystemData } from "./schema.ts";

const ZONE_COLORS: Readonly<Record<LakeZoneId, readonly [number, number, number]>> = {
  shore: [0.85, 0.62, 0.18],
  shallow: [0.30, 0.78, 0.30],
  surface: [0.20, 0.85, 0.90],
  submerged: [0.25, 0.35, 0.95],
  open: [0.55, 0.60, 0.70],
};
const ZONE_ALPHA: Readonly<Record<LakeZoneId, number>> = { shore: 0.55, shallow: 0.55, surface: 0.5, submerged: 0.45, open: 0.12 };
/** Most vertices a lake's grid draws; a larger field is drawn every n-th vertex. */
const MAX_VERTICES = 65_536;
/** Above the ground or the water, metres. */
const LIFT = 0.08;
const DEFAULT_SHORE_WIDTH = LakeEcosystem.fields.shoreWidth.default as number;

interface View { readonly version: number; readonly shoreWidth: number; mesh: Mesh | null; building: boolean }

function shoreWidthOf(ctx: EditorHelperContext, lake: ActorId): number {
  const actor = ctx.world.actor(lake);
  for (const component of Object.values(actor?.components ?? {})) {
    if (parseComponentTypeTag(component.type)?.name === LakeEcosystem.name) return (component as unknown as LakeEcosystemData).shoreWidth;
  }
  return DEFAULT_SHORE_WIDTH;
}

function zoneGrid(shape: LakeShape, field: LakeWaterField, shoreWidth: number): BufferGeometry {
  const { nx, nz, spacing, min, level } = field, heights = shape.input.heights, width = nx + 1;
  const stride = Math.max(1, Math.ceil(Math.sqrt(((nx + 1) * (nz + 1)) / MAX_VERTICES)));
  const columns = Math.floor(nx / stride) + 1, rows = Math.floor(nz / stride) + 1;
  const positions = new Float32Array(columns * rows * 3), colors = new Float32Array(columns * rows * 3), alphas = new Float32Array(columns * rows);
  const zones = defaultLakeZones(shoreWidth), weights = new Float32Array(LAKE_ZONE_IDS.length);
  for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
    const x = column * stride, z = row * stride, v = z * width + x, out = row * columns + column;
    const height = heights[v]!;
    // Slope from the neighbouring vertices (one-sided at the edges).
    const hx = (heights[z * width + Math.min(nx, x + 1)]! - heights[z * width + Math.max(0, x - 1)]!) / ((Math.min(nx, x + 1) - Math.max(0, x - 1)) * spacing);
    const hz = (heights[Math.min(nz, z + 1) * width + x]! - heights[Math.max(0, z - 1) * width + x]!) / ((Math.min(nz, z + 1) - Math.max(0, z - 1)) * spacing);
    const slope = Math.atan(Math.hypot(hx, hz)) * 180 / Math.PI;
    lakeZoneWeights(zones, { depth: level - height, distance: field.distance[v]!, slope, shelter: field.shelter[v]! }, weights);
    let total = 0, alpha = 0, r = 0, g = 0, b = 0;
    LAKE_ZONE_IDS.forEach((id, i) => {
      const w = weights[i]!;
      if (w <= 0) return;
      const [cr, cg, cb] = ZONE_COLORS[id];
      r += cr * w; g += cg * w; b += cb * w; total += w; alpha = Math.max(alpha, ZONE_ALPHA[id] * w);
    });
    positions.set([min[0] + x * spacing, Math.max(height, level) + LIFT, min[1] + z * spacing], out * 3);
    colors.set(total > 0 ? [r / total, g / total, b / total] : [0, 0, 0], out * 3);
    alphas[out] = alpha;
  }
  const indices = new Uint32Array((columns - 1) * (rows - 1) * 6);
  let at = 0;
  for (let row = 0; row + 1 < rows; row += 1) for (let column = 0; column + 1 < columns; column += 1) {
    const a = row * columns + column, b = a + 1, c = a + columns, d = c + 1;
    indices.set([a, c, b, b, c, d], at);
    at += 6;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("zoneColor", new Float32BufferAttribute(colors, 3));
  geometry.setAttribute("zoneAlpha", new Float32BufferAttribute(alphas, 1));
  geometry.setIndex(new Uint32BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

export default defineEditorRenderBinding({
  feature: "forge.water",
  create(ctx: EditorHelperContext) {
    const root = new Group();
    root.name = "lake ecosystem zones";
    root.visible = false;
    ctx.root.add(root);
    const shapes = lakeShapes(ctx.world.services);
    const views = new Map<ActorId, View>();
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    material.colorNode = attribute("zoneColor", "vec3");
    material.opacityNode = attribute("zoneAlpha", "float").mul(ctx.sceneVisibility);
    let dirty = true;
    const unsubscribe = shapes.subscribe(() => { dirty = true; });

    const drop = (lake: ActorId): void => {
      const view = views.get(lake);
      if (!view) return;
      view.mesh?.removeFromParent();
      view.mesh?.geometry.dispose();
      views.delete(lake);
    };

    const reconcile = (): void => {
      const current = new Map(shapes.all().map((shape) => [shape.lake, shape]));
      for (const lake of [...views.keys()]) if (!current.has(lake)) drop(lake);
      for (const shape of current.values()) {
        const shoreWidth = shoreWidthOf(ctx, shape.lake);
        const view = views.get(shape.lake);
        if (view && view.version === shape.version && view.shoreWidth === shoreWidth) continue;
        drop(shape.lake);
        const next: View = { version: shape.version, shoreWidth, mesh: null, building: true };
        views.set(shape.lake, next);
        void shapes.field(shape).then((field) => {
          if (views.get(shape.lake) !== next) return;
          const mesh = new Mesh(zoneGrid(shape, field, shoreWidth), material);
          mesh.name = `lake ecosystem zones/${shape.lake}`;
          // Never picked: the grid covers the lake.
          mesh.raycast = () => {};
          mesh.renderOrder = 1;
          root.add(mesh);
          next.mesh = mesh;
        }).catch(() => {
          // A replaced shape: the subscription marks the view dirty again.
        }).finally(() => { next.building = false; });
      }
    };

    return {
      // The ecosystem's shore band changes the colours: look again.
      actorsChanged() { dirty = true; },
      sync() {
        root.visible = ctx.show?.("lakeEcosystem") === true;
        if (!root.visible || !dirty) return;
        dirty = false;
        reconcile();
      },
      dispose() {
        unsubscribe();
        for (const lake of [...views.keys()]) drop(lake);
        material.dispose();
        root.removeFromParent();
      },
    };
  },
});
