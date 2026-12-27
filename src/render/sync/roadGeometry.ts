import { buildRoadMeshes, type RoadMeshBuild, type RoadMeshModel } from "../../engine/terrain/roadMesh.ts";
import { buildRoadStructures, type RoadStructureBuild } from "../../engine/terrain/roadStructureMesh.ts";
import type { WorldTerrainDocument } from "../../engine/terrain/terrainLoader.ts";
import { terrainSplineMeshSource } from "../../engine/terrain/terrainSplineMeshes.ts";

export interface RoadGeometryJob {
  readonly terrain: WorldTerrainDocument;
  readonly models: ReadonlyMap<string, RoadMeshModel>;
  readonly cellSize: number;
  readonly physics: boolean;
}

export interface RoadGeometry {
  readonly visible: RoadMeshBuild;
  readonly collision: RoadMeshBuild;
  /** Walls, barriers and culverts; absent without any (PRI.10g). */
  readonly structures?: RoadStructureBuild;
}

/** The editor and Play share one build unless collision omits some segments. */
export function separateRoadCollision({ terrain, physics }: RoadGeometryJob): boolean {
  return physics && !!terrain.def.splines?.some((spline) => spline.segments.some((segment) => segment.mesh?.collision === false));
}

export function buildRoadGeometry(job: RoadGeometryJob): RoadGeometry {
  const { terrain, models, cellSize } = job;
  const source = terrainSplineMeshSource(terrain);
  const visible = buildRoadMeshes(source, models, { cellSize });
  // Three batches a cell: at the roads' own cell size their number alone cost 0.3 ms of CPU a frame in a mountain world.
  const structures = buildRoadStructures(source, { cellSize: 2 * cellSize, ownFill: !!terrain.def.roadStructures?.materials?.fill });
  return {
    visible, collision: separateRoadCollision(job) ? buildRoadMeshes(source, models, { cellSize, collisionOnly: true }) : visible,
    ...(structures ? { structures } : {}),
  };
}
