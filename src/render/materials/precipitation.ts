// Rain and snow (plan phase W1): one volume of precipitation around the camera,
// one instanced draw. A particle's place, size and fade come from its instance
// index in the vertex shader (engine/environment/precipitationMotion.ts has the
// motion); there is no buffer and no CPU work per particle.
//
// - Rain: a quad stretched along the drop's velocity relative to the camera,
//   turned to face it. Snow: soft, irregular flakes that drift and tumble.
// - A particle thinner than a pixel is drawn one pixel wide and fainter by the
//   same factor (no shimmering hairlines).
// - It fades at the volume's edges (nothing pops when it wraps), right in front
//   of the eye and behind surfaces (the late layer's visibility).
// - Unlit: the colour is the air's (the fog's, as the weather and the hour leave
//   it), so it sits in the picture at any exposure; the binding sets it.
// - Drawn for the frame's camera only: a planar reflection collapses it.
// - Under the precipitation cover (plan phase W3: a roof, a room) a particle
//   fades and, fully covered, collapses (`cover`, render/sync/precipitationCover.ts).
//
// TSL's typings reject several valid uses here; taken untyped, as the terrain does.

import { Mesh, MeshBasicNodeMaterial, PlaneGeometry, Vector3, type Camera, type Node } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import type { Vec3Tuple } from "../../engine/environment/precipitationMotion.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;
const {
  abs, cameraProjectionMatrix, cameraWorldMatrix, clamp, cos, cross, float, floor, Fn, fract, hash, If, instanceIndex,
  length, max, min, mix, normalize, positionGeometry, screenSize, sin, smoothstep, uniform, varyingProperty, vec2, vec3,
} = TSL;

export interface PrecipitationVolume {
  readonly kind: "rain" | "snow";
  /** Metres; the box around the camera, lifted so most of it is above the eye. */
  readonly size: Readonly<Vec3Tuple>;
  /** Particles at strength, amount and density 1. */
  readonly count: number;
  /** Metres: a drop's width or a flake's size. */
  readonly width: number;
  readonly opacity: number;
}

/** A near and a far volume of each kind: the near one gives depth, the far one the curtain. */
export const PRECIPITATION_VOLUMES: readonly PrecipitationVolume[] = [
  { kind: "rain", size: [16, 14, 16], count: 7000, width: 0.006, opacity: 0.6 },
  { kind: "rain", size: [56, 36, 56], count: 22000, width: 0.016, opacity: 0.55 },
  { kind: "snow", size: [14, 12, 14], count: 5000, width: 0.018, opacity: 1 },
  { kind: "snow", size: [52, 34, 52], count: 20000, width: 0.04, opacity: 0.95 },
];

/** Seconds a drop's streak spans (an exposure). */
const STREAK_SECONDS = 1 / 45;
/** Longest streak, metres. */
const STREAK_MAX = 1.5;
/** Share of the height the volume is lifted by: what would fall below the ground is not drawn. */
const LIFT = 0.28;
const NEAR_FADE = [0.25, 1.1] as const;
const TAU = Math.PI * 2;
/** The motion uses whole cycles in this period so the clock can wrap without jumping. */
export const PRECIPITATION_CLOCK_WRAP = 3600;

export interface PrecipitationUpdate {
  readonly camera: Camera;
  readonly cameraPosition: Readonly<Vec3Tuple>;
  readonly phase: Readonly<Vec3Tuple>;
  /** Velocity relative to the camera (m/s); the streaks' direction and length. */
  readonly velocity: Readonly<Vec3Tuple>;
  readonly count: number;
  readonly opacity: number;
  /** Rain: streak length factor; snow: flake size factor. */
  readonly scale: number;
  readonly flutter: number;
  /** Simulation seconds (wrapped by the caller). */
  readonly seconds: number;
  readonly color: Readonly<Vec3Tuple>;
}

export interface PrecipitationDrawing {
  readonly volume: PrecipitationVolume;
  readonly mesh: Mesh;
  update(values: PrecipitationUpdate): void;
  hide(): void;
  dispose(): void;
}

