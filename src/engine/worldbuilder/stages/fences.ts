// Ported from Forge WebGL engine/worldbuilder/stages/fences.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * `fences` stage: lot boundary fences for the roles whose region profile spec
 * has a `fence` (World Builder plan v0.4 §13.5 "L7 Donatı"; F1 step 13b).
 *
 * Runs last, after `furniture`, and, unlike the stages before it, after
 * Apply Pads: a fence follows the ground, and the pads change the ground at
 * the lot boundary (user decision, 2026-10-29). Run before the bake, it shows
 * updates after it — re-apply it then.
 *
 * Each role-holding lot whose role has a fence gets one along its outline
 * (`fences.ts`): one `structure:fence` placement, `id` `wb-fence-<host
 * parcel>-1`, the fence's `role` and its points, with a gate at the entrance
 * and open wherever a road, building or street furniture is; a boundary two
 * fenced lots share gets one fence. A lot takes one of the spec's fence
 * styles, always the same one, with that style's measures; without any its
 * fence is plain (buildings plan PB4). A protected settlement keeps its fences.
 */
import type { LayoutPlacement } from "../../forgeImport/placementSource.ts";
import { fenceAssetId } from "../../forgeImport/placements.ts";
import { sourceDistance, type DistanceSource } from "../field.ts";
import { planFence, type FencePiece, type FenceResult } from "../fences.ts";
import { stablePick } from "../generatedModels.ts";
import { atEntrance, modelsByAsset } from "../buildingModels.ts";
import { squareFrames } from "../squareLayout.ts";
import { buildingFootprint, placementFootprint } from "../furniture.ts";
import { mergedPolygon } from "../landUse.ts";
import { streetLines, waterSources } from "../masks.ts";
import type { WorldPoint } from "../normalize.ts";
import { DEFAULT_FENCE_THICKNESS, type FenceSpec } from "../regionProfile.ts";
import type { FenceMeasures, GeneratedPlacement, StageInput, StageOutput, WorldStage } from "../stage.ts";
import { BUILDINGS_STAGE_ID, pickWear } from "./buildings.ts";
import { FURNITURE_STAGE_ID } from "./furniture.ts";
import { protectedAreas } from "./parcels.ts";

export const FENCES_STAGE_ID = "fences";

/** Placement id prefix of the fence round a host parcel's lot. */
export function fencePlacementPrefix(parcelId: string): string {
  return `wb-fence-${parcelId}`;
}

/** Fences keep this far from water, metres. */
const WATER_CLEARANCE = 1;

export const fencesStage: WorldStage = {
  id: FENCES_STAGE_ID,
  label: "Fences",
  run(input: StageInput): StageOutput {
    const { recipe, profile } = input;
    const warnings: string[] = [];
    const placements: GeneratedPlacement[] = [];
    const fenced = Object.entries(profile?.roles ?? {}).filter(([, spec]) => spec.fence !== undefined);
    if (fenced.length === 0) {
      warnings.push(profile ? "no region profile role has a fence" : "no region profile; no fences");
      return { placements, warnings };
    }
    const hosts = recipe.generated.parcels.filter((parcel) => parcel.role !== undefined && parcel.partOf === undefined);
    if (hosts.length === 0) {
      warnings.push("no parcel has a role yet; run Land use first");
      return { placements, warnings };
    }
    if (recipe.generated.pads.length > 0) warnings.push("fences follow the ground: run this stage after Apply Pads");

    const roads: DistanceSource[] = streetLines(input).lines.map((line) => ({ kind: "polyline", points: line.points, radii: line.halfWidths }));
    const water = waterSources(input).sources;
    const { obstacles, entrances } = lotObstacles(input);
    const laid: FencePiece[] = [];

    for (const settlement of recipe.plan.settlements) {
      const name = `settlement ${settlement.id}`;
      const own = recipe.generated.parcels.filter((parcel) => parcel.settlement === settlement.id);
      const lots = own.filter((parcel) => parcel.role !== undefined && parcel.partOf === undefined && profile!.roles[parcel.role]?.fence);
      if (lots.length === 0) continue;
      if (settlement.protected) {
        placements.push(...keptFences(input, lots.map((lot) => lot.id)));
        continue;
      }
      const guarded = protectedAreas(recipe, settlement);
      const perRole = new Map<string, { lots: number; length: number; open: number }>();
      const skipped: string[] = [];
      for (const host of lots) {
        const spec = profile!.roles[host.role!]!.fence!;
        const outline = mergedPolygon(own.filter((parcel) => parcel.id === host.id || parcel.partOf === host.id));
        if (!outline || outline.length < 4 || outline.length % 2 !== 0) {
          skipped.push(host.id);
          continue;
        }
        const entrance = host.placement === undefined ? undefined : entrances.get(host.placement);
        const id = `${fencePlacementPrefix(host.id)}-1`, pick = (what: string): number => stablePick(`${recipe.seed}/${id}/${what}`);
        const styles = (spec.assetIds ?? []).filter((style) => input.fenceStyles?.has(style));
        const style = styles[Math.min(styles.length - 1, Math.floor(pick("style") * styles.length))] ?? null;
        const measures = style === null ? null : input.fenceStyles!.get(style)!;
        const result = planFence({
          outline,
          spec,
          ...(measures ? { thickness: measures.depth, bay: measures.bay } : {}),
          ...(entrance === undefined ? {} : { entrance }),
          roads,
          obstacles,
          laid,
          blockedAt: (point) => water.some((source) => sourceDistance(point, source) <= WATER_CLEARANCE) || guarded.some((test) => test(point)),
          sampleHeight: input.sampleHeight,
        });
        if (result.points.length === 0) continue;
        const wear = style === null ? 0 : pickWear(spec.wear, pick("worn"), pick("wear"));
        placements.push(fencePlacement(id, host.id, spec, result, style, measures, wear));
        const tally = perRole.get(spec.role) ?? { lots: 0, length: 0, open: 0 };
        perRole.set(spec.role, {
          lots: tally.lots + 1, length: tally.length + result.length, open: tally.open + result.open,
        });
      }
      for (const [role, tally] of perRole) {
        warnings.push(`${name}: ${role} round ${tally.lots} lots, ${Math.round(tally.length)} m${tally.open > 0 ? `; ${Math.round(tally.open)} m left open at roads, buildings, furniture or water` : ""}`);
      }
      if (skipped.length > 0) warnings.push(`${name}: ${skipped.length} lots are not one strip run and get no fence: ${skipped.join(", ")}`);
    }
    return { placements, warnings };
  },
};

