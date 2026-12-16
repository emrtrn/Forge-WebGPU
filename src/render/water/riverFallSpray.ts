// Torn water and mist of a river's falls, in the late layer (pipeline/lateLayer.ts): two instanced draws per river,
// moved in the vertex shader by the river's clock alone. No state, no buffer written after the build.
//
// - Strands follow the sheet's own parabola (engine/water/riverFalls.ts), come loose on the way down and drift ahead
//   of it, stretched along their velocity.
// - Mist rises from the foot, spreads, drifts downstream and with the wind, and fades softly into rock and water.
//
// Unlit, as rain and snow are: the colour is the air's. TSL's typings reject several valid uses here; taken untyped.

import { Frustum, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Sphere, Vector3, type Camera, type Texture } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { riverFallSpray, type RiverFall } from "../../engine/water/riverFallSpray.ts";
import type { LateLayer } from "../pipeline/lateLayer.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;
const { abs, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, cross, float, Fn, floor, fract, hash, length, max, min, mix, modelWorldMatrix, normalize, positionGeometry, screenSize, sin, smoothstep, texture, uniform, varyingProperty, vec2, vec3, vec4 } = TSL;

/** Metres: the spray thins out over the last of it and the draws stop at its end. */
const STRAND_REACH = [90, 160] as const;
const MIST_REACH = [260, 420] as const;
/** Seconds of movement a strand spans. */
const STRAND_SECONDS = 0.085;
/** The clock wraps here: far beyond any fall, small enough for float32. */
const CLOCK_WRAP = 3600;
const SHARE = { high: 1, medium: 0.5, low: 0 } as const;

export interface RiverSprayLook {
  /** 0..2, loose strands. */
  readonly spray: number;
  /** 0..2, the mist's density. */
  readonly mist: number;
  readonly mistSize: number;
  readonly brightness: number;
}

export interface RiverSprayFrame {
  readonly camera: Camera;
  readonly seconds: number;
  readonly quality: "low" | "medium" | "high";
  readonly look: RiverSprayLook;
  readonly air: readonly [number, number, number];
  /** Metres per second. */
  readonly wind: readonly [number, number];
}

