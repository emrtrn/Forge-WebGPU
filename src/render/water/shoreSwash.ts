// TSL twin of engine/water/shoreSwash.ts (PLE-11): one shore motion per lake or ocean. The water material reads
// it for the retreating water line and the foam at the moving edge; the terrain (and the lake bed) read it through
// the body's TerrainWaterEffect for the run-up film, the foam left behind and the caustics' sway. The body owns the
// clock, so the water and the ground beside it share one phase.
import type { Node } from "three/webgpu";
import * as TSL from "three/tsl";
import { lakeWaveTime, type LakeWaveParameters } from "../../engine/water/lakeWaves.ts";
import type { OceanWaves } from "../../engine/water/oceanSpectrum.ts";
import { lakeSwashPhase, lakeSwayComponents, OCEAN_FILM_BLEND_DEPTH, OCEAN_SHORE_CYCLES, OCEAN_SHORE_OMEGA,
  oceanSwayComponents, SHORE_LINE_BANK_SHIFT, SHORE_LINE_SHIFT, SWASH_FILM_WIDTH, SWASH_FILM_WIDTH_BACK,
  SWASH_UPRUSH, SWASH_VARIATION,
  type ShoreWaveSettings, type SwayComponent } from "../../engine/water/shoreSwash.ts";
import { hash12Node } from "../materials/waterRipples.ts";
import { oceanWaveGroups } from "./oceanSurf.ts";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { abs, clamp, cos, exp, float, floor, fract, max, mix, select, sin, smoothstep, sqrt, uniform, vec2, vec4 } = TSL;

const TAU = Math.PI * 2;
/** Seconds without a swash: the left foam and wetness are gone. */
const NEVER = 1e4;
/** Metres below the moving water edge over which the shore film blends into seabed wetness. */
const OCEAN_WETNESS_BLEND_DEPTH = 0.2;

export interface ShoreMotion {
  readonly kind: "lake" | "ocean";
  /** Seconds on the body's own seamless cycle; the lake's surface waves run on the same clock. */
  readonly time: ShaderNode;
  /** Seconds per swash. */
  readonly period: number;
  readonly settings: ShoreWaveSettings;
  /** Unit XZ direction the foam drifts in open water: the main wave's (lake) or the wind's (ocean). */
  readonly openDirection: readonly [number, number];
  readonly oceanGroup?: (index: ShaderNode) => ShaderNode;
  update(seconds: number): void;
  /** Swash phase (radians, rising with time) and local run-up gain at world XZ. */
  timing(xz: ShaderNode): ShaderNode;
  /** The lake's fixed bays along the water line, in [0, 1] at world XZ (engine: shoreLineBand). */
  bay?(xz: ShaderNode): ShaderNode;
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
  const phase = uniform(lakeSwashPhase(waves, 0));
  const [kx, kz] = waves.components[0]!;
  const components = lakeSwayComponents(waves);
  const local = (xz: ShaderNode) => xz.sub(vec2(...origin));
  return {
    kind: "lake", time, period: waves.period, settings, openDirection: [kx / (Math.hypot(kx, kz) || 1), kz / (Math.hypot(kx, kz) || 1)],
    update(seconds) {
      time.value = lakeWaveTime(seconds, waves);
      phase.value = lakeSwashPhase(waves, time.value);
    },
    timing: (xz) => {
      // Fixed patches stagger arrivals on the bank without sending a front around the lake.
      const patch = noise(local(xz).mul(0.16)).toVar();
      return vec2(phase.add(patch.sub(0.5).mul(TAU * 0.28)), mix(0.65, 1, patch));
    },
    bay: (xz) => {
      const at = local(xz);
      return smoothstep(0.2, 0.8, mix(noise(at.mul(0.27).add(31.7)), noise(at.mul(1.05).add(vec2(3.1, 11.9))), 0.45));
    },
    sway: (xz) => swayNode(local(xz), time, components, causticSway),
  };
}

