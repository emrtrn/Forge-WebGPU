import { Vector3 } from "three/webgpu";
import { isJsonObject, parseComponentTypeTag, type WorldActor } from "../../core/index.ts";
import type { SnowDoor } from "../../engine/terrain/doorPaths.ts";
import type { WorldResources } from "../resources/worldResources.ts";
import type { RenderWorldView } from "./renderBinding.ts";
import { componentWorldMatrix } from "./transforms.ts";

const mesh = "forge.staticMesh";

/** One snapshot per batch of placement edits. Keep door identities for unchanged placements. */
export function snowDoors(world: RenderWorldView, settings: WorldResources["modelSettings"]) {
  const byActor = new Map<string, SnowDoor[]>();
  const pending = new Map<string, WorldActor | null>();
  let active = false;
  let doors = new Set<SnowDoor>();
  return {
    change(actor: WorldActor, removed = false) {
      if (!active) return;
      pending.set(actor.id, removed ? null : actor);
    },
    read(enabled: boolean): ReadonlySet<SnowDoor> {
      if (!settings) return doors;
      if (active !== enabled) {
        active = enabled;
        if (!active) {
          pending.clear();
          byActor.clear();
          doors = new Set();
          return doors;
        }
        for (const { actor } of world.componentsOf(mesh)) pending.set(actor.id, actor);
      }
      if (!pending.size) return doors;
      let changed = false;
      for (const [id, actor] of pending) {
        const next: SnowDoor[] = [];
        if (actor) for (const [key, component] of Object.entries(actor.components)) {
          if (typeof component.mesh !== "string" || parseComponentTypeTag(component.type)?.name !== mesh) continue;
          const entries = settings(component.mesh)?.entrances;
          if (!Array.isArray(entries) || !entries.length) continue;
          const matrix = componentWorldMatrix(world, actor, key);
          for (const entry of entries) {
            if (!isJsonObject(entry) || !Array.isArray(entry.position) || typeof entry.yaw !== "number") continue;
            const { x, z } = new Vector3().fromArray(entry.position as number[]).applyMatrix4(matrix);
            const angle = entry.yaw * Math.PI / 180;
            const dir = new Vector3(Math.sin(angle), 0, Math.cos(angle)).transformDirection(matrix);
            next.push({ x, z, dx: dir.x, dz: dir.z });
          }
        }
        const old = byActor.get(id);
        if ((old?.length ?? 0) === next.length && next.every(({ x, z, dx, dz }, i) => {
          const d = old![i]!;
          return x === d.x && z === d.z && dx === d.dx && dz === d.dz;
        })) continue;
        changed = true;
        if (next.length) byActor.set(id, next);
        else byActor.delete(id);
      }
      pending.clear();
      if (changed) doors = new Set([...byActor.values()].flat());
      return doors;
    },
  };
}
