// TSL twin of engine/water/shoreSwash.ts (PLE-11): one shore motion per lake or ocean. The water material reads
// it for the retreating water line and the foam at the moving edge; the terrain (and the lake bed) read it through
// the body's TerrainWaterEffect for the run-up film, the foam left behind and the caustics' sway. The body owns the
// clock, so the water and the ground beside it share one phase.
import type { Node } from "three/webgpu";
import * as TSL from "three/tsl";
import { lakeWaveTime, type LakeWaveParameters } from "../../engine/water/lakeWaves.ts";
import { lakeSwayComponents, OCEAN_SHORE_OMEGA, oceanSwayComponents, SWASH_UPRUSH, SWASH_VARIATION,
  type ShoreWaveSettings, type SwayComponent } from "../../engine/water/shoreSwash.ts";
import { hash12Node } from "../materials/waterRipples.ts";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { abs, clamp, cos, exp, float, floor, fract, max, mix, select, sin, smoothstep, sqrt, uniform, vec2, vec4 } = TSL;

const TAU = Math.PI * 2;
/** Seconds without a swash: the left foam and wetness are gone. */
const NEVER = 1e4;

export interface ShoreMotion {
  /** Seconds on the body's own seamless cycle; the lake's surface waves run on the same clock. */
  readonly time: ShaderNode;
  /** Seconds per swash. */
  readonly period: number;
  readonly settings: ShoreWaveSettings;
  /** Unit XZ direction the foam drifts in open water: the main wave's (lake) or the wind's (ocean). */
  readonly openDirection: readonly [number, number];
  update(seconds: number): void;
  /** Swash phase (radians, rising with time) at world XZ. */
  phase(xz: ShaderNode): ShaderNode;
  /** Caustic offset (world XZ, metres), the surface height and its quarter-period twin (both in [−1, 1]) at world XZ. */
  sway(xz: ShaderNode): ShaderNode;
}

function swayNode(local: ShaderNode, time: ShaderNode, components: readonly SwayComponent[], amount: number): ShaderNode {
  let offset: ShaderNode = vec2(0), height: ShaderNode = float(0), swing: ShaderNode = float(0);
  const total = components.reduce((sum, [, , , , weight]) => sum + weight, 0) || 1;
  for (const [kx, kz, omega, phase, weight] of components) {
    const k = Math.hypot(kx, kz) || 1;
    const angle = local.x.mul(kx).add(local.y.mul(kz)).sub(time.mul(omega)).add(phase).toVar();
    offset = offset.add(vec2(kx / k, kz / k).mul(cos(angle).mul(weight / total)));
    height = height.add(sin(angle).mul(weight / total));
    swing = swing.add(cos(angle).mul(weight / total));
  }
  return vec4(offset.mul(amount), height, swing);
}

export function createLakeShoreMotion(waves: LakeWaveParameters, origin: readonly [number, number],
  settings: ShoreWaveSettings, causticSway: number): ShoreMotion {
  const time = uniform(0);
  const [kx, kz, omega, phase] = waves.components[0]!;
  const components = lakeSwayComponents(waves);
  const local = (xz: ShaderNode) => xz.sub(vec2(...origin));
  return {
    time, period: TAU / omega, settings, openDirection: [kx / (Math.hypot(kx, kz) || 1), kz / (Math.hypot(kx, kz) || 1)],
    update(seconds) { time.value = lakeWaveTime(seconds, waves); },
    phase: (xz) => time.mul(omega).sub(TSL.dot(local(xz), vec2(kx, kz)).add(phase)),
    sway: (xz) => swayNode(local(xz), time, components, causticSway),
  };
}

export function createOceanShoreMotion(travel: (xz: Node<"vec2">) => Node<"float">,
  waves: { readonly windSpeed: number; readonly windDirection: number; readonly swellDirection: number },
  settings: ShoreWaveSettings, causticSway: number): ShoreMotion {
  const time = uniform(0);
  const components = oceanSwayComponents(waves.windSpeed, waves.windDirection, waves.swellDirection);
  // 1000 swash periods: the coastal phase is seamless at the wrap.
  const cycle = 1000 * TAU / OCEAN_SHORE_OMEGA;
  return {
    time, period: TAU / OCEAN_SHORE_OMEGA, settings,
    openDirection: [Math.cos(waves.windDirection * Math.PI / 180), Math.sin(waves.windDirection * Math.PI / 180)],
    update(seconds) { time.value = ((seconds % cycle) + cycle) % cycle; },
    phase: (xz) => travel(xz).add(time).mul(OCEAN_SHORE_OMEGA),
    sway: (xz) => swayNode(xz, time, components, causticSway),
  };
}

/** The swash's front at a phase: reach in band units, uprush (1 rushing up, falling to 0 over the backwash), and
 * what is needed to age a point. */
