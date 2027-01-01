import * as TSLTyped from "three/tsl";
import type { Material } from "three/webgpu";
import { SNOW_TRAFFIC } from "../../engine/environment/snowTraffic.ts";
import type { SnowUseProfile } from "../../engine/terrain/snowUse.ts";
import { RAISED_SNOW_WHITE, type SurfaceCover } from "./surfaceCover.ts";
import { snowProfileTable } from "./terrainRegional.ts";
import { DETAIL_LAYER, DIRT_LAYER, snowTileCode, snowWear, trackGradients, trackWearNode, wheelLineNode, type SnowBindings } from "./terrainSnowUse.ts";
import { valueNoiseNode } from "./waterRipples.ts";

// Metres of snow where exposed asphalt starts giving way to tinted snow.
const FILM_START = .006;
// Metres where the raised terrain and far layer take over.
export const FILM_END = .012;
// Contrast of the grains in partial cover.
const GRAIN = 1.65;
// Size and share of the finer repeat of the crumbs.
const FINE = { size: .43, share: .35 };
// Grain size in metres while the traffic atlas is off.
const IDLE_GRAIN = .012;
// Extra cover and fade width in metres at the edge and between lanes.
const EDGE = { bonus: .12, width: .65 }, CENTRE = { bonus: .09, width: .55 };
// Extra cover on the sidewalk.
const WALK = .15;
// Share of the film cleared by wet tyres, slush and passing feet.
const CLEAR = { wet: .96, slush: .52, walk: .23 };
// Share of wet asphalt that takes the patch gloss.
const GLOSS = .38;
const MELT = {
  // Metres per clump repeat across and along a road, or in world space at a junction.
  size: [1.3, 4.7], world: 2.3,
  // Metres per lump of the noise that keeps the picture from repeating, and its share.
  lump: [.42, 1.5], lumps: .5,
  // Metres before the kerb over which snow lasts longer and longer, and past it. The hold of a shoulder nobody drives.
  edge: 1.7, walk: .35, shoulder: .3,
  // Clump range from a gap to the full ribbon.
  ribbon: [.12, .55],
  // Fraction of the kerb's hold between lanes.
  centre: .2,
  // Clump share of the grain and contrast at half cover.
  clump: .5, strength: 1.7,
  // Eroded cover from bare to opaque.
  white: [.15, .85],
  // Bare share where a thin or thick film starts opening, and where it clears.
  from: [.2, .5], to: .9,
  // Grain variation in the width of the opening.
  wobble: .24,
  // The asphalt takes the gloss. The remaining crumbs scatter the light.
  roughness: .7,
} as const;
export const THIN_TRACKS = {
  // Depth in metres at which wheel and foot colours are fully visible, where no film says how white the road is.
  colour: .005,
  // Metres of snow over which the variation disappears.
  fade: [.06, .15],
  // Metres per repeat and minimum filter footprint for broad streaks.
  size: 9, footprint: 3,
  // Fractional change of groove width and strength across the dirt picture's midtones.
  variation: .15, midtones: [.28, .65],
} as const;

type Node = any;
const { Fn, If, abs, cameraPosition, distance, float, floor, int, length, max, mix, positionWorld, select, smoothstep, struct,
  uint, uniformArray, vec2, vec3, vec4 } = TSLTyped as unknown as Record<string, Node>;

export const roadSnowBindings = (maps: SnowBindings, profiles: readonly SnowUseProfile[]) =>
  ({ maps, records: uniformArray(snowProfileTable(profiles), "vec4") });
export type RoadSnowBindings = ReturnType<typeof roadSnowBindings>;
// Material.copy sends userData through JSON. Keep the live nodes on the lifted source only.
export const roadSnowMaterials = new WeakMap<Material, RoadSnowBindings>();

const FilmPixel = struct({ track: "vec4", stain: "vec4", lump: "float", cover: "float", line: "float" }, "ForgeRoadFilm");

function meltClump(maps: SnowBindings, active: Node, use: Node, framed: Node, gradients: ReturnType<typeof trackGradients>, clump: Node) {
  const scale = vec2(...MELT.size);
  const project = (road: Node, world: Node) => select(framed, road.div(scale), world.div(MELT.world)).toVar();
  const uv = project(use.yz, positionWorld.xz);
  const lumps = valueNoiseNode(select(framed, use.yz.div(vec2(...MELT.lump)), positionWorld.xz.div(MELT.lump[0] * 1.7)));
  const dx = project(gradients.dx, gradients.px), dy = project(gradients.dy, gradients.py);
  If(active, () => {
    clump.assign(mix(maps.atlas.sample(uv).depth(int(DIRT_LAYER)).grad(dx, dy).r, lumps, MELT.lumps));
  }).Else(() => {
    const far = smoothstep(.5, 2, max(length(dx), length(dy)));
    clump.assign(mix(lumps, .5, far));
  });
}

