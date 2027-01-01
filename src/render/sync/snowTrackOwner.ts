import * as THREE from "three/webgpu";
import { texture, uniform, uniformArray } from "three/tsl";
import { laneStripSteps, TRACK_SIZE, type LaneStrips, type SnowTrackMap, type SnowTrackTile } from "../../engine/environment/snowTrackMap.ts";
import { snowTileSteps, trackWorkspace } from "../../engine/environment/snowTrackTile.ts";
import type { RoadSnowGround, RoadTops } from "../../engine/terrain/roadTops.ts";
import type { SnowMouth } from "../../engine/terrain/snowTurns.ts";
import { corridorBindings } from "../materials/snowCorridor.ts";
import { DETAIL_LAYER, DIRT_LAYER, TILE_CAPACITY, WALK_LAYER } from "../materials/terrainSnowUse.ts";
import detailUrl from "../materials/snow-tracks.png?url";
import dirtUrl from "../materials/snow-dirt.png?url";
import walkUrl from "../materials/snow-walks.png?url";

const CAPACITY = TILE_CAPACITY;
const LAYER = TRACK_SIZE ** 2 * 4;
const BUDGET = 1.65; // Leave headroom for the final yield and publishing a completed layer.

const LEVELS = Math.log2(TRACK_SIZE) + 1;

function sampled<T extends THREE.Texture>(atlas: T, anisotropy: number): T {
  atlas.name = "terrain-snow-tracks";
  atlas.wrapS = atlas.wrapT = THREE.RepeatWrapping;
  atlas.magFilter = THREE.LinearFilter;
  atlas.minFilter = THREE.LinearMipMapLinearFilter;
  atlas.anisotropy = anisotropy;
  return atlas;
}

/** Its levels are made here, within the budget, and go up a layer at a time: three's own `generateMipmaps` draws every
 * level of every layer again for one new junction, 99 passes in the frame that shows it. */
function trackAtlas(layers: number, anisotropy: number) {
  const levels = Array.from({ length: LEVELS }, (_, i) => {
    const size = TRACK_SIZE >> i;
    return { data: new Uint8Array(size * size * 4 * layers), width: size, height: size };
  });
  const atlas = new THREE.CompressedArrayTexture(levels, TRACK_SIZE, TRACK_SIZE, layers, THREE.RGBAFormat as never, THREE.UnsignedByteType);
  return { atlas: sampled(atlas, anisotropy), levels };
}

