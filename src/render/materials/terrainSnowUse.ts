import type { Vector4 } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { WHEEL_OFFSET } from "../../engine/terrain/snowUse.ts";

// Mirror terrain.ts's untyped TSL arithmetic and dynamic uniform indexing.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
const { abs, clamp, float, floor, fract, int, max, min, mix, select, uniformArray, vec2, vec3 } =
  TSLTyped as unknown as Record<string, AnyNode>;

/** TSL twin of wheelLines. Section = lanes (-1 for paths), width, centre gap, half. */
export function wheelLinesNode(section: AnyNode, lane: AnyNode) {
  const split = section.z.greaterThan(0);
  const middle = select(split, float(0), lane.add(.5).mul(section.y).sub(section.w));
  const offset = select(split, section.w.add(section.z.mul(.5)).mul(.5), float(WHEEL_OFFSET));
  return vec2(middle.sub(offset), middle.add(offset));
}

/** Called in the unlit editor branch only. The frame comes entirely from varyings. */
export function snowTrafficColor(table: Vector4[], frame: AnyNode, packed: AnyNode) {
  const grey = vec3(.18);
  if (!frame || !packed) return grey;
  const records = uniformArray(table, "vec4");
  const code = int(packed);
  const index = max(code.div(int(2)).sub(int(1)), int(0)).mul(int(2));
  const section = records.element(index).toVar();
  const walks = records.element(index.add(int(1))).toVar();
  const across = frame.x, distance = abs(across);
  const walk = select(across.lessThan(0), walks.xy, walks.zw);
  const sidewalk = distance.greaterThanEqual(walk.x).and(distance.lessThanEqual(walk.y));
  const lane = clamp(floor(across.add(section.w).div(max(section.y, .001))), 0, max(0, section.x.sub(1)));
  const pair = wheelLinesNode(section, lane);
  const wheels = min(abs(across.sub(pair.x)), abs(across.sub(pair.y))).lessThanEqual(.15)
    .and(distance.lessThanEqual(section.w));
  const road = select(wheels, vec3(1, .015, .01), vec3(.01, .045, .28));
  const paved = select(sidewalk, vec3(.02, .85, .12), road);
  const color = select(section.x.lessThan(0), vec3(1, .8, .01),
    select(code.mod(int(2)).equal(int(0)), vec3(.58, .04, .92), paved)).toVar();
  const tick = abs(fract(frame.y.div(5).add(.5)).sub(.5)).lessThan(.012);
  const marked = select(tick, mix(color, vec3(1), .65), color);
  return select(code.greaterThan(int(0)).and(frame.z.greaterThan(0)), marked.mul(frame.z), grey);
}
