// One body for the shadow of a model's opaque parts. A shadow map sees no material, yet each part of a building cast in
// a draw of its own, for every cascade: a house of three materials was three draws where one tells the same depth.
//
// - Only parts whose shadow is their plain triangles go in: nothing cut out, blended, displaced or masked, and the same
//   faces cast. At least two of them, else there is nothing to save. The others cast as before, an awning in the wind
//   (materials/clothWind.ts) among them. Without an alpha test a shadow reads no opacity.
// - The body is positions and indices alone, in the template's space. Batches of one template share it.
// - The sun's shadow cameras draw the body in place of the parts (shadowCasterLayers.ts); a spot or point light's
//   camera takes the main camera's layers, so there the parts cast themselves.

import { BufferAttribute, BufferGeometry, DoubleSide, MeshBasicNodeMaterial, Vector3, type Material, type Matrix4 } from "three/webgpu";
import { hasMovingCloth, materialCloth } from "../materials/clothWind.ts";

export interface ShadowBodyPart {
  readonly geometry: BufferGeometry;
  /** As the model has it: a world's copy (surfaceWeather.ts) changes no shadow but a cloth's. */
  readonly material: Material | Material[];
  readonly local: Matrix4;
}

export interface ShadowBody {
  /** Indices of the parts it stands for. */
  readonly parts: ReadonlySet<number>;
  readonly geometry: BufferGeometry;
  readonly material: Material;
  /** Reads the parts again when their vertices were written in place. */
  refresh(): void;
  release(): void;
}

const NODES = ["positionNode", "castShadowPositionNode", "castShadowNode", "depthNode", "maskNode", "maskShadowNode", "alphaTestNode", "vertexNode", "displacementMap"] as const;

/** Which faces of a plain opaque material cast; null when its shadow is more than its triangles. */
function castingSide(material: Material): string | null {
  const fields = material as unknown as Record<string, unknown>;
  if (!material.visible || material.transparent || material.alphaTest > 0 || material.alphaHash) return null;
  if (NODES.some((name) => fields[name] != null)) return null;
  return `${material.side}|${material.shadowSide ?? "-"}`;
}

function sideOf({ geometry, material }: ShadowBodyPart): string | null {
  if (!geometry.attributes.position || Object.keys(geometry.morphAttributes).length > 0) return null;
  if (geometry.drawRange.start !== 0 || geometry.drawRange.count !== Infinity) return null;
  const all = Array.isArray(material) ? material : [material];
  if (all.some((one) => materialCloth(one)) && hasMovingCloth(geometry)) return null;
  const sides = new Set(all.map(castingSide));
  return sides.size === 1 ? [...sides][0]! : null;
}

const point = new Vector3();

function writePositions(parts: readonly ShadowBodyPart[], out: Float32Array): void {
  let at = 0;
  for (const { geometry, local } of parts) {
    const position = geometry.attributes.position!;
    for (let i = 0; i < position.count; i += 1, at += 3) point.fromBufferAttribute(position, i).applyMatrix4(local).toArray(out, at);
  }
}

function bodyGeometry(parts: readonly ShadowBodyPart[]): BufferGeometry {
  const sum = (count: (part: ShadowBodyPart) => number): number => parts.reduce((total, part) => total + count(part), 0);
  const positions = new Float32Array(sum(({ geometry }) => geometry.attributes.position!.count) * 3);
  const indices = new Uint32Array(sum(({ geometry }) => geometry.index?.count ?? geometry.attributes.position!.count));
  let base = 0, at = 0;
  for (const { geometry, local } of parts) {
    const { index } = geometry, vertices = geometry.attributes.position!.count, count = index?.count ?? vertices;
    // A mirrored part turns its faces round.
    const flip = local.determinant() < 0;
    for (let i = 0; i < count; i += 1) {
      const from = flip && i % 3 !== 0 ? i + (i % 3 === 1 ? 1 : -1) : i;
      indices[at + i] = base + (index ? index.getX(from) : from);
    }
    at += count;
    base += vertices;
  }
  writePositions(parts, positions);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.name = "shadow body";
  return geometry;
}

interface Shared { readonly parts: readonly ShadowBodyPart[]; readonly geometry: BufferGeometry; versions: readonly number[]; uses: number }

/** By the first part's geometry: a template's batches (one a cell) draw the same geometries. */
const shared = new WeakMap<BufferGeometry, Shared[]>();
const versionOf = ({ geometry }: ShadowBodyPart): number => (geometry.attributes.position as BufferAttribute).version ?? 0;
const materials = new Map<string, Material>();

function materialFor(key: string, like: Material): Material {
  let material = materials.get(key);
  if (!material) {
    materials.set(key, (material = new MeshBasicNodeMaterial({ side: like.side ?? DoubleSide })));
    material.shadowSide = like.shadowSide;
    material.name = "shadow body";
  }
  return material;
}

/** The body of the parts that can share one; null when fewer than two can. */
export function shadowBodyOf(parts: readonly ShadowBodyPart[]): ShadowBody | null {
  const bySide = new Map<string, number[]>();
  for (const [index, part] of parts.entries()) {
    const side = sideOf(part);
    if (side !== null) bySide.set(side, [...(bySide.get(side) ?? []), index]);
  }
  const [side, members] = [...bySide].sort(([, a], [, b]) => b.length - a.length)[0] ?? ["", []];
  if (members.length < 2) return null;
  const own = members.map((index) => parts[index]!), first = own[0]!.geometry;
  const known = shared.get(first) ?? [];
  shared.set(first, known);
  let entry = known.find((one) => one.parts.length === own.length
    && one.parts.every(({ geometry, local }, i) => geometry === own[i]!.geometry && local.equals(own[i]!.local)));
  if (!entry) {
    // The caller's matrices may change after this.
    const kept = own.map((part) => ({ ...part, local: part.local.clone() }));
    known.push(entry = { parts: kept, geometry: bodyGeometry(kept), versions: kept.map(versionOf), uses: 0 });
  }
  const use = entry;
  use.uses += 1;
  let released = false;
  const { material } = own[0]!;
  return {
    parts: new Set(members),
    geometry: use.geometry,
    material: materialFor(side, Array.isArray(material) ? material[0]! : material),
    refresh() {
      const versions = use.parts.map(versionOf);
      if (versions.every((version, i) => version === use.versions[i])) return;
      use.versions = versions;
      const position = use.geometry.attributes.position as BufferAttribute;
      writePositions(use.parts, position.array as Float32Array);
      position.needsUpdate = true;
      use.geometry.boundingBox = use.geometry.boundingSphere = null;
    },
    release() {
      if (released) return;
      released = true;
      if ((use.uses -= 1) > 0) return;
      known.splice(known.indexOf(use), 1);
      use.geometry.dispose();
    },
  };
}
