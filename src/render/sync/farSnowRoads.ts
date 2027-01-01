import { Box3, BufferAttribute, BufferGeometry, Mesh, Vector3, type Group } from "three/webgpu";
import type { Vec3 } from "../../core/index.ts";
import { snowCoverDepth } from "../../engine/environment/snowSurface.ts";
import { tagSceneSource } from "../../engine/perf/sceneCost.ts";
import type { FarSnowCell } from "../../engine/terrain/farSnowRoads.ts";
import type { SnowCorridor } from "../../engine/terrain/snowCorridor.ts";
import { corridorTexture } from "../materials/snowCorridor.ts";
import type { RoadSnowBindings } from "../materials/roadSnowFilm.ts";
import { BANK_START, ROAD_FRAME, ROAD_SHAPE, SURFACE_START } from "../materials/farSnowRoad.ts";
import type { SurfaceWeather } from "../materials/surfaceWeather.ts";
import type { SnowBindings } from "../materials/terrainSnowUse.ts";
import type { RenderBindingContext } from "./renderBinding.ts";

export interface FarSnowView {
  readonly maps: SnowBindings;
  readonly eye: Vector3;
  range(): number;
}

export function createFarSnowRoads(cells: FarSnowCell[], snow: RoadSnowBindings, origin: Vec3, parent: Group,
  view: FarSnowView, weather: SurfaceWeather, prepare: RenderBindingContext["prepare"], corridor: SnowCorridor | null = null) {
  const field = corridor && corridorTexture(corridor), { field: bound, area, grid, blank } = view.maps.corridor;
  const road = weather.farSnowRoad(snow);
  const meshes = cells.map(cell => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(cell.positions, 3));
    geometry.setAttribute("normal", new BufferAttribute(cell.normals, 3));
    geometry.setAttribute(ROAD_FRAME, new BufferAttribute(cell.frame, 4));
    geometry.setAttribute(ROAD_SHAPE, new BufferAttribute(cell.shape, 4));
    geometry.setIndex(new BufferAttribute(cell.indices, 1));
    const box = geometry.boundingBox = new Box3(new Vector3(cell.minX, cell.minY, cell.minZ), new Vector3(cell.maxX, cell.maxY, cell.maxZ));
    geometry.computeBoundingSphere();
    geometry.boundingSphere!.radius += 3;
    const mesh = new Mesh(geometry, road.material);
    mesh.name = road.material.name;
    mesh.position.set(...origin);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = -.5; // After the sky (-1), which would paint over it, before terrain and roads (0).
    mesh.raycast = () => {};
    mesh.userData.framing = false;
    tagSceneSource(mesh, "road");
    mesh.visible = false;
    parent.add(mesh);
    const start = cell.shape.some((v, i) => i % 4 === 2 && v > 0) ? BANK_START : SURFACE_START;
    return { mesh, box, start };
  });
  const warmup = new AbortController();
  let compiled: "no" | "waiting" | "yes" | "failed" = prepare ? "no" : "yes";
  const local = new Vector3();
  let visible = false;
  return {
    sync() {
      const input = weather.input;
      const amount = input?.settings.snowTraffic ?? 0;
      if (amount > 0 && compiled === "no") {
        compiled = "waiting";
        const sample = meshes[0]!.mesh.clone();
        sample.visible = true;
        prepare!([sample], warmup.signal).then(() => { compiled = "yes"; }, error => {
          compiled = "failed";
          if (!warmup.signal.aborted) console.warn("forge render: far snow roads unavailable", error);
        });
      }
      const range = view.range();
      const snowy = !!input && range > 0 && snowCoverDepth(input.state, input.settings.snowSpread) > 0;
      // The bare roads clear the terrain's patches even where nobody drives.
      road.far.on.value = Number(snowy);
      road.far.range.value = range;
      road.far.eye.value.copy(view.eye);
      grid.value.z = range;
      grid.value.w = 0;
      if (!snowy || !amount || compiled !== "yes" || !view.maps.active.value) {
        if (visible) for (const { mesh } of meshes) mesh.visible = false;
        visible = false;
        return;
      }
      visible = true;
      if (field && corridor) {
        bound.value = field;
        area.value.set(corridor.x, corridor.z, 1 / (corridor.width * corridor.texel), 1 / (corridor.height * corridor.texel));
        grid.value.w = 1;
      }
      road.amount.value = amount;
      const { freshSnow = 0, snowThaw = 0, snowAge = 0 } = input.state;
      road.weather.set(freshSnow, snowThaw, snowAge, input.settings.snowDirt ?? 1);
      local.copy(view.eye).sub(parent.position).sub(meshes[0]!.mesh.position);
      for (const { mesh, box: { min, max }, start } of meshes) {
        const x = Math.max(max.x - local.x, local.x - min.x), y = Math.max(max.y - local.y, local.y - min.y);
        const z = Math.max(max.z - local.z, local.z - min.z);
        mesh.visible = x * x + y * y + z * z > (range * start) ** 2;
      }
    },
    dispose() {
      warmup.abort();
      road.far.on.value = 0;
      if (field) {
        // The next set may already have bound its own.
        if (bound.value === field) { bound.value = blank; grid.value.w = 0; }
        field.dispose();
      }
      for (const { mesh } of meshes) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
      }
      road.material.dispose();
    },
  };
}
