import * as THREE from "three/webgpu";
import { texture, uniform, uniformArray } from "three/tsl";
import { laneStripSteps, TRACK_SIZE, type LaneStrips, type SnowTrackMap, type SnowTrackTile } from "../../engine/environment/snowTrackMap.ts";
import { snowTileSteps, trackWorkspace } from "../../engine/environment/snowTrackTile.ts";
import type { RoadSnowGround, RoadTops } from "../../engine/terrain/roadTops.ts";
import type { SnowMouth } from "../../engine/terrain/snowTurns.ts";
import { DETAIL_LAYER, DIRT_LAYER, TILE_CAPACITY, WALK_LAYER } from "../materials/terrainSnowUse.ts";
import detailUrl from "../materials/snow-tracks.png?url";
import dirtUrl from "../materials/snow-dirt.png?url";
import walkUrl from "../materials/snow-walks.png?url";

const CAPACITY = TILE_CAPACITY;
const LAYER = TRACK_SIZE ** 2 * 4;
const BUDGET = 1.65; // Leave headroom for the final yield and publishing a completed layer.

function array(data: Uint8Array<ArrayBuffer>, size: number, layers: number, anisotropy: number) {
  const atlas = new THREE.DataArrayTexture(data, size, size, layers);
  atlas.name = "terrain-snow-tracks";
  atlas.wrapS = atlas.wrapT = THREE.RepeatWrapping;
  atlas.magFilter = THREE.LinearFilter;
  atlas.minFilter = THREE.LinearMipMapLinearFilter;
  atlas.anisotropy = anisotropy;
  atlas.generateMipmaps = true;
  atlas.needsUpdate = true;
  return atlas;
}

// Tyre detail (Codex image generation, 2026-12-30) and tools/snow/{walkPrints,dirtPicture}.ts.
const pictures = [[detailUrl, DETAIL_LAYER], [walkUrl, WALK_LAYER], [dirtUrl, DIRT_LAYER]] as const;
let detail: Promise<(Uint8ClampedArray | null)[]> | undefined;
async function loadDetail(url: string) {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: "none" });
    const context = new OffscreenCanvas(TRACK_SIZE, TRACK_SIZE).getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return context.getImageData(0, 0, TRACK_SIZE, TRACK_SIZE).data;
  } catch (error) {
    console.warn("forge render: missing snow detail", url, error);
    return null;
  }
}

interface Slot { tile: SnowTrackTile; layer: number }
interface Candidate { mouth: SnowMouth; score: number }

/** One lifetime per view. The graph needs a valid array binding even on bare ground.
 * Only the 1x1 placeholder exists before snow. TextureNode.sample shares its base. */
export class SnowTrackOwner {
  private readonly blank = array(new Uint8Array(4), 1, 1, 1);
  private readonly rects = Array.from({ length: CAPACITY }, () => new THREE.Vector4());
  readonly bindings = {
    atlas: texture(this.blank), rects: uniformArray(this.rects, "vec4"), active: uniform(0),
  };
  private tops: RoadTops | null = null;
  private strips: LaneStrips | undefined;
  private atlas: THREE.DataArrayTexture | undefined;
  private work: ReturnType<typeof trackWorkspace> | undefined;
  private slots: Slot[] = [];
  private pending?: SnowMouth | undefined;
  private job: Generator<void, void> | undefined;
  private wanted: Candidate[] = [];
  private detailed = false;
  private x = NaN;
  private z = NaN;
  private ox = NaN;
  private oz = NaN;
  private ground: RoadSnowGround | null = null;
  private map: SnowTrackMap | null = null;
  private readonly anisotropy: number;

  constructor(anisotropy: number) { this.anisotropy = anisotropy; }

  get ready() { return !!this.map && this.detailed && this.slots.length === this.wanted.length; }

  reset(tops: RoadTops | null) {
    if (this.ground) this.ground.tracks = null;
    this.ground = null;
    this.tops = tops;
    this.slots.length = this.wanted.length = 0;
    this.pending = this.job = undefined;
    this.x = NaN;
    this.publish();
  }

  private publish() {
    const tops = this.tops;
    for (const r of this.rects) r.set(0, 0, 0, 0);
    this.map = null;
    if (tops && this.strips && this.ground) {
      this.ox = tops.originX;
      this.oz = tops.originZ;
      const tiles = this.slots.map(({ tile, layer }, i) => {
        const x = tile.x + this.ox, z = tile.z + this.oz;
        this.rects[i]!.set(x, z, layer, 16);
        return { ...tile, x, z };
      });
      this.map = { strips: this.strips, tiles };
    }
    this.bindings.active.value = this.map ? 1 : 0;
    if (this.ground) this.ground.tracks = this.map;
  }

