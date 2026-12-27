// The bridges on a terrain's roads (PRI.10f): the models of `WorldTerrainDef.roadStructures.bridges`, laid out along
// the splines' `deck` segments and drawn as rigid pieces of the road set (roadMeshes.ts), which rebuilds and frees them
// with the roads. The road's own mesh runs over them and stays the surface that wheels meet.
import { Box3, Matrix4, Sphere } from "three/webgpu";
import type { ActorId } from "../../core/index.ts";
import { bridgeColliders, type BridgeCollider, type PartCollision } from "../../engine/terrain/bridgeCollision.ts";
import { bridgeFrame, bridgeLayout, bridgePartMatrix, bridgeRuns } from "../../engine/terrain/bridgeLayout.ts";
import type { ForgeLandscapeSpline } from "../../engine/terrain/landscape.ts";
import type { BridgePart, BridgeStyle, RoadStructureSet } from "../../engine/terrain/roadStructureSet.ts";
import { modelParts } from "../resources/modelParts.ts";
import type { ModelTemplate } from "../resources/worldResources.ts";
import type { InstanceBatch, InstancePart } from "./instanceBatches.ts";

export interface RoadBridgeTools {
  /** A cached model and the materials of its slots; the caller holds their uses. */
  model(assetId: string): Promise<{ template: ModelTemplate; materials: Parameters<typeof modelParts>[1] }>;
  batch(label: string): InstanceBatch;
  /** A model's prepared collision; null without physics. */
  readonly collisionOf: ((assetId: string) => PartCollision | null) | null;
  /** Side of the grid cell whose bridges share their batches, metres. */
  readonly cellSize: number;
  readonly problems: string[];
}

export interface RoadBridges {
  readonly colliders: readonly BridgeCollider[];
  readonly pieces: number;
  readonly triangles: number;
  /** Makes the batches, into `batches`; `centre` is the terrain's. */
  draw(batches: InstanceBatch[], centre: Matrix4, actor: ActorId): void;
}

const isRail = (part: BridgePart): boolean => part === "Rail" || part === "RailEnd";

export async function loadRoadBridges(splines: readonly ForgeLandscapeSpline[], structures: RoadStructureSet | undefined, tools: RoadBridgeTools): Promise<RoadBridges> {
  const styles = structures?.bridges ?? {};
  const bridges = bridgeRuns(splines, styles).flatMap((run) => {
    const parts = bridgeLayout(run.style, run.width, bridgeFrame(run).length);
    if (!parts.length) tools.problems.push(`A ${run.style} bridge has no room for its parts (${run.width} m wide)`);
    return parts.length ? [{ run, parts }] : [];
  });
  const assetOf = (style: BridgeStyle, part: BridgePart): string => styles[style]![part];
  const models = new Map<string, { parts: InstancePart[]; box: Box3 }>();
  await Promise.all([...new Set(bridges.flatMap(({ run, parts }) => parts.map(({ part }) => assetOf(run.style, part))))].map(async (id) => {
    try {
      const { template, materials } = await tools.model(id);
      models.set(id, { parts: modelParts(template, materials), box: new Box3().setFromObject(template.scene) });
    } catch (error) {
      tools.problems.push(`Model ${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }));
  let triangles = 0;
  for (const { run, parts } of bridges) for (const { part } of parts) {
    for (const { geometry } of models.get(assetOf(run.style, part))?.parts ?? []) triangles += (geometry.index?.count ?? geometry.attributes.position!.count) / 3;
  }
  return {
    colliders: tools.collisionOf ? bridges.flatMap(({ run, parts }) => bridgeColliders(run, parts, (part) => tools.collisionOf!(assetOf(run.style, part)))) : [],
    pieces: bridges.reduce((sum, { parts }) => sum + parts.length, 0), triangles,
    draw(batches, centre, actor) {
      const groups = new Map<string, { assetId: string; matrices: Matrix4[]; reach: number }>();
      for (const { run, parts } of bridges) {
        const frame = bridgeFrame(run), cell = [frame.centre[0], frame.centre[2]].map((v) => Math.floor(v / tools.cellSize)).join("_");
        for (const placement of parts) {
          const assetId = assetOf(run.style, placement.part), key = `${assetId}|${cell}`;
          if (!models.has(assetId)) continue;
          let group = groups.get(key);
          if (!group) groups.set(key, (group = { assetId, matrices: [], reach: 0 }));
          group.matrices.push(new Matrix4().fromArray(bridgePartMatrix(frame, placement)).premultiply(centre));
          // What carries the road is seen as one bridge, however short its bays; only the railing fades out before it.
          if (!isRail(placement.part)) group.reach = Math.max(group.reach, frame.length / 2);
        }
      }
      for (const [key, { assetId, matrices, reach }] of groups) {
        const { parts, box } = models.get(assetId)!, radius = box.getBoundingSphere(new Sphere()).radius;
        const pieces = tools.batch(`bridge ${key}`);
        batches.push(pieces);
        pieces.setParts(parts, Math.max(radius, reach), radius, box);
        matrices.forEach((matrix, index) => pieces.set(String(index), matrix, null, actor));
      }
    },
  };
}
