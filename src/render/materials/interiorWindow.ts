// PB6. The opening is on the front plane of a box, with its own origin
// inside that plane. All lengths below are metres. Only the original pane
// writes depth; the layers are composited in the opaque trim material.
//
// The model fixes a room's kind, so storeys share their plan (engine/procgen/
// building/buildingRooms.ts writes the data). What differs from storey to storey
// and from placement to placement is drawn here: which of the kind's atlas rows,
// the colours of walls and furniture, curtains, light and hours.
//
// Atlas (tools/building-surfaces/interiors.ts): a row per room, eight cells of
// 384 x 224 texels: back, side, floor, ceiling, far furniture, near furniture, drapes, sheer.
// The alpha of the first two is a signed mask: 1 takes the wall's colour, 0 the
// furniture's, 0.5 neither. That of the floor and the ceiling is the furniture
// mask of the far and the near cell.
import * as Nodes from "three/tsl";
import { Vector2, type Scene, type Texture } from "three/webgpu";
import { placementInstance, placementWear, ROOM_ATTRIBUTE } from "./placementColor.ts";
import { valueNoiseNode } from "./waterRipples.ts";

// The resource cache can serve several worlds, and a separate preview scene.
const clocks = new WeakMap<Scene, Vector2>(), noon = new Vector2(12, 60);
export function setInteriorClock(scene: Scene, hour: number | null, elevation = 60): void {
  if (hour === null) clocks.delete(scene);
  else {
    const clock = clocks.get(scene);
    if (clock) clock.set(hour, elevation);
    else clocks.set(scene, new Vector2(hour, elevation));
  }
}

// As in surfaceWear.ts, dynamic TSL swizzles and builders exceed the typed overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const T = Nodes as unknown as Record<string, N>;

/** Hour and sun elevation in degrees for the scene currently being drawn. */
export const sceneClock = () => Nodes.uniform(new Vector2()).onRenderUpdate(({ scene }) => scene ? clocks.get(scene) ?? noon : noon);

function random(key: N): N {
  const x = T.uint(key).toVar();
  const a = x.bitXor(x.shiftRight(T.uint(16))).mul(T.uint(0x7feb352d)).toVar();
  const b = a.bitXor(a.shiftRight(T.uint(15))).mul(T.uint(0x846ca68b)).toVar();
  return T.float(b.bitXor(b.shiftRight(T.uint(16))).shiftRight(T.uint(8))).div(16777216).toVar();
}

/** `color` in another hue, as light as it was. Hue 0 is red, 1/3 blue, 2/3 green. */
function recolour(color: N, hue: N, strength: N, amount: N): N {
  const luma = T.vec3(0.2126, 0.7152, 0.0722);
  const tint = T.cos(T.vec3(0, 1 / 3, 2 / 3).add(hue).mul(Math.PI * 2)).mul(strength).add(1);
  return T.mix(color, tint.mul(T.dot(color, luma)).div(T.dot(tint, luma)), amount);
}