function swashFront(motion: ShoreMotion, phase: ShaderNode) {
  const { runup } = motion.settings;
  const turns = phase.div(TAU).toVar();
  const wave = floor(turns).toVar();
  const cycle = turns.sub(wave).toVar();
  const top = float(runup).mul(float(1).sub(hash12Node(vec2(wave, 17.13)).mul(SWASH_VARIATION))).toVar();
  const previousTop = float(runup).mul(float(1).sub(hash12Node(vec2(wave.sub(1), 17.13)).mul(SWASH_VARIATION))).toVar();
  const up = float(1).sub(cycle.div(SWASH_UPRUSH));
  const down = clamp(cycle.sub(SWASH_UPRUSH).div(1 - SWASH_UPRUSH), 0, 1).toVar();
  const rushing = cycle.lessThan(SWASH_UPRUSH);
  const reach = select(rushing, float(-1).add(top.add(1).mul(float(1).sub(up.mul(up)))), top.sub(top.add(1).mul(down.mul(down)))).toVar();
  return { cycle, top, previousTop, reach, uprush: select(rushing, float(1), float(1).sub(down)) };
}

/** Water side: the depth the backwash has uncovered here (metres) and the uprush. */
export function swashWater(motion: ShoreMotion, xz: ShaderNode) {
  const front = swashFront(motion, motion.phase(xz));
  return { retreat: max(front.reach.negate(), 0).mul(motion.settings.retreat), uprush: front.uprush };
}

const noise = TSL.Fn(([p]: ShaderNode[]) => {
  const cell = floor(p).toVar();
  const f: ShaderNode = fract(p).toVar();
  const u = f.mul(f).mul(f.mul(-2).add(3));
  return mix(mix(hash12Node(cell), hash12Node(cell.add(vec2(1, 0))), u.x),
    mix(hash12Node(cell.add(vec2(0, 1))), hash12Node(cell.add(1)), u.x), u.y);
});

/**
 * Ground side at band coordinate `band` (engine/water/shoreSwash.ts: metres below the still line as negative
 * values, divided here by the retreat depth; band units above it): x the swash's wetness (1 under the film, drying
 * after it leaves), y the foam (the uprush's front and the foam the backwash left, fading).
 */
export function swashGround(motion: ShoreMotion, xz: ShaderNode, band: ShaderNode): ShaderNode {
  const { retreat, foam, foamFade } = motion.settings;
  const s = select(band.lessThan(0), band.div(retreat), band).toVar();
  const front = swashFront(motion, motion.phase(xz));
  const uncover = (top: ShaderNode) => float(SWASH_UPRUSH).add(sqrt(clamp(top.sub(s).div(top.add(1)), 0, 1)).mul(1 - SWASH_UPRUSH));
  const current = uncover(front.top).toVar(), previous = uncover(front.previousTop);
  const covered = s.lessThan(front.reach);
  const age = select(covered, float(0), select(s.lessThanEqual(front.top).and(front.cycle.greaterThanEqual(current)),
    front.cycle.sub(current).mul(motion.period),
    select(s.lessThanEqual(front.previousTop), front.cycle.add(1).sub(previous).mul(motion.period), float(NEVER)))).toVar();
  const under = front.reach.sub(s);
  const film = smoothstep(0, 0.06, under);
  const edge = exp(under.div(0.08).pow(2).negate()).mul(mix(0.35, 1, front.uprush)).mul(float(s.greaterThan(-1.2)));
  const left = exp(age.div(Math.max(foamFade, 0.01)).negate()).mul(float(1).sub(film));
  const grain = smoothstep(0.38, 0.78, noise(xz.mul(3.1)).mul(0.6).add(noise(xz.mul(9.7).add(vec2(5.3, 1.7))).mul(0.4)));
  const wet = max(film, exp(age.div(Math.max(foamFade, 0.01) * 3).negate()));
  return vec2(wet, clamp(left.add(edge.mul(0.8)).mul(grain).mul(foam), 0, 1));
}

/** The caustic ridge, displaced by the sway and focused under crests; without a sway (the river) the flowing pattern. */
export function causticRidge(point: ShaderNode, time: ShaderNode, sway: ShaderNode | null): ShaderNode {
  if (!sway) {
    const x = point.x.mul(3.6), z = point.z.mul(3.6);
    const first = sin(x.add(sin(z.mul(1.37).sub(time))).add(time.mul(0.52)));
    const second = sin(z.mul(0.9).add(sin(x.mul(1.1).add(time.mul(0.7)))).sub(time.mul(0.64)));
    return TSL.pow(float(1).sub(abs(first.add(second)).mul(0.5)), 13);
  }
  // The warp oscillates with the local wave height and slope: bounded, so the pattern swings, never slides.
  const p = point.xz.add(sway.xy).mul(3.6).toVar();
  const first = sin(p.x.add(sin(p.y.mul(1.37).sub(sway.z.mul(2.2)))));
  const second = sin(p.y.mul(0.9).add(sin(p.x.mul(1.1).add(sway.w.mul(1.8)))));
  return TSL.pow(float(1).sub(abs(first.add(second)).mul(0.5)), 13).mul(sway.z.mul(0.35).add(1));
}