  private select(tops: RoadTops, x: number, z: number) {
    this.x = x;
    this.z = z;
    const wanted = this.wanted;
    wanted.length = 0;
    for (const mouth of tops.mouths) {
      const d = Math.hypot(mouth.at[0] - x, mouth.at[2] - z);
      const retained = this.pending === mouth || this.slots.some(s => s.tile.mouth === mouth);
      if (d <= (retained ? 68 : 64)) wanted.push({ mouth, score: d - (retained ? 4 : 0) });
    }
    wanted.sort((a, b) => a.score - b.score);
    if (wanted.length > CAPACITY) wanted.length = CAPACITY;
    if (this.pending && !wanted.some(c => c.mouth === this.pending)) this.pending = this.job = undefined;
    const before = this.slots.length;
    this.slots = this.slots.filter(s => wanted.some(c => c.mouth === s.tile.mouth));
    if (before !== this.slots.length || tops.originX !== this.ox || tops.originZ !== this.oz) this.publish();
  }

  private *prepareStrips(): Generator<void, void> {
    const strips = yield* laneStripSteps();
    const bytes = new Uint8Array((DIRT_LAYER + 1) * LAYER).fill(128, DETAIL_LAYER * LAYER, DIRT_LAYER * LAYER);
    for (let i = DIRT_LAYER * LAYER + 2; i < bytes.length; i += 4) bytes[i] = 128;
    yield;
    bytes.set(strips[0]);
    yield;
    bytes.set(strips[1], LAYER);
    yield;
    this.atlas = array(bytes, TRACK_SIZE, DIRT_LAYER + 1, this.anisotropy);
    // A detail image or junction can finish before Play's first draw. Once any layer
    // is queued, three uploads only queued layers, even for a brand new texture.
    this.atlas.addLayerUpdate(0);
    this.atlas.addLayerUpdate(1);
    for (const [, layer] of pictures) this.atlas.addLayerUpdate(layer);
    this.addDetail(this.atlas);
    this.bindings.atlas.value = this.atlas;
    this.strips = strips;
    this.publish();
  }

  private addDetail(atlas: THREE.DataArrayTexture) {
    if (typeof OffscreenCanvas === "undefined") {
      this.detailed = true;
      return;
    }
    detail ??= Promise.all(pictures.map(([url]) => loadDetail(url)));
    void detail.then(images => {
      if (this.atlas !== atlas) return;
      images.forEach((pixels, i) => {
        if (!pixels) return;
        const layer = pictures[i]![1];
        (atlas.image.data as Uint8Array).set(pixels, layer * LAYER);
        atlas.addLayerUpdate(layer);
        atlas.needsUpdate = true;
      });
      this.detailed = true;
    });
  }

  private *prepareTile(tops: RoadTops, mouth: SnowMouth): Generator<void, void> {
    const chunks = tops.chunksIn(mouth.at[0], mouth.at[2], 16.55);
    this.work ??= trackWorkspace();
    yield;
    const tile = yield* snowTileSteps(mouth, tops.mouths, chunks, tops.profiles, this.strips!, this.work);
    yield;
    let layer = 2;
    while (this.slots.some(s => s.layer === layer)) layer++;
    const atlas = this.atlas!;
    (atlas.image.data as Uint8Array).set(tile.data, layer * LAYER);
    atlas.addLayerUpdate(layer);
    atlas.needsUpdate = true;
    this.slots.push({ tile, layer });
    this.publish();
  }

  update(ground: RoadSnowGround | null, enabled: boolean, wx: number, wz: number) {
    const tops = ground?.tops;
    if (!enabled || !tops || !ground || (tops.profiles.length < 2 && (!ground.paths || ground.paths.empty))) {
      if (this.ground) {
        this.ground.tracks = null;
        this.ground = null;
        this.bindings.active.value = 0;
      }
      return;
    }
    if (tops !== this.tops) this.reset(tops);
    const deadline = performance.now() + BUDGET;
    if (ground !== this.ground) {
      if (this.ground) this.ground.tracks = null;
      this.ground = ground;
      this.publish();
    }
    const x = wx - tops.originX, z = wz - tops.originZ;
    if (this.x !== x || this.z !== z || this.ox !== tops.originX || this.oz !== tops.originZ) this.select(tops, x, z);
    if (!this.job) {
      if (!this.strips) this.job = this.prepareStrips();
      else if (this.slots.length < this.wanted.length) {
        this.pending = this.wanted.find(c => !this.slots.some(s => s.tile.mouth === c.mouth))!.mouth;
        this.job = this.prepareTile(tops, this.pending);
      }
    }
    while (this.job && performance.now() < deadline) {
      if (this.job.next().done) this.job = this.pending = undefined;
    }
  }

  dispose() {
    this.reset(null);
    this.bindings.atlas.value = this.blank;
    this.atlas?.dispose();
    this.blank.dispose();
    this.atlas = this.strips = this.work = undefined;
  }
}
