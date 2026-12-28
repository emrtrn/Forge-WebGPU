// Plants on the GPU-driven foliage path (vegetation plan PG2, §5.4 / §6.9):
// what the foliage binding (a foliage type with a family) and the plant
// binding (a single `forge.plant` actor) share in one world, so the same
// family looks the same in both (PV-WES-02):
//
// - one wind (render/foliage/foliageWind.ts) and simulation clock;
// - per family one set of appearance uniforms, resolved once a frame from
//   the live WES state (engine/plant/plantResponse.ts): leaves shown, tint,
//   snow on wood / leaves, wetness, wind flexibility;
// - the instance-shading hook that applies them (`plantShading`): a leaf
//   cluster draws while its stable shedding threshold (`_leaf`.x, the same id
//   at every LOD), shifted a little per instance, is below the leaves shown,
//   in the shadow too; the season tint with a per-leaf spread (`_leaf`.y);
//   snow on up-facing wood and leaves × the family's acceptance (undersides
//   stay dark); wetness darkens and smooths; the sway from the vertex weights
//   scaled by the family's flexibility.
// A crown family (generator version 6, vegetation plan PG5b) also reads the
// crown light its meshes carry (`_leaf`.y on leaves and wood): the inside
// darkens, the leaves keep the crown's normals on both sides of a card and let
// light through (leafLighting.ts).
// The impostor LOD takes the same appearance per pixel (impostorMaterial.ts).
// Leaf cards carry blossom and fruit masks. Herbs carry flower thresholds in vertex alpha.
// Foliage with root tint samples the terrain at its swayed vertices.
// Season changes move uniforms only: no program is rebuilt and nothing is
// written back to the family, the level or the placements.

import { attribute, clamp, float, fract, hash, materialColor, max, mix, negateOnBackSide, normalize, normalViewGeometry, normalWorld, smoothstep, texture, uniform, uv, varying, vec2, vec3, vec4, vertexColor } from "three/tsl";
import { Color, NormalBlending, Vector3, type Node, type NodeMaterial, type Texture } from "three/webgpu";
import type { RenderWorldView } from "../sync/renderBinding.ts";
import { resolveWorldWind } from "../../engine/environment/worldWind.ts";
import { WorldEnvironmentKey } from "../../engine/environment/worldEnvironmentRuntime.ts";
import { linearTint, resolvePlantAppearance, type PlantResponseProfile } from "../../engine/plant/plantResponse.ts";
import { createFoliageWind, type FoliageSway, type FoliageWind } from "../foliage/foliageWind.ts";
import type { InstanceShading } from "../gpu/instanceShading.ts";
import type { SampleTerrainSurface } from "../materials/terrainSurfaceSample.ts";
import { applyImpostor, isImpostor } from "./impostorMaterial.ts";
import { crownShade, crownTerms, instanceTone, seasonTint, termAlbedo, termNormalView, throughColor } from "./crownShading.ts";
import { lightLeaves } from "./leafLighting.ts";
import { herbColor, herbVertex } from "./herbShading.ts";
import { cardSeen, plantSnow, snowPlace, underSnow } from "./plantSnow.ts";
import { snowLookSetting } from "../../engine/environment/snowLook.ts";

/** What drawing needs of a `forge.plantFamily`. */
export interface PlantFamilyDraw {
  readonly id: string;
  /** Material GUIDs of slot 0 (wood) and slot 1 (leaves); a slot without one keeps the GLB's ("Wood" / "Leaf"). */
  readonly wood: string | null;
  readonly leaf: string | null;
  readonly leafLods?: readonly string[];
  /** Meshes of the crown generator (version 6): crown light, crown normals, light through the leaves. */
  readonly crown: boolean;
  /** A crown's thin wood: what its bark's colour is multiplied by (linear). */
  readonly twigTint: readonly [number, number, number];
  readonly response: PlantResponseProfile;
  readonly points?: PlantPointsDraw | null;
}