export function createOceanShoreMotion(travel: (xz: Node<"vec2">) => Node<"float">,
  waves: OceanWaves,
  settings: ShoreWaveSettings, causticSway: number): ShoreMotion {
  const time = uniform(0);
  const components = oceanSwayComponents(waves.windSpeed, waves.windDirection, waves.swellDirection);
  const { strength, group } = oceanWaveGroups(waves);
  const reach = Math.min(1, 0.57 + strength * 1.08);
  // 1000 swash periods: the coastal phase is seamless at the wrap.
  const cycle = OCEAN_SHORE_CYCLES * TAU / OCEAN_SHORE_OMEGA;
  return {
    kind: "ocean", time, period: TAU / OCEAN_SHORE_OMEGA, settings,
    oceanGroup: (index) => group(index).div(1.15),
    openDirection: [Math.cos(waves.windDirection * Math.PI / 180), Math.sin(waves.windDirection * Math.PI / 180)],
    update(seconds) { time.value = ((seconds % cycle) + cycle) % cycle; },
    timing: (xz) => vec2(travel(xz).add(time).mul(OCEAN_SHORE_OMEGA), reach),
    sway: (xz) => swayNode(xz, time, components, causticSway),
  };
}

/** The swash's front at a phase: reach in band units, uprush (1 rushing up, falling to 0 over the backwash), and
 * what is needed to age a point. */
type OceanBank = { readonly grade: ShaderNode; readonly fade: ShaderNode };

function swashFront(motion: ShoreMotion, xz: ShaderNode, coast?: OceanBank) {
  const timing = motion.timing(xz).toVar();
  const grade = coast ? smoothstep(0.024, 0.24, coast.grade) : float(0);
  const fade = coast?.fade ?? float(1);
  const runup = timing.y.mul(motion.settings.runup).mul(mix(1, 0.24, grade)).mul(fade);
  const retreatDepth = mix(1, 0.58, grade).mul(motion.settings.retreat);
  const turns = timing.x.div(TAU).toVar();
  const wave = floor(turns).toVar();
  const cycle = turns.sub(wave).toVar();
  const strength = motion.oceanGroup ?? ((index: ShaderNode) => float(1).sub(hash12Node(vec2(index, 17.13)).mul(SWASH_VARIATION)));
  const top = runup.mul(strength(wave)).toVar();
  const previousTop = runup.mul(strength(wave.sub(1))).toVar();
  const up = clamp(cycle.div(SWASH_UPRUSH), 0, 1).toVar();
  const down = clamp(cycle.sub(SWASH_UPRUSH).div(1 - SWASH_UPRUSH), 0, 1).toVar();
  const rushing = cycle.lessThan(SWASH_UPRUSH);
  const ease = (t: ShaderNode) => select(t.lessThan(0.5), t.mul(t).mul(2), float(1).sub(t.oneMinus().pow2().mul(2)));
  const reach = select(rushing, float(-1).add(top.add(1).mul(ease(up))), top.sub(top.add(1).mul(ease(down)))).toVar();
  const uprush = smoothstep(0, 0.18, up).mul(float(1).sub(smoothstep(0.04, 0.82, down)));
  // The lake's active foam crosses the still water line with the front.
  const onBank = smoothstep(-0.12, 0.16, reach);
  return { cycle, top, previousTop, reach, uprush, onBank, retreatDepth, fade };
}

/** Water side: retreat depth (metres), front position and strength of the crest. */
export function swashWater(motion: ShoreMotion, xz: ShaderNode, coast?: OceanBank) {
  const front = swashFront(motion, xz, coast);
  const offshore = max(front.reach.negate(), 0).toVar();
  const crestStrength = mix(0.13, 1, front.uprush).mul(front.onBank.oneMinus());
  const washed = offshore.mul(front.retreatDepth).mul(front.fade);
  return { retreat: motion.bay ? washed.add(motion.bay(xz).mul(SHORE_LINE_SHIFT)) : washed, uprush: front.uprush, offshore, crestStrength };
}

