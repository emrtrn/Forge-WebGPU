import { Vector4 } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { RUT_RIPPLE_LIMIT } from "../../engine/terrain/terrainDeformation.ts";
import type { LakeRipple } from "../../engine/water/lakeInteraction.ts";
import { hash12Node } from "./waterRipples.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;
const { Fn, If, Loop, abs, cameraPosition, cos, dot, exp, float, floor, fract, length, max, min, mix,
  normalize, positionWorld, pow, reflect, sin, smoothstep, uint, uniform, uniformArray, vec2, vec3 } = TSL;

function noise(point: AnyNode): AnyNode {
  const cell = floor(point);
  const f = fract(point);
  const u = f.mul(f).mul(float(3).sub(f.mul(2)));
  return mix(
    mix(hash12Node(cell), hash12Node(cell.add(vec2(1, 0))), u.x),
    mix(hash12Node(cell.add(vec2(0, 1))), hash12Node(cell.add(1)), u.x),
    u.y,
  );
}

/** Forded ruts keep small dry gaps; the mask stays fixed in world space. */
function patch(world: AnyNode, depth: AnyNode): AnyNode {
  const grain = noise(world.mul(2.8)).mul(.75).add(noise(world.mul(7.1).add(17)).mul(.25));
  const threshold = mix(.66, .51, smoothstep(.02, .14, depth));
  return smoothstep(threshold.sub(.06), threshold.add(.06), grain);
}

export function createTerrainRutWater() {
  const time = uniform(0);
  const count = uniform(0, "uint");
  const rings = Array.from({ length: RUT_RIPPLE_LIMIT }, () => new Vector4());
  const ringNodes = uniformArray(rings, "vec4");

  return {
    update(dt: number, active: readonly LakeRipple[]): void {
      time.value += dt > 0 && Number.isFinite(dt) ? dt : 0;
      count.value = Math.min(rings.length, active.length);
      for (let index = 0; index < count.value; index += 1) {
        const ripple = active[index]!;
        rings[index]!.set(ripple.x, ripple.z, ripple.age, ripple.strength);
      }
    },
    /** Terrain material film over the calm rut floor, with bounded analytic tyre wavefronts. */
    surface(depth: AnyNode, profileWet: AnyNode, normalY: AnyNode, berm: AnyNode, covered: AnyNode,
      depthAt: (point: AnyNode) => AnyNode) {
      const world = positionWorld.xz;
      const mask = smoothstep(.02, .08, depth).mul(smoothstep(.4, .8, profileWet))
        .mul(smoothstep(.94, .995, normalY)).mul(float(1).sub(smoothstep(.002, .012, berm)))
        .mul(float(1).sub(covered)).mul(patch(world, depth));
      const waves = Fn(() => {
        const result = vec3(0).toVar();
        If(mask.greaterThan(.001), () => {
          const a = dot(world, vec2(19, 13)).add(time.mul(.55));
          const b = dot(world, vec2(-11, 23)).sub(time.mul(.37));
          const micro = vec2(.018, .012).mul(cos(a)).add(vec2(-.01, .02).mul(cos(b)));
          result.assign(vec3(micro, 0));
          Loop({ start: uint(0), end: count, type: "uint", condition: "<" }, ({ i }: { i: AnyNode }) => {
            const ring = ringNodes.element(i);
            const offset = world.sub(ring.xy).toVar();
            const distance = length(offset).toVar();
            const band = distance.sub(ring.z.mul(.7).add(.06)).toVar();
            If(abs(band).lessThan(.3).and(distance.lessThan(1.3)), () => {
              // A dry break in the rut must stop a ring, even when both ends hold water.
              const pathDepth = min(depthAt(world.sub(offset.mul(.25))), min(
                depthAt(world.sub(offset.mul(.5))), depthAt(world.sub(offset.mul(.75)))));
              const envelope = exp(band.mul(band).div(-.0256)).mul(exp(ring.z.mul(-1.8)))
                .mul(smoothstep(0, .07, ring.z)).mul(ring.w).mul(smoothstep(.015, .045, pathDepth));
              const phase = band.mul(26.18);
              const slope = cos(phase).mul(26.18).sub(band.div(.0128).mul(sin(phase))).mul(envelope).mul(.035);
              result.addAssign(vec3(offset.div(max(distance, .01)).mul(slope), max(0, cos(phase)).mul(envelope)));
            });
          });
        });
        return result;
      })();
      const normal = normalize(vec3(waves.x.negate(), 1, waves.y.negate()));
      const view = normalize(cameraPosition.sub(positionWorld));
      const reflected = reflect(view.negate(), normal);
      const sky = mix(vec3(.55, .62, .68), vec3(.18, .35, .58), smoothstep(0, .8, reflected.y));
      const fresnel = pow(float(1).sub(max(dot(view, normal), 0)), 5);
      const glint = vec3(.50, .44, .32).mul(min(1, waves.z)).mul(.45);
      return {
        mask, normal,
        roughness: noise(world.mul(5)).mul(.04).add(.24),
        light: sky.mul(fresnel.mul(.20).add(.015)).add(glint).mul(mask),
      };
    },
  };
}
