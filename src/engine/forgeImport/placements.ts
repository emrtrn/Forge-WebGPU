/**
 * Forge WebGL placements as actors of the new level format (architecture
 * §4.4, A1; plan 2b, user decisions 2026-11-12). Pure, and shared by the two
 * writers of converted content: World Builder (`worldbuilder/build/worldLevel`)
 * and the Forge WebGL importer (`forgeLevel`).
 *
 * - Every placement becomes a plain actor. A `shape:<type>` group (World
 *   Builder's placeholders, Add Actor primitives) gives a `forge.shape`
 *   component with the placement's colour, a model group a `forge.staticMesh`
 *   of that asset with the placement's colour as its tint and its material
 *   override (`materialSlot`, one Forge material for every slot) as the slot
 *   list the writer resolves. `forge.worldRole` carries the role and the
 *   World Builder stage that placed it.
 *   A `structure:` group (World Builder's walls and steps) gives a `forge.structure` of the placement's size.
 * - `castShadow` is the placement's own value, else the writer's default
 *   (the importer resolves Forge's level-wide `staticObjectsCastShadow`; user
 *   decision 2026-11-13). Receiving shadows is always on.
 * - A `marker:playerStart` placement becomes a persistent Player Start. Another marker is left
 *   out and counted.
 * - The transform is the placement's: position, Euler XYZ degrees (or the
 *   legacy `rotationYDeg`) as a quaternion, uniform or per-axis scale.
 * - The terrain is an actor with `forge.terrain`, kept in the persistent layer
 *   (`spatiallyLoaded: false`, larger than a cell), at the centre of its tile
 *   grid: the definition wins over an authored position, as in Forge.
 *
 * Engine code cannot import a feature (layers), so the component type tags
 * are written here as text; the writers normalise them against the registry,
 * which refuses an unknown one.
 */
import type { ActorDoc, ActorId, AssetId, ComponentMap, Transform } from "../../core/index.ts";
import type { LayoutPlacement } from "./placementSource.ts";
import { SHAPE_PRIMITIVE_TYPES } from "./primitiveIds.ts";
import type { WorldTerrainDef } from "../terrain/terrainTypes.ts";
import { stableHex } from "./ids.ts";
import { worldTerrainActorPosition } from "../terrain/worldTerrainActor.ts";
import { PAVING_SIZE } from "../procgen/structures/paving.ts";

export const STATIC_MESH_TAG = "forge.staticMesh@2";
export const SHAPE_TAG = "forge.shape@2";
export const WORLD_ROLE_TAG = "forge.worldRole@1";
export const TERRAIN_TAG = "forge.terrain@2";
export const PLANT_TAG = "forge.plant@1";
export const STRUCTURE_TAG = "forge.structure@1";
export const HEIGHT_FOG_TAG = "forge.heightFog@1";

export const SHAPE_PREFIX = "shape:";
/** A group of single plants: `plant:<family>#<prototype>` (World Builder's generated roles). */
export const PLANT_PREFIX = "plant:";
export const plantAssetId = (family: AssetId, prototype: number): string => `${PLANT_PREFIX}${family}#${prototype}`;
/**
 * A group of walls or steps made from their measures (`forge.structure`): `structure:wall#<fill below top>,<fill drop>`
 * and `structure:steps`; `structure:fence#<forge.fenceStyle>` and `structure:paving#<material>,<cap>` also use
 * the placement's local `points`. A placement's `scale` is its size in metres; its actor keeps a scale of 1.
 */
export const STRUCTURE_PREFIX = "structure:";
export const wallAssetId = (fillTop = 0, fillDrop = 0): string => `${STRUCTURE_PREFIX}wall#${fillTop},${fillDrop}`;
export const STEPS_ASSET_ID = `${STRUCTURE_PREFIX}steps`;
export const fenceAssetId = (style: string | null): string => `${STRUCTURE_PREFIX}fence${style ? `#${style}` : ""}`;
export const pavingAssetId = (material: string | null, cap: string | null): string => `${STRUCTURE_PREFIX}paving#${material ?? ""},${cap ?? ""}`;
export const MARKER_PREFIX = "marker:";
export const PLAYER_START_MARKER = "marker:playerStart";
export const PLAYER_START_NAME = "Player Start";

const IDENTITY_LOCAL: Transform = { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] };

/** One `instances` entry of a Forge level: an asset id and its placements. */
export interface PlacementGroup {
  readonly assetId: string;
  readonly placements: readonly LayoutPlacement[];
}

