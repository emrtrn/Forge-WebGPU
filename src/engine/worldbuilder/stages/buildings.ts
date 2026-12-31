// Ported from Forge WebGL engine/worldbuilder/stages/buildings.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * `buildings` stage: a role placeholder and a pad on every role-holding lot
 * (World Builder plan v0.4 §13.4, §13.5 L6; F1 step 12, T40 + T21 data).
 *
 * Reads the parcels the `landUse` stage gave roles (run it first) and writes
 * one `shape:cube` per lot — `id` `wb-building-<host parcel>`, the parcel's
 * `role`, the role's or land use's colour, entrance (+Z) facing the street —
 * plus the host parcel's `placement` and a pad per building in
 * `recipe.generated.pads`. Pads are data: the editor's Apply Pads bakes them
 * into the terrain as one undo step (decision 19); this stage never edits the
 * terrain, and it stays up to date with its own baked pads. Stages that read
 * the ground near them (sites, parcels, roads, streets) see the levelled ground
 * on a re-run, so Apply Pads is the finishing step. A placeholder keeps its
 * `id` and `role` when a model replaces it later (WB-17).
 *
 * A role with models (`StageInput.buildingModels`, PB0a) shows one of them
 * instead: unscaled, its pivot at the pad's level, picked by the lot's own seed
 * and not the one next door where another fits, in one of the role's `colors`. The report counts them, and the
 * lots none of them fits.
 *
 * Slopes (`terraces.ts`, v2): where the ground beside a pad is more than
 * `WALL_THRESHOLD` above or below it, a stone retaining wall holds it (an
 * opening at the street entrance, with steps when the entrance meets a height
 * difference), and the pad blends in over `WALL_FALLOFF` so the wall holds the
 * step. An open lot (a square) whose ground varies more than `TERRACE_STEP` is
 * split into terraces across its depth, joined by walls and steps. Walls, steps
 * and terraces are measured once and kept with the pads: while a lot keeps its
 * outline and level a re-run reuses them, so baking the pads changes nothing.
 * Each wall and each flight is one generated structure (`forge.structure`, roles
 * `structure.retainingWall` and `structure.stairs`; `padWalls.ts` turns a wall's
 * face to its open side).
 *
 * With road sections a building on a street stands on a soft bank instead (PSL.12, `banks.ts`): the pad's `bank`
 * grades the hillside as far as the height difference needs, and a wall is left only where a neighbour or a road
 * gives the bank no room.
 *
 * The report gives the buildings per land use, lots too small for their role,
 * pads that need much cut or fill, and the walls, steps and terraces; then the
 * scene check (`sceneCheck.ts`) of every world-space road and street against
 * the pads: one crossing a pad, or ending at a pad off its level (`scene: …`).
 * A protected settlement keeps its buildings and pads.
 */
import type { LayoutPlacement } from "../../forgeImport/placementSource.ts";
import { STEPS_ASSET_ID, wallAssetId } from "../../forgeImport/placements.ts";
import { SHAPE_PRIMITIVE_SIZE, shapeAssetId } from "../../forgeImport/primitiveIds.ts";
import { modelPivot, modelsByAsset, type BuildingModel } from "../buildingModels.ts";
import { ENTRANCE_WIDTH, FOUNDATION, OPEN_ENTRANCE_WIDTH, planBuilding, setSharedLevel, type PlannedBuilding } from "../buildings.ts";
import { easeNeighbours, gradedGround } from "../banks.ts";
import { doorBand, doorWarning, type DoorBand, type SettlementDoor } from "../doorLevel.ts";
import { planSquare, squareCrossing } from "../square.ts";
import { isCorner, squareFrames } from "../squareLayout.ts";
import { forecourt, passagePaving } from "../forecourt.ts";
import { passageId, planRow, type RowPassage } from "../shopRow.ts";
import { gradedYard, planEntrance, roadGround, wallBlend } from "../entrance.ts";
import { lotSpec, type BuildingRoleSpec } from "../regionProfile.ts";
import { buildingFootprint } from "../furniture.ts";
import { stablePick } from "../generatedModels.ts";
import { parcelsTouch, roleLandUse } from "../landUse.ts";
import type { WorldPoint } from "../normalize.ts";
import { standingWalls, type StandingWall } from "../padWalls.ts";
import { mulberry32, polygonsOverlap } from "../parcels.ts";
import type { GeneratedPad, GeneratedParcel } from "../recipe.ts";
import { sharedRoadGround, withCrossings, withEntrances } from "../roadSections.ts";
import { checkEntrances, checkOverlaps, checkScene, type CheckEntrance } from "../sceneCheck.ts";
import type { GeneratedPlacement, StageInput, StageOutput, WorldStage } from "../stage.ts";
import { streetLines } from "../masks.ts";
import { corridorTest } from "../streetCorridor.ts";
import { retainPad, terracePad, WALL_FALLOFF, wallFootprint, WALL_THICKNESS, type PadStair, type PadWall } from "../terraces.ts";
import { LAND_USES, type LandUse } from "../vocabulary.ts";
import { hashSeed } from "./parcels.ts";

