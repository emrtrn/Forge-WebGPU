// The snow shell of a static model (KAR-04; geometry: engine/environment/snowCap.ts, who draws it: sync/snowCaps.ts).
//
// - Each vertex stands on the model and rises by the snow there: the same depth, drifts, patches and slopes as the
//   ground's and the surface's white (surfaceCover.ts `staticRise`), at most `SNOW_CAP_MAX_DEPTH` and `limit`.
// - Shelter is read around the vertex, not at it: a roof thins the snow over the last metre before its edge, tall
//   walls get a hollow at their foot, and what is thin or low (a rail, a step) leaves no mark. A single reading made
//   teeth as wide as the shell's triangles, some of them through the wall.
// - Thin snow starts a little under the surface, as it does on a road (snowSurface.ts `roadSnowOffset`): where there is
//   none the shell is hidden in the model, and it comes out where the surface under it is already white.
// - An edge is a quarter circle, and its normal that circle's: screen space light (SSGI) darkens an edge whose normals
//   and triangles disagree. Not where the next surface goes on at the same
//   height, such as two floor pieces side by side or a wall.
// - The normal is the raised surface's own: the depth is read again half a metre along X and Z.
// - Far off, and where a small model goes itself (`snowCapEnd`), the shell sinks back in and only the white stays.
//
// Vertices are placed in the world here from the instance rows; the meshes stay at the origin.

import { Vector3, type Material, type MeshStandardNodeMaterial, type NodeMaterial } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { ROAD_SNOW_CLEARANCE, ROAD_SNOW_FULL_LIFT_DEPTH, SNOW_DRIFT_DEPTH_SHARE } from "../../engine/environment/snowSurface.ts";
import { SNOW_CAP_MAX_DEPTH, SNOW_CAP_REACH, SNOW_CAP_SIDE } from "../../engine/environment/snowCap.ts";
import { COVER_SOFTNESS } from "../../engine/environment/precipitationCover.ts";
import { placedPosition } from "./displacement.ts";
import type { SnowMaterialSampling, StaticSurfaceWater, SurfaceCover, SurfaceResponseNodes } from "./surfaceCover.ts";
import type { WeatherHook } from "./surfaceWeather.ts";

type Node = any;
const TSL = TSLTyped as unknown as Record<string, any>;

/** Metres from the camera where a shell starts to sink, and where it is gone; the far precipitation cover reaches 109 m. */
export const SNOW_CAP_RANGE = 100;
const FADE_START = 0.7;
/** How far the side leans out: metres at most, and share of the depth. */
const LEAN = [0.04, 0.12] as const;
/** The edge's radius: metres at most, share of the depth, and share of `limit` (1.5 times a long footing's width). */
const RADIUS = [0.18, 0.6, 0.27] as const;
/** The skirt's foot lies this far inside the model where it goes on; at a free edge it hangs over it by `LIP` (m). */
const INSET = 0.02;
const LIP = 0.012;
/** The surface goes on when there is one this far out, at most `STEP` lower (m). */
const NEXT = 0.3;
const STEP = 0.1;
/** Shelter is read at eight points this far away (m), from `ABOVE` plus `RISING` a metre over the surface. */
const AROUND = 1;
const ABOVE = 0.2;
const RISING = 1.2;
/** What stands right on the surface (a thin roof on its wall) is found this close over it (m), more on a slope: the far map's texels are 25 cm. */
const ON_IT = [0.04, 0.15] as const;
/** Open share of the readings at which snow begins to lie, and lies whole. */
const OPEN = [0.6, 1] as const;
/** Metres between the depths the normal is made of. */
const NORMAL_STEP = 0.5;

/** Vertex attributes: `normal` and position as usual, outward xyz + ring, accept + limit. */
export const SNOW_CAP_EDGE = "snowCapEdge";
export const SNOW_CAP_HOLD = "snowCapHold";
/** Instance attributes: the world matrix's rows, and the distance the shell is gone at. */
export const SNOW_CAP_ROWS = ["snowCapX", "snowCapY", "snowCapZ"] as const;
export const SNOW_CAP_END = "snowCapEnd";

