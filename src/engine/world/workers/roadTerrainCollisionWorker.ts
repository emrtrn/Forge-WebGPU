import { riverRegions, type RiverGround } from "../../terrain/riverGround.ts";
import { type RoadGround } from "../../terrain/roadGround.ts";
import { roadRegions } from "../../terrain/roadRegions.ts";
import { createRoadTerrainCollision, type RoadTerrainPatch } from "../../terrain/roadTerrainCollision.ts";
import type { TerrainTileData, WorldTerrainDef } from "../../terrain/terrainTypes.ts";

export type RoadTerrainCollisionRequest =
  | { def: WorldTerrainDef; ground?: RoadGround | undefined; riverGround?: RiverGround | undefined }
  | { id: number; tile: Pick<TerrainTileData, "x" | "z" | "size" | "heights"> };
export type RoadTerrainCollisionResponse = { id: number; patches: RoadTerrainPatch[] } | { id: number; error: string };

const scope = globalThis as unknown as {
  addEventListener?(type: "message", listener: (event: { data: RoadTerrainCollisionRequest }) => void): void;
  postMessage(message: RoadTerrainCollisionResponse, transfer?: ArrayBuffer[]): void;
};
let collision: ReturnType<typeof createRoadTerrainCollision> | undefined;

scope.addEventListener?.("message", ({ data }) => {
  if ("def" in data) {
    collision = createRoadTerrainCollision(data.def, [
      ...riverRegions(data.def, data.riverGround), ...roadRegions(data.def, data.ground),
    ]);
    return;
  }
  try {
    if (!collision) throw new Error("Road terrain collision worker needs a terrain");
    const patches = collision.patches({ ...data.tile, layerCount: 0, weights: new Uint8Array() });
    scope.postMessage({ id: data.id, patches }, patches.map(patch => patch.primitive.heightfield!.heights.buffer as ArrayBuffer));
  } catch (error) {
    scope.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) });
  }
});
