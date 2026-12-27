import type { Vec3, Vec4 } from "../../../core/index.ts";
import { composeMat4, normalizeQuat, transformPoint } from "../../math/affine.ts";
import { foliageContactReach, nearestOnTrunk, type FoliageTrunk } from "../../foliage/foliageRest.ts";
import type { FoliageTrace } from "../../foliage/foliageTrace.ts";
import type { FoliageTypeParams } from "../../foliage/foliageTypeParams.ts";
import type { FoliageCentre, FoliageRuleParams, FoliageSurface, FoliageWaterSample, GeneratedFoliageCell } from "../../foliage/proceduralFoliage.ts";
import type { FoliageTouches } from "../../foliage/foliageRingHost.ts";
import { applyLakePlacementMask, compileLakePlacementMasks } from "./lakeBrushMask.ts";
import { lakeEcosystemLayerSeed, type LakeEcosystemRule } from "./lakeEcosystemRules.ts";
import type { RiverEcosystemInput, RiverEcosystemLayerInput } from "./riverEcosystemRules.ts";
import { RIVER_HABITAT_REACH } from "./riverHabitat.ts";
import { riverPlacementSample, type RiverHabitatSet } from "./riverHabitatSet.ts";
import { riverReachOwner, type RiverSpan } from "./riverReaches.ts";

export interface RiverLock {
  readonly id: string;
  readonly layer: string;
  readonly foliageType: string | null;
  readonly position: Vec3;
  readonly rotation: Vec4;
  readonly scale: Vec3;
  readonly ground: number;
}

export interface RiverLockSources {
  readonly inactive?: boolean;
  readonly water: RiverHabitatSet | undefined;
  typeOf(id: string): FoliageTypeParams | null;
}

export interface ActiveLock extends RiverLock {
  readonly foliageType: string;
  readonly anchor: string | undefined;
  readonly radius: number;
  readonly trunk?: FoliageTrunk;
  readonly stand?: string;
  readonly attach?: string;
}

export interface RiverLockContext {
  readonly layer: string;
  readonly rule: string;
  readonly stand: string | undefined;
  readonly attach: string | undefined;
  readonly active: readonly ActiveLock[];
}

function solid(lock: RiverLock, type: FoliageTypeParams, rests: boolean) {
  const { scale, rotation, position } = lock, { contacts, footprint } = type;
  if (rests && contacts?.length === 7) {
    const matrix = composeMat4(position, normalizeQuat(rotation), scale);
    const [ax, , az] = transformPoint(matrix, [contacts[0]!, contacts[1]!, contacts[2]!]);
    const [bx, , bz] = transformPoint(matrix, [contacts[3]!, contacts[4]!, contacts[5]!]);
    const radius = contacts[6]! * scale[0];
    return { radius, trunk: { ax, az, bx, bz, radius } };
  }
  return { radius: footprint?.length ? Math.max(...footprint) * scale[0] : 0 };
}

