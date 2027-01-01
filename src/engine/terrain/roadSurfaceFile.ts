import { isId, type ActorId, type WorldActor } from "../../core/index.ts";
import { SHAPE_PRIMITIVE_SIZE } from "../forgeImport/primitiveIds.ts";
import { roadGroundSignature, type RoadBridgeDeck, type RoadGround } from "./roadGround.ts";
import type { WorldTerrainDef } from "./terrainTypes.ts";

export interface RoadDeckPlacement {
  readonly actor: ActorId;
  readonly revision: string;
  readonly deck: RoadBridgeDeck;
}

export interface RoadSurfaceFile {
  readonly version: 1;
  readonly ground: RoadGround;
  readonly layer: string;
  readonly globalRevision: string;
  readonly tileRevisions: Readonly<Record<string, string>>;
  /** Decks of a level whose splines do not name them; a road's own `deck` segments need no entry. */
  readonly bridges: readonly RoadDeckPlacement[];
}

/** An older level's deck is a root-level, horizontal World Builder cube. Its geometry is a terrain dependency. */
export function roadDeckPlacement(actor: Pick<WorldActor, "id" | "parent" | "transform" | "components">): RoadDeckPlacement | null {
  const { shape, role } = actor.components;
  if (actor.parent || role?.role !== "structure.bridge" || role.stage !== "roads" || shape?.primitive !== "cube") return null;
  const { p, r, s } = actor.transform;
  const local = shape.local as WorldActor["transform"] | undefined;
  if (shape.parent || !local || local.p.some(v => v !== 0) || local.s.some(v => v !== 1)
    || local.r[0] || local.r[1] || local.r[2] || Math.abs(local.r[3]) !== 1 || r[0] || r[2] || s.some(v => !(v > 0))) return null;
  const half = SHAPE_PRIMITIVE_SIZE / 2;
  return { actor: actor.id, revision: JSON.stringify([p, r, s]), deck: {
    center: [p[0], p[2]], direction: [1 - 2 * r[1] ** 2, -2 * r[1] * r[3]],
    halfLength: s[0] * half, halfWidth: s[2] * half, top: p[1] + s[1] * half,
  } };
}

export function encodeRoadSurfaceFile(file: RoadSurfaceFile): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(file));
}

const outline = (polygon: unknown): boolean => Array.isArray(polygon) && new Set(polygon.map(String)).size >= 3
  && polygon.every(at => Array.isArray(at) && at.length === 2 && at.every(Number.isFinite));

function invalid(): never { throw new Error("Road surface part does not match its terrain"); }

/** Validate the sparse storage and its references before the renderer constructs regions. */
export function decodeRoadSurfaceFile(bytes: Uint8Array, def: WorldTerrainDef): RoadSurfaceFile {
  const file = JSON.parse(new TextDecoder().decode(bytes)) as RoadSurfaceFile;
  const { ground, bridges, tileRevisions } = file ?? {};
  const revision = (value: unknown) => typeof value === "string" && /^[\da-f]{16}$/.test(value);
  if (file?.version !== 1 || !ground || !revision(file.globalRevision) || !def.layers.some(l => l.id === file.layer)
    || ground.signature !== roadGroundSignature(def) || !Array.isArray(ground.order) || !ground.order.length
    || !tileRevisions || Object.keys(tileRevisions).length !== def.tiles.length || def.tiles.some(t => !revision(tileRevisions[t.key]))) invalid();
  const ids = new Set(def.splines?.filter(s => s.coordinateSpace === "world").map(s => s.id));
  if (ground.order.some(id => !ids.delete(id))) invalid();
  const vertexCount = (def.tileQuads * def.tilesX + 1) * (def.tileQuads * def.tilesZ + 1);
  const index = (i: number) => Number.isInteger(i) && i >= 0 && i < vertexCount;
  const seen = new Set<number>();
  if (!Array.isArray(ground.changes) || ground.changes.length > vertexCount) invalid();
  for (const row of ground.changes) {
    if (!Array.isArray(row) || row.length !== def.layers.length + 2 || !index(row[0]) || seen.has(row[0]) || !Number.isFinite(row[1])
      || row.slice(2).some(w => !Number.isInteger(w) || Math.abs(w) > 255)) invalid();
    seen.add(row[0]);
  }
  if (ground.protectedVertices !== undefined) {
    if (!Array.isArray(ground.protectedVertices) || ground.protectedVertices.length > seen.size) invalid();
    for (const row of ground.protectedVertices) {
      if (!Array.isArray(row) || row.length !== 2 || !seen.delete(row[0]) || ![1, 2, 3].includes(row[1])) invalid();
    }
  }
  if (ground.areas !== undefined) {
    if (!Array.isArray(ground.areas)) invalid();
    const areaIds = new Set<string>();
    for (const area of ground.areas) {
      if (!area || typeof area.id !== "string" || !area.id || areaIds.has(area.id) || typeof area.layer !== "string"
        || !Number.isFinite(area.fade) || area.fade < 0 || !outline(area.polygon)) invalid();
      areaIds.add(area.id);
    }
  }
  if (ground.lawns !== undefined && (!Array.isArray(ground.lawns) || !ground.lawns.every(outline))) invalid();
  const deckIds = new Set<ActorId>();
  if (!Array.isArray(bridges)) invalid();
  for (const bridge of bridges) {
    const deck = bridge?.deck;
    if (!deck || !isId(bridge.actor, "actor") || deckIds.has(bridge.actor) || typeof bridge.revision !== "string"
      || !Array.isArray(deck.center) || deck.center.length !== 2 || !Array.isArray(deck.direction) || deck.direction.length !== 2
      || ![...deck.center, ...deck.direction, deck.top, deck.halfWidth, deck.halfLength].every(Number.isFinite)
      || Math.abs(Math.hypot(...deck.direction) - 1) > 1e-5 || !(deck.halfWidth > 0 && deck.halfLength > 0)) invalid();
    deckIds.add(bridge.actor);
  }
  return file;
}
