import { Box3, BufferAttribute, BufferGeometry, Mesh, Vector3, type Group } from "three/webgpu";
import type { Vec3 } from "../../core/index.ts";
import { snowCoverDepth } from "../../engine/environment/snowSurface.ts";
import { tagSceneSource } from "../../engine/perf/sceneCost.ts";
import type { FarSnowCell } from "../../engine/terrain/farSnowRoads.ts";
import type { SnowCorridor } from "../../engine/terrain/snowCorridor.ts";
import type { SnowOpenings } from "../../engine/terrain/snowOpenings.ts";
import { CORRIDOR_END, corridorTexture } from "../materials/snowCorridor.ts";
import type { RoadSnowBindings } from "../materials/roadSnowFilm.ts";
import { ROAD_FRAME, ROAD_SHAPE } from "../materials/farSnowRoad.ts";
import { GRID_FADE } from "../materials/terrainRegional.ts";
import type { SurfaceWeather } from "../materials/surfaceWeather.ts";
import type { SnowBindings } from "../materials/terrainSnowUse.ts";
import type { RenderBindingContext } from "./renderBinding.ts";

export interface FarSnowView {
  readonly maps: SnowBindings;
  readonly eye: Vector3;
  range(): number;
  openings?(): SnowOpenings | undefined;
}

/** The bank strip is baked before doors stream in. Its spare shape channel carries
 * the same world-space entrance mask as the near grid, including on a translated terrain. */
function bankOpenings({ shape, frame, positions }: FarSnowCell, openings: SnowOpenings | undefined, x: number, z: number) {
  const hit = { profile: 0, across: 0, along: 0 };
  let changed = false;
  for (let i = 0, v = 0; i < shape.length; i += 4, v += 3) {
    if (!shape[i + 2]) continue;
    hit.profile = Math.floor(shape[i]! / 2);
    hit.across = frame[i]!;
    hit.along = frame[i + 1]!;
    const gap = Math.fround(openings?.at(x + positions[v]!, z + positions[v + 2]!, hit) ?? 0);
    if (shape[i + 1] === gap) continue;
    shape[i + 1] = gap;
    changed = true;
  }
  return changed;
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
    const shape = new BufferAttribute(cell.shape, 4);
    geometry.setAttribute(ROAD_SHAPE, shape);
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
    return { mesh, box, cell, shape, openings: undefined as SnowOpenings | undefined };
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
      grid.value.z = 0;
      if (!snowy || !amount || compiled !== "yes" || !view.maps.active.value) {
        if (visible) for (const { mesh } of meshes) mesh.visible = false;
        visible = false;
        return;
      }
      visible = true;
      if (field && corridor) {
        bound.value = field;
        area.value.set(corridor.x, corridor.z, 1 / (corridor.width * corridor.texel), 1 / (corridor.height * corridor.texel));
        grid.value.z = 1;
      }
      road.amount.value = amount;
      const { freshSnow = 0, snowThaw = 0, snowAge = 0 } = input.state;
      road.weather.set(freshSnow, snowThaw, snowAge, input.settings.snowDirt ?? 1);
      local.copy(view.eye).sub(parent.position).sub(meshes[0]!.mesh.position);
      const openings = view.openings?.();
      for (const entry of meshes) {
        const { mesh, box, cell, shape } = entry, { min, max } = box;
        const x = Math.max(max.x - local.x, local.x - min.x), y = Math.max(max.y - local.y, local.y - min.y);
        const z = Math.max(max.z - local.z, local.z - min.z);
        mesh.visible = x * x + y * y + z * z > (range * GRID_FADE) ** 2;
        if (mesh.visible && entry.openings !== openings && box.distanceToPoint(local) < CORRIDOR_END[1]) {
          if (bankOpenings(cell, openings, origin[0] + parent.position.x, origin[2] + parent.position.z)) shape.needsUpdate = true;
          entry.openings = openings;
        }
      }
    },
    dispose() {
      warmup.abort();
      road.far.on.value = 0;
      if (field) {
        // The next set may already have bound its own.
        if (bound.value === field) { bound.value = blank; grid.value.z = 0; }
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
