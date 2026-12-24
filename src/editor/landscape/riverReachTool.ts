import { defaultValue, type ActorId, type Vec3 } from "../../core/index.ts";
import type { EditableTerrain } from "../../engine/terrain/terrainEditing.ts";
import type { RiverHabitatSet } from "../../engine/water/ecosystem/riverHabitatSet.ts";
import { riverReachEnd, riverReachProblem, type RiverReach } from "../../engine/water/ecosystem/riverReaches.ts";
import { riverSections, type RiverSection } from "../../engine/water/ecosystem/riverSections.ts";
import type { RiverShape, RiverShapeRegistry } from "../../engine/water/ecosystem/riverShapes.ts";
import { reachMessage, type ReachTarget } from "../../features/water/editorReaches.ts";
import { RiverEcosystem } from "../../features/water/schema.ts";
import { SPLINE_OVERLAY_LIFT, type SplineOverlayLine, type SplineOverlayPoint } from "../../render/editor/splineOverlay.ts";
import type { LandscapeSplineToolViewport } from "./landscapeSplineTool.ts";
import { terrainRayHit, type LandscapeToolPointer } from "./landscapeTool.ts";

type End = "from" | "to";
type Point = RiverReach[End];
type Status = (message: string, tone?: "info" | "warning") => void;
type Mode = "add" | "move";

// Effective class components can be fresh copies on every read.
function sameEnds(a: readonly RiverReach[], b: readonly RiverReach[]) {
  return a === b || (a.length === b.length && a.every(({ from, to }, i) => {
    const other = b[i]!;
    return from.x === other.from.x && from.z === other.from.z && to.x === other.to.x && to.z === other.to.z;
  }));
}

interface Options {
  readonly viewport: Pick<LandscapeSplineToolViewport, "pointerRay" | "project" | "setSplineOverlay">;
  readonly terrain: (id: ActorId) => EditableTerrain | undefined;
  readonly rivers: RiverShapeRegistry;
  readonly selected: () => readonly ActorId[];
  readonly stopBrush: () => void;
  readonly status: Status;
}

// Use the same chain distances as the habitat, even through bends and falls.
function course(shape: RiverShape) {
  const chains = new Map<number, RiverSection[]>();
  for (const row of riverSections(shape.ribbon)) {
    let rows = chains.get(row.chain);
    if (!rows) chains.set(row.chain, rows = []);
    rows.push(row);
  }
  return (end: NonNullable<ReturnType<typeof riverReachEnd>>): Vec3 => {
    const rows = chains.get(end.chain)!;
    let lo = 0, hi = rows.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (rows[mid]!.distance < end.arc) lo = mid;
      else hi = mid;
    }
    const a = rows[lo]!, b = rows[hi]!;
    const t = Math.min(1, Math.max(0, (end.arc - a.distance) / (b.distance - a.distance || 1)));
    return a.center.map((v, i) => shape.origin[i]! + v + t * (b.center[i]! - v)) as Vec3;
  };
}