type LinearRgb = readonly [number, number, number];
export interface PlantPointsDraw {
  /** Null for a directly supplied editor texture. */
  readonly mask: string | null;
  readonly blossom: LinearRgb;
  readonly center: LinearRgb;
  readonly fruit: LinearRgb;
}

const floatUniform = (value: number) => uniform(value);
const vectorUniform = (value: Vector3) => uniform(value);
type FloatUniform = ReturnType<typeof floatUniform>;
type VectorUniform = ReturnType<typeof vectorUniform>;
type PointsAppearance = { readonly blossom: FloatUniform; readonly fruit: FloatUniform };
type HerbAppearance = { readonly blossom: FloatUniform; readonly dry: FloatUniform; readonly dryColor: VectorUniform };
type PointsShading = { readonly map: Texture; readonly blossom: VectorUniform; readonly center: VectorUniform; readonly fruit: VectorUniform; readonly amounts: PointsAppearance };
type GroundTint = { readonly sample: SampleTerrainSurface; readonly strength: number; readonly height: number };
type RootTint = (rgb: Node<"vec3">) => Node<"vec3">;

interface Appearance {
  profile: PlantResponseProfile;
  readonly foliage: FloatUniform;
  readonly tint: VectorUniform;
  readonly snowWood: FloatUniform;
  readonly snowLeaf: FloatUniform;
  readonly wet: FloatUniform;
  readonly windFlex: FloatUniform;
  readonly translucency: FloatUniform;
  readonly crownDepth: FloatUniform;
  points?: PointsAppearance;
  herb?: HerbAppearance;
}

/** A lit node material's roughness slot (NodeMaterial does not declare it). */
type Lit = { roughnessNode?: Node | null };
type Crowned = { normalNode: Node<"vec3"> | null; aoNode: Node<"float"> | null };

export interface PlantWorld {
  readonly wind: FoliageWind;
  /** Once a frame (the first binding to call it wins): wind, clock and every family's appearance. */
  sync(frame: object, dt: number, camera: { x: number; y: number; z: number } | null): void;
  /** The hook of a family's instances (with its sway, if any). */
  shading(family: PlantFamilyDraw, sway: FoliageSway | null, fadeEnd: number, points?: Texture | null, groundTint?: GroundTint): InstanceShading;
  /** A drawn family's response edited (an editor preview): its uniforms follow, no program is rebuilt. */
  setResponse(family: string, response: PlantResponseProfile): void;
}

const worlds = new WeakMap<object, PlantWorld>();
const SNOW = new Color("#f2f5fa");