// Keep the lock's draw independent of the profile. Replay its centre in exactly one anchor source.
export function resolveRiverLocks(
  river: string, ecosystem: RiverEcosystemInput, rules: readonly LakeEcosystemRule[],
  layers: readonly RiverEcosystemLayerInput[], spans: readonly RiverSpan[],
  profiles: ReadonlyMap<string, readonly RiverEcosystemLayerInput[]> | undefined, sources: RiverLockSources,
) {
  const active: ActiveLock[] = [], fixed: LakeEcosystemRule[] = [], lockProblems: { id: string; reason: string }[] = [];
  const shared = compileLakePlacementMasks(ecosystem.brushMask ?? [])("");
  const locks = ecosystem.locks ?? [], counts = new Map<string, number>();
  for (const { id } of locks) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const lock of locks) {
    const { id, layer, foliageType, position: [x, , z] } = lock;
    const sample: FoliageWaterSample | null | undefined = sources.water && riverPlacementSample(sources.water, x, z, true);
    const type = foliageType && sources.typeOf(foliageType);
    if (!id?.trim() || counts.get(id) !== 1) lockProblems.push({ id, reason: "missing or duplicate lock id" });
    else if (!applyLakePlacementMask(shared, x, z, 1)) lockProblems.push({ id, reason: "excluded" });
    else if (!sample?.reach || sample.distance <= -RIVER_HABITAT_REACH) lockProblems.push({ id, reason: "outside habitat" });
    else if (!type || !foliageType) lockProblems.push({ id, reason: "missing foliage type" });
    else {
      const blend = ecosystem.reachBlend ?? 12;
      const own = riverReachOwner({ spans, blend }, sample.reach);
      const profile = ecosystem.reaches?.find(r => r.id === spans[own]?.id)?.profile;
      if (!profile && sources.inactive) {
        lockProblems.push({ id, reason: "outside habitat" });
        continue;
      }
      const local = (profile && profiles?.get(profile)) || layers;
      const input = local.find(l => l.id === layer) ?? layers.find(l => l.id === layer);
      if (input?.landform && input.landform !== "any" && (sample.distance >= 0 || sample.island !== (input.landform === "island"))) {
        lockProblems.push({ id, reason: "outside habitat" });
        continue;
      }
      const floating = input?.anchor === "surface";
      if (floating && (sample.calm ?? 0) < 0.35) {
        lockProblems.push({ id, reason: "outside calm water" });
        continue;
      }
      const stand = input?.stand?.trim(), attach = input?.attachToStand?.trim();
      const cluster = (stand && local.find(l => l.stand?.trim() === stand && !l.attachToStand?.trim() && l.density > 0)?.cluster) || input?.cluster;
      const centre = !attach && cluster?.enabled && cluster.centre;
      const drawId = "river-lock:" + river + "/" + id;
      const source = rules.find(r => r.layer === layer && r.foliageType === foliageType && r.rule.cluster?.centre
        && (r.rule.water?.reach?.own ?? -1) === own);
      const anchor = source?.id ?? (centre ? drawId : undefined);
      const item: ActiveLock = { ...lock, foliageType, anchor, ...solid(lock, type, !!input?.restOnEnds),
        ...(stand ? { stand } : {}), ...(attach ? { attach } : {}) };
      active.push(item);
      // When density removed the last centre, dependents still need a stand to resolve against.
      const fallback = anchor === drawId;
      const member = stand && rules.find(r => r.stand === stand && (r.rule.water?.reach?.own ?? -1) === own);
      fixed.push({
        id: drawId, layer, foliageType, category: "", zone: input?.zone ?? "bank",
        ...(fallback && stand ? { stand, standLayers: local.filter(l => l.stand?.trim() === stand).map(l => l.id) } : {}),
        ...(fallback && input?.keepClear ? { keepClear: true } : {}),
        rule: {
          layerId: "", minWeight: 0, density: 1, seed: member ? member.rule.seed : lakeEcosystemLayerSeed(ecosystem.seed, river, "stand:" + stand),
          water: { body: river, ...(floating ? { anchor: "surface", calm: { min: 0.5, max: 1, falloff: 0.15 } } : {}),
            ...(!floating && input?.alignToFlow ? { alignToFlow: true, streamHeight: input.streamHeight ?? 0 } : {}),
            ...(spans.length ? { reach: { spans, blend, own } } : {}) },
          ...(fallback ? { cluster: { centre: true, spacing: 1, radius: 0 } } : {}),
          fixed: item,
        },
      });
    }
  }
  if (!active.length) return { rules: [...rules], lockProblems };
  const order = fixed.some(r => r.keepClear) ? layers.map(l => l.id) : null;
  const generated = rules.map(r => ({
    ...r, ...(order && !r.order ? { order } : {}),
    rule: { ...r.rule, riverLocks: { layer: r.layer, rule: r.id, stand: r.stand, attach: r.attachToStand, active } },
  }));
  return { rules: [...generated, ...fixed], lockProblems };
}

export function lockedCell(lock: ActiveLock, surface: FoliageSurface, minX: number, minZ: number, size: number, trace?: FoliageTrace): GeneratedFoliageCell {
  const [x, y, z] = lock.position;
  if (x >= minX && x < minX + size && z >= minZ && z < minZ + size) {
    const ground = surface.heightAt(x, z);
    if (ground !== null) {
      const matrix = composeMat4([x, y + (ground - lock.ground), z], normalizeQuat(lock.rotation), lock.scale);
      return { matrices: Float32Array.from(matrix), count: 1 };
    }
    trace?.("noGround", x, z);
  }
  return { matrices: new Float32Array(0), count: 0 };
}

function lockBlocks(context: RiverLockContext, x: number, z: number) {
  return context.active.some(lock => {
    const [lx, , lz] = lock.position;
    const same = Math.fround(x) === Math.fround(lx) && Math.fround(z) === Math.fround(lz);
    if (same && lock.layer === context.layer) return true;
    // Roots and their host deliberately share a slot.
    if (same && ((lock.stand && lock.stand === context.attach) || (lock.attach && lock.attach === context.stand))) return false;
    if (!lock.radius) return false;
    const [tx, tz] = lock.trunk ? nearestOnTrunk(lock.trunk, x, z) : [lx, lz];
    return (x - tx) ** 2 + (z - tz) ** 2 <= lock.radius ** 2;
  });
}