export function createRiverReachTool({ rivers, selected, viewport, terrain, status, stopBrush }: Options) {
  // Pointer handlers are synchronous. A retired shape must never publish over its replacement.
  const ready = new WeakMap<RiverShape, RiverHabitatSet | "failed" | null>();
  let waiting: ActorId | null = null;
  const habitat = (id: ActorId, notify = false) => {
    const shape = rivers.get(id);
    if (shape && (!ready.has(shape) || (notify && ready.get(shape) === "failed"))) {
      ready.set(shape, null);
      void rivers.derived(shape).then(set => {
        ready.set(shape, set);
        if (waiting === id && single(id) && rivers.get(id) === shape) {
          waiting = null;
          status("Nehir verisi hazır.");
        }
      }, () => {
        ready.set(shape, "failed");
        if (single(id) && rivers.get(id) === shape) status("Nehir verisi okunamadı.", "warning");
      });
    }
    const set = shape && ready.get(shape);
    if (!set && notify) {
      waiting = id;
      status("Nehir verisi henüz hazır değil. Biraz bekleyin.", "warning");
    }
    if (set === "failed") return null;
    return set ?? null;
  };

  let target: ReachTarget | null = null, mode: Mode | null = null;
  let index = -1, picked: string | undefined;
  let first: Point | null = null, version = -1;
  let drag: { pointer: number; end: End; x: number; y: number; at: Point | null } | null = null;
  let shown: { reaches: readonly RiverReach[]; index: number; first: Point | null; at: Point | null } | null = null;
  let markers: SplineOverlayPoint[] = [];
  let curve: ReturnType<typeof course> | null = null, previous: RiverShape | null = null;
  const single = (id: ActorId) => {
    const ids = selected();
    return ids.length === 1 && ids[0] === id;
  };
  const stop = () => {
    const wasActive = !!mode;
    mode = null;
    first = null;
    drag = null;
    waiting = null;
    return wasActive;
  };
  const current = () => {
    if (!target) return null;
    const value = target.value();
    if (!single(target.actor) || value.enabled !== true || value.profile !== target.profile) {
      stop();
      target = null;
      return null;
    }
    const reaches = (value.reaches ?? []) as readonly RiverReach[];
    if ((!reaches[index] && reaches.length > 0) || reaches[index]?.id !== picked) {
      index = reaches.findIndex(r => r.id === picked);
      if (index < 0 && reaches.length) index = 0;
      picked = reaches[index]?.id;
      if (mode === "move") stop();
    }
    return { target, reaches, reach: reaches[index] };
  };
  const hit = (set: RiverHabitatSet, event: LandscapeToolPointer) => {
    const ray = viewport.pointerRay(event.clientX, event.clientY), land = terrain(set.terrain as ActorId);
    const p = ray && land && terrainRayHit(land, ray);
    return p ? { x: p[0], z: p[2] } : null;
  };
  const refuse = (reason?: string) => status(reason ? reachMessage(reason) : "Bu nehir üzerinde bir nokta seçin.", "warning");
  const update = () => {
    const state = current();
    const shape = state && (state.reaches.length || mode) ? rivers.get(state.target.actor) : null;
    const set = shape && habitat(shape.river);
    if (shape !== previous) {
      if ((first || drag) && shape?.version !== version) stop();
      curve = null;
      previous = shape;
    }
    if (!state || !shape || !set) {
      if (shown) viewport.setSplineOverlay(null);
      shown = null;
      markers = [];
      return;
    }
    const at = drag?.at ?? null;
    if (curve && shown && shown.index === index && shown.first === first && shown.at === at && sameEnds(shown.reaches, state.reaches)) return;
    shown = { reaches: state.reaches, index, first, at };
    curve ??= course(shape);
    markers = [];
    const lines: SplineOverlayLine[] = [];
    state.reaches.forEach((reach, i) => {
      const active = i === index;
      const point = (end: End) => active && drag?.end === end && drag.at ? drag.at : reach[end];
      const a = riverReachEnd(set, point("from")), b = riverReachEnd(set, point("to"));
      for (const end of ["from", "to"] as const) {
        const at = end === "from" ? a : b, { x, z } = point(end);
        const position: Vec3 = at ? curve!(at) : [x, shape.origin[1], z];
        markers.push({ id: i + "/" + end, active, position });
      }
      if (!a || !b || riverReachProblem(a, b)) return;
      const steps = Math.ceil(Math.abs(a.arc - b.arc) / 2);
      let start = curve!(a);
      for (let j = 1; j <= steps; j++) {
        const end = curve!({ chain: a.chain, arc: a.arc + (b.arc - a.arc) * j / steps });
        lines.push({ start, end, active });
        start = end;
      }
    });
    const pending = first && riverReachEnd(set, first);
    if (pending) markers.push({ id: "new/from", active: true, position: curve(pending) });
    viewport.setSplineOverlay({ points: markers, lines });
  };

  return {
    habitat, update, stop,
    changed() {
      drag = null;
      current();
    },
    get mode() { return mode; },
    get index() { return index; },
    bind(next: ReachTarget) {
      if (!single(next.actor)) return false;
      if (target?.actor !== next.actor || target.key !== next.key || target.profile !== next.profile) {
        stop();
        picked = undefined;
        index = -1;
      }
      target = next;
      return !!current();
    },
    pick(i: number) {
      stop();
      index = i;
      picked = (target?.value().reaches as RiverReach[] | undefined)?.[i]?.id;
    },
    start(next: Mode) {
      const state = current();
      if (!state || (next === "move" && !state.reach)) return;
      stopBrush();
      stop();
      mode = next;
      status(next === "add" ? "Nehirde kesimin başlangıcını seçin." : "Kesimin bir ucunu sürükleyin.");
      habitat(state.target.actor, true);
    },
    regenerate() {
      const state = current();
      if (!state?.reach) return;
      stop();
      const variation = (Math.trunc(state.reach.variation ?? 0) % 9999) + 1;
      state.target.commit("Regenerate Reach", state.reaches.map((r, i) => i === index ? { ...r, variation } : r));
    },
    remove() {
      const state = current();
      if (!state?.reach) return;
      stop();
      state.target.commit("Remove Reach", state.reaches.filter((_, i) => i !== index));
    },
    pointerDown(event: LandscapeToolPointer) {
      if (!mode || event.altKey || event.button !== 0) return false;
      const state = current();
      if (!state) return false;
      const set = habitat(state.target.actor, true);
      if (!set || drag) return true;
      if (mode === "move") {
        update();
        let nearest = 14, end: End | undefined;
        for (const marker of markers) {
          if (!marker.active) continue;
          const [x, y, z] = marker.position;
          const screen = viewport.project([x, y + SPLINE_OVERLAY_LIFT, z]);
          if (!screen) continue;
          const d = Math.hypot(screen[0] - event.clientX, screen[1] - event.clientY);
          if (d < nearest) { nearest = d; end = marker.id.endsWith("/from") ? "from" : "to"; }
        }
        if (end) {
          version = set.version;
          drag = { pointer: event.pointerId, end, x: event.clientX, y: event.clientY, at: null };
        } else status("Kesimin işaretli uçlarından birini tutun.", "warning");
        return true;
      }
      const point = hit(set, event);
      const end = point && riverReachEnd(set, point);
      if (!point || !end) { refuse(); return true; }
      if (!first || set.version !== version) {
        first = point;
        version = set.version;
        status("Kesimin bitişini seçin. Esc ile vazgeçebilirsiniz.");
        return true;
      }
      const reason = riverReachProblem(riverReachEnd(set, first), end);
      if (reason) { refuse(reason); return true; }
      let n = state.reaches.length + 1;
      while (state.reaches.some(r => r.name === "Reach " + n)) n++;
      const defaults = defaultValue(RiverEcosystem.fields.reaches.item) as RiverReach;
      const reach = { ...defaults, id: crypto.randomUUID(), name: "Reach " + n, from: first, to: point };
      stop();
      picked = reach.id;
      state.target.commit("Add Reach", [...state.reaches, reach]);
      return true;
    },
    pointerMove(event: LandscapeToolPointer) {
      if (!mode) return false;
      const state = current();
      if (state && drag?.pointer === event.pointerId) {
        const set = habitat(state.target.actor);
        drag.at = set?.version === version ? hit(set, event) : null;
      }
      return true;
    },
    pointerUp(event: LandscapeToolPointer) {
      if (!drag || drag.pointer !== event.pointerId) return !!mode;
      const move = drag;
      drag = null;
      const state = current();
      if (!state?.reach || (move.x === event.clientX && move.y === event.clientY)) return true;
      const set = habitat(state.target.actor, true);
      if (!set || set.version !== version) return true;
      const point = hit(set, event);
      if (!point) { refuse(); return true; }
      const next = { ...state.reach, [move.end]: point };
      const reason = riverReachProblem(riverReachEnd(set, next.from), riverReachEnd(set, next.to));
      if (reason) { refuse(reason); return true; }
      state.target.commit("Move Reach End", state.reaches.map((r, i) => i === index ? next : r));
      return true;
    },
  };
}