/** The plant drawing of one render world, made on first use. */
export function plantWorld(world: Pick<RenderWorldView, "services" | "componentsOf">): PlantWorld {
  const existing = worlds.get(world);
  if (existing) return existing;
  const wind = createFoliageWind();
  const appearances = new Map<string, Appearance>();
  let lastFrame: object | null = null;
  let seconds = 0;
  const snowColor = vectorUniform(new Vector3(SNOW.r, SNOW.g, SNOW.b));
  const snowClumps = floatUniform(1);
  const herbDryColor = (profile: PlantResponseProfile) => linearTint(profile.herb?.dryColor ?? "#c2a671");

  const appearanceOf = (family: PlantFamilyDraw): Appearance => {
    let entry = appearances.get(family.id);
    if (!entry) {
      entry = {
        profile: family.response,
        foliage: floatUniform(1), tint: vectorUniform(new Vector3(1, 1, 1)), snowWood: floatUniform(0), snowLeaf: floatUniform(0), wet: floatUniform(0), windFlex: floatUniform(1),
        translucency: floatUniform(1), crownDepth: floatUniform(1),
      };
      appearances.set(family.id, entry);
    } else {
      entry.profile = family.response;
    }
    return entry;
  };

  const resolve = (): void => {
    const runtime = world.services.get(WorldEnvironmentKey);
    const state = runtime?.controller.current() ?? null;
    snowClumps.value = snowLookSetting(runtime?.environment?.surface, "snowClumps");
    for (const entry of appearances.values()) {
      const look = resolvePlantAppearance(entry.profile, state);
      entry.foliage.value = look.foliage;
      entry.tint.value.set(look.tint[0], look.tint[1], look.tint[2]);
      entry.snowWood.value = look.snowWood;
      entry.snowLeaf.value = look.snowLeaf;
      entry.wet.value = look.wet;
      entry.windFlex.value = look.windFlex;
      entry.translucency.value = look.translucency;
      entry.crownDepth.value = look.crownDepth;
      if (entry.points) {
        entry.points.blossom.value = look.blossom;
        entry.points.fruit.value = look.fruit;
      }
      if (entry.herb) {
        entry.herb.blossom.value = look.blossom;
        entry.herb.dry.value = look.dry;
      }
    }
  };

  const plant: PlantWorld = {
    wind,
    sync(frame, dt, camera) {
      if (frame === lastFrame) return;
      lastFrame = frame;
      if (Number.isFinite(dt) && dt > 0) seconds += dt;
      wind.update(resolveWorldWind(world), seconds, camera ?? { x: 0, y: 0, z: 0 });
      resolve();
    },
    setResponse(family, response) {
      const entry = appearances.get(family);
      if (!entry) return;
      entry.profile = response;
      entry.herb?.dryColor.value.set(...herbDryColor(response));
    },
    shading(family, sway, fadeEnd, points, groundTint) {
      const look = appearanceOf(family);
      const herb = family.response.herb?.enabled
        ? look.herb ??= { blossom: floatUniform(1), dry: floatUniform(0), dryColor: vectorUniform(new Vector3()) }
        : null;
      herb?.dryColor.value.set(...herbDryColor(look.profile));
      let dots: PointsShading | null = null;
      if (points && family.points) {
        const { blossom, center, fruit } = family.points;
        const color = (rgb: LinearRgb) => vectorUniform(new Vector3(...rgb));
        const amounts = look.points ??= { blossom: floatUniform(0), fruit: floatUniform(0) };
        dots = { map: points, blossom: color(blossom), center: color(center), fruit: color(fruit), amounts };
      }
      resolve();
      const swayHook = sway ? wind.shading(sway, fadeEnd, look.windFlex) : null;
      const tintStrength = groundTint ? floatUniform(groundTint.strength) : null;
      const tintHeight = groundTint ? floatUniform(groundTint.height) : null;
      return (material, instance, role) => {
        // The impostor LOD (PG3): the same appearance per pixel, no sway.
        if (isImpostor(material)) {
          return applyImpostor(material, instance, role, {
            foliage: look.foliage, tint: look.tint, snowWood: look.snowWood, snowLeaf: look.snowLeaf, wet: look.wet, snowColor, snowClumps,
            crown: family.crown ? { translucency: look.translucency, depth: look.crownDepth } : null,
          });
        }
        const name = (material as { name?: string }).name ?? "";
        const isLeaf = name === family.leaf || (family.leafLods?.includes(name) ?? false) || (family.leaf === null && name === "Leaf");
        const isWood = name === family.wood || (family.wood === null && name === "Wood");
        // Grass models carry painted vertex colours and no seasonal leaf mask.
        const isGrass = family.leaf === null && (name === "Grass" || name === "GrassBase");
        const swayed = swayHook?.(material, instance, role);
        const growth = isGrass && herb ? herbVertex(material, instance, look.foliage, herb.blossom, swayed?.worldOffset) : null;
        let rootTint: RootTint | null = null;
        if ((isLeaf || isGrass) && role !== "shadow" && groundTint && tintStrength && tintHeight) {
          const world = instance.origin.add(instance.basis.mul(instance.template)).add(growth?.worldOffset ?? swayed?.worldOffset ?? vec3(0));
          const ground = groundTint.sample(world);
          const above = world.y.sub(ground.height);
          const weight = tintStrength.mul(ground.weight).mul(float(1).sub(smoothstep(0, instance.groundTintHeight ?? tintHeight, above))).toVar();
          // Interpolate premultiplied colour so a vertex outside the band contributes no terrain colour.
          const tint = varying(vec4(ground.albedo.mul(weight), weight));
          rootTint = (rgb) => rgb.mul(float(1).sub(tint.a)).add(tint.rgb);
        }
        // The plant at rest, before the sway: the snow moves with it.
        const snow: SnowNodes = { color: snowColor, clumps: snowClumps, place: role === "shadow" ? vec3(0) : varying(snowPlace(instance.basis.mul(instance.template), instance.seed)) };
        if (isLeaf) leafNodes(material, look, instance.seed, snow, family.crown, role, dots, rootTint);
        else if (isGrass) {
          if (role === "shadow") material.vertexColors = false;
          else if (growth && herb) {
            herbColor(material, paintedLeaf(material, true), { ...herb, tint: look.tint, snowLeaf: look.snowLeaf, wet: look.wet }, growth.hash, snow, rootTint);
          } else if (rootTint || material.transparent || material.blending !== NormalBlending || material.alphaToCoverage
            || material.alphaTest > 0 || material.alphaTestNode || material.alphaHash) {
            // Plain opaque draws already force alpha to one. Cutouts must ignore the mark before testing.
            const painted = paintedLeaf(material, true);
            material.colorNode = rootTint ? vec4(rootTint(painted.rgb), painted.a) : painted;
          }
          if (growth) return { worldOffset: growth.worldOffset };
        } else if (isWood && role !== "shadow") woodNodes(material, look, snow, family.crown ? family.twigTint : null);
        return swayed;
      };
    },
  };
  worlds.set(world, plant);
  return plant;
}