export function createRiverFallSpray(falls: readonly RiverFall[], anchor: readonly [number, number, number], foamTexture: Texture, late: LateLayer) {
  const u = {
    seconds: uniform(0), color: uniform(new Vector3(1, 1, 1)), opacity: uniform(1), mist: uniform(1), size: uniform(1), wind: uniform(new Vector3()),
  };
  let main: Camera | null = null;
  // The frame's own camera only: drawn straight to the canvas, the layer hangs in the scene that reflections draw too.
  const shown = uniform(1).onRenderUpdate(({ camera }: { camera: Camera }) => (main === null || camera === main ? 1 : 0));
  const start: AnyNode = attribute("sprayStart", "vec4"), path: AnyNode = attribute("sprayPath", "vec4"), seed: AnyNode = attribute("spraySeed", "vec4");
  const corner: AnyNode = positionGeometry.xy;

  const make = (kind: "strands" | "mist") => {
    const { count, ...data } = riverFallSpray(falls, kind);
    const plane = new PlaneGeometry(1, 1), geometry = new InstancedBufferGeometry();
    geometry.setIndex(plane.getIndex());
    geometry.setAttribute("position", plane.getAttribute("position"));
    geometry.setAttribute("sprayStart", new InstancedBufferAttribute(data.start, 4));
    geometry.setAttribute("sprayPath", new InstancedBufferAttribute(data.path, 4));
    geometry.setAttribute("spraySeed", new InstancedBufferAttribute(data.seed, 4));
    geometry.instanceCount = 0;
    const alpha: AnyNode = varyingProperty("float", `v${kind}Alpha`), at: AnyNode = varyingProperty("vec4", `v${kind}At`);
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    material.name = `river-fall-${kind}`;
    material.colorNode = u.color;
    const world = (point: AnyNode) => modelWorldMatrix.mul(vec4(point, 1)).xyz;
    material.positionNode = kind === "strands" ? Fn(() => {
      const cycle = u.seconds.div(seed.x).add(start.w).toVar(), t = fract(cycle).toVar();
      // Every drop of the particle is another one.
      const turn = floor(cycle).mul(7.13).add(seed.z.mul(911)).toVar();
      const a = hash(turn).toVar(), b = hash(turn.add(1.7)).toVar();
      const along = vec3(path.x, 0, path.z).toVar();
      const ahead = normalize(along.add(vec3(1e-5, 0, 0))).toVar(), side = vec3(ahead.z.negate(), 0, ahead.x);
      // Torn from the sheet somewhere on its way, it keeps a little of the push that tore it.
      const loose = mix(0.02, 0.62, a).toVar(), free = max(t.sub(loose), 0).mul(seed.x).toVar();
      const push = mix(0.35, 1.5, b).toVar(), drift = seed.y.mul(0.7).add(seed.w.sub(0.5)).mul(0.9).toVar();
      const gravity = path.y.sub(path.w).toVar();
      const relative = start.xyz.add(along.mul(t)).add(ahead.mul(free.mul(push).add(0.12))).add(side.mul(free.mul(drift)))
        .sub(vec3(0, path.w.mul(t).add(gravity.mul(t).mul(t)), 0)).toVar();
      const velocity = along.div(seed.x).add(ahead.mul(push)).add(side.mul(drift)).sub(vec3(0, path.w.add(gravity.mul(t).mul(2)).div(seed.x), 0)).toVar();
      const toCamera = cameraPosition.sub(world(relative)).toVar(), distance = max(length(toCamera), 0.001).toVar();
      const run = normalize(velocity).toVar();
      const across = normalize(cross(run, toCamera).add(vec3(1e-5, 0, 1e-5))).toVar();
      const pixel = distance.mul(2).div(cameraProjectionMatrix.element(1).element(1).mul(screenSize.y));
      const authored = mix(0.05, 0.2, b.mul(b)).toVar(), width = max(authored, pixel.mul(1.3)).toVar();
      const span = min(length(velocity).mul(STRAND_SECONDS).mul(mix(0.7, 1.6, seed.w)), path.y.mul(0.22)).add(authored).toVar();
      alpha.assign(smoothstep(loose, loose.add(0.12), t).mul(smoothstep(1, 0.94, t)).mul(clamp(authored.div(width), 0, 1))
        .mul(smoothstep(STRAND_REACH[1], STRAND_REACH[0], distance)).mul(smoothstep(0.3, 1.5, distance)).mul(0.85));
      at.assign(vec4(corner.mul(2), seed.z.mul(5).add(a), seed.w.mul(3).add(b)));
      return relative.add(across.mul(corner.x.mul(width).mul(shown))).add(run.mul(corner.y.mul(span).mul(shown)));
    })() : Fn(() => {
      // A higher fall throws its mist higher and keeps it longer.
      const reach = path.y.sqrt().toVar();
      const cycle = u.seconds.div(reach.mul(0.75).add(1.6).mul(mix(0.8, 1.25, seed.w))).add(start.w).toVar(), t = fract(cycle).toVar();
      const turn = floor(cycle).mul(5.31).add(seed.z.mul(733)).toVar();
      const a = hash(turn).toVar(), b = hash(turn.add(2.3)).toVar(), c = hash(turn.add(4.1)).toVar();
      const ahead = normalize(vec3(path.x, 0, path.z).add(vec3(1e-5, 0, 0))).toVar(), side = vec3(ahead.z.negate(), 0, ahead.x);
      const slow = float(1).sub(float(1).sub(t).pow(2)).toVar();
      const relative = start.xyz.add(ahead.mul(a.sub(0.35).mul(1.5).add(slow.mul(reach).mul(mix(0.4, 1.5, b)))))
        .add(side.mul(seed.y.mul(0.6).add(c.sub(0.5)).mul(slow).mul(reach).mul(0.6)))
        .add(vec3(0, slow.mul(reach).mul(mix(0.25, 1.1, c)).add(0.2), 0)).add(u.wind.mul(t.mul(t).mul(2))).toVar();
      const toCamera = cameraPosition.sub(world(relative)).toVar(), distance = length(toCamera).toVar();
      const size = reach.mul(mix(0.45, 1.5, slow)).mul(mix(0.7, 1.3, a)).mul(u.size).toVar();
      const right = vec3(cameraViewMatrix.element(0).x, cameraViewMatrix.element(1).x, cameraViewMatrix.element(2).x).toVar();
      const up = vec3(cameraViewMatrix.element(0).y, cameraViewMatrix.element(1).y, cameraViewMatrix.element(2).y).toVar();
      alpha.assign(smoothstep(0, 0.18, t).mul(smoothstep(1, 0.35, t)).mul(smoothstep(MIST_REACH[1], MIST_REACH[0], distance))
        // A puff as large as the view is a fog the eye is in, not a card in front of it.
        .mul(smoothstep(size.mul(0.4), size.mul(1.4).add(1), distance)).mul(u.mist).mul(0.3));
      const angle = b.mul(6.283).add(t.mul(c.sub(0.5))).toVar();
      const turned = vec2(corner.x.mul(cos(angle)).sub(corner.y.mul(sin(angle))), corner.x.mul(sin(angle)).add(corner.y.mul(cos(angle))));
      at.assign(vec4(corner.mul(2), a.mul(7).add(t.mul(0.06)), c.mul(7)));
      return relative.add(right.mul(turned.x).add(up.mul(turned.y)).mul(size).mul(shown));
    })();
    const visibility = late.visibility(kind === "mist" ? 1.2 : 0.15);
    material.opacityNode = Fn(() => {
      if (kind === "strands") {
        const broken = texture(foamTexture, vec2(at.x.mul(0.06).add(at.z), at.y.mul(0.16).add(at.w))).r;
        return clamp(alpha.mul(float(1).sub(at.x.mul(at.x))).mul(smoothstep(1, 0.25, abs(at.y))).mul(smoothstep(0.2, 0.6, broken)).mul(u.opacity), 0, 1).mul(visibility);
      }
      const wisp = texture(foamTexture, at.xy.mul(0.13).add(at.zw)).r;
      return clamp(alpha.mul(smoothstep(1, 0.05, length(at.xy))).mul(mix(0.55, 1.2, wisp)), 0, 1).mul(visibility);
    })();
    const mesh = new Mesh(geometry, material);
    mesh.name = `river-fall-${kind}`;
    mesh.position.set(...anchor);
    // Culled in `update`, by the falls rather than by the whole river.
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.raycast = () => {};
    return { mesh, geometry, count, dispose() { mesh.removeFromParent(); geometry.dispose(); plane.dispose(); material.dispose(); } };
  };
  const strands = make("strands"), mist = make("mist");
  const spheres = falls.map(({ lip, foot, height, left, right }) => new Sphere(
    new Vector3((lip[0] + foot[0]) / 2 + anchor[0], (lip[1] + foot[1]) / 2 + anchor[1], (lip[2] + foot[2]) / 2 + anchor[2]),
    Math.hypot(height, foot[0] - lip[0], foot[2] - lip[2]) / 2 + Math.max(left, right) + 3 * Math.sqrt(height) + 2));
  const frustum = new Frustum(), matrix = new Matrix4(), eye = new Vector3();
  late.root.add(mist.mesh, strands.mesh);

  const hide = () => { strands.mesh.visible = mist.mesh.visible = false; };
  return {
    update({ camera, seconds, quality, look, air, wind }: RiverSprayFrame) {
      main = camera;
      const share = SHARE[quality];
      camera.getWorldPosition(eye);
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem, camera.reversedDepth);
      let nearest = Infinity;
      for (const sphere of spheres) if (frustum.intersectsSphere(sphere)) nearest = Math.min(nearest, sphere.distanceToPoint(eye));
      // Above 1 the strands grow more solid: their number is the build's.
      strands.geometry.instanceCount = Math.ceil(strands.count * share * Math.min(1, look.spray));
      mist.geometry.instanceCount = Math.ceil(mist.count * share);
      strands.mesh.visible = late.prepared.has(strands.mesh) && strands.geometry.instanceCount > 0 && nearest < STRAND_REACH[1];
      mist.mesh.visible = late.prepared.has(mist.mesh) && mist.geometry.instanceCount > 0 && look.mist > 0 && nearest < MIST_REACH[1];
      u.seconds.value = seconds % CLOCK_WRAP;
      u.opacity.value = Math.max(1, look.spray);
      // Half the puffs are each a little denser, so the cloud stays.
      u.mist.value = look.mist * (share < 1 ? 1.5 : 1);
      u.size.value = look.mistSize;
      u.color.value.set(...air).multiplyScalar(3.6 * look.brightness);
      u.wind.value.set(wind[0], 0, wind[1]);
    },
    hide,
    dispose() { strands.dispose(); mist.dispose(); },
  };
}
