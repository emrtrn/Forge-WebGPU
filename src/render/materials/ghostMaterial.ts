// See-through, tinted copies of a model's materials (forge.modelGhost). The
// copy keeps the source's look, lighting and weather; only what it puts out
// changes: the tint takes over the colour, not the light and dark, and the
// opacity thins the whole. Tint and opacity are read from the material at each
// draw, so every ghost shares the source's program shape and a change
// compiles nothing.

import { Color, MeshBasicNodeMaterial, MeshStandardNodeMaterial, NodeMaterial, type Material, type Node } from "three/webgpu";
import * as TSLTyped from "three/tsl";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;
const { luminance, materialReference, max, mix, output, vec4 } = TSL;

export interface GhostLook {
  readonly color: string;
  /** 0..1, the colour's share. */
  readonly tint: number;
  readonly opacity: number;
}

type Ghost = NodeMaterial & { forgeGhostColor: Color; forgeGhostTint: number; forgeGhostOpacity: number };

const color = materialReference("forgeGhostColor", "color");
/** The tint as bright as what it covers. */
const tinted = color.mul(luminance(output.rgb).div(max(luminance(color), 0.02)));
const ghostOutput = vec4(mix(output.rgb, tinted, materialReference("forgeGhostTint", "float")), output.a.mul(materialReference("forgeGhostOpacity", "float"))) as Node<"vec4">;

/** A node copy of `source`; three's own conversion, for a material the surface weather left alone. */
function nodeCopy(source: Material): NodeMaterial {
  if (source instanceof NodeMaterial) return source.clone() as NodeMaterial;
  const lit = (source as Material & { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial === true;
  const copy = lit ? new MeshStandardNodeMaterial() : new MeshBasicNodeMaterial();
  copy.copy(source as never);
  return copy;
}

/** A ghost's own material; the caller disposes it. */
export function createGhostMaterial(source: Material): NodeMaterial {
  const copy = nodeCopy(source) as Ghost;
  copy.name = `${source.name || "material"} (ghost)`;
  copy.transparent = true;
  copy.depthWrite = true;
  copy.outputNode = ghostOutput;
  copy.forgeGhostColor = new Color();
  copy.forgeGhostTint = 0;
  copy.forgeGhostOpacity = 1;
  return copy;
}

export function setGhostLook(material: NodeMaterial, look: GhostLook): void {
  const ghost = material as Ghost;
  ghost.forgeGhostColor.set(look.color);
  ghost.forgeGhostTint = look.tint;
  ghost.forgeGhostOpacity = look.opacity;
}