export const BUILDINGS_STAGE_ID = "buildings";

/** Placement id of the building on a host parcel. */
export function buildingPlacementId(parcelId: string): string {
  return `wb-building-${parcelId}`;
}

/** Cut or fill above this at a footprint corner is reported, metres. */
const GRADING_REPORT = 2;
/** Mixed into the settlement seed so the building stream differs from the others. */
const SEED_SALT = 0x424c4447;
/** Of a pedestrian crossing along the road, metres. */
const CROSSING_WIDTH = 3;

export const buildingsStage: WorldStage = {
  id: BUILDINGS_STAGE_ID,
  label: "Buildings",
  run(input: StageInput): StageOutput {
    const { recipe, profile } = input;
    const warnings: string[] = [];
    const placements: GeneratedPlacement[] = [];
    const pads: GeneratedPad[] = [];
    if (recipe.plan.settlements.length > 0 && !recipe.generated.parcels.some((parcel) => parcel.role !== undefined)) {
      warnings.push("no parcel has a role yet; run Land use first");
      return { placements, warnings };
    }
    const placementOf = new Map<string, string>();
    const corridors = streetLines(input).lines;
    const finished = input.roadSections ? sharedRoadGround(input, input.sampleHeight) : roadGround(input.terrains, input.sampleHeight);
    const blend = wallBlend(input.terrains);
    const entrances: Array<CheckEntrance & { landUse: LandUse }> = [];
    const modelOf = modelsByAsset(input.buildingModels);
    const fromBounds = new Set<string>();

    for (const settlement of recipe.plan.settlements) {
      const name = `settlement ${settlement.id}`;
      const own = recipe.generated.parcels.filter((parcel) => parcel.settlement === settlement.id);
      const hosts = own.filter((parcel) => parcel.role !== undefined && parcel.partOf === undefined);
      if (hosts.length === 0) continue;
      if (settlement.protected) {
        for (const host of hosts) {
          if (host.placement === undefined) continue;
          const kept = findPlacement(input, host.placement);
          if (kept) placements.push(kept);
          if (kept?.assetId.startsWith("structure:paving")) {
            for (const group of input.layout.instances) for (const p of group.placements) {
              if (p.id?.startsWith(host.placement + "-") && recipe.generatedBy.placements[p.id]?.stage === BUILDINGS_STAGE_ID)
                placements.push({ assetId: group.assetId, placement: structuredClone(p) as LayoutPlacement & { id: string } });
            }
          } else if (profile?.roles[host.role!]?.attached) {
            for (const group of input.layout.instances) for (const p of group.placements) {
              if (p.id?.startsWith(host.placement + "-")) placements.push({ assetId: group.assetId, placement: structuredClone(p) as LayoutPlacement & { id: string } });
            }
          }
          placementOf.set(host.id, host.placement);
        }
        pads.push(...recipe.generated.pads.filter((pad) => pad.settlement === settlement.id));
        continue;
      }

      const seed = settlement.seed ?? hashSeed(recipe.seed, settlement.id);
      const random = mulberry32((seed ^ SEED_SALT) >>> 0);
      const counts = new Map<LandUse, number>();
      const squeezed: string[] = [];
      const graded: string[] = [];
      const oversized: string[] = [];
      const shown = new Map<string, number>();
      const planned: Array<{
        id: string; role: string; landUse: LandUse; band: DoorBand | undefined; host: GeneratedParcel;
        lot: readonly GeneratedParcel[]; building: PlannedBuilding; previous: GeneratedPad[]; color?: string; wear?: number;
      }> = [];
      const passages: Array<{ id: string; host: GeneratedParcel; passage: RowPassage }> = [];
      for (const host of hosts) {
        const role = host.role!;
        const spec = profile?.roles[role];
        const landUse = host.landUse ?? spec?.landUse ?? roleLandUse(role, "any", profile);
        const id = buildingPlacementId(host.id);
        const band = input.roadSections ? doorBand(landUse, spec, host.quarter !== undefined) : undefined;
        const previous = recipe.generated.pads.filter(pad => (pad.building ?? pad.id) === id);
        const lot = own.filter((parcel) => parcel.id === host.id || parcel.partOf === host.id);
        const list = input.buildingModels?.get(role);
        if (spec?.attached) {
          const row = planRow({
            lot, landUse, spec, parcel: lotSpec(profile, landUse, settlement.type, false), corridors, roadGround: finished, blend, sampleHeight: input.sampleHeight,
            ...(band ? { doorLevel: band } : {}), ...(list ? { models: list } : {}), seed: hashSeed(seed, `${host.id}/row`),
            taken: planned.map((entry) => entry.building.pad.polygon),
            previous: (polygon) => previous.find((pad) => JSON.stringify(pad.polygon) === JSON.stringify(polygon))?.height,
          });
          if (row.buildings.length === 0) warnings.push(`${name}: the row on parcel ${host.id} (${role}) has no room for a building; skipped`);
          row.passages.forEach((passage, n) => passages.push({ id: passageId(id, n), host, passage }));
          row.buildings.forEach((building, n) => {
            // The first keeps the lot's id; the others are parts of its lot.
            const own = n === 0 ? id : `${id}-row-${n}`, pick = (what: string): number => stablePick(`${seed}/${host.id}/row/${n}/${what}`);
            const color = building.model && pickColor(spec.colors ?? [], pick("color"), planned.slice(-Math.min(2, n)).map((entry) => entry.color));
            const wear = building.model ? pickWear(spec.wear, pick("worn"), pick("wear")) : 0;
            planned.push({ id: own, role, landUse, band, host, lot, building, previous: previous.filter((pad) => pad.id === own), ...(color ? { color } : {}), ...(wear > 0 ? { wear } : {}) });
            counts.set(landUse, (counts.get(landUse) ?? 0) + 1);
            if (building.model) shown.set(building.model.name, (shown.get(building.model.name) ?? 0) + 1);
          });
          continue;
        }
        const nextDoor = list ? planned.filter((entry) => entry.building.model && entry.lot.some((a) => lot.some((b) => parcelsTouch(a.polygon, b.polygon)))) : [];
        const building = planBuilding({
          lot, landUse, spec, parcel: lotSpec(profile, landUse, settlement.type, host.quarter !== undefined), corridors, roadGround: finished, blend, random, sampleHeight: input.sampleHeight,
          ...(input.roadSections ? { wallsOffRoads: true, banked: true } : {}),
          ...(band ? { doorLevel: band } : {}),
          ...(band && previous.length === 1 ? { previousPad: previous[0]! } : {}),
          taken: planned.map((entry) => entry.building.pad.polygon),
          ...(list ? { models: { list, pick: stablePick(`${seed}/${host.id}/model`), avoid: nextDoor.map((entry) => entry.building.model!.assetId) } } : {}),
        });
        if (!building) {
          warnings.push(`${name}: parcel ${host.id} (${role}) has no room for a building or is off the terrain; skipped`);
          continue;
        }
        const color = building.model && pickColor(spec?.colors ?? [], stablePick(`${seed}/${host.id}/color`), nextDoor.map((entry) => entry.color));
        const wear = building.model ? pickWear(spec?.wear, stablePick(`${seed}/${host.id}/worn`), stablePick(`${seed}/${host.id}/wear`)) : 0;
        planned.push({ id, role, landUse, band, host, lot, building, previous, ...(color ? { color } : {}), ...(wear > 0 ? { wear } : {}) });
        counts.set(landUse, (counts.get(landUse) ?? 0) + 1);
        const { model } = building;
        if (building.squeezed) (model ? oversized : squeezed).push(host.id);
        if (model) shown.set(model.name, (shown.get(model.name) ?? 0) + 1);
        if (model?.fromBounds) fromBounds.add(model.name);
      }
      const { count: shared, members: sharedPads } = levelOverlappingPads(planned, input.roadSections ? input.sampleHeight : undefined);
      if (input.roadSections) {
        easeNeighbours(planned.map(({ building, band, landUse, previous: [last, more] }, index) => ({
          building, band, fixed: landUse === "open" || sharedPads.has(index)
            || (last !== undefined && more === undefined && last.height === building.pad.height && JSON.stringify(last.polygon) === JSON.stringify(building.pad.polygon)),
        })), input.sampleHeight);
      }
      // Buildings on a street stand on soft banks; walls and squares then meet the ground those leave.
      const bankOf = ({ storeys, approach }: PlannedBuilding): number | undefined => (input.roadSections && storeys > 0 && approach ? round(approach.room) : undefined);
      const hillside = gradedGround(input, planned.flatMap(({ building }) => {
        const bank = bankOf(building);
        return bank === undefined ? [] : [{ ...building.pad, bank }];
      }), finished);
      const onRoad = corridorTest(corridors);
      const doors: SettlementDoor[] = [];
      let wallCount = 0, stairCount = 0, terraced = 0;
      planned.forEach(({ id, role, landUse, band, host, building, previous, color, wear }, index) => {
        if (building.grading > GRADING_REPORT) graded.push(`${host.id} ${building.grading} m`);
        const square = input.roadSections && landUse === "open" && building.storeys === 0 && building.approach
          ? planSquare(id, role, settlement.id, settlement.type === "village", building, corridors, previous, input, hillside, blend) : null;
        const main = buildingPlacementId(host.id);
        const ground = square?.pads ?? padsFor(id, settlement.id, building, !sharedPads.has(index), previous, input.sampleHeight, hillside, blend, bankOf(building), onRoad);
        if (id !== main) for (const pad of ground) pad.building = main;
        if (building.approach && !square) {
          const approach = { pad: id, landUse, ...building.approach, level: ground[0]!.height, stairs: ground[0]!.stairs ?? [] };
          entrances.push(approach);
          if (band) doors.push({ role, band, approach });
          if (band && landUse === "commercial" && !approach.stairs.length) placements.push(...forecourt(id, `${role} ${host.id}`, building, corridors, profile?.paving));
        }
        if (!square && ground.length > 1) terraced += 1;
        if (square) {
          placements.push(...square.placements);
          square.walls.forEach((wall, n) => placements.push(wallPlacement(`${id}-wall-${n}`, `${role} front wall`, wall, 0.2)));
          wallCount += square.walls.length;
        } else if (building.model) placements.push(modelPlacement(id, role, `${role} ${host.id}`, building, building.model, { ...(color ? { color } : {}), ...(wear ? { wear } : {}) }));
        else if (building.storeys > 0 || ground.length === 1) {
          const top = building.pad.height + building.height;
          const placement: LayoutPlacement & { id: string } = {
            id,
            role,
            name: `${role} ${host.id}`,
            position: [building.center[0], (building.base + top) / 2, building.center[1]],
            rotation: [0, building.yawDeg, 0],
            scale: [building.width / SHAPE_PRIMITIVE_SIZE, (top - building.base) / SHAPE_PRIMITIVE_SIZE, building.depth / SHAPE_PRIMITIVE_SIZE],
            color: building.color,
          };
          placements.push({ assetId: shapeAssetId("cube"), placement });
        } else {
          // An open lot on terraces: one slab per terrace; the first keeps the building's id.
          ground.forEach((pad, k) => {
            const slab = terraceSlab(building, pad);
            if (!slab) return;
            const top = pad.height + building.height;
            const base = pad.height - FOUNDATION;
            const placement: LayoutPlacement & { id: string } = {
              id: k === 0 ? id : terraceId(id, k),
              role,
              name: k === 0 ? `${role} ${host.id}` : `${role} ${host.id} terrace ${k}`,
              position: [round(slab.center[0]), round((base + top) / 2), round(slab.center[1])],
              rotation: [0, building.yawDeg, 0],
              scale: [building.width / SHAPE_PRIMITIVE_SIZE, round((top - base) / SHAPE_PRIMITIVE_SIZE), round(slab.depth / SHAPE_PRIMITIVE_SIZE)],
              color: building.color,
            };
            placements.push({ assetId: shapeAssetId("cube"), placement });
          });
        }
        for (const pad of ground) {
          standingWalls(pad, ground.filter((other) => other !== pad).map((other) => other.height))
            .forEach((wall, n) => placements.push(wallPlacement(`${pad.id}-wall-${n}`, `${role} ${host.id} wall`, wall)));
          (pad.stairs ?? []).forEach((stair, n) => {
            const flight = stairPlacement(`${pad.id}-stairs-${n}`, `${role} ${host.id} steps`, stair);
            if (flight) placements.push(flight);
          });
          wallCount += pad.walls?.length ?? 0;
          stairCount += pad.stairs?.length ?? 0;
        }
        pads.push(...ground);
        if (id === main) placementOf.set(host.id, id);
      });
      for (const { id, host, passage } of passages) {
        const bank = input.roadSections ? 0 : undefined;
        pads.push({ id, settlement: settlement.id, polygon: passage.pad.polygon, height: passage.pad.height, building: buildingPlacementId(host.id), ...(bank === undefined ? {} : { bank }) });
        placements.push(...passagePaving(id, `${host.role} ${host.id}`, passage, corridors, profile?.paving));
      }
      const split = LAND_USES.filter((landUse) => counts.has(landUse)).map((landUse) => `${counts.get(landUse)} ${landUse}`);
      warnings.push(`${name}: ${[...counts.values()].reduce((sum, count) => sum + count, 0)} buildings (${split.join(", ")})`);
      if (squeezed.length > 0) warnings.push(`${name}: ${squeezed.length} lots are smaller than their role's footprint; squeezed: ${squeezed.join(", ")}`);
      if (shown.size > 0) warnings.push(`${name}: models: ${[...shown].sort(([a], [b]) => (a < b ? -1 : 1)).map(([model, count]) => `${count} ${model}`).join(", ")}`);
      if (oversized.length > 0) warnings.push(`${name}: ${oversized.length} lots fit none of their role's models; the smallest stands on ${oversized.join(", ")}`);
      if (graded.length > 0) warnings.push(`${name}: ${graded.length} pads cut or fill more than ${GRADING_REPORT} m: ${graded.join(", ")}`);
      if (shared > 0) warnings.push(`${name}: ${shared} pads overlap a neighbour's and share its level`);
      const warning = doorWarning(doors);
      if (warning) warnings.push(`${name}: ${warning}`);
      if (wallCount + stairCount + terraced > 0) {
        warnings.push(`${name}: ${wallCount} retaining walls, ${stairCount} flights of steps, ${terraced} lots on terraces`);
      }
    }

    if (fromBounds.size > 0) {
      warnings.push(`models without a collision box, their footprint is the bounding box with its eaves: ${[...fromBounds].sort().join(", ")}`);
    }

    const parcels = recipe.generated.parcels.map((parcel): GeneratedParcel => {
      const placement = placementOf.get(parcel.id);
      if (placement === parcel.placement) return parcel;
      // Field order matches the recipe normalizer's: `placement` is last.
      const { placement: _old, ...rest } = parcel;
      return placement === undefined ? rest : { ...rest, placement };
    });
    const roads = corridors.flatMap(line => line.heights ? [{
      id: line.id, width: 2 * Math.max(...line.halfWidths), halfWidths: line.halfWidths,
      points: line.points.map(([x, z], i): [number, number, number] => [x, line.heights![i]!, z]),
    }] : []);
    const roadIssues = [...checkScene(roads, pads), ...checkEntrances(entrances, pads, corridors)];
    const padOverlaps = checkOverlaps("padOverlap", pads.map(pad => ({ ...pad, group: pad.building ?? pad.id })));
    const padById = new Map(pads.map(pad => [pad.id, pad]));
    const squares = squareFrames(pads);
    const footprints = placements.flatMap(({ assetId, placement }) => {
      const square = squares.find(s => s.id === placement.id);
      if (square) return [{ id: square.id, polygon: square.polygon, group: square.id }];
      const pad = padById.get(placement.id);
      const model = modelOf.get(assetId);
      if (pad && model) return [{ id: placement.id, polygon: buildingFootprint(assetId, placement, model).footprint, group: pad.building ?? pad.id }];
      if (!pad || !Array.isArray(placement.scale)) return [];
      const [x, , z] = placement.position;
      const halfWidth = placement.scale[0] * SHAPE_PRIMITIVE_SIZE / 2;
      const halfDepth = placement.scale[2] * SHAPE_PRIMITIVE_SIZE / 2;
      const yaw = (placement.rotation?.[1] ?? 0) * Math.PI / 180;
      const corners: WorldPoint[] = [[-halfWidth, -halfDepth], [halfWidth, -halfDepth], [halfWidth, halfDepth], [-halfWidth, halfDepth]];
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const polygon = corners.map(([a, b]): WorldPoint => [x + a * c + b * s, z - a * s + b * c]);
      return [{ id: placement.id, polygon, group: pad.building ?? pad.id }];
    });
    const buildingOverlaps = checkOverlaps("buildingOverlap", footprints);
    const sceneIssues = [...roadIssues, ...padOverlaps, ...buildingOverlaps];
    warnings.push(...roadIssues.slice(0, SCENE_ISSUES_LISTED).map(issue => `scene: ${issue.message}`));
    if (roadIssues.length > SCENE_ISSUES_LISTED) warnings.push(`scene: ${roadIssues.length - SCENE_ISSUES_LISTED} more road/pad issues`);
    if (buildingOverlaps.length) warnings.push(`scene: ${buildingOverlaps.length} overlapping building pairs`);
    // Shopfronts and civic doors keep a continuous sidewalk; a crossing to the square dips its own kerbs.
    const kerbs = input.roadSections ? withEntrances(input.terrains, corridors, entrances
      .filter(({ stairs, landUse }) => !stairs.length && landUse !== "commercial" && landUse !== "civic")
      .map(({ at, outward, room, width }) => ({ at: [at[0] + outward[0] * room, at[1] + outward[1] * room], width }))) : [];
    const villages = new Set(recipe.plan.settlements.filter(({ type }) => type === "village").map(({ id }) => id));
    const crossings = squares.filter((square) => !isCorner(square)).filter(({ id }) => !villages.has(padById.get(`${id}-strip-0`)!.settlement)).flatMap((square) => {
      const at = squareCrossing(square, entrances.filter(({ landUse }) => landUse === "civic"));
      return at ? [{ at, width: CROSSING_WIDTH }] : [];
    });
    const changedSplines = input.roadSections ? withCrossings(input.terrains, crossings, kerbs) : [];
    return { placements, ...(changedSplines.length ? { changedSplines } : {}), generated: { parcels, pads }, warnings, sceneIssues };
  },
};