// Reuse a matching unrounded site: reach ownership hashes millimetres and caps depend on visit order.
export function riverAnchorReplay(
  rule: FoliageRuleParams, type: FoliageTypeParams, surface: FoliageSurface,
  minX: number, minZ: number, maxX: number, maxZ: number, visit: (at: FoliageCentre) => void,
) {
  const context = rule.riverLocks;
  const anchors = rule.fixed ? [rule.fixed] : context!.active.filter(lock => lock.anchor === context!.rule);
  // The tilt from up has no Y quaternion component, so the Y/W pair retains the yaw.
  const yaw = (l: ActiveLock) => 2 * Math.atan2(l.rotation[1], l.rotation[3]);
  const emit = (lock: ActiveLock) => {
    const [x, y, z] = lock.position;
    if (x < minX || x >= maxX || z < minZ || z >= maxZ) return;
    const water = surface.water?.(rule.water!.body, x, z, !!rule.water!.reach) ?? null;
    visit({ x, y, z, water, normal: [0, 1, 0], yaw: yaw(lock), scale: lock.scale[0],
      grounded: true, offset: 0, sink: 0, ...(lock.trunk ? { trunk: lock.trunk } : {}) });
  };
  return {
    centre(at: FoliageCentre) {
      const offset = type.alignToNormal || at.trunk ? at.offset : 0;
      const x = Math.fround(at.x + at.normal[0] * offset), z = Math.fround(at.z + at.normal[2] * offset);
      const index = anchors.findIndex(l => x === Math.fround(l.position[0]) && z === Math.fround(l.position[2]));
      if (index < 0) {
        if (!context || !lockBlocks(context, x, z)) visit(at);
        return;
      }
      const lock = anchors.splice(index, 1)[0]!;
      if (Math.abs(at.scale - lock.scale[0]) < 1e-5 && Math.cos(at.yaw - yaw(lock)) > 1 - 1e-10) visit(at);
      else emit(lock);
    },
    finish() { anchors.forEach(emit); },
  };
}

// Filter after the cap so a replaced slot cannot buy another candidate.
export function withoutLockedSlots(context: RiverLockContext, cell: GeneratedFoliageCell, trace?: FoliageTrace): GeneratedFoliageCell {
  const { matrices } = cell;
  let count = 0;
  for (let i = 0; i < cell.count; i++) {
    const x = matrices[i * 16 + 12]!, z = matrices[i * 16 + 14]!;
    if (lockBlocks(context, x, z)) { trace?.("lock", x, z); continue; }
    if (count !== i) matrices.copyWithin(count * 16, i * 16, i * 16 + 16);
    count++;
  }
  return count === cell.count ? cell : { count, matrices: matrices.subarray(0, count * 16) };
}

// Include indirect dependencies, e.g. gravel round cobbles kept clear of a trunk.
function influence(rule: FoliageRuleParams, type: FoliageTypeParams): number {
  const extent = Math.max(foliageContactReach(type.contacts), ...type.footprint ?? []) * type.scaleMax[0];
  let pad = Math.max(Math.abs(type.zOffsetMin), Math.abs(type.zOffsetMax));
  for (const anchor of [...rule.clear ?? [], ...rule.attached ?? [], ...rule.around?.anchors ?? []]) {
    const reach = Math.max(rule.around?.inner ?? 0, rule.around?.outer ?? 0) * anchor.type.scaleMax[0];
    pad = Math.max(pad, reach + influence(anchor.rule, anchor.type));
  }
  return extent + pad;
}

export function changedLockArea(a: FoliageRuleParams, b: FoliageRuleParams, type: FoliageTypeParams): FoliageTouches {
  const before = a.riverLocks?.active ?? [], after = b.riverLocks?.active ?? [];
  const changes = new Map(before.map(lock => [JSON.stringify(lock), lock]));
  for (const lock of after) {
    const key = JSON.stringify(lock);
    if (!changes.delete(key)) changes.set(key, lock);
  }
  const pad = influence(b, type);
  const areas = Array.from(changes.values(), ({ position: [x, , z], radius, trunk }) => {
    const r = radius + pad;
    return { x0: Math.min(x, trunk?.ax ?? x, trunk?.bx ?? x) - r, x1: Math.max(x, trunk?.ax ?? x, trunk?.bx ?? x) + r,
      z0: Math.min(z, trunk?.az ?? z, trunk?.bz ?? z) - r, z1: Math.max(z, trunk?.az ?? z, trunk?.bz ?? z) + r };
  });
  return (minX, minZ, maxX, maxZ) => areas.some(a => minX <= a.x1 && maxX >= a.x0 && minZ <= a.z1 && maxZ >= a.z0);
}
