import type { ActorId } from "../../core/index.ts";
import { decomposeMat4 } from "../../engine/math/affine.ts";
import type { RiverLock } from "../../engine/water/ecosystem/riverLocks.ts";
import type { RiverInstance, RiverQuery } from "../../features/foliage/riverInstances.ts";
import type { LockTarget } from "../../features/water/editorLocks.ts";
import { rayMatrixBox, type FoliageToolViewport } from "../foliage/foliageTool.ts";
import type { LandscapeToolPointer } from "./landscapeTool.ts";

interface Options {
  viewport: Pick<FoliageToolViewport, "pointerRay" | "raycast" | "setFoliageSelection">;
  selected(): readonly ActorId[];
  version(actor: ActorId): number | undefined;
  near(query: RiverQuery): void;
  name(type: string): string;
  take(): void;
  status(message: string, tone?: "warning" | "info"): void;
}

export function createRiverLockTool({ viewport, selected, version, near, name, take, status }: Options) {
  let target: LockTarget | null = null, active = false, index = -1, picked: string | undefined;
  let revision = 0;
  const clear = () => {
    revision++;
    if (active) viewport.setFoliageSelection([]);
  };
  const stop = () => {
    const wasActive = active;
    clear();
    active = false;
    return wasActive;
  };
  const current = () => {
    if (!target) return null;
    const value = target.value(), ids = selected();
    if (ids.length !== 1 || ids[0] !== target.actor || value.enabled !== true || value.profile !== target.profile) {
      stop();
      target = null;
      return null;
    }
    const locks = (value.locks ?? []) as readonly RiverLock[];
    if (!locks[index] || locks[index]?.id !== picked) {
      index = locks.findIndex(lock => lock.id === picked);
      if (index < 0 && locks.length) index = 0;
      picked = locks[index]?.id;
    }
    return { target, value, locks };
  };
  const remove = (state: NonNullable<ReturnType<typeof current>>, i: number) => {
    if (!state.locks[i]) return;
    clear();
    state.target.commit("Unlock Instance", state.locks.filter((_, j) => j !== i));
  };
  const inspect = (event: LandscapeToolPointer, click: boolean) => {
    const state = current();
    if (!state || !active) return false;
    const { actor } = state.target, shape = version(actor), stamp = revision;
    const before = JSON.stringify(state.value);
    const ray = viewport.pointerRay(event.clientX, event.clientY);
    const hit: { instance?: RiverInstance } = {};
    if (ray && shape !== undefined) {
      const solid = viewport.raycast([...ray.origin], [...ray.direction], 100000, new Set([actor]));
      let far = solid?.distance ?? 100000;
      near({ actor, ray, far, value: state.value, visit(instance) {
        const d = rayMatrixBox(ray, instance.matrix, instance);
        if (d !== null && d < far) { far = d; hit.instance = instance; }
      } });
    }
    // Never commit a cached hover, or a hit from a retired shape or component.
    if (!active || revision !== stamp || current()?.target !== state.target || shape !== version(actor)
      || before !== JSON.stringify(state.target.value())) return true;
    const item = hit.instance;
    viewport.setFoliageSelection(item ? [item] : []);
    if (!click) return true;
    if (!item) { status("Bu nehre ait bir örnek bulunamadı.", "warning"); return true; }
    if (item.lock) remove(state, state.locks.findIndex(l => l.id === item.lock));
    else {
      const { p, r, s } = decomposeMat4(item.matrix);
      picked = crypto.randomUUID();
      clear();
      state.target.commit("Lock Instance", [...state.locks, { id: picked, layer: item.layer,
        foliageType: item.foliageType, position: p, rotation: r, scale: s, ground: item.ground }]);
    }
    return true;
  };
  return {
    name, stop,
    get active() { return active; },
    get index() { return index; },
    changed() { clear(); current(); },
    bind(next: LockTarget) {
      if (target?.actor !== next.actor || target.key !== next.key || target.profile !== next.profile) {
        stop();
        picked = undefined;
        index = -1;
      }
      target = next;
      return !!current();
    },
    pick(i: number) {
      const state = current();
      if (!state?.locks[i]) return;
      index = i;
      picked = state.locks[i]!.id;
    },
    toggle() {
      if (stop() || !current()) return;
      take();
      active = true;
      status("Bir örneği kilitlemek veya kilidini açmak için tıklayın. Esc ile çıkın.");
    },
    unlock() {
      const state = current();
      if (state) remove(state, index);
    },
    pointerDown(event: LandscapeToolPointer) { return event.button === 0 && !event.altKey && inspect(event, true); },
    pointerMove(event: LandscapeToolPointer) { return inspect(event, false); },
    pointerUp() { return active; },
  };
}