/** The smaller levels of one layer from its first: the mean of each four texels. */
function* halve(levels: ReturnType<typeof trackAtlas>["levels"], layer: number): Generator<void, void> {
  for (let i = 1; i < levels.length; i++) {
    const { data: from, width } = levels[i - 1]!, { data: to, width: size } = levels[i]!;
    const row = width * 4, start = layer * width * row;
    let at = layer * size * size * 4;
    for (let y = 0; y < size; y++) {
      for (let a = start + 2 * y * row, end = a + row; a < end; a += 8) for (let c = 0; c < 4; c++) {
        to[at++] = (from[a + c]! + from[a + c + 4]! + from[a + c + row]! + from[a + c + row + 4]! + 2) >> 2;
      }
      if (y % 32 === 31) yield;
    }
  }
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
 * Only the 1x1 placeholder exists before snow. It is sampled like the atlas: with three's nearest filter the shader would load texels. TextureNode.sample shares its base. */
export class SnowTrackOwner {
  private readonly blank = sampled(new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1), 1);
  private readonly rects = Array.from({ length: CAPACITY }, () => new THREE.Vector4());
  readonly bindings = {
    atlas: texture(this.blank), rects: uniformArray(this.rects, "vec4"), active: uniform(0),
    corridor: corridorBindings(),
  };
  private tops: RoadTops | null = null;
  private strips: LaneStrips | undefined;
  private atlas: ReturnType<typeof trackAtlas> | undefined;
  private work: ReturnType<typeof trackWorkspace> | undefined;
  private slots: Slot[] = [];
  private pending?: SnowMouth | undefined;
  private job: Generator<void, void> | undefined;
  private wanted: Candidate[] = [];
  /** Null while they load. */
  private pictures: (Uint8ClampedArray | null)[] | null = null;
  private detailed = false;
  /** The job has queued an upload: the rest of it is for the next frame. */
  private wait = false;
  private x = NaN;
  private z = NaN;
  private ox = NaN;
  private oz = NaN;
  private ground: RoadSnowGround | null = null;
  private map: SnowTrackMap | null = null;
  private readonly anisotropy: number;

  constructor(anisotropy: number) {
    this.anisotropy = anisotropy;
    this.blank.needsUpdate = true;
  }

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
    if (tops && this.strips && this.detailed && this.ground) {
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

  /** `fill` writes the layer's first level. Whole layers only, so what is drawn never sees one half made. */
  private *layer(layer: number, fill: (out: Uint8Array) => void): Generator<void, void> {
    const { atlas, levels } = this.atlas!;
    fill(levels[0]!.data.subarray(layer * LAYER, (layer + 1) * LAYER));
    yield;
    yield* halve(levels, layer);
    // Once any layer is queued, three uploads only queued layers, even for a brand new texture.
    atlas.addLayerUpdate(layer);
    atlas.needsUpdate = true;
    this.bindings.atlas.value = atlas;
  }

  /** The strips and the pictures, a frame for each: together they are 7 MB. */
  private *prepareStrips(): Generator<void, void> {
    const strips = yield* laneStripSteps();
    this.atlas ??= trackAtlas(DIRT_LAYER + 1, this.anisotropy);
    yield;
    for (const [i, strip] of strips.entries()) {
      yield* this.layer(i, out => out.set(strip));
      this.wait = true;
      yield;
    }
    this.strips = strips;
  }

  private *preparePictures(images: readonly (Uint8ClampedArray | null)[]): Generator<void, void> {
    for (const [i, [, layer]] of pictures.entries()) {
      yield* this.layer(layer, out => {
        if (images[i]) return out.set(images[i]!);
        out.fill(layer === DIRT_LAYER ? 0 : 128);
        if (layer === DIRT_LAYER) for (let at = 2; at < out.length; at += 4) out[at] = 128;
      });
      this.wait = true;
      yield;
    }
    this.detailed = true;
    this.publish();
  }

  private loadPictures() {
    if (typeof OffscreenCanvas === "undefined") {
      this.pictures = pictures.map(() => null);
      return;
    }
    detail ??= Promise.all(pictures.map(([url]) => loadDetail(url)));
    void detail.then(images => { this.pictures = images; });
  }

  private *prepareTile(tops: RoadTops, mouth: SnowMouth): Generator<void, void> {
    const chunks = tops.chunksIn(mouth.at[0], mouth.at[2], 16.55);
    this.work ??= trackWorkspace();
    yield;
    const tile = yield* snowTileSteps(mouth, tops.mouths, chunks, tops.profiles, this.strips!, this.work);
    yield;
    let layer = 2;
    while (this.slots.some(s => s.layer === layer)) layer++;
    yield* this.layer(layer, out => out.set(tile.data));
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
      if (!this.strips) {
        this.loadPictures();
        this.job = this.prepareStrips();
      } else if (!this.detailed) {
        if (this.pictures) this.job = this.preparePictures(this.pictures);
      } else if (this.slots.length < this.wanted.length) {
        this.pending = this.wanted.find(c => !this.slots.some(s => s.tile.mouth === c.mouth))!.mouth;
        this.job = this.prepareTile(tops, this.pending);
      }
    }
    this.wait = false;
    while (this.job && !this.wait && performance.now() < deadline) {
      if (this.job.next().done) this.job = this.pending = undefined;
    }
  }

  dispose() {
    this.reset(null);
    this.bindings.atlas.value = this.blank;
    this.atlas?.atlas.dispose();
    this.blank.dispose();
    const { field, blank } = this.bindings.corridor;
    field.value = blank;
    blank.dispose();
    this.atlas = this.strips = this.work = undefined;
  }
}