const rgbOf = (material: NodeMaterial): { rgb: Node<"vec3">; a: Node<"float"> } => {
  const color = material.colorNode as Node<"vec4"> | null;
  return color ? { rgb: color.xyz as Node<"vec3">, a: color.w as Node<"float"> } : { rgb: vec3(1, 1, 1), a: float(1) };
};

/** Bring vertex paint into the leaf colour before mixing with the ground. */
function paintedLeaf(material: NodeMaterial, grass = false): Node<"vec4"> {
  const base = vec4((material.colorNode ?? materialColor) as unknown as Node<"vec4">);
  const paint = grass ? vec4(vertexColor().rgb, 1) : vertexColor();
  const painted = material.vertexColors ? base.mul(paint) : base;
  material.vertexColors = false;
  return painted;
}

/** What the snow on a plant needs besides its own share (plantSnow.ts). */
export type SnowNodes = { readonly color: Node<"vec3">; readonly clumps: Node<"float">; readonly place: Node<"vec3"> };

/** The snow on up-facing surfaces (shared by wood and leaves). */
const snowOn = (amount: Node<"float">, snow: SnowNodes, from: number, to: number, light: Node<"float"> | null, kind: "leaf" | "wood") =>
  plantSnow({ amount: amount.mul(smoothstep(from, to, max(normalWorld.y, 0))), place: snow.place, clumps: snow.clumps, light, kind, seen: kind === "leaf" ? cardSeen() : null });

const wetted = (rgb: Node<"vec3">, wet: Node<"float">): Node<"vec3"> => rgb.mul(float(1).sub(wet.mul(0.45)));

