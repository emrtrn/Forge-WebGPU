import { Color, type Node } from "three/webgpu";
import { exp, float, Fn, If, max, min, mix, uniform, vec4 } from "three/tsl";

export interface UnderwaterSample {
  readonly immersion: number;
  readonly absorptionDistance: number;
  readonly color: string;
}

export function createUnderwaterView() {
  const immersion = uniform(0);
  const absorption = uniform(9);
  const color = uniform(new Color());
  return {
    get active() { return immersion.value > 0; },
    set(sample: UnderwaterSample | null) {
      immersion.value = sample?.immersion ?? 0;
      if (sample) {
        absorption.value = sample.absorptionDistance;
        color.value.set(sample.color);
      }
    },
    compose(input: Node<"vec4">, viewZ: Node<"float">): Node<"vec4"> {
      return Fn(() => {
        const composed = vec4(input).toVar();
        If(immersion.greaterThan(0), () => {
          const travel = min(max(viewZ.negate(), 0), 100);
          const extinction = float(1).sub(exp(travel.div(absorption).negate()));
          const fade = immersion.div(0.16).clamp(0, 1);
          composed.assign(vec4(mix(composed.rgb, color, extinction.mul(fade)), composed.a));
        });
        return composed;
      })();
    },
  };
}

export type UnderwaterView = ReturnType<typeof createUnderwaterView>;
