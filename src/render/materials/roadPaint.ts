// What a carriageway shows over its material (roads plan PRI.9): painted lines, a concrete road's joints, a worn
// edge. Drawn in the road's own surface from its metre UV (u across from the centre line, v along the road), so it
// stays one opaque draw. Every stripe is its exact share of the pixel's footprint: a line thinner than a pixel fades
// into the road's tone instead of flickering. Where lines run comes with the mesh (`ROAD_MARK_ATTRIBUTE`,
// engine/terrain/roadMarkings.ts); a junction's surface has another UV and shows only the material.
import * as TSLTyped from "three/tsl";
import { Color, type MeshStandardNodeMaterial } from "three/webgpu";
import type { RoadCondition, RoadCrumble, RoadMarkingStyle, RoadSlabs } from "../../engine/procgen/road/roadSection.ts";
import { ROAD_MARK_ATTRIBUTE } from "../../engine/terrain/roadMarkings.ts";
import { surfaceDamageMasks } from "./surfaceDamage.ts";
import { hash12Node, valueNoiseNode } from "./waterRipples.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;

export interface RoadPaint {
  /** Half of the carriageway's width, metres. */
  readonly half: number;
  readonly condition: RoadCondition;
  readonly markings?: RoadMarkingStyle;
  readonly slabs?: RoadSlabs;
  readonly crumble?: RoadCrumble;
}

/** Paint lost beyond the recipe's own wear, and the share of the recipe's crumbling, by condition. */
const LINE_WEAR: Readonly<Record<RoadCondition, number>> = { new: 0, weathered: 0.2, neglected: 0.45 };
const CRUMBLE: Readonly<Record<RoadCondition, number>> = { new: 0, weathered: 0.35, neglected: 1 };

/** Whether a road of this look draws anything of its own. */
export const paintsRoad = ({ markings, slabs, crumble, condition }: RoadPaint): boolean =>
  !!markings || !!slabs || (!!crumble && CRUMBLE[condition] > 0);

/** The share of a pixel `footprint` wide around `at` that lies in [from, to]. */
function band(at: AnyNode, footprint: AnyNode, from: AnyNode, to: AnyNode): AnyNode {
  const { max, min } = TSL, reach = footprint.mul(0.5);
  return min(at.add(reach), to).sub(max(at.sub(reach), from)).div(footprint).clamp(0, 1);
}

/** The same for the first `on` metres of every `period`. */
function stripes(at: AnyNode, footprint: AnyNode, period: AnyNode, on: AnyNode): AnyNode {
  const { floor, min, mod } = TSL, reach = footprint.mul(0.5);
  const before = (x: AnyNode): AnyNode => floor(x.div(period)).mul(on).add(min(mod(x, period), on));
  return before(at.add(reach)).sub(before(at.sub(reach))).div(footprint).clamp(0, 1);
}