/** At most this many scene issues are listed one by one; the rest are counted. */
const SCENE_ISSUES_LISTED = 8;

/**
 * Pads that overlap (corner lots on two streets) would ask for two levels on
 * the same ground, and the bake would give the shared part to one of them.
 * With road sections the shops alone set their group's mean so a neighbouring
 * house cannot pull a shopfront away from the sidewalk.
 */
function levelOverlappingPads(planned: readonly { building: PlannedBuilding; landUse: LandUse; host: GeneratedParcel }[], sample?: StageInput["sampleHeight"]) {
  const buildings = planned.map(entry => entry.building);
  const group = buildings.map((_, index) => index);
  const find = (index: number): number => (group[index] === index ? index : (group[index] = find(group[index]!)));
  for (let i = 0; i < buildings.length; i += 1) {
    for (let j = i + 1; j < buildings.length; j += 1) {
      // The pads of a row meet edge to edge, each at its own level.
      if (planned[i]!.host !== planned[j]!.host && polygonsOverlap(buildings[i]!.pad.polygon, buildings[j]!.pad.polygon)) group[find(j)] = find(i);
    }
  }
  const members = new Map<number, number[]>();
  buildings.forEach((_, index) => members.set(find(index), [...(members.get(find(index)) ?? []), index]));
  let shared = 0;
  const sharing = new Set<number>();
  for (const indices of members.values()) {
    if (indices.length < 2) continue;
    shared += indices.length;
    // Without a realised street the original centimetre mean still applies.
    const street = sample && indices.some(index => buildings[index]!.approach);
    const shops = street ? indices.filter(index => planned[index]!.landUse === "commercial") : [];
    const anchors = shops.length ? shops : indices;
    const level = Number((anchors.reduce((sum, index) => sum + buildings[index]!.pad.height, 0) / anchors.length).toFixed(street ? 3 : 2));
    for (const index of indices) {
      const building = buildings[index]!;
      if (street) setSharedLevel(building, level, sample);
      else {
        building.pad.height = level;
        building.base = Number((level - FOUNDATION).toFixed(2));
      }
      sharing.add(index);
    }
  }
  return { count: shared, members: sharing };
}

