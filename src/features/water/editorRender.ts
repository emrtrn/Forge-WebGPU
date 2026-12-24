// The lake ecosystem's zones in the editor (docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md, PLE-01):
// Show > Lake Ecosystem lays a coloured grid over every lake the water binding built. Each vertex of the
// lake's water field takes the colours of the five zones by their weights (engine/water/ecosystem/lakeZones.ts),
// so the overlap between zones reads as a blend: wet shore ochre, shallow water green, floating leaves cyan,
// submerged plants blue; open water stays faint. Dry ground sits on the terrain, water on its surface.
//
// The shore band is the lake's ecosystem's (`forge.lakeEcosystem.shoreWidth`), else the component default.
// Built only while the flag is on, from the field the ecosystem's foliage shares (engine/water/ecosystem/lakeShapes.ts);
// never picked (a lake-sized grid would swallow the clicks inside it).
//
// Show > River Habitat does the same for rivers (PRE-01 / PRE-02): banks, depth, flow arrows and the places the
// habitat leaves out, from the patches the river's ecosystem grows on (engine/water/ecosystem/riverHabitatGrid.ts).

import { BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicNodeMaterial, Uint32BufferAttribute } from "three/webgpu";
import { attribute } from "three/tsl";
import { parseComponentTypeTag, type ActorId } from "../../core/index.ts";
import type { BodyShape, BodyShapeStore } from "../../engine/water/ecosystem/bodyShapes.ts";
import { lakeShapes, type LakeShape } from "../../engine/water/ecosystem/lakeShapes.ts";
import type { LakeWaterField } from "../../engine/water/ecosystem/lakeWaterField.ts";
import { defaultLakeZones, LAKE_ZONE_IDS, lakeZoneWeights, type LakeZoneId } from "../../engine/water/ecosystem/lakeZones.ts";
import { riverHabitatGrid } from "../../engine/water/ecosystem/riverHabitatGrid.ts";
import { riverMaskGridSteps, type RiverMask } from "../../engine/water/ecosystem/riverMaskGrid.ts";
import { riverShapes } from "../../engine/water/ecosystem/riverShapes.ts";
import { CooperativeWork } from "../../engine/work/cooperativeWork.ts";
import { defineEditorRenderBinding, type EditorHelperContext, type EditorHelperFlag } from "../../render/editor/editorBinding.ts";
import { RiverReachToolKey } from "./editorReaches.ts";
import { RiverPreviewKey, type RiverPreview } from "./editorRiver.ts";
import { LakeEcosystem, River, RiverEcosystem, RiverLockProblemsKey, RiverReachProblemsKey, type LakeEcosystemData, type RiverData, type RiverEcosystemData } from "./schema.ts";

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
const DEFAULT_BANK_WIDTH = RiverEcosystem.fields.bankWidth.default as number;

interface View { readonly version: number; readonly width: number; readonly mask: string; readonly work?: AbortController; mesh: Mesh | null }

/** One body kind's grids: a flag shows them, the shapes say when they are stale. */
interface BodyViews<S extends BodyShape> {
  readonly flag: EditorHelperFlag;
  readonly name: string;
  readonly shapes: Pick<BodyShapeStore<S, unknown>, "all" | "subscribe">;
  bodyOf(shape: S): ActorId;
  /** The ecosystem's shore band, metres. */
  width(body: ActorId): number;
  readonly preview?: RiverPreview;
  grid(shape: S, width: number, mask?: RiverMask, signal?: AbortSignal): Promise<BufferGeometry>;
}

function ecosystemValue<T>(ctx: EditorHelperContext, body: ActorId, name: string): T | null {
  for (const component of Object.values(ctx.world.actor(body)?.components ?? {})) {
    if (parseComponentTypeTag(component.type)?.name === name) return component as unknown as T;
  }
  return null;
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
  return coloredGrid(positions, colors, alphas, indices);
}

