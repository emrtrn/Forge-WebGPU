/**
 * What a brief's model rows give (`worldBuild.ts`): a project's asset, a recipe's
 * output, or the placeholder; and from them, or the region profile's
 * `assetIds`, the models of each building role (buildings plan §7.2, PB0a).
 */
import type { AssetId } from "../../../core/index.ts";
import { shapeAssetId } from "../../forgeImport/primitiveIds.ts";
import type { BuildingModel, BuildingModels, ModelFootprint } from "../buildingModels.ts";
import type { GeneratedSources } from "../generatedModels.ts";
import type { GardenModels } from "../gardenModels.ts";
import { GARDEN_KINDS, type RegionProfile } from "../regionProfile.ts";
import type { BriefModel, WorldBrief } from "../worldBrief.ts";

/** The placeholder a model row without a project asset becomes. */
export const PLACEHOLDER_ASSET_ID = shapeAssetId("cube");

/** Semantic role family of the buildings on lots. */
const BUILDING_ROLE = "building.";

/**
 * Model rows by role and variant; the first row of a role without a variant is
 * its default (generated ones share the placements: a settlement's trees are of several species). A row whose file is not an asset, or whose recipe has no usable
 * output, gives the placeholder; a generated row stands for its prototypes.
 */
export function modelResolver(models: readonly BriefModel[], assetIdForFile: (file: string) => string | null, generated: GeneratedSources) {
  const missing: string[] = [], unbuilt: string[] = [], rejected: string[] = [];
  const label = (model: BriefModel, what: string): string => `${model.role}${model.variant ? ` (${model.variant})` : ""}: ${what}`;
  const ids = new Map<BriefModel, readonly string[]>(models.map((model) => {
    if (model.source !== "generated") {
      const assetId = assetIdForFile(model.file);
      if (!assetId) missing.push(label(model, model.file));
      return [model, [assetId ?? PLACEHOLDER_ASSET_ID]];
    }
    const source = generated(model.recipe);
    if (!source || source.state !== "built") (source?.state === "rejected" ? rejected : unbuilt).push(label(model, source?.name ?? model.recipe));
    return [model, source?.state === "built" ? source.placements : [PLACEHOLDER_ASSET_ID]];
  }));
  return {
    missing, unbuilt, rejected,
    /** Every asset of a role's rows, whatever their variant; null when the role has no row. */
    all(role: string): string[] | null {
      const rows = models.filter((model) => model.role === role);
      return rows.length === 0 ? null : [...new Set(rows.flatMap((row) => ids.get(row)!))].filter((id) => id !== PLACEHOLDER_ASSET_ID);
    },
    /** Asset id for a role; `pick` 0..1 chooses among several models. Null when the role has no row. */
    assetId(role: string, variant: string | null, pick = 0): string | null {
      const rows = models.filter((model) => model.role === role && (variant === null || model.variant === variant));
      if (rows.length === 0) return null;
      const at = <T>(list: readonly T[], share: number): T => list[Math.min(list.length - 1, Math.floor(share * list.length))]!;
      if (variant !== null) return at(rows.flatMap((row) => ids.get(row)!), pick);
      const first = rows.find((row) => row.variant === undefined) ?? rows[0]!;
      const shared = first.source === "generated" ? rows.filter((row) => row.source === "generated" && row.variant === first.variant) : [first];
      // The row, then (from what is left of the pick) its prototype.
      return at(ids.get(at(shared, pick))!, (pick * shared.length) % 1);
    },
  };
}

export interface BuildingModelInput {
  brief: WorldBrief;
  profile: RegionProfile | null;
  assetIdForFile: (file: string) => string | null;
  generated?: GeneratedSources;
}

/**
 * Asset ids of each building role's models: the brief's rows (a ready model or a recipe's prototypes), or where it
 * has none the region profile's `assetIds` (models, or recipes standing for their prototypes). A role whose rows give nothing keeps its box: the brief decides.
 */
export function buildingModelIds({ brief, profile, assetIdForFile, generated }: BuildingModelInput): Map<string, readonly string[]> {
  const rows = modelResolver(brief.models, assetIdForFile, generated ?? (() => null));
  const roles = new Set([...Object.keys(profile?.roles ?? {}), ...brief.models.map(({ role }) => role).filter((role) => role.startsWith(BUILDING_ROLE))]);
  const found = new Map<string, readonly string[]>();
  for (const role of roles) {
    // A profile names models or recipes; a recipe without a usable output gives none.
    const ids = rows.all(role) ?? [...new Set((profile?.roles[role]?.assetIds ?? []).flatMap((id) => generated?.(id as AssetId)?.placements ?? [id]))];
    if (ids.length > 0) found.set(role, ids);
  }
  return found;
}

/** The profile with its street furniture's recipes replaced by what they generated; a recipe without a usable output leaves its placeholder. */
export function resolveFurnitureModels(profile: RegionProfile | null, generated: GeneratedSources): { profile: RegionProfile | null; warnings: string[] } {
  if (!profile) return { profile, warnings: [] };
  const warnings: string[] = [];
  const streetFurniture = profile.streetFurniture.map((rule) => {
    if (!rule.assetIds) return rule;
    const { assetIds, ...rest } = rule;
    const models = assetIds.flatMap((id) => {
      const source = generated(id as AssetId);
      if (source && source.state !== "built") warnings.push(`${rule.role}: recipe ${source.name} has no usable output`);
      return source ? source.placements : [id];
    });
    return models.length > 0 ? { ...rest, assetIds: [...new Set(models)] } : rest;
  });
  return { profile: { ...profile, streetFurniture }, warnings };
}

/** What the profile's garden recipes generated, recipe by recipe; one without a usable output gives nothing. */
export function resolveGardenModels(profile: RegionProfile | null, generated: GeneratedSources): { gardenModels: GardenModels; warnings: string[] } {
  const gardenModels: GardenModels = {}, warnings: string[] = [];
  for (const kind of GARDEN_KINDS) {
    const recipes = (profile?.gardens?.[kind] ?? []).map((id): readonly string[] => {
      const source = generated(id as AssetId);
      if (source && source.state !== "built") warnings.push(`gardens.${kind}: recipe ${source.name} has no usable output`);
      return source ? source.placements : [id];
    }).filter((models) => models.length > 0);
    if (recipes.length > 0) gardenModels[kind] = recipes;
  }
  return { gardenModels, warnings };
}

/** Those models with their footprints. An open lot (a square) has no building to show, and a model nothing measures is left out. */
export function resolveBuildingModels(
  input: BuildingModelInput, footprint: (assetId: string) => ModelFootprint | null = () => null,
): { buildingModels: BuildingModels; warnings: string[] } {
  const buildingModels = new Map<string, readonly BuildingModel[]>();
  const warnings: string[] = [];
  for (const [role, ids] of buildingModelIds(input)) {
    if (input.profile?.roles[role]?.storeys[1] === 0) {
      warnings.push(`${role} is open ground; its models are not used`);
      continue;
    }
    const models = ids.flatMap((assetId): BuildingModel[] => {
      const measured = footprint(assetId);
      if (!measured) warnings.push(`${role}: ${assetId} is not a model with a readable footprint; not used`);
      return measured ? [{ assetId, ...measured }] : [];
    });
    if (models.length > 0) buildingModels.set(role, models);
  }
  return { buildingModels, warnings };
}