const terraceId = (id: string, k: number): string => `${id}-terrace-${k}`;

/**
 * The ground of one lot: its pad, or an open lot's terraces, with their walls and
 * steps. Reuses the previous run's pads while the lot keeps its outline (and, for
 * one pad, its level), so the walls do not follow the ground the bake changed.
 */
function padsFor(
  id: string,
  settlement: string,
  building: PlannedBuilding,
  mayTerrace: boolean,
  previous: readonly GeneratedPad[],
  sampleHeight: StageInput["sampleHeight"],
  finished: StageInput["sampleHeight"],
  blend: number,
  /** `GeneratedPad.bank`; `finished` then has every bank on it. */
  bank: number | undefined,
  onRoad: (polygon: readonly WorldPoint[]) => boolean,
): GeneratedPad[] {
  if (previous.length > 0) {
    const first = previous[0]!;
    const last = previous[previous.length - 1]!;
    const outline = previous.length === 1 ? first.polygon : [first.polygon[0], first.polygon[1], last.polygon[2], last.polygon[3]];
    const sameLevel = previous.length > 1 || first.height === building.pad.height;
    if (sameLevel && JSON.stringify(outline) === JSON.stringify(building.pad.polygon)) return previous.map((pad) => structuredClone(pad));
  }
  const terraces = mayTerrace && building.storeys === 0 ? terracePad(building.frame, sampleHeight) : null;
  const split = terraces !== null && terraces.terraces.length > 1;
  const strips = split ? terraces.terraces : [{ polygon: building.pad.polygon, level: building.pad.height }];
  const last = strips.length - 1;
  const enter = (level: number) => {
    const approach = { ...building.approach!, level };
    return planEntrance(bank === undefined ? approach : gradedYard(approach)).stair;
  };
  return strips.map((strip, k) => {
    const openings = k === 0 ? [{
      at: building.entrance, width: building.storeys === 0 ? OPEN_ENTRANCE_WIDTH : ENTRANCE_WIDTH,
      ...(building.approach ? { stair: enter(strip.level) } : {}),
    }] : [];
    // Edges shared with a neighbouring terrace: the front (0) of every terrace but the first, the back (2) of every but the last.
    const skip = [...(k > 0 ? [0] : []), ...(k < last ? [2] : []), ...(building.joined ?? [])];
    const retained = retainPad(strip.polygon, strip.level, finished, openings, skip, blend, bank !== undefined);
    if (bank !== undefined) retained.walls = retained.walls.filter((wall) => !onRoad(wallFootprint(wall)));
    // The wall pieces and steps between terrace k - 1 and k belong to terrace k.
    const walls = [...retained.walls, ...(split && k > 0 ? terraces.walls.filter((wall) => wall.boundary === k) : [])].map(({ from, to, bottom, top }) => ({ from, to, bottom, top }));
    const stairs = [...retained.stairs, ...(split && k > 0 ? terraces.stairs.filter((stair) => stair.boundary === k) : [])].map(({ foot, head, width, low, high }) => ({ foot, head, width, low, high }));
    const pad: GeneratedPad = { id: k === 0 ? id : terraceId(id, k), settlement, polygon: strip.polygon, height: strip.level };
    if (k > 0) pad.building = id;
    if (bank !== undefined) pad.bank = bank;
    else if (walls.length > 0 || stairs.length > 0 || split) pad.falloff = WALL_FALLOFF;
    if (walls.length > 0) pad.walls = walls;
    if (stairs.length > 0) pad.stairs = stairs;
    return pad;
  });
}