export function paintRoad(material: MeshStandardNodeMaterial, paint: RoadPaint): void {
  const { abs, attribute, dFdx, dFdy, dot, float, floor, length, materialColor, materialRoughness, max, mix, mod, positionWorld, smoothstep, sqrt, uniform, uv, vec2, vec3, vec4 } = TSL;
  const { markings, slabs, crumble, condition } = paint;
  const marks = attribute(ROAD_MARK_ATTRIBUTE, "vec4"), framed = marks.w.greaterThan(0.5).select(1, 0);
  const metres = uv().toVar("forgeRoadUv"), dx = dFdx(metres), dy = dFdy(metres);
  // Two millimetres at least: the distance along a long road has no finer steps.
  const across = max(length(vec2(dx.x, dy.x)), 0.002).toVar(), along = max(length(vec2(dx.y, dy.y)), 0.002).toVar();
  const u = metres.x, v = metres.y, half = uniform(paint.half);
  const source: AnyNode = material.colorNode ?? vec4(materialColor, 1);
  let color: AnyNode = source.rgb, roughness: AnyNode = material.roughnessNode ?? materialRoughness;
  // The surface's own grain, 0..1 around a half: what breaks paint and stone, and mips with the texture.
  const grain = sqrt(dot(source.rgb, vec3(0.333))).toVar("forgeRoadGrain");

  if (slabs) {
    const period = uniform(slabs.length), joint = uniform(slabs.joint);
    const cross = stripes(v, along, period, joint);
    const middle = slabs.centre ? band(u, across, joint.mul(-0.5), joint.mul(0.5)) : float(0);
    // Slabs were poured one by one, each a little lighter or darker.
    const slab = vec2(floor(v.div(period)), slabs.centre ? u.greaterThan(0).select(1, 0) : 0);
    color = color.mul(mix(1, mix(0.93, 1.05, hash12Node(slab.add(3))), framed)).mul(max(cross, middle).mul(framed).mul(0.75).oneMinus());
  }

  let solid: AnyNode = float(1);
  if (crumble && CRUMBLE[condition] > 0) {
    const reach = uniform(crumble.width * CRUMBLE[condition]);
    const ragged = valueNoiseNode(positionWorld.xz.div(1.3)).mul(0.65).add(valueNoiseNode(positionWorld.xz.div(0.23)).mul(0.35));
    // A side road's mouth has no edge.
    const open = u.greaterThan(0).select(marks.w.greaterThan(2.5), abs(mod(marks.w, 2)).lessThan(0.5)).select(1, 0);
    const edge = reach.mul(smoothstep(0.25, 0.85, ragged)), soft = max(across, 0.02);
    const lost = smoothstep(edge.sub(soft), edge.add(soft), half.sub(abs(u))).oneMinus().mul(framed).mul(open.oneMinus());
    color = mix(color, uniform(new Color(crumble.color)).mul(grain.add(0.45)), lost);
    roughness = mix(roughness, 1, lost);
    solid = lost.oneMinus();
  }

  if (markings) {
    const width = uniform(markings.width), inset = uniform(markings.inset);
    const centreOn = marks.x.greaterThan(1.5).select(1, marks.x.greaterThan(0.5).select(stripes(v, along, uniform(markings.dash + markings.gap), uniform(markings.dash)), 0));
    const edgeOn = u.greaterThan(0).select(marks.z, marks.y).greaterThan(0.5).select(1, 0);
    const middle = half.sub(inset);
    const lines = max(
      band(u, across, width.mul(-0.5), width.mul(0.5)).mul(centreOn),
      band(abs(u), across, middle.sub(width.mul(0.5)), middle.add(width.mul(0.5))).mul(edgeOn),
    );
    // Centre a bar on the axis. Integrate only the footprint inside the two kerb margins.
    const reach = half.sub(0.3), radius = across.mul(0.5);
    const before = (x: AnyNode): AnyNode => {
      const shifted = x.clamp(reach.negate(), reach).add(0.25);
      return floor(shifted).mul(0.5).add(shifted.fract().min(0.5));
    };
    const bars = before(u.add(radius)).sub(before(u.sub(radius))).div(across).clamp(0, 1);
    const paint = marks.x.lessThan(0).select(bars.mul(band(v, along, marks.y, marks.z)), lines);
    // Paint goes first where traffic takes it, off the high grains.
    const lost = uniform(Math.min(1, markings.wear + LINE_WEAR[condition])).mul(1.3).sub(0.2);
    const held = valueNoiseNode(positionWorld.xz.div(0.9)).mul(0.6).add(grain.oneMinus().mul(0.4));
    let cover = paint.mul(smoothstep(lost.sub(0.25), lost.add(0.25), held)).mul(solid);
    const damage = surfaceDamageMasks(material);
    if (damage) cover = cover.mul(max(damage.crack, damage.patch).oneMinus());
    color = mix(color, uniform(new Color(markings.color)).mul(grain.mul(0.5).add(0.75)), cover);
    roughness = mix(roughness, 0.65, cover);
  }
  material.colorNode = vec4(color, source.a);
  material.roughnessNode = roughness;
}
