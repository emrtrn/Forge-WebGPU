import type { ActorId, Vec3 } from "../../core/index.ts";
import { terrainHeightAt } from "../../engine/terrain/terrainHeightQuery.ts";
import type { EditableTerrain } from "../../engine/terrain/terrainEditing.ts";
import { editLakeBrushMask, lakeBrushDab, LAKE_BRUSH_CELL, type LakeBrushLayer } from "../../engine/water/ecosystem/lakeBrushMask.ts";
import type { LakeShape } from "../../engine/water/ecosystem/lakeShapes.ts";
import type { LakeBrushRequest, LakeBrushTarget } from "../../features/water/editorBrush.ts";
import { terrainRayHit, type LandscapeToolPointer, type LandscapeToolViewport } from "./landscapeTool.ts";

interface BrushOptions {
  readonly viewport: Pick<LandscapeToolViewport, "pointerRay" | "setBrushCursor">;
  readonly terrain: (id: ActorId) => EditableTerrain | undefined;
  readonly shape: (id: ActorId) => LakeShape | null;
  readonly selected: () => readonly ActorId[];
  readonly layers: (profile: string) => Promise<readonly string[]>;
  readonly status: (message: string, tone?: "info" | "warning") => void;
}

interface Stroke {
  readonly pointer: number;
  readonly shapeVersion: number;
  readonly cells: Set<string>;
  previous: Vec3 | null;
}

export function createLakeEcosystemBrush(options: BrushOptions) {
  let request: LakeBrushRequest | null = null;
  let stroke: Stroke | null = null;
  const profiles = new Map<string, Promise<readonly string[]>>();
  const cancel = () => { stroke = null; options.viewport.setBrushCursor(null); };
  const stop = () => { request = null; cancel(); };
  const selected = (actor: ActorId): boolean => {
    const selection = options.selected();
    return selection.length === 1 && selection[0] === actor;
  };
  const valid = () => {
    if (!request) return null;
    const value = request.value();
    if (!selected(request.actor) || value.enabled !== true || value.profile !== request.profile) { stop(); return null; }
    return request;
  };
  const locate = (actor: ActorId, event: LandscapeToolPointer) => {
    const shape = options.shape(actor);
    const terrain = shape && options.terrain(shape.terrain);
    const ray = options.viewport.pointerRay(event.clientX, event.clientY);
    const point = terrain && ray ? terrainRayHit(terrain, ray) : null;
    if (!shape || !terrain || !point) return null;
    const { min, nx, nz, spacing } = shape.input;
    if (point[0] < min[0] || point[0] > min[0] + nx * spacing || point[2] < min[1] || point[2] > min[1] + nz * spacing) return null;
    return { shape, terrain, point };
  };
  const preview = (hit: ReturnType<typeof locate>, radius: number): void => {
    if (!hit) { options.viewport.setBrushCursor(null); return; }
    const { terrain, point, shape } = hit, { world } = terrain.session;
    options.viewport.setBrushCursor(Array.from({ length: 48 }, (_, i): Vec3 => {
      const angle = i * Math.PI / 24;
      const x = point[0] + Math.cos(angle) * radius, z = point[2] + Math.sin(angle) * radius;
      const y = Math.max(shape.input.level, terrainHeightAt(world.def, world, x, z) ?? point[1]);
      return [x, y + 0.08, z];
    }));
  };
  const sample = (drag: Stroke, point: Vec3, radius: number): void => {
    const from = drag.previous ?? point;
    const steps = Math.max(1, Math.ceil(Math.hypot(from[0] - point[0], from[2] - point[2]) / (LAKE_BRUSH_CELL / 2)));
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      lakeBrushDab(drag.cells, from[0] + (point[0] - from[0]) * t, from[2] + (point[2] - from[2]) * t, radius);
    }
    drag.previous = point;
  };
  return {
    get active() { return valid() !== null; },
    get(target: LakeBrushTarget) {
      const active = valid();
      return active?.actor === target.actor && active.key === target.key ? active : null;
    },
    layers(profile: string) {
      const cached = profiles.get(profile);
      if (cached) return cached;
      const pending = options.layers(profile);
      profiles.set(profile, pending);
      void pending.catch(() => { if (profiles.get(profile) === pending) profiles.delete(profile); });
      return pending;
    },
    invalidateProfile(profile: string) { profiles.delete(profile); },
    start(next: LakeBrushRequest) {
      if (!selected(next.actor)) { options.status("Fırça için tek bir göl seçin.", "warning"); return false; }
      if (!options.shape(next.actor)) { options.status("Gölün su yüzeyi hazır olduğunda fırçayı başlatın.", "warning"); return false; }
      request = next;
      return true;
    },
    stop,
    cancel,
    pointerDown(event: LandscapeToolPointer) {
      const active = valid();
      if (!active || event.button !== 0 || event.altKey) return false;
      const hit = locate(active.actor, event);
      if (hit && !stroke) {
        stroke = { pointer: event.pointerId, shapeVersion: hit.shape.version, cells: new Set(), previous: null };
        sample(stroke, hit.point, active.radius);
      }
      preview(hit, active.radius);
      return true;
    },
    pointerMove(event: LandscapeToolPointer) {
      const active = valid();
      if (!active) return false;
      const hit = locate(active.actor, event);
      if (stroke?.pointer === event.pointerId) {
        if (hit?.shape.version === stroke.shapeVersion) sample(stroke, hit.point, active.radius);
        else stroke.previous = null;
      }
      preview(hit, active.radius);
      return true;
    },
    pointerUp(event: LandscapeToolPointer) {
      const active = valid(), drag = stroke;
      if (!active || !drag || drag.pointer !== event.pointerId) return false;
      stroke = null;
      if (options.shape(active.actor)?.version !== drag.shapeVersion) return true;
      const prior = active.value().brushMask as readonly LakeBrushLayer[] | undefined ?? [];
      const next = editLakeBrushMask(prior, active.layer, active.mode, drag.cells);
      if (next !== prior) active.commit(next);
      return true;
    },
  };
}