export interface SnowCapMaterial {
  readonly material: Material;
  readonly hook: WeatherHook;
  /** Where the shells sink from: the main camera, for shadow and reflection cameras too. */
  readonly eye: Vector3;
}

export function createSnowCapMaterial(Base: new () => NodeMaterial, cover: SurfaceCover,
  snowAt?: (xz: Node) => SnowMaterialSampling | undefined, water?: StaticSurfaceWater): SnowCapMaterial {
  const { Fn, If, attribute, cameraPosition, cos, dot, float, length, max, min, mix, normalize, positionGeometry, normalGeometry, positionWorld, select, sin, smoothstep, transformNormalToView, uniform, varyingProperty, vec2, vec3, vec4 } = TSL;
  const eye = new Vector3();
  const from = uniform(eye);
  const up = varyingProperty("vec3", "vSnowCapNormal"), grainAt = varyingProperty("vec2", "vSnowCapGrain");

  const position = Fn(() => {
    const rows = SNOW_CAP_ROWS.map((name) => attribute(name, "vec4"));
    const [x, y, z] = rows as [Node, Node, Node];
    const at = vec4(positionGeometry, 1);
    const base = vec3(dot(x, at), dot(y, at), dot(z, at)).toVar();
    const size = vec3(length(vec3(x.x, y.x, z.x)), length(vec3(x.y, y.y, z.y)), length(vec3(x.z, y.z, z.z))).toVar();
    const turned = (v: Node): Node => { const d = v.div(size); return vec3(dot(x.xyz, d), dot(y.xyz, d), dot(z.xyz, d)); };
    const normal = normalize(turned(normalGeometry)).toVar();
    const edge = attribute(SNOW_CAP_EDGE, "vec4"), hold = attribute(SNOW_CAP_HOLD, "vec2"), end = attribute(SNOW_CAP_END, "float");
    const near = float(1).sub(smoothstep(end.mul(FADE_START), end, length(base.sub(from)))).toVar();
    // The model's own slope, a metre along X and Z.
    const slope = vec3(normal.x, 0, normal.z).div(max(normal.y, 0.2)).toVar();
    const plane = (dx: number, dz: number): Node => base.add(vec3(dx, slope.x.mul(-dx).add(slope.z.mul(-dz)), dz));
    // Twin of snowCapShare.
    const carried = min(1, float(SNOW_CAP_MAX_DEPTH).div(max(cover.depth, 1e-3).mul(1 + SNOW_DRIFT_DEPTH_SHARE)));
    const depthAt = (dx: number, dz: number): Node => cover.staticRise(normal, plane(dx, dz)).mul(hold.x).mul(carried);
    const rise = float(0).toVar(), top = normal.toVar(), round = float(0).toVar();
    const ring = edge.w, out = turned(edge.xyz).toVar();
    If(cover.depth.greaterThan(0).and(near.greaterThan(0)), () => {
      const open = float(1).sub(cover.sheltered(base.add(vec3(0, ABOVE, 0)))).toVar(), toward = vec2(0, 0).toVar();
      for (let i = 0; i < 8; i += 1) {
        const dx = Math.cos((i * Math.PI) / 4) * AROUND, dz = Math.sin((i * Math.PI) / 4) * AROUND;
        const free = float(1).sub(cover.sheltered(plane(dx, dz).add(vec3(0, ABOVE + RISING * AROUND, 0)))).toVar();
        open.addAssign(free);
        toward.addAssign(free.mul(vec2(dx, dz)));
      }
      const under = cover.sheltered(base.add(vec3(0, length(slope).mul(ON_IT[1]).add(ON_IT[0]), 0)));
      const share = smoothstep(...OPEN, open.div(9)).mul(float(1).sub(smoothstep(0.25, 0.55, under))).toVar();
      const deep = depthAt(0, 0).toVar(), whole = deep.mul(share).toVar();
      rise.assign(min(whole, hold.y).mul(near));
      // Along each axis: the depth's own change, and the shelter's.
      const climb = vec2(depthAt(NORMAL_STEP, 0), depthAt(0, NORMAL_STEP)).sub(deep).div(NORMAL_STEP).mul(share)
        .add(toward.div(4 * AROUND * AROUND).mul(deep).mul(smoothstep(0, 0.3, share.mul(float(1).sub(share)).mul(4))));
      const held = select(whole.lessThan(hold.y), near, float(0));
      top.assign(normalize(vec3(slope.x.sub(climb.x.mul(held)), 1, slope.z.sub(climb.y.mul(held)))));
      If(dot(out, out).greaterThan(0), () => {
        // Behind the edge `out` is shorter: from there to the edge, and on.
        const share = length(out).toVar(), way = out.div(share).toVar();
        const far = max(float(1).sub(share), 0).mul(min(hold.y.div(3), SNOW_CAP_REACH)).add(NEXT).toVar();
        const beyond = base.add(way.mul(far)).sub(vec3(0, dot(slope, way).mul(far).add(STEP + COVER_SOFTNESS), 0));
        round.assign(smoothstep(0.2, 0.6, float(1).sub(cover.sheltered(beyond))));
      });
    });
    const thin = float(1).sub(smoothstep(0, ROAD_SNOW_FULL_LIFT_DEPTH, rise)).toVar();
    // From the foot up the side, then round the arc.
    const angle = max(ring.sub(SNOW_CAP_SIDE), 0).mul(Math.PI / 2 / (1 - SNOW_CAP_SIDE)).toVar(), side = smoothstep(0, SNOW_CAP_SIDE, ring).toVar();
    const radius = min(min(rise.mul(RADIUS[1]), RADIUS[0]), hold.y.mul(RADIUS[2])).toVar();
    up.assign(mix(top, out.mul(cos(angle)).add(top.mul(sin(angle))), round));
    const height = rise.sub(radius.mul(float(1).sub(sin(angle)))).mul(side);
    const lean = min(rise.mul(LEAN[1]), LEAN[0]).mul(side).mul(cos(angle)).sub(radius.mul(float(1).sub(cos(angle))));
    const foot = mix(float(-INSET), LIP, round.mul(float(1).sub(thin))).mul(float(1).sub(side));
    const placed = base.add(vec3(0, height.sub(thin.mul(ROAD_SNOW_CLEARANCE)).sub(float(LIP).mul(float(1).sub(side)).mul(round)), 0))
      .add(out.mul(lean.mul(round).add(foot).sub(thin.mul(side).mul(INSET)))).toVar();
    // Unrolled over the edge, so the grain does not run down the skirt.
    grainAt.assign(placed.xz.add(out.xz.mul(radius.mul(float(Math.PI / 2).sub(angle)).add(rise.sub(radius).mul(float(1).sub(side))))));
    return placed;
  })();

  const material = new Base() as MeshStandardNodeMaterial;
  material.name = "snow cap";
  material.metalness = 0;
  // All snow: what lies under it never shows.
  const factors = vec4(0, 1, 0, 0);
  const response: SurfaceResponseNodes = { wetting: float(0), porosity: float(0), snowAccept: float(1), puddleAccept: float(0) };
  const look = cover.lookAt(grainAt, snowAt?.(grainAt));
  material.positionNode = placedPosition(position);
  // From below, the drawn-back top shows with a normal that faces away: turned until it just sees the camera.
  const flat = normalize(up), seen = normalize(cameraPosition.sub(positionWorld));
  const normal = transformNormalToView(normalize(flat.add(seen.mul(max(float(0.1).sub(dot(flat, seen)), 0)))));
  material.normalNode = look.normal(normal, normal, factors, response, positionWorld);
  material.roughnessNode = look.roughness(float(1), factors, response);
  const { diffuseColor } = TSL;
  const hook: WeatherHook = {
    key: `${cover.key}:cap`,
    glow: look.glow(factors, response),
    diffuse() {
      // Water arrives after the material: decided when the shader is built.
      const mask = water?.snowMask;
      if (mask) mask().lessThan(0.5).discard();
      diffuseColor.assign(vec4(look.color(diffuseColor.rgb, factors, response), 1));
    },
  };
  return { material, hook, eye };
}