export interface PlacementActorsOptions {
  /** Actor id of a placement key: the placement's `id`, else `<keyPrefix><asset id>#<index>`. */
  readonly actorId: (key: string) => ActorId;
  /** Keeps the keys of id-less placements apart when one group is split over files (cells). */
  readonly keyPrefix?: string;
  /** The World Builder stage that placed a placement (by its id), if any. */
  readonly stageOf?: (placementId: string) => string | undefined;
  /** Mesh asset of a model group; null leaves the group out (counted in `skipped`). Default: the group's asset id. */
  readonly meshAsset?: (assetId: string) => string | null;
  /** `castShadow` of a placement that does not say. Default true (the component's default). */
  readonly castShadow?: boolean;
  /**
   * The slot list of a model placement's material override (`materialSlot`: a
   * material id) on the group's asset; null when it cannot be resolved (the
   * placement keeps the model's materials and is counted in `unresolvedMaterials`).
   * Without it a `materialSlot` is left alone (and counted).
   */
  readonly materials?: (materialId: string, assetId: string) => readonly string[] | null;
  /** Default material assets of `structure:` groups: stone bodies/surfaces and masonry trim. */
  readonly structureMaterials?: { readonly stone?: string; readonly masonry?: string };
}

export interface PlacementCounts {
  placements: number;
  placeholders: number;
  meshes: number;
  playerStarts: number;
}

export interface PlacementActors {
  readonly actors: ActorDoc[];
  readonly counts: PlacementCounts;
  /** Placements left out, by group asset id: an asset nothing resolves, a marker without a converter. */
  readonly skipped: Map<string, number>;
  /** Material overrides that did not resolve, by material id: how many placements. */
  readonly unresolvedMaterials: Map<string, number>;
}

export function emptyPlacementCounts(): PlacementCounts {
  return { placements: 0, placeholders: 0, meshes: 0, playerStarts: 0 };
}

function structureFields([kind, variant]: readonly string[], placement: LayoutPlacement, defaults: PlacementActorsOptions["structureMaterials"]) {
  const size = placementTransform(placement).s;
  if (kind === "fence") {
    return { kind, size, points: structuredClone(placement.points ?? []), fence: variant || null, wear: placement.wear ?? 0, material: null, capMaterial: null };
  }
  if (kind === "paving") {
    const [material, cap] = (variant ?? "").split(",");
    return { kind, size: placement.scale === undefined ? [...PAVING_SIZE] : size, points: structuredClone(placement.points ?? []),
      material: material || defaults?.stone || null, capMaterial: cap || defaults?.masonry || null };
  }
  const [fillTop, fillDrop] = (variant ?? "").split(",").map(Number);
  return { kind, size, ...(variant ? { fillTop, fillDrop: fillDrop ?? NaN } : {}),
    material: defaults?.stone ?? null, capMaterial: kind === "wall" ? defaults?.masonry ?? null : null };
}

/** Actors of placement groups, in group and placement order. Throws on a `shape:` group that is no primitive. */
export function placementGroupActors(groups: readonly PlacementGroup[], options: PlacementActorsOptions): PlacementActors {
  const actors: ActorDoc[] = [];
  const counts = emptyPlacementCounts();
  const skipped = new Map<string, number>();
  const unresolvedMaterials = new Map<string, number>();
  const skip = (assetId: string, count: number): void => {
    if (count > 0) skipped.set(assetId, (skipped.get(assetId) ?? 0) + count);
  };
  for (const group of groups) {
    const shape = group.assetId.startsWith(SHAPE_PREFIX) ? group.assetId.slice(SHAPE_PREFIX.length) : null;
    if (shape !== null && !(SHAPE_PRIMITIVE_TYPES as readonly string[]).includes(shape)) {
      throw new Error(`placement group ${group.assetId}: not a shape primitive`);
    }
    const marker = group.assetId.startsWith(MARKER_PREFIX);
    const plant = group.assetId.startsWith(PLANT_PREFIX) ? group.assetId.slice(PLANT_PREFIX.length).split("#") : null;
    if (marker && group.assetId !== PLAYER_START_MARKER) {
      skip(group.assetId, group.placements.length);
      continue;
    }
    const structure = group.assetId.startsWith(STRUCTURE_PREFIX) ? group.assetId.slice(STRUCTURE_PREFIX.length).split("#") : null;
    const generated = shape !== null || marker || plant !== null || structure !== null;
    const mesh = !generated ? (options.meshAsset ? options.meshAsset(group.assetId) : group.assetId) : null;
    if (!generated && mesh === null) {
      skip(group.assetId, group.placements.length);
      continue;
    }
    group.placements.forEach((placement, index) => {
      const ownKey = placement.id ?? `${group.assetId}#${index}`;
      const key = placement.id ?? `${options.keyPrefix ?? ""}${ownKey}`;
      if (marker) {
        actors.push(playerStartActor(options.actorId(key), placementTransform(placement)));
        counts.playerStarts += 1;
        return;
      }
      const collision = placement.collision !== false;
      const castShadow = placement.castShadow ?? options.castShadow ?? true;
      const color = placement.color === undefined ? {} : { color: placement.color.toLowerCase() };
      let materials: { materials?: string[] } = {};
      if (placement.materialSlot !== undefined && placement.materialSlot !== "") {
        // A shape has no material slots (its material is its colour): its override is counted, not kept.
        const slots = shape === null ? (options.materials?.(placement.materialSlot, group.assetId) ?? null) : null;
        if (slots === null) {
          unresolvedMaterials.set(placement.materialSlot, (unresolvedMaterials.get(placement.materialSlot) ?? 0) + 1);
        } else {
          materials = { materials: [...slots] };
        }
      }
      const components: ComponentMap = plant !== null
        ? {
          plant: {
            type: PLANT_TAG, parent: null, local: structuredClone(IDENTITY_LOCAL), family: plant[0]!, prototype: Number(plant[1] ?? 0),
            // Variety that stays with the placement: colour, wind phase, shedding.
            seed: Number.parseInt(stableHex(`plant/${key}`).slice(0, 8), 16), castShadow,
          },
        }
        : structure !== null ? {
          structure: {
            type: STRUCTURE_TAG, parent: null, local: structuredClone(IDENTITY_LOCAL), ...structureFields(structure, placement, options.structureMaterials),
            seed: Number.parseInt(stableHex(`structure/${key}`).slice(0, 8), 16), castShadow, collision,
          },
        }
        : shape !== null ? {
          shape: {
            type: SHAPE_TAG, parent: null, local: structuredClone(IDENTITY_LOCAL), primitive: shape, ...color, castShadow, collision,
          },
        }
        : {
          mesh: {
            type: STATIC_MESH_TAG, parent: null, local: structuredClone(IDENTITY_LOCAL), mesh: mesh!, ...materials, ...color, ...(placement.wear ? { wear: placement.wear } : {}), castShadow, collision,
          },
        };
      const stage = placement.id === undefined ? undefined : options.stageOf?.(placement.id);
      if (placement.role !== undefined || stage !== undefined) {
        components.role = { type: WORLD_ROLE_TAG, role: placement.role ?? "", stage: stage ?? "" };
      }
      actors.push({
        id: options.actorId(key),
        name: placement.name ?? placement.role ?? ownKey,
        class: null,
        parent: null,
        spatiallyLoaded: placement.spatiallyLoaded !== false,
        transform: structure === null ? placementTransform(placement) : { ...placementTransform(placement), s: [1, 1, 1] },
        components,
      });
      counts.placements += 1;
      if (shape !== null) counts.placeholders += 1;
      else if (plant === null && structure === null) counts.meshes += 1;
    });
  }
  return { actors, counts, skipped, unresolvedMaterials };
}