function leafNodes(material: NodeMaterial, look: Appearance, seed: Node<"uint">, snow: SnowNodes, crown: boolean, role: "main" | "shadow" | "camera", dots: PointsShading | null, rootTint: RootTint | null): void {
  const leaf = attribute("_leaf", "vec2");
  // Which leaves fall first: the cluster's own threshold, shifted per instance so neighbours do not shed alike.
  // Kept inside (0, 1): no leaf at 0 shown (bare winter), every leaf at 1.
  const jitter = hash(seed).sub(0.5).mul(0.24);
  const keep = clamp(leaf.x.add(jitter), 0.001, 0.999).lessThan(look.foliage);
  material.maskShadowNode = material.maskShadowNode ? (material.maskShadowNode as Node<"bool">).and(keep) : keep;
  // Shadow draws use the original cutout alpha and seasonal mask. Avoid
  // pulling the entire tinted, snow-covered colour into three's alpha read.
  if (role === "shadow") return;
  const { rgb: painted, a } = rootTint ? paintedLeaf(material) : rgbOf(material);
  const rgb = crown ? termAlbedo(painted) : painted;
  const shade = crown ? crownShade(leaf.y, look.crownDepth) : null;
  let tinted = shade ? seasonTint(rgb, look.tint).mul(instanceTone(seed)).mul(shade) : rgb.mul(look.tint).mul(float(0.85).add(leaf.y.mul(0.3)));
  let visible = keep, fruitWeight: Node<"float"> | null = null;
  if (dots) {
    const coords = uv(), compressed = (dots.map as Texture & { isCompressedTexture?: boolean }).isCompressedTexture === true;
    const sample = texture(dots.map, compressed ? coords : vec2(coords.x, float(1).sub(coords.y)));
    const pick = fract(leaf.x.mul(57.31).add(hash(seed.add(71))));
    const blossom = sample.r.mul(float(clamp(pick, 0.001, 0.999).lessThan(dots.amounts.blossom)));
    const fruit = sample.g.mul(float(clamp(fract(pick.add(0.371)), 0.001, 0.999).lessThan(dots.amounts.fruit)));
    visible = keep.or(fruit.greaterThan(0.4));
    fruitWeight = max(fruit, float(keep.not()));
    const tone = float(0.6).add(sample.b.mul(0.8));
    const light = shade ? tone.mul(shade) : tone;
    tinted = mix(tinted, mix(dots.center, dots.blossom, sample.a).mul(light), blossom);
    tinted = mix(tinted, dots.fruit.mul(light), fruitWeight);
  }
  material.maskNode = material.maskNode ? (material.maskNode as Node<"bool">).and(visible) : visible;
  if (rootTint) tinted = rootTint(tinted);
  const cover = snowOn(look.snowLeaf, snow, 0.15, 0.6, crown ? leaf.y : null, "leaf");
  if (shade) {
    const open = material as unknown as Crowned;
    // The crown's normal on both sides of a card, with the painted leaves' own tilt over it.
    const detail = open.normalNode ? open.normalNode.sub(negateOnBackSide(normalViewGeometry)).mul(crownTerms.normalMap) : null;
    open.normalNode = termNormalView(detail ? normalize(normalViewGeometry.add(detail)) : normalViewGeometry);
    open.aoNode = open.aoNode ? open.aoNode.mul(shade) : shade;
    const through = throughColor(fruitWeight ? tinted.mul(float(1).sub(fruitWeight)) : tinted, look.translucency);
    lightLeaves(material, through.mul(float(1).sub(cover.cover.mul(snow.clumps))));
  }
  material.colorNode = vec4(underSnow(wetted(tinted, look.wet), snow.color, cover, snow.clumps, shade), a);
  const lit = material as unknown as Lit;
  if (lit.roughnessNode) lit.roughnessNode = (lit.roughnessNode as Node<"float">).mul(float(1).sub(look.wet.mul(0.4)));
}

function woodNodes(material: NodeMaterial, look: Appearance, snow: SnowNodes, twigTint: readonly [number, number, number] | null): void {
  const { rgb: bark, a } = rgbOf(material);
  let rgb = bark;
  if (twigTint) {
    const crown = attribute("_leaf", "vec2");
    // A uniform, not a constant: families that differ only in it share one program (P0, first use).
    const tint = vectorUniform(new Vector3(twigTint[0], twigTint[1], twigTint[2]));
    rgb = bark.mul(mix(vec3(1, 1, 1), tint, crown.x)).mul(crownShade(crown.y, look.crownDepth));
  }
  material.colorNode = vec4(underSnow(wetted(rgb, look.wet), snow.color, snowOn(look.snowWood, snow, 0.35, 0.85, null, "wood"), snow.clumps), a);
  const lit = material as unknown as Lit;
  if (lit.roughnessNode) lit.roughnessNode = (lit.roughnessNode as Node<"float">).mul(float(1).sub(look.wet.mul(0.5)));
}