/** The part of an open lot's slab on one terrace: its centre and its depth across the street. */
function terraceSlab(building: PlannedBuilding, pad: GeneratedPad): { center: WorldPoint; depth: number } | null {
  const { center, inward } = building.frame;
  const depthAt = (p: WorldPoint): number => (p[0] - center[0]) * inward[0] + (p[1] - center[1]) * inward[1];
  const near = depthAt(pad.polygon[0]!);
  const far = depthAt(pad.polygon[3]!);
  const s0 = Math.max(-building.depth / 2, Math.min(near, far));
  const s1 = Math.min(building.depth / 2, Math.max(near, far));
  if (s1 - s0 < 0.5) return null;
  const mid = (s0 + s1) / 2;
  return { center: [center[0] + inward[0] * mid, center[1] + inward[1] * mid], depth: s1 - s0 };
}

/** A model as it is, on its pivot at the pad's level, its footprint where the box would stand. */
function modelPlacement(id: string, role: string, name: string, { center, yawDeg, pad }: PlannedBuilding, model: BuildingModel, look: Pick<LayoutPlacement, "color" | "wear">): GeneratedPlacement {
  const [x, z] = modelPivot(model, center, yawDeg);
  return { assetId: model.assetId, placement: { id, role, name, position: [x, pad.height, z], rotation: [0, yawDeg, 0], ...look } };
}

