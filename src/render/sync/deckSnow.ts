import { BufferAttribute, BufferGeometry, Mesh, type Group } from "three/webgpu";
import type { Vec3 } from "../../core/index.ts";
import { tagSceneSource } from "../../engine/perf/sceneCost.ts";
import { deckSnowGrid } from "../../engine/terrain/deckSnow.ts";
import type { RoadTops } from "../../engine/terrain/roadTops.ts";
import { DECK_FRAME, deckSnowMaterial } from "../materials/deckSnow.ts";
import type { RoadSnowBindings } from "../materials/roadSnowFilm.ts";
import type { RenderBindingContext } from "./renderBinding.ts";

/** One material per road set. Warm it with the roads, even if the level starts dry. */
export function createDeckSnow(tops: RoadTops, origin: Vec3, step: number, parent: Group,
  bindings: RoadSnowBindings, ctx: RenderBindingContext) {
  const { material, cover } = deckSnowMaterial(bindings, ctx.snowTextures);
  const meshes: Mesh[] = [];
  for (const deck of tops.decks ?? []) {
    const grid = deckSnowGrid(deck, tops, origin[1], step);
    if (!grid.indices.length) continue;
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(grid.positions, 3));
    geometry.setAttribute(DECK_FRAME, new BufferAttribute(grid.frames, 4));
    geometry.setIndex(new BufferAttribute(grid.indices, 1));
    geometry.computeBoundingSphere();
    geometry.boundingSphere!.radius += 3;
    const mesh = new Mesh(geometry, material);
    mesh.name = material.name;
    mesh.position.set(...origin);
    mesh.receiveShadow = true;
    mesh.raycast = () => {};
    mesh.userData.framing = false;
    mesh.userData.snowDeck = deck.id;
    tagSceneSource(mesh, "road");
    mesh.visible = false;
    parent.add(mesh);
    meshes.push(mesh);
  }
  const warmup = new AbortController();
  let ready = !ctx.prepare;
  if (ctx.prepare && meshes.length) {
    const copy = meshes[0]!.clone();
    copy.visible = true;
    ctx.prepare([copy], warmup.signal).then(() => { ready = true; }, error => {
      if (!warmup.signal.aborted) console.warn("forge render: bridge snow unavailable", error);
    });
  }
  return {
    sync() {
      cover.update(ctx.surfaceWeather?.input ?? null);
      for (const mesh of meshes) mesh.visible = ready && cover.depth.value > 0;
    },
    dispose() {
      warmup.abort();
      for (const mesh of meshes) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
      }
      material.dispose();
    },
  };
}
