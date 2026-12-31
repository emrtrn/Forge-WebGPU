import * as TSLTyped from "three/tsl";
import type { Material } from "three/webgpu";
import { SNOW_TRAFFIC } from "../../engine/environment/snowTraffic.ts";
import type { SnowUseProfile } from "../../engine/terrain/snowUse.ts";
import { RAISED_SNOW_WHITE, type SurfaceCover } from "./surfaceCover.ts";
import { snowProfileTable } from "./terrainRegional.ts";
import { DETAIL_LAYER, snowTileCode, snowWear, trackGradients, trackWearNode, type SnowBindings } from "./terrainSnowUse.ts";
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

const FilmPixel = struct({ track: "vec4", stain: "vec4", lump: "float", cover: "float" }, "ForgeRoadFilm");

export function roadSnowFilm({ maps, records }: RoadSnowBindings, use: Node, cover: SurfaceCover) {
  const xz = positionWorld.xz, amount = cover.road.z, traffic = abs(use.x);
  const pixel = Fn(() => {
    const gradients = trackGradients(use.yz, xz), { px, py } = gradients;
    const track = vec4(0, 0, 0, 1).toVar(), stain = vec4(0).toVar(), lump = float(.5).toVar();
    const alpha = cover.amount.x.toVar();
    const partial = cover.amount.x.greaterThan(0).and(cover.amount.x.lessThan(1));
    If(partial.or(amount.greaterThan(0)), () => {
      const both = vec2(1).toVar();
      If(cover.amount.x.lessThan(1), () => { both.assign(cover.roadCover(positionWorld)); });
      const p = both.x, thick = cover.roadDepth(xz, both.y).toVar();
      const code = uint(floor(use.w.add(.5))).toVar(), framed = code.mod(uint(2)).equal(uint(1));
      const bonus = float(0).toVar(), sidewalk = float(0).toVar();
      If(framed, () => {
        const index = int(code).sub(int(3)), section = records.element(index), walks = records.element(index.add(int(1)));
        const a = abs(use.y), walk = select(use.y.lessThan(0), walks.xy, walks.zw);
        const edge = smoothstep(section.w.sub(EDGE.width), section.w, a).mul(EDGE.bonus);
        const centre = smoothstep(0, CENTRE.width, a).oneMinus().mul(CENTRE.bonus);
        sidewalk.assign(select(a.greaterThanEqual(walk.x).and(a.lessThanEqual(walk.y)), float(1), float(0)));
        bonus.assign(mix(max(edge, select(section.x.greaterThan(1), centre, float(0))), WALK, sidewalk));
      });
      const grain = float(.5).toVar();
      If(amount.greaterThan(0).and(maps.active.greaterThan(0)), () => {
        const crumbs = (size: number) => maps.atlas.sample(xz.div(size)).depth(int(DETAIL_LAYER)).grad(px.div(size), py.div(size)).g;
        const size = SNOW_TRAFFIC.crumbSize;
        If(partial, () => { grain.assign(mix(crumbs(size), crumbs(size * FINE.size), FINE.share)); });
        const packed = uint(0).toVar();
        packed.assign(code);
        If(distance(positionWorld, cameraPosition).lessThan(90), () => { packed.assign(snowTileCode(maps, code, xz)); });
        const frame = vec4(use.yz, traffic, select(framed, float(0), float(1)));
        const worn = trackWearNode(maps, records, amount, cover.roadWeather, float(1), thick, frame, packed, xz,
          vec3(0), vec3(0), { drawn: thick, thin: THIN_TRACKS, gradients, white: p });
        track.assign(worn.get("track"));
        stain.assign(worn.get("stain"));
        lump.assign(worn.get("lump"));
      }).ElseIf(p.greaterThan(0).and(p.lessThan(1)), () => {
        // No atlas at zero traffic. Fade subpixel grains to their mean.
        const far = smoothstep(IDLE_GRAIN * .5, IDLE_GRAIN * 2, max(length(px), length(py)));
        grain.assign(mix(valueNoiseNode(xz.div(IDLE_GRAIN)), .5, far));
      });
      const dust = p.add(grain.sub(.5).mul(GRAIN).add(bonus).mul(4).mul(p).mul(p.oneMinus()));
      const white = max(smoothstep(0, 1, dust), smoothstep(0, RAISED_SNOW_WHITE, thick));
      const clear = track.z.mul(CLEAR.wet).add(track.y.mul(mix(CLEAR.slush, CLEAR.walk, sidewalk)));
      alpha.assign(white.mul(clear.mul(smoothstep(FILM_START, FILM_END, thick).oneMinus()).oneMinus()));
    });
    return FilmPixel(track, stain, lump, alpha);
  })();
  const wet = pixel.get("track").z;
  return { wear: snowWear(pixel, amount, traffic), wet, patch: wet.mul(GLOSS) };
}
