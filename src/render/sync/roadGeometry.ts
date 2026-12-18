import { buildRoadMeshes, type RoadMeshBuild, type RoadMeshModel } from "../../engine/terrain/roadMesh.ts";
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
}

/** The editor and Play share one build unless collision omits some segments. */
export function separateRoadCollision({ terrain, physics }: RoadGeometryJob): boolean {
  return physics && !!terrain.def.splines?.some((spline) => spline.segments.some((segment) => segment.mesh?.collision === false));
}

export function buildRoadGeometry(job: RoadGeometryJob): RoadGeometry {
  const { terrain, models, cellSize } = job;
  const source = terrainSplineMeshSource(terrain);
  const visible = buildRoadMeshes(source, models, { cellSize });
  return { visible, collision: separateRoadCollision(job) ? buildRoadMeshes(source, models, { cellSize, collisionOnly: true }) : visible };
}
