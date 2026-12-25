import { foliageRuleCellSize, waterRuleIsFull } from "../../foliage/foliageRuleCells.ts";
import type { FoliageTypeParams } from "../../foliage/foliageTypeParams.ts";
import { foliageRuleDensity } from "../../foliage/proceduralFoliage.ts";
import type { LakeEcosystemRule } from "./lakeEcosystemRules.ts";
import { floatingArea, isFloatingRule, lakeOpenWaterScale, scaleFloatingRules } from "./lakeSurfaceCover.ts";
import { riverFloatAnchor } from "./riverFloating.ts";
import { sampleRiverSet, type RiverHabitatSet } from "./riverHabitatSet.ts";
import { riverReachOwner } from "./riverReaches.ts";

export interface RiverCover {
  body: string;
  radius: number;
  budget: Record<string, Record<number, number>>;
}

type Type = FoliageTypeParams & { radius?: number; cullEnd?: number; collision?: boolean };

/** Split a pocket's area once, before workers request cells in arbitrary order.
 * A cell can leave its share unused but can never borrow from an unloaded neighbour. */
export function limitRiverFloating(rules: LakeEcosystemRule[], water: RiverHabitatSet,
  typeOf: (id: string) => Type | null, openWater: number, byReach: readonly number[] = []) {
  if (!rules.some(({ rule }) => isFloatingRule(rule))) return rules;
  const grid = water.floating;
  if (!grid || openWater === 1 && byReach.every(v => v === 1)) return rules.filter(({ rule }) => !isFloatingRule(rule));
  const own = ({ rule }: LakeEcosystemRule) => rule.water?.reach?.own ?? -1;
  const share = (id: number) => byReach[id] ?? openWater;
  const weight = (entry: LakeEcosystemRule) => {
    const type = typeOf(entry.foliageType);
    return type ? foliageRuleDensity(entry.rule) * floatingArea(type.radius ?? 0.5, type.scaleMin[0], type.scaleMax[0]) : 0;
  };
  const groups = new Map<number, LakeEcosystemRule[]>();
  for (const entry of rules) {
    const id = own(entry);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(entry);
  }
  const replacements = new Map<LakeEcosystemRule, LakeEcosystemRule>();
  for (const [id, group] of groups) {
    let expected = 0;
    for (const entry of group) if (isFloatingRule(entry.rule) && !entry.rule.fixed) expected += weight(entry);
    scaleFloatingRules(group, lakeOpenWaterScale(expected, share(id))).forEach((entry, i) => {
      replacements.set(group[i]!, isFloatingRule(entry.rule) ? { ...entry, rule: { ...entry.rule } } : entry);
    });
  }
  const scaled = rules.map(entry => replacements.get(entry)!);
  const slots = grid.areas.map(() => [] as { cell: Record<number, number>; weight: number; unit: number }[]);
  const allowance = grid.areas.map(() => 1);
  const locked = grid.areas.map(() => 0);
  const reach = rules.find(e => e.rule.water?.reach)?.rule.water?.reach;
  // At a reach boundary the stricter profile sets the pocket-wide ceiling.
  const owners = grid.anchors.map(({ x, z, pocket }) => {
    const sample = reach && sampleRiverSet(water, x, z);
    const id = sample ? riverReachOwner(reach!, sample) : -1;
    if (pocket) allowance[pocket] = Math.min(allowance[pocket]!, 1 - share(id));
    return id;
  });
  for (const entry of scaled) {
    const { rule } = entry;
    if (!isFloatingRule(rule)) continue;
    const type = typeOf(entry.foliageType);
    if (!type) continue;
    const radius = type.radius ?? 0.5, size = foliageRuleCellSize(rule, type.cullEnd ?? 0, waterRuleIsFull(rule, !!type.collision));
    const budget: RiverCover["budget"] = {};
    rule.riverCover = { body: water.body, radius, budget };
    const cellAt = (x: number, z: number) => budget[Math.floor(x / size) + "_" + Math.floor(z / size)] ??= {};
    const id = own(entry);
    if (rule.fixed) {
      const [x, , z] = rule.fixed.position, p = riverFloatAnchor(grid, x, z)?.pocket;
      if (p) {
        const area = Math.PI * (radius * Math.max(...rule.fixed.scale)) ** 2 * (1 + 1e-6);
        if (locked[p]! + area <= grid.areas[p]! * allowance[p]!) {
          cellAt(x, z)[p] = area;
          locked[p] = locked[p]! + area;
        }
      }
      continue;
    }
    const unit = floatingArea(radius, type.scaleMin[0], type.scaleMax[0]), density = weight(entry);
    if (!density) continue;
    for (const [i, { x, z, pocket: p }] of grid.anchors.entries()) {
      if (!p || owners[i] !== id) continue;
      const cell = cellAt(x, z);
      cell[p] = (cell[p] ?? 0) + density;
    }
    for (const cell of Object.values(budget)) for (const [p, amount] of Object.entries(cell)) {
      slots[+p]!.push({ cell, weight: amount, unit });
    }
  }
  for (const [p, list] of slots.entries()) {
    const available = Math.max(0, grid.areas[p]! * allowance[p]! - locked[p]!);
    const total = list.reduce((sum, s) => sum + s.weight, 0);
    // Carry sub-plant shares forward so even a small pocket can grow whole pads.
    let carry = 0;
    for (const { cell, weight, unit } of list) {
      carry += available * weight / total;
      cell[p] = carry >= unit ? carry : 0;
      carry -= cell[p]!;
    }
  }
  return scaled;
}
