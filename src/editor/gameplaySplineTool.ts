import { parseComponentTypeTag, type ActorId, type ClassResolver, type Vec3 } from "../core/index.ts";
import { detailsTarget, editComponent } from "../engine/edit/actorFields.ts";
import { beginDrag, dragTo, type GizmoDrag } from "../engine/gizmo/dragSession.ts";
import type { SnapSettings } from "../engine/gizmo/snap.ts";
import { IDENTITY_MAT4, IDENTITY_QUAT, invertMat4, transformPoint } from "../engine/math/affine.ts";
import { actorMatrix, componentMatrix } from "../engine/world/worldMatrices.ts";
import type { GizmoView } from "../render/editor/gizmo.ts";
import { SPLINE_OVERLAY_LIFT } from "../render/editor/splineOverlay.ts";
import type { LandscapeSplineToolViewport } from "./landscape/landscapeSplineTool.ts";
import type { LandscapeToolPointer } from "./landscape/landscapeTool.ts";
import type { EditorSession } from "./session/editorSession.ts";

/** The components whose `points` are dragged: a spline's are places, a structure's hold one each (`at`). */
const POINTED: Readonly<Record<string, string>> = { "forge.spline": "", "forge.structure": "at" };

export function createGameplaySplineTool(options: {
  editor: EditorSession;
  resolveClass: ClassResolver;
  viewport: LandscapeSplineToolViewport;
  snap: () => SnapSettings;
  gizmoShown: () => boolean;
}) {
  const { editor, viewport } = options;
  let selected: { actor: ActorId; key: string; index: number } | null = null;
  let drag: { pointer: number; handle: GizmoDrag; at: Vec3 } | null = null;
  let shown = "";
  const target = () => {
    const id = editor.selection.primary();
    if (!id || editor.selection.ids().length !== 1) return null;
    const doc = editor.level.actor(id), actor = editor.world.context.actor(id);
    if (!doc || !actor || doc.locked) return null;
    const match = Object.entries(actor.components).find(([, part]) => {
      const name = parseComponentTypeTag(part.type)?.name ?? "";
      return Object.hasOwn(POINTED, name) && (name !== "forge.structure" || part.kind === "fence" || part.kind === "paving");
    });
    if (!match || !Array.isArray(match[1].points)) return null;
    const [key, component] = match;
    const matrix = componentMatrix(actor, key, actorMatrix(actor, editor.world.context.actor));
    const field = POINTED[parseComponentTypeTag(component.type)!.name]!, stored = component.points as unknown[];
    const points = (field ? stored.map((entry) => (entry as Record<string, unknown>)[field]) : stored) as Vec3[];
    // A fence ends in `open` unless it closes.
    const closed = component.kind === "paving" || (field ? (stored.at(-1) as { next?: string } | undefined)?.next !== "open" : component.closed === true);
    return { id, doc, key, matrix, field, points, closed };
  };
  const point = () => {
    const route = target();
    if (!route || selected?.actor !== route.id || selected.key !== route.key) return null;
    const at = route.points[selected.index];
    return at ? { route, index: selected.index, position: drag?.at ?? transformPoint(route.matrix, at) } : null;
  };
  return {
    get dragging() { return drag !== null; },
    gizmo(): GizmoView | null {
      const found = options.gizmoShown() ? point() : null;
      return found ? { tool: "move", origin: found.position, rotation: IDENTITY_QUAT, active: drag?.handle.handle ?? null, hovered: null } : null;
    },
    grab(event: LandscapeToolPointer): boolean {
      if (event.button !== 0 || event.altKey || drag || !options.gizmoShown()) return false;
      const found = point(), handle = viewport.pickHandle(event.clientX, event.clientY);
      const ray = viewport.pointerRay(event.clientX, event.clientY);
      if (!found || handle?.tool !== "move" || !ray || !invertMat4(found.route.matrix)) return false;
      drag = { pointer: event.pointerId, at: found.position, handle: beginDrag({
        handle, space: "world", ray, clientX: event.clientX, clientY: event.clientY, viewDirection: viewport.viewDirection(),
        targets: [{
          id: found.route.id, transform: { p: found.position, r: IDENTITY_QUAT, s: [1, 1, 1] },
          parentWorld: IDENTITY_MAT4, pivot: [0, 0, 0],
        }],
      }) };
      return true;
    },
    pointerDown(event: LandscapeToolPointer): boolean {
      if (event.button !== 0 || event.altKey) return false;
      const route = target();
      if (!route) { selected = null; return false; }
      let distance = 14, index = -1;
      route.points.forEach((local, i) => {
        const [x, y, z] = transformPoint(route.matrix, local);
        const screen = viewport.project([x, y + SPLINE_OVERLAY_LIFT, z]);
        if (!screen) return;
        const nearby = Math.hypot(screen[0] - event.clientX, screen[1] - event.clientY);
        if (nearby < distance) { distance = nearby; index = i; }
      });
      selected = index < 0 ? null : { actor: route.id, key: route.key, index };
      return selected !== null;
    },
    pointerMove(event: LandscapeToolPointer): "grab" | null {
      if (!drag) return null;
      if (event.pointerId !== drag.pointer) return "grab";
      const ray = viewport.pointerRay(event.clientX, event.clientY);
      const id = selected?.actor;
      const moved = ray && id ? dragTo(drag.handle, ray, event.clientX, event.clientY, options.snap())?.transforms.get(id) : null;
      if (moved) drag.at = moved.p;
      return "grab";
    },
    pointerUp(event: LandscapeToolPointer): boolean {
      if (!drag || drag.pointer !== event.pointerId) return false;
      const found = point();
      drag = null;
      if (!found) return true;
      const inverse = invertMat4(found.route.matrix);
      if (inverse) {
        const { doc, key, field } = found.route;
        const next = transformPoint(inverse, found.position);
        const original = found.route.points[found.index]!;
        if (next.some((value, i) => Math.abs(value - original[i]!) > 1e-6)) {
          editor.edit("Move spline point", (tx) => tx.setActor(editComponent(detailsTarget(doc, options.resolveClass), key, ["points", found.index, ...(field ? [field] : [])], next)));
        }
      }
      return true;
    },
    cancel(): boolean {
      const cancelled = drag !== null;
      drag = null;
      return cancelled;
    },
    update() {
      const route = target();
      if (selected && (selected.actor !== route?.id || selected.key !== route.key || selected.index >= route.points.length)) selected = null;
      const key = route ? JSON.stringify([route.id, route.matrix, route.points, route.closed, selected, drag?.at]) : "";
      if (shown === key) return;
      shown = key;
      if (!route) { viewport.setSplineOverlay(null); return; }
      const points = route.points.map((local, i) => ({
        id: `gameplay/${i}`, position: drag && selected?.index === i ? drag.at : transformPoint(route.matrix, local),
        active: selected?.index === i,
      }));
      const lines = points.flatMap((entry, i) => {
        const next = points[i + 1] ?? (route.closed && points.length > 2 ? points[0] : undefined);
        return next ? [{ start: entry.position, end: next.position, active: entry.active || next.active }] : [];
      });
      viewport.setSplineOverlay({ points, lines });
    },
  };
}