/** One of a role's colours, not one of those next door where another is left. */
function pickColor(colors: readonly string[], pick: number, taken: readonly (string | undefined)[]): string | undefined {
  const free = colors.filter((color) => !taken.includes(color)), pool = free.length > 0 ? free : colors;
  return pool[Math.min(pool.length - 1, Math.floor(pick * pool.length))];
}

/** Most of a role's models are clean; the rest take a wear from its range. */
export function pickWear(wear: BuildingRoleSpec["wear"], pick: number, level: number): number {
  return wear && pick < wear.share ? Number((wear.amount[0] + (wear.amount[1] - wear.amount[0]) * level).toFixed(2)) : 0;
}

/** A wall as one structure; `wall` runs so that its open side is local +Z. Without earth heights it stands free. */
export function wallPlacement(id: string, name: string, wall: PadWall & Partial<StandingWall>, thickness = WALL_THICKNESS): GeneratedPlacement {
  const dx = wall.to[0] - wall.from[0];
  const dz = wall.to[1] - wall.from[1];
  const placement: LayoutPlacement & { id: string } = {
    id,
    role: "structure.retainingWall",
    name,
    position: [round((wall.from[0] + wall.to[0]) / 2), round(wall.bottom), round((wall.from[1] + wall.to[1]) / 2)],
    // Local X runs along the wall.
    rotation: [0, round((Math.atan2(-dz, dx) * 180) / Math.PI), 0],
    scale: [round(Math.hypot(dx, dz)), round(wall.top - wall.bottom), thickness],
  };
  return { assetId: wallAssetId(wall.fillTop, wall.fillDrop), placement };
}

/** A flight of steps as one structure, from its foot up along local +Z; null for one without a run. */
export function stairPlacement(id: string, name: string, stair: PadStair): GeneratedPlacement | null {
  const dx = stair.head[0] - stair.foot[0];
  const dz = stair.head[1] - stair.foot[1];
  const run = Math.hypot(dx, dz);
  if (run < 1e-6) return null;
  const placement: LayoutPlacement & { id: string } = {
    id,
    role: "structure.stairs",
    name,
    position: [round(stair.foot[0]), round(stair.low), round(stair.foot[1])],
    rotation: [0, round((Math.atan2(dx, dz) * 180) / Math.PI), 0],
    scale: [round(stair.width), round(stair.high - stair.low), round(run)],
  };
  return { assetId: STEPS_ASSET_ID, placement };
}

function round(value: number): number {
  return Number(value.toFixed(3));
}

function findPlacement(input: StageInput, id: string): GeneratedPlacement | null {
  for (const group of input.layout.instances) {
    const placement = group.placements.find((entry) => entry.id === id);
    if (placement) return { assetId: group.assetId, placement: structuredClone(placement) as LayoutPlacement & { id: string } };
  }
  return null;
}