export function createPrecipitation(volume: PrecipitationVolume, visibility: Node<"float">, cover?: (position: Node<"vec3">) => Node<"float">): PrecipitationDrawing {
  const rain = volume.kind === "rain";
  const u = {
    size: uniform(new Vector3(...volume.size)),
    phase: uniform(new Vector3()),
    camera: uniform(new Vector3()),
    velocity: uniform(new Vector3(0, -1, 0)),
    opacity: uniform(0),
    scale: uniform(1),
    flutter: uniform(0),
    cycle: uniform(0),
    color: uniform(new Vector3(1, 1, 1)),
  };
  let main: Camera | null = null;
  const shown = uniform(1).onRenderUpdate(({ camera }: { camera: Camera }) => (main === null || camera === main ? 1 : 0));
  const vAlpha: AnyNode = varyingProperty("float", "vPrecipitationAlpha");
  const vCorner: AnyNode = varyingProperty("vec2", "vPrecipitationCorner");
  const vFlake: AnyNode = varyingProperty("vec2", "vPrecipitationFlake");

  const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  material.name = `precipitation-${volume.kind}`;
  material.toneMapped = true;
  material.positionNode = Fn(() => {
    const index = instanceIndex.toUint().mul(5);
    const seed = vec3(hash(index), hash(index.add(1)), hash(index.add(2))).toVar();
    const own = hash(index.add(3)).toVar();
    const other = hash(index.add(4)).toVar();
    const unit = fract(seed.add(u.phase)).sub(0.5).toVar();
    const relative = unit.mul(u.size).add(vec3(0, u.size.y.mul(LIFT), 0)).toVar();
    if (!rain) {
      // Two overlapping swings give an uneven descent as well as sideways drift.
      const swing = u.cycle.mul(floor(own.mul(640).add(390))).add(seed.x.mul(TAU)).toVar();
      const flutter = u.cycle.mul(floor(other.mul(870).add(620))).add(seed.z.mul(TAU)).toVar();
      const sway = vec3(sin(swing).add(sin(flutter).mul(0.35)), sin(flutter).mul(0.45), cos(swing).add(cos(flutter).mul(0.3)));
      relative.addAssign(sway.mul(u.flutter));
    }
    const distance = max(length(relative), 0.001).toVar();
    // A pixel's world size at this distance.
    const pixel = distance.mul(2).div(cameraProjectionMatrix.element(1).element(1).mul(screenSize.y)).toVar();
    const authored = rain ? float(volume.width).mul(own.mul(0.6).add(0.7)) : float(volume.width).mul(u.scale).mul(own.mul(own).mul(1.05).add(0.65));
    const width = max(authored, pixel.mul(rain ? 1 : 1.5)).toVar();
    const thin = clamp(authored.div(width), 0, 1);
    const span = rain ? min(length(u.velocity).mul(STREAK_SECONDS).mul(u.scale).mul(other.mul(0.5).add(0.75)), STREAK_MAX) : width;
    const edge = smoothstep(0.5, 0.38, abs(unit.x)).mul(smoothstep(0.5, 0.38, abs(unit.y))).mul(smoothstep(0.5, 0.38, abs(unit.z)));
    const near = smoothstep(NEAR_FADE[0], NEAR_FADE[1], distance);
    // Under a roof it does not fall (plan phase W3): fades with the cover, collapses where it is whole.
    const open = cover ? float(1).sub(cover(u.camera.add(relative))).toVar() : float(1);
    // Thin in one direction (a streak) fades by the width, in two (a flake) by the area.
    const corner = positionGeometry.xy;
    vCorner.assign(corner.mul(2));
    const drawn = cover ? shown.mul(smoothstep(0, 0.001, open)) : shown;
    const reach = corner.x.mul(width).mul(drawn);
    const rise = corner.y.mul(span).mul(drawn);
    const center = u.camera.add(relative);
    const alpha = edge.mul(near).mul(u.opacity).mul(open);
    if (rain) {
      const toCamera = relative.negate().div(distance);
      const along = normalize(u.velocity).toVar();
      const side = normalize(cross(along, toCamera).add(vec3(0.00001, 0, 0.00001)));
      vAlpha.assign(alpha.mul(thin));
      return center.add(side.mul(reach)).add(along.mul(rise));
    }
    const roll = u.cycle.mul(floor(other.mul(520).add(230))).add(seed.y.mul(TAU)).toVar();
    const tilt = u.cycle.mul(floor(own.mul(580).add(320))).add(seed.z.mul(TAU));
    const resolved = smoothstep(2, 6, authored.div(pixel)).toVar();
    const profile = mix(1, abs(cos(tilt)).mul(0.55).add(0.45), resolved);
    const x = reach.mul(profile).toVar();
    const right = cameraWorldMatrix.element(0).xyz;
    const up = cameraWorldMatrix.element(1).xyz;
    vFlake.assign(vec2(resolved, other));
    vAlpha.assign(alpha.mul(thin.mul(thin)).mul(other.mul(0.32).add(0.68)));
    return center.add(right.mul(x.mul(cos(roll)).sub(rise.mul(sin(roll)))))
      .add(up.mul(x.mul(sin(roll)).add(rise.mul(cos(roll)))));
  })();
  material.colorNode = u.color;
  material.opacityNode = Fn(() => {
    if (rain) return vAlpha.mul(float(1).sub(abs(vCorner.x))).mul(smoothstep(1, 0.2, abs(vCorner.y))).mul(visibility);
    const shape = smoothstep(0.38, 1, length(vCorner)).oneMinus().toVar();
    If(vFlake.x.greaterThan(0), () => {
      // Broad, overlapping lobes suggest clusters of crystals. Blend to one soft footprint below a few pixels.
      const core = smoothstep(0.18, 0.72, length(vCorner.mul(vec2(1.18, 1)))).oneMinus();
      const tip = smoothstep(0.10, 0.53, length(vCorner.sub(vec2(vFlake.y.mul(0.45).sub(0.06), 0.4)))).oneMinus();
      const side = smoothstep(0.08, 0.46, length(vCorner.sub(vec2(-0.40, vFlake.y.mul(0.45).sub(0.35))))).oneMinus();
      const cluster = max(core, max(tip.mul(0.88), side.mul(0.72)));
      shape.assign(mix(shape, cluster, vFlake.x));
    });
    return vAlpha.mul(shape).mul(visibility);
  })();

  const mesh = new Mesh(new PlaneGeometry(1, 1), material);
  mesh.name = `precipitation-${volume.kind}`;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.visible = false;
  mesh.raycast = () => {};
  (mesh as Mesh & { count?: number }).count = 1;
  return {
    volume,
    mesh,
    update(values) {
      main = values.camera;
      (mesh as Mesh & { count?: number }).count = Math.max(1, values.count);
      mesh.visible = values.count > 0 && values.opacity > 0;
      u.phase.value.set(...values.phase);
      u.camera.value.set(...values.cameraPosition);
      u.velocity.value.set(...values.velocity);
      if (u.velocity.value.lengthSq() < 1e-6) u.velocity.value.set(0, -1, 0);
      u.opacity.value = values.opacity * volume.opacity;
      u.scale.value = values.scale;
      u.flutter.value = values.flutter;
      u.cycle.value = values.seconds * (TAU / PRECIPITATION_CLOCK_WRAP);
      u.color.value.set(...values.color);
    },
    hide() {
      mesh.visible = false;
    },
    dispose() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