export function fencePlacement(id: string, hostId: string, spec: FenceSpec, { points }: FenceResult, style: string | null, measures: FenceMeasures | null, wear: number): GeneratedPlacement {
  const of = (axis: 0 | 1 | 2): number[] => points.map(({ at }) => at[axis]);
  const middle = (values: number[]): number => millimetre((Math.min(...values) + Math.max(...values)) / 2);
  const origin = [middle(of(0)), millimetre(Math.min(...of(1))), middle(of(2))] as const;
  const placement: LayoutPlacement & { id: string } = {
    id,
    role: spec.role,
    name: `${spec.role} ${hostId}`,
    position: [...origin],
    scale: [1, measures?.height ?? spec.height, measures?.depth ?? spec.thickness ?? DEFAULT_FENCE_THICKNESS],
    points: points.map(({ at, next, post }) => ({ at: at.map((value, axis) => millimetre(value - origin[axis]!)) as [number, number, number], next, post })),
    ...(wear > 0 ? { wear } : {}),
  };
  return { assetId: fenceAssetId(style), placement };
}

const millimetre = (value: number): number => Number(value.toFixed(3));

/** Building and street furniture footprints, and where each building's entrance meets its lot front. */
export function lotObstacles(input: StageInput): { obstacles: WorldPoint[][]; entrances: Map<string, WorldPoint> } {
  const squares = squareFrames(input.recipe.generated.pads);
  const obstacles: WorldPoint[][] = squares.map(s => s.polygon);
  const entrances = new Map<string, WorldPoint>();
  const owned = input.recipe.generatedBy.placements;
  const models = modelsByAsset(input.buildingModels);
  const sizes = new Map((input.profile?.streetFurniture ?? []).map((rule) => [rule.role, rule.size] as const));
  for (const group of input.layout.instances) {
    for (const placement of group.placements) {
      const stage = placement.id === undefined ? undefined : owned[placement.id]?.stage;
      if (stage === BUILDINGS_STAGE_ID) {
        if (squares.some(s => s.id === placement.id)) continue;
        const model = models.get(group.assetId);
        const { center, face, footprint, halfDepth } = buildingFootprint(group.assetId, placement, model);
        obstacles.push(footprint);
        if (!group.assetId.startsWith("structure:paving")) entrances.set(placement.id!, atEntrance([center[0] + face[0] * halfDepth, center[1] + face[1] * halfDepth], face, model));
      } else if (stage === FURNITURE_STAGE_ID) {
        obstacles.push(placementFootprint(placement, placement.role === undefined ? undefined : sizes.get(placement.role)).footprint);
      }
    }
  }
  return { obstacles, entrances };
}

/** The fences of a protected settlement's lots as they are in the level. */
function keptFences(input: StageInput, hostIds: readonly string[]): GeneratedPlacement[] {
  const prefixes = hostIds.map((id) => `${fencePlacementPrefix(id)}-`);
  const kept: GeneratedPlacement[] = [];
  for (const group of input.layout.instances) {
    for (const placement of group.placements) {
      if (placement.id === undefined || input.recipe.generatedBy.placements[placement.id]?.stage !== FENCES_STAGE_ID) continue;
      if (prefixes.some((prefix) => placement.id!.startsWith(prefix))) {
        kept.push({ assetId: group.assetId, placement: structuredClone(placement) as LayoutPlacement & { id: string } });
      }
    }
  }
  return kept;
}