export function playerStartActor(id: ActorId, transform: Transform): ActorDoc {
  return {
    id, name: PLAYER_START_NAME, class: null, parent: null, spatiallyLoaded: false, transform,
    components: { playerStart: { type: "forge.playerStart@1", parent: null, local: structuredClone(IDENTITY_LOCAL) } },
  };
}

/** A terrain actor in the persistent layer, at the centre of its tile grid; `material` is Forge's Landscape material. */
export function terrainActor(
  id: ActorId,
  name: string,
  def: Pick<WorldTerrainDef, "tileQuads" | "spacing" | "tilesX" | "tilesZ" | "origin">,
  data: AssetId,
  material: AssetId | null = null,
): ActorDoc {
  return {
    id,
    name,
    class: null,
    parent: null,
    spatiallyLoaded: false,
    transform: { p: worldTerrainActorPosition(def), r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { terrain: { type: TERRAIN_TAG, parent: null, local: structuredClone(IDENTITY_LOCAL), data, material } },
  };
}

/** A placement's transform: Euler XYZ degrees (Forge's `rotation`, else `rotationYDeg`) as a quaternion. */
export function placementTransform(placement: LayoutPlacement): Transform {
  const [x, y, z] = placement.rotation ?? [0, placement.rotationYDeg ?? 0, 0];
  const scale = placement.scale ?? 1;
  return {
    p: [...placement.position],
    r: eulerXyzQuaternion(x, y, z),
    s: typeof scale === "number" ? [scale, scale, scale] : [...scale],
  };
}

/** Quaternion [x, y, z, w] of an XYZ-order Euler rotation in degrees (three.js order), 7 decimals. */
export function eulerXyzQuaternion(xDeg: number, yDeg: number, zDeg: number): [number, number, number, number] {
  const half = Math.PI / 360;
  const [c1, c2, c3] = [Math.cos(xDeg * half), Math.cos(yDeg * half), Math.cos(zDeg * half)];
  const [s1, s2, s3] = [Math.sin(xDeg * half), Math.sin(yDeg * half), Math.sin(zDeg * half)];
  const round = (value: number): number => {
    const rounded = Number(value.toFixed(7));
    return rounded === 0 ? 0 : rounded;
  };
  return [
    round(s1 * c2 * c3 + c1 * s2 * s3),
    round(c1 * s2 * c3 - s1 * c2 * s3),
    round(c1 * c2 * s3 + s1 * s2 * c3),
    round(c1 * c2 * c3 - s1 * s2 * s3),
  ];
}