export function roadSnowFilm({ maps, records }: RoadSnowBindings, use: Node, cover: SurfaceCover, paved?: Node) {
  const xz = positionWorld.xz, amount = cover.road.z, thaw = cover.road.w, traffic = abs(use.x);
  const pixel = Fn(() => {
    const gradients = trackGradients(use.yz, xz), { px, py } = gradients;
    const track = vec4(0, 0, 0, 1).toVar(), stain = vec4(0).toVar(), lump = float(.5).toVar();
    const alpha = cover.amount.x.toVar(), line = float(0).toVar();
    const partial = cover.amount.x.greaterThan(0).and(cover.amount.x.lessThan(1));
    const active = amount.greaterThan(0).and(maps.active.greaterThan(0)), melting = thaw.greaterThan(0);
    const lines = paved && cover.melt.y.greaterThan(0).and(paved.greaterThan(0)).and(maps.active.greaterThan(0));
    const code = uint(floor(use.w.add(.5))).toVar(), framed = code.mod(uint(2)).equal(uint(1));
    const frame = vec4(use.yz, traffic, select(framed, float(0), float(1)));
    // Share one junction lookup. Only the light read survives the last snow.
    const packed = uint(0).toVar();
    If(lines ? active.or(lines) : active, () => {
      packed.assign(code);
      If(distance(positionWorld, cameraPosition).lessThan(90), () => { packed.assign(snowTileCode(maps, code, xz)); });
    });
    if (lines) If(lines, () => { line.assign(wheelLineNode(maps, records, cover.road.x, frame, packed, xz, gradients)); });
    If(partial.or(amount.greaterThan(0)), () => {
      const clump = float(.5).toVar(), hold = float(0).toVar();
      If(melting.and(partial), () => { meltClump(maps, active, use, framed, gradients, clump); });
      const bonus = float(0).toVar(), sidewalk = float(0).toVar();
      If(framed, () => {
        const index = int(code).sub(int(3)), section = records.element(index), walks = records.element(index.add(int(1)));
        const a = abs(use.y), walk = select(use.y.lessThan(0), walks.xy, walks.zw);
        const edge = smoothstep(section.w.sub(EDGE.width), section.w, a).mul(EDGE.bonus);
        const centre = select(section.x.greaterThan(1), smoothstep(0, CENTRE.width, a).oneMinus(), float(0));
        sidewalk.assign(select(a.greaterThanEqual(walk.x).and(a.lessThanEqual(walk.y)), float(1), float(0)));
        bonus.assign(mix(max(edge, centre.mul(CENTRE.bonus)), WALK, sidewalk));
        If(melting.and(partial), () => {
          // Without a sidewalk the snow lasts towards the road's own edge.
          const bare = walk.x.lessThan(0), kerb = select(bare, section.w.add(MELT.edge * 1.3), walk.x).toVar();
          const inner = smoothstep(kerb.sub(MELT.edge), kerb, a).max(smoothstep(section.w.sub(.5), section.w, a).mul(MELT.shoulder));
          const outer = select(bare, float(1), smoothstep(walk.x, walk.x.add(MELT.walk), a).oneMinus());
          const ribbon = inner.mul(outer).sub(smoothstep(...MELT.ribbon, clump).oneMinus().mul(.6));
          hold.assign(max(ribbon, centre.mul(MELT.centre)));
        });
      });
      const both = vec2(1).toVar();
      If(partial, () => { both.assign(cover.roadCover(positionWorld, hold)); });
      const p = both.x, thick = cover.roadDepth(xz, both.y).toVar();
      const q = max(p, thick.div(FILM_END)).min(1).toVar();
      const grain = float(.5).toVar(), bare = float(0).toVar();
      If(active, () => {
        const crumbs = (size: number) => maps.atlas.sample(xz.div(size)).depth(int(DETAIL_LAYER)).grad(px.div(size), py.div(size)).g;
        const size = SNOW_TRAFFIC.crumbSize;
        If(partial.or(melting), () => { grain.assign(mix(crumbs(size), crumbs(size * FINE.size), FINE.share)); });
        const worn = trackWearNode(maps, records, amount, cover.roadWeather, float(1), thick, frame, packed, xz,
          vec3(0), vec3(0), { drawn: thick, thin: THIN_TRACKS, gradients, white: mix(p, q, thaw) });
        track.assign(worn.get("track"));
        bare.assign(worn.get("cut"));
        stain.assign(worn.get("stain"));
        lump.assign(worn.get("lump"));
      }).ElseIf(melting.or(p.greaterThan(0).and(p.lessThan(1))), () => {
        // No atlas at zero traffic. Fade subpixel grains to their mean.
        const far = smoothstep(IDLE_GRAIN * .5, IDLE_GRAIN * 2, max(length(px), length(py)));
        grain.assign(mix(valueNoiseNode(xz.div(IDLE_GRAIN)), .5, far));
      });
      const dust = p.add(grain.sub(.5).mul(GRAIN).add(bonus).mul(4).mul(p).mul(p.oneMinus()));
      const white = max(smoothstep(0, 1, dust), smoothstep(0, RAISED_SNOW_WHITE, thick)).toVar();
      If(melting, () => {
        // Noise vanishes at the handover. Open tracks inward from the terrain's cut even in deep snow.
        const rough = mix(grain, clump, MELT.clump);
        const melt = smoothstep(...MELT.white, q.add(rough.sub(.5).mul(MELT.strength * 4).mul(q).mul(q.oneMinus())));
        const from = mix(...MELT.from, q);
        const wobble = grain.sub(.5).mul(MELT.wobble).mul(bare.sub(from));
        const open = smoothstep(from, MELT.to, bare.add(wobble)).mul(thaw);
        white.assign(mix(white, melt, thaw).mul(open.oneMinus()));
      });
      const clear = track.z.mul(CLEAR.wet).add(track.y.mul(mix(CLEAR.slush, CLEAR.walk, sidewalk)));
      // Meltwater and slush can overlap.
      alpha.assign(white.mul(clear.min(1).mul(smoothstep(FILM_START, FILM_END, thick).oneMinus()).oneMinus()));
    });
    return FilmPixel(track, stain, lump, alpha, line);
  })();
  const wet = pixel.get("track").z;
  return { wear: snowWear(pixel, amount, traffic, MELT.roughness), wet, patch: wet.mul(GLOSS), line: pixel.get("line") };
}