function coloredGrid(positions: Float32Array, colors: Float32Array, alphas: Float32Array, indices: Uint32Array): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("zoneColor", new Float32BufferAttribute(colors, 3));
  geometry.setAttribute("zoneAlpha", new Float32BufferAttribute(alphas, 1));
  geometry.setIndex(new Uint32BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

function riverMask(ctx: EditorHelperContext, body: ActorId, { mode, layer }: RiverPreview): RiverMask | undefined {
  const data = ecosystemValue<RiverEcosystemData>(ctx, body, RiverEcosystem.name);
  if (!data || mode === "off") return;
  const services = ctx.world.services;
  if (mode === "flow") return { mode, speed: ecosystemValue<RiverData>(ctx, body, River.name)?.flowSpeed ?? 0 };
  if (mode === "reaches") {
    const problems = services.get(RiverReachProblemsKey)?.get(body);
    const picked = data.reaches[services.get(RiverReachToolKey)?.index ?? -1]?.id;
    const reaches = data.enabled && data.profile ? data.reaches
      .filter(r => r.enabled && !problems?.some(p => p.id === r.id && p.reason === "missing profile " + r.profile))
      .map(({ id, enabled, from, to, side }) => ({ id, enabled, from, to, side })) : [];
    return { mode, reaches, picked, blend: data.reachBlend };
  }
  if (mode === "brush") {
    const problems = services.get(RiverLockProblemsKey)?.get(body);
    const locks = data.locks.map(({ id, position }) => ({ position, active: data.enabled && !problems?.some(p => p.id === id) }));
    return { mode, layer, layers: data.brushMask.filter(entry => !entry.layer || entry.layer === layer), locks };
  }
  return { mode };
}

function bodyViews<S extends BodyShape>(ctx: EditorHelperContext, material: MeshBasicNodeMaterial, kind: BodyViews<S>) {
  const root = new Group();
  root.name = kind.name;
  root.visible = false;
  ctx.root.add(root);
  const views = new Map<ActorId, View>();
  const preview = kind.preview;
  let selected: ActorId | undefined, mode: RiverPreview["mode"] = "off", layer = "", picked = -1;
  let issues: unknown, shown = false;
  let dirty = true;
  const unsubscribe = kind.shapes.subscribe(() => { dirty = true; });

  const drop = (body: ActorId): void => {
    const view = views.get(body);
    if (!view) return;
    view.work?.abort();
    if (preview && view.mask) preview.drawn = "off";
    view.mesh?.removeFromParent();
    view.mesh?.geometry.dispose();
    views.delete(body);
  };

  const reconcile = (): void => {
    const current = new Map(kind.shapes.all().map((shape) => [kind.bodyOf(shape), shape]));
    for (const body of [...views.keys()]) if (!current.has(body)) drop(body);
    for (const [body, shape] of current) {
      const mask = preview && body === selected ? riverMask(ctx, body, preview) : undefined;
      if (!shown && !mask) { drop(body); continue; }
      const width = mask?.mode === "brush" || mask?.mode === "reaches" ? 0 : kind.width(body);
      const key = mask ? JSON.stringify(mask) : "", view = views.get(body);
      if (view && view.version === shape.version && view.width === width && view.mask === key) continue;
      drop(body);
      const next: View = { version: shape.version, width, mask: key, mesh: null, ...(mask && { work: new AbortController() }) };
      views.set(body, next);
      void kind.grid(shape, width, mask, next.work?.signal).then((geometry) => {
        if (views.get(body) !== next) { geometry.dispose(); return; }
        const mesh = new Mesh(geometry, material);
        mesh.name = `${kind.name}/${body}`;
        // Never picked: the grid covers the water.
        mesh.raycast = () => {};
        mesh.renderOrder = 1;
        root.add(mesh);
        next.mesh = mesh;
        if (preview && mask) preview.drawn = mask.mode;
      }).catch((error: unknown) => {
        // A replaced shape: the subscription marks the view dirty again.
        if (views.get(body) === next && kind.shapes.all().includes(shape)) console.warn(`forge editor: ${kind.name} ${body}: ${String(error)}`);
      });
    }
  };

  return {
    markDirty() { dirty = true; },
    sync() {
      const show = ctx.show?.(kind.flag) === true;
      if (preview && (preview.mode !== "off" || mode !== "off")) {
        const ids = ctx.selected(), body = preview.mode !== "off" && ids.size === 1 ? ids.values().next().value : undefined;
        const { services } = ctx.world;
        const index = preview.mode === "reaches" ? services.get(RiverReachToolKey)?.index ?? -1 : -1;
        const brush = preview.mode === "brush" ? preview.layer : "";
        const problems = body && (preview.mode === "reaches" ? services.get(RiverReachProblemsKey)?.get(body)
          : preview.mode === "brush" ? services.get(RiverLockProblemsKey)?.get(body) : undefined);
        if (selected !== body || mode !== preview.mode || picked !== index || layer !== brush || issues !== problems || show !== shown) {
          if (!show && selected && selected !== body) drop(selected);
          dirty = true;
          selected = body; mode = preview.mode; picked = index; layer = brush; issues = problems;
        }
      }
      shown = show;
      root.visible = shown || !!selected;
      if (!root.visible || !dirty) return;
      dirty = false;
      reconcile();
    },
    dispose() {
      unsubscribe();
      for (const body of [...views.keys()]) drop(body);
      root.removeFromParent();
    },
  };
}

export default defineEditorRenderBinding({
  feature: "forge.water",
  create(ctx: EditorHelperContext) {
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    material.colorNode = attribute("zoneColor", "vec3");
    material.opacityNode = attribute("zoneAlpha", "float").mul(ctx.sceneVisibility);
    const lakes = lakeShapes(ctx.world.services), rivers = riverShapes(ctx.world.services);
    const preview: RiverPreview = { mode: "off", drawn: "off", layer: "" };
    ctx.world.services.provide(RiverPreviewKey, preview);
    const views = [
      bodyViews(ctx, material, {
        flag: "lakeEcosystem", name: "lake ecosystem zones", shapes: lakes, bodyOf: ({ lake }) => lake,
        width: (lake) => ecosystemValue<LakeEcosystemData>(ctx, lake, LakeEcosystem.name)?.shoreWidth ?? DEFAULT_SHORE_WIDTH,
        grid: async (shape, width) => zoneGrid(shape, await lakes.field(shape), width),
      }),
      bodyViews(ctx, material, {
        flag: "riverHabitat", name: "river habitat", shapes: rivers, bodyOf: ({ river }) => river, preview,
        width: (river) => ecosystemValue<RiverEcosystemData>(ctx, river, RiverEcosystem.name)?.bankWidth ?? DEFAULT_BANK_WIDTH,
        async grid(shape, width, mask, signal) {
          const set = await rivers.derived(shape);
          const { positions, colors, alphas, indices } = mask
            ? await new CooperativeWork({ signal }).run("river-mask", riverMaskGridSteps(set, width, mask))
            : riverHabitatGrid(set, width);
          return coloredGrid(positions, colors, alphas, indices);
        },
      }),
    ];
    return {
      // The ecosystem's shore band changes the colours: look again.
      actorsChanged() { for (const view of views) view.markDirty(); },
      sync() { for (const view of views) view.sync(); },
      dispose() {
        for (const view of views) view.dispose();
        material.dispose();
      },
    };
  },
});