/** TSL twin of the engine's shoreLineBand. */
function shoreLineBandNode(below: ShaderNode, bay: ShaderNode, retreat: ShaderNode): ShaderNode {
  const shifted = below.add(bay.mul(SHORE_LINE_SHIFT)).toVar();
  return select(below.lessThan(0),
    select(shifted.lessThan(0), shifted.div(max(retreat, 1e-4)), shifted.mul(SHORE_LINE_BANK_SHIFT / SHORE_LINE_SHIFT)),
    below.add(bay.sub(smoothstep(0, 0.6, below).mul(0.5)).mul(SHORE_LINE_BANK_SHIFT)));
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
export function swashGround(motion: ShoreMotion, xz: ShaderNode, band: ShaderNode, coast?: OceanBank): ShaderNode {
  const { foam, foamFade } = motion.settings;
  const front = swashFront(motion, xz, coast);
  const retreat = front.retreatDepth.mul(front.fade);
  const bandPosition = (motion.bay ? shoreLineBandNode(band, motion.bay(xz).toVar(), retreat)
    : select(band.lessThan(0), band.div(max(retreat, 1e-4)), band)).toVar();
  const pockets = noise(xz.mul(2.1)).toVar();
  // Meter-scale patches vary the reach of the thin film on dry sand, fading to zero at the join with the ocean mesh.
  const s = coast ? bandPosition.add(
    mix(noise(xz.mul(0.42)), pockets, 0.25).sub(0.5).mul(0.22)
      .mul(smoothstep(0.04, 0.42, bandPosition)),
  ).toVar() : bandPosition;
  const uncover = (top: ShaderNode) => {
    const t = clamp(top.sub(s).div(top.add(1)), 0, 1).toVar();
    const backwash = select(t.lessThan(0.5), sqrt(t.mul(0.5)), float(1).sub(sqrt(t.oneMinus().mul(0.5))));
    return float(SWASH_UPRUSH).add(backwash.mul(1 - SWASH_UPRUSH));
  };
  const current = uncover(front.top).toVar(), previous = uncover(front.previousTop);
  const covered = s.lessThan(front.reach);
  const passed = s.lessThanEqual(front.top).and(front.cycle.greaterThanEqual(current)).toVar();
  const age = select(covered, float(0), select(passed,
    front.cycle.sub(current).mul(motion.period),
    select(s.lessThanEqual(front.previousTop), front.cycle.add(1).sub(previous).mul(motion.period), float(NEVER)))).toVar();
  const under = front.reach.sub(s).toVar();
  const film = smoothstep(0, 0.12, under);
  const grain = mix(pockets, noise(xz.mul(7.6).add(vec2(5.3, 1.7))), 0.42).toVar();
  if (coast) {
    const ageSince = (when: ShaderNode, offset: number) => front.cycle.add(offset).sub(when).mul(motion.period);
    const dryTrace = (when: ShaderNode, top: ShaderNode, offset: number) => {
      const seconds = ageSince(when, offset).toVar();
      return smoothstep(-0.12, 0.14, seconds).mul(exp(max(seconds, 0).mul(-0.21)))
        .mul(smoothstep(motion.period * 1.15, motion.period * 1.5, seconds).oneMinus())
        .mul(smoothstep(0, mix(0.19, 0.34, pockets), top.sub(s)));
    };
    const damp = max(dryTrace(current, front.top, 0), dryTrace(previous, front.previousTop, 1)).mul(0.66);
    const foamAge = age.div(Math.max(foamFade, 0.01)).toVar();
    const rim = exp(under.sub(0.035).div(mix(0.056, 0.14, pockets)).pow2().negate())
      .mul(smoothstep(-0.12, 0.055, under)).mul(mix(0.32, 0.88, front.uprush))
      .mul(smoothstep(0.34, 0.73, grain));
    const foamTrace = exp(foamAge.negate()).mul(film.oneMinus())
      .mul(smoothstep(0, 0.28, select(covered.or(passed), front.top, front.previousTop).sub(s)))
      .mul(smoothstep(0.4, 0.74, grain.sub(clamp(foamAge, 0, 2).mul(0.1))));
    const meshDepth = band.negate().sub(max(front.reach.negate(), 0).mul(retreat));
    const filmShare = smoothstep(0, OCEAN_FILM_BLEND_DEPTH, meshDepth).oneMinus();
    const bankFade = smoothstep(0.82, 1, bandPosition).oneMinus().mul(front.fade);
    const wetness = max(film, damp).mul(smoothstep(0, OCEAN_WETNESS_BLEND_DEPTH, meshDepth).oneMinus());
    const edgeFoam = clamp(rim.add(foamTrace.mul(0.64)).mul(foam), 0, 1)
      .mul(filmShare).mul(smoothstep(-1.24, -1, s));
    return vec2(wetness, edgeFoam).mul(bankFade);
  }
  const lake = motion.kind === "lake";
  const edge = lake
    ? exp(under.sub(0.024).div(mix(0.047, 0.115, pockets)).pow2().negate())
      .mul(mix(0.2, 0.88, front.uprush)).mul(smoothstep(0.34, 0.75, grain))
      .mul(front.onBank).mul(smoothstep(-0.06, 0.08, s))
    : exp(under.div(mix(0.065, 0.17, pockets)).pow2().negate())
      .mul(mix(0.35, 0.95, front.uprush)).mul(smoothstep(0.34, 0.73, grain)).mul(smoothstep(-1.23, -0.94, s));
  // Small foam patches break up first, and the backwash leaves progressively less
  // foam and wetness where the previous wave barely reached.
  const fadeAge = age.div(Math.max(foamFade, 0.01)).toVar();
  const deposit = smoothstep(0, 0.22, select(covered.or(passed), front.top, front.previousTop).sub(s));
  const left = exp(fadeAge.negate()).mul(float(1).sub(film)).mul(deposit)
    .mul(smoothstep(0.4, 0.73, grain.sub(clamp(fadeAge, 0, 2).mul(0.1))));
  // The film thins out at the moving front instead of ending on it, and what the last wave left stays under it. It
  // is whole wherever the water's surface stands (the front, or the still line once the front is past it).
  const dry = Math.max(foamFade, 0.01) * 3;
  const trace = (seconds: ShaderNode, top: ShaderNode) => exp(max(seconds, 0).div(-dry)).mul(smoothstep(0, SWASH_FILM_WIDTH, top.sub(s)));
  const width = mix(SWASH_FILM_WIDTH, SWASH_FILM_WIDTH_BACK, clamp(front.reach.negate(), 0, 1)).toVar();
  const lead = clamp(front.reach.sub(width), width.negate(), 0).toVar();
  const sheet = select(front.cycle.lessThan(SWASH_UPRUSH), smoothstep(lead, lead.add(width), under.sub(pockets.mul(lead).mul(0.5))),
    trace(front.cycle.sub(current).mul(motion.period), front.top));
  const wet = lake ? max(sheet, trace(front.cycle.add(1).sub(previous).mul(motion.period), front.previousTop))
    : max(film, exp(fadeAge.div(-3)).mul(deposit));
  // By the bank itself: the field ends at the band's top, whatever the bays do to the front.
  const shoreFade = float(1).sub(smoothstep(0, 1, lake ? band : s));
  const residue = lake ? left.mul(smoothstep(0, 0.19, s)).mul(0.42) : left.mul(0.75);
  return vec2(wet.mul(shoreFade), clamp(residue.add(edge).mul(foam), 0, 1).mul(shoreFade));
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