export function interiorWindow(atlas: Texture): { mask: N; diffuse: N; roughness: N; light: N } {
  const { abs, clamp, cos, cross, dot, exp, float, floor, Fn, If, max, min, mix, normalWorldGeometry, normalize,
    positionWorld, cameraPosition, select, sin, smoothstep, step, texture, varying, vec2, vec3, vec4 } = T;
  const AVERAGE_ROOM = vec3(0.31, 0.265, 0.21), AVERAGE_CURTAIN = 0.66, LIT = vec3(1.18, 1.36, 1.55);
  const clock = sceneClock();
  const packed = Fn((builder: { geometry?: { hasAttribute(name: string): boolean } }) =>
    builder.geometry?.hasAttribute(ROOM_ATTRIBUTE) ? T.attribute(ROOM_ATTRIBUTE, "vec4") : vec4(0))();
  // Split the signs before rasterization. Quantised fields are constant on a quad.
  const size = abs(packed.z);
  const room = varying(vec4(packed.xy, floor(size.div(128)), size.mod(128)));
  // Keep the pane corners and key in one varying. With motion vectors,
  // weather and cloth the material reaches WebGPU's fragment input limit.
  const opening = varying(vec3(step(vec2(0), packed.zw), abs(packed.w)));
  const encoded = opening.z, pane = opening.xy;
  const mask = step(0.5, encoded);
  const result = Fn(() => {
    const out = T.mat3(vec3(0), vec3(0), vec3(0)).toVar();
    If(mask.greaterThan(0), () => {
      // ---- what the model says
      const key = floor(encoded.add(0.5)).toVar(), kind = floor(room.z.add(0.5)).toVar();
      const box = vec2(kind.mod(256), floor(room.w.add(0.5))).mul(0.05).toVar();
      const first = floor(kind.div(1024)), choices = floor(kind.div(256)).mod(4).add(1);
      const wide = key.mod(2), use = floor(key.div(2)).mod(4).toVar(), paneNumber = floor(key.div(8)).mod(4);
      const paneWidth = floor(key.div(32)).mod(16).mul(0.2);
      const home = step(use, 0.5), shop = step(0.5, use).mul(step(use, 1.5)), work = step(1.5, use).mul(step(use, 2.5)), stair = step(2.5, use);
      // Stair glass can pass several storeys: the box repeats.
      const origin = vec2(room.x, mix(room.y, room.y.mod(box.y), stair)).toVar();

      // ---- what this storey and this building draw for themselves
      const seed = T.uint(floor(placementInstance.y.mul(65536).add(0.5)).mod(65536)).shiftLeft(T.uint(16)).toVar();
      const id = T.uint(floor(key.div(512))).bitXor(seed).toVar();
      // Shared by the storeys: which way round the room is, how deep, which end a narrow one shows.
      const plan = random(seed.bitXor(T.uint(first.mul(977).add(5)))), end = random(seed.bitXor(T.uint(first.mul(613).add(11))));
      const style = random(id), occupant = random(id.add(T.uint(47311))), closing = random(id.add(T.uint(97117)));
      const row = first.add(min(floor(random(id.add(T.uint(20011))).mul(choices)), choices.sub(1))).toVar();
      const wallHue = random(id.add(T.uint(7013))).mul(0.72).add(0.3), wallColour = random(id.add(T.uint(3301)));
      const hue = random(id.add(T.uint(15013))).mul(0.72).add(0.3), colour = random(id.add(T.uint(8807)));
      const painted = (color: N, signed: N): N => {
        const wall = smoothstep(0.62, 0.92, signed), furniture = smoothstep(0.08, 0.38, signed).oneMinus();
        return recolour(recolour(color, wallHue, wallColour.mul(0.17).add(0.04), wall).mul(mix(1, wallColour.mul(0.3).add(0.78), wall)),
          hue, colour.mul(0.45).add(0.1), furniture);
      };
      const upholstered = (color: N, amount: N): N => recolour(color, hue, colour.mul(0.55).add(0.2), amount).mul(mix(1, colour.mul(0.7).add(0.75), amount));

      const ray = positionWorld.sub(cameraPosition).toVar(), metres = T.length(ray).toVar();
      const near = smoothstep(16, 22, metres).oneMinus().toVar();
      const middle = smoothstep(42, 52, metres).oneMinus().toVar();
      const far = smoothstep(80, 100, metres).oneMinus().toVar();
      const color = AVERAGE_ROOM.toVar();
      const grime = float(0).toVar();

      // ---- hours. An evening can run past midnight, so the schedule wraps at noon.
      const hour = clock.x.add(12).mod(24).add(12);
      const start = random(id.add(T.uint(63271))).mul(2.5).add(17);
      const end_ = mix(closing.mul(4.5).add(21.5), closing.mul(2).add(20), shop);
      const evening = smoothstep(start, start.add(0.3), hour).mul(smoothstep(end_, end_.add(0.3), hour).oneMinus());
      const dawn = mix(occupant.mul(2.25).add(28.75), float(31), shop);
      const morning = smoothstep(dawn, dawn.add(0.25), hour).mul(smoothstep(33, 34, hour).oneMinus());
      const night = smoothstep(-6, 7, clock.y).oneMinus();
      const closedShop = max(smoothstep(end_.sub(0.45), end_, clock.x), smoothstep(6.6, 7.2, clock.x).oneMinus());
      const dusk = closing.mul(4).add(1);
      const privacy = smoothstep(dusk, dusk.add(6), clock.y).oneMinus().mul(home).add(closedShop.mul(shop)).toVar();
      const power = mix(0.67, 0.18, step(0.66, style));
      const opened = closedShop.mul(shop).oneMinus().mul(mix(1, 0.6, stair));
      // The light's pools are in room space, spanning the room's windows.
      const lamp = vec2(occupant.mul(1.55).sub(0.05), closing.mul(0.6).add(0.21));
      const delta = origin.div(box).sub(lamp).mul(vec2(2.35, 1.6));
      const pool = exp(dot(delta, delta).mul(-2.2)).mul(0.86).add(0.14).toVar();
      // Past the atlas a lit room is a plain colour: the mean of what is drawn nearer. It ends before
      // the cell's HLOD, which has no light, takes over (Load Range, 384 m unless the level says so).
      const transmission = mix(AVERAGE_ROOM.mul(LIT).mul(opened), vec3(AVERAGE_CURTAIN).mul(pool).mul(power).mul(min(1, privacy.mul(1.07))), home)
        .mul(smoothstep(300, 380, metres).oneMinus()).toVar();

      If(metres.lessThan(100), () => {
        // Explicit LOD for divergent reads. The cells' gutter of 8 texels ends it at 3.
        const lod = clamp(T.log2(max(1, metres.mul(0.08))), 0, 3).toVar();
        const extent = vec2(T.textureSize(texture(atlas), T.int(0))).toVar(), lines = floor(extent.y.mul(8 * 384 / 224).div(extent.x).add(0.5));
        const read = (column: N, uv: N, level: N = lod): N => {
          const local = clamp(vec2(uv.x, uv.y.oneMinus()), 0, 1).mul(vec2(368 / 384, 208 / 224)).add(vec2(8 / 384, 8 / 224));
          return texture(atlas, vec2(column, row).add(local).div(vec2(8, lines))).level(level).toVar();
        };
        // The pictures are drawn for one width. A narrower room shows an end of them.
        const shown = min(1, box.x.div(mix(5.25, 7.5, wide).mul(0.72)));
        const picture = (point: N): N => {
          const x = point.x.mul(shown).add(step(0.5, end).mul(shown.oneMinus()));
          return vec2(select(plan.lessThan(0.5), x, x.oneMinus()), point.y);
        };
        If(metres.greaterThan(42), () => {
          const wall = read(0, picture(origin.div(box)));
          color.assign(mix(color, painted(wall.rgb, wall.a), far));
        });
        If(metres.lessThan(52), () => {
          const normal = normalize(normalWorldGeometry).toVar();
          const right = normalize(cross(vec3(0, 1, 0), normal));
          const slope = vec2(dot(ray, right), ray.y).div(max(0.0001, dot(ray.negate(), normal))).toVar();
          const distance = select(slope.greaterThan(0), box.sub(origin), origin).div(max(abs(slope), vec2(0.00001))).toVar();
          const depth = plan.mul(1.4).add(3.3).add(wide.mul(1.6)).toVar();
          const hit = min(min(distance.x, distance.y), depth).toVar();
          const xy = origin.add(slope.mul(hit)).div(box).toVar(), z = hit.div(depth);
          const back = hit.equal(depth), side = hit.equal(distance.x);
          const column = select(back, float(0), select(side, float(1), select(slope.y.greaterThan(0), float(3), float(2))));
          const uv = select(back, picture(xy), select(side, vec2(select(slope.x.greaterThan(0), z.oneMinus(), z), xy.y), vec2(xy.x, z)));
          const surface = read(column, uv);
          const inside = select(column.lessThan(1.5), painted(surface.rgb, surface.a), surface.rgb).mul(mix(1, 0.72, z)).toVar();
          const layer = (cell: number, d: number, amount: N) => {
            const point = picture(origin.add(slope.mul(d)).div(box)), cutout = read(cell, point), cover = read(cell - 2, point).a;
            const visible = smoothstep(d, d + 0.04, hit);
            inside.assign(mix(inside, upholstered(cutout.rgb, cover), cutout.a.mul(amount).mul(visible)));
          };
          layer(4, 2.65, float(1));
          If(metres.lessThan(22), () => {
            layer(5, 1.15, near);
            If(placementWear().greaterThan(0), () => {
              const fabric = floor(random(id.add(T.uint(paneNumber)).add(T.uint(391))).mul(4));
              const dirt = valueNoiseNode(pane.mul(vec2(48, 12)).add(fabric.mul(7)));
              const rim = smoothstep(0.29, 0.5, max(abs(pane.x.sub(0.5)), abs(pane.y.sub(0.5))));
              grime.assign(near.mul(rim.mul(0.65).add(0.14)).mul(dirt).mul(placementWear()));
            });
          });
          color.assign(mix(color, inside, middle));
        });

        // ---- curtains. Fold spacing and drape vary between the windows of a room.
        const phase = random(id.add(T.uint(paneNumber)).add(T.uint(111)));
        const x = pane.x, y = pane.y;
        const selvage = abs(x.sub(0.5)).mul(2);
        const hang = sin(x.mul(15).add(phase.mul(8)).add(y.mul(2.2))).mul(0.017)
          .add(cos(x.mul(32).sub(y.mul(1.85)).add(style.mul(9))).mul(0.006));
        const fabricUV = x.add(y.oneMinus().mul(hang)).toVar();
        // Folds are drawn for a pane of 1.9 m.
        const span = clamp(paneWidth.div(1.9), 0.3, 1.5);
        const threads = (count: N, drift: number) => {
          const u = fabricUV.mul(count).mul(span).add(phase.mul(5)).add(drift);
          const a = u.add(sin(u.mul(0.38)).mul(0.78)).add(sin(u.mul(0.16).add(y)).mul(1.3)).toVar();
          const ridge = sin(a.add(sin(a).mul(0.63)));
          const returnFold = cos(a.mul(2).add(0.58)).mul(0.13);
          return clamp(ridge.mul(0.36).add(returnFold).add(0.56).add(cos(u.mul(0.31)).mul(0.09)), 0, 1).toVar();
        };
        const detail = smoothstep(20, 52, metres).oneMinus();
        const laceFolds = mix(0.5, threads(phase.mul(34).add(76), 0.4), detail).toVar();
        const velvet = mix(0.5, threads(phase.mul(28).add(46), 3.1), detail).toVar();
        const scallop = laceFolds.sub(0.5).mul(0.014);
        const lace = read(7, vec2(fabricUV.add(scallop), y.add(scallop.mul(0.42))));
        const dyed = step(0.4, random(id.add(T.uint(5519)))).mul(home);
        const dye = (cloth: N): N => recolour(cloth, hue.add(0.11), colour.mul(0.3).add(0.12), dyed);
        const ties = read(6, pane), cloth = read(6, vec2(0.05, 0.3), float(3));
        const voileShade = laceFolds.mul(0.48).add(0.56);
        const voile = mix(vec3(1, 0.95, 0.83), lace.rgb, lace.a).mul(voileShade);
        const opacity = clamp(laceFolds.mul(0.17).add(0.23).add(lace.a.mul(0.47)), 0, 0.85);
        const open = mix(color, voile, opacity.mul(home.add(shop.mul(0.08)))).toVar();
        open.assign(mix(open, dye(ties.rgb).mul(1.55), ties.a.mul(mix(1, 0.6, shop))));
        // Two leaves meeting with an overlap. A closed curtain blocks all room detail.
        const overlap = privacy.mul(1.07).add(selvage).add(scallop);
        const drawn = smoothstep(0.96, 1.045, overlap).mul(smoothstep(0, 0.12, privacy)).mul(step(0.4, cloth.a)).toVar();
        const hem = smoothstep(0, 0.032, selvage);
        const weave = velvet.mul(0.64).add(0.32).mul(hem.mul(0.24).add(0.76)).toVar();
        const drape = mix(dye(cloth.rgb).mul(1.9).add(0.08).mul(weave), voile, 0.26);
        color.assign(mix(color, mix(open, drape, drawn), far));

        // ---- light. What a closed curtain lets through has no furniture in it.
        const embroidery = lace.a.mul(0.22).oneMinus();
        const litFabric = weave.mul(laceFolds.mul(0.24).add(0.88)).mul(pool).mul(embroidery);
        const lit = open.mul(LIT);
        transmission.assign(mix(transmission, mix(lit.mul(opened), vec3(litFabric.mul(power).mul(drawn)), home), far));
      });

      const quiet = smoothstep(21.1, 21.65, hour).mul(smoothstep(26, 27, hour).oneMinus());
      const occupied = step(0.10, random(id.add(T.uint(191)))).mul(step(0.16, occupant));
      const awake = mix(1, step(0.33, occupant), quiet).mul(occupied);
      // A workplace empties by the early evening; one in twelve works late.
      const leaving = closing.mul(1.6).add(mix(17.3, 20.5, step(0.92, occupant)));
      const office = smoothstep(leaving, leaving.add(0.2), hour).oneMinus().add(smoothstep(31.2, 31.6, hour)).min(1).mul(step(0.2, occupant));
      const residents = max(evening, morning);
      const on = residents.mul(shop).add(residents.mul(awake).mul(home)).add(office.mul(work)).add(stair.mul(0.5)).mul(night);
      // Homes from a warm lamp to a white one; shops and stairs white; offices whiter.
      const lamplight = mix(vec3(1, 0.35, 0.105), vec3(1, 0.76, 0.49), max(closing.mul(0.8).add(0.2), home.oneMinus()));
      const bulb = mix(lamplight, vec3(1, 0.86, 0.7), work);
      out.element(0).assign(mix(color.mul(mix(0.435, 0.128, night)), vec3(0.19, 0.165, 0.14), grime));
      out.element(1).assign(bulb.mul(transmission).mul(on).mul(grime.mul(-0.48).add(1)));
      out.element(2).assign(vec3(grime.mul(0.36).add(0.29)));
    });
    return out;
  })().toVar();
  return { mask, diffuse: result.element(0), light: result.element(1), roughness: result.element(2).x };
}
