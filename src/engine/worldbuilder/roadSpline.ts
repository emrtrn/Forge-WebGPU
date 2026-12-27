// Ported from Forge WebGL engine/worldbuilder/roadSpline.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * A road as World Terrain spline data, shared by the stages that write roads
 * (`roads` for plan edges, `streets` for a settlement's inner streets).
 *
 * Spline data only (decision 19): the mesh and collision come from the
 * segment `mesh` config (the region profile's `meshAsset`, or its road
 * recipe's module, PRI-K6), and the segments
 * carry the deform/paint config the editor's explicit Deform / Paint buttons
 * use. Nothing here edits terrain heights or paint. Every class paints the
 * terrain's one road layer (`StageTerrain.roadLayer`, the ground cover's
 * `roles.road`; PRI-K1): the road's surface is its mesh, not the paint. With a
 * recipe the levelled ground and the paint run on past the mesh's edge strip by
 * the recipe's margins (PRI.2); a recipe may paint less than it levels (PRI.5).
 * A `path` is a ground-only road: no mesh, and its width wanders with the
 * spline's id so its edge is not a ruled line. Dependency-free.
 */
import type { ForgeLandscapeSplinePoint, ForgeLandscapeSplineSegment } from "../terrain/landscape.ts";
import type { BridgeStyle } from "../terrain/roadStructureSet.ts";
import type { WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import { hashString } from "../procgen/random.ts";
import { ROAD_FALLOFF } from "../procgen/road/roadRecipe.ts";
import { gradientNoise } from "./noise.ts";
import type { WorldPoint } from "./normalize.ts";
import { resolveRoadClass, type ResolvedRoadClass } from "./roadClass.ts";
import type { StageInput, StageTerrain } from "./stage.ts";
import type { RoadClass } from "./vocabulary.ts";

/** A path's width wanders by this share either way, over about this many metres. */
const PATH_WIDTH_WANDER = 0.35;
const PATH_WIDTH_WAVELENGTH = 9;

export function roadSpec(
  input: StageInput,
  roadClass: RoadClass,
  warnOnce: (key: string, message: string) => void,
): ResolvedRoadClass {
  const spec = resolveRoadClass(input.profile, roadClass);
  if (!spec.specified) {
    warnOnce(`spec:${roadClass}`, `no region profile road spec for ${roadClass}; using ${spec.width} m and no mesh`);
  } else if (!spec.meshAsset) {
    warnOnce(`mesh:${roadClass}`, `${roadClass} roads have no meshAsset in the region profile; their splines carry no mesh`);
  }
  return spec;
}

export function roadSpline(
  id: string,
  name: string,
  route: readonly WorldPoint[],
  heights: readonly number[],
  road: ResolvedRoadClass,
  terrain: StageTerrain,
  warnOnce: (key: string, message: string) => void,
  /** Segment indices that are bridge spans: the road runs on over a deck, and the ground and its paint are left alone. */
  bridges: ReadonlySet<number> = new Set(),
  /** Blend distance per point, metres; `ROAD_FALLOFF` without them. */
  falloffs?: readonly number[],
  /** The bridge that stands on the spans; without one the caller places a deck. */
  bridgeStyle?: BridgeStyle,
): WorldTerrainSpline {
  const path = road.roadClass === "path";
  const seed = path ? hashString(id) : 0;
  const points: ForgeLandscapeSplinePoint[] = route.map(([x, z], index) => ({
    id: `p${index}`,
    position: [round(x), round(heights[index]!), round(z)],
    width: round(path ? road.width * (1 + 2 * PATH_WIDTH_WANDER * gradientNoise(x / PATH_WIDTH_WAVELENGTH, z / PATH_WIDTH_WAVELENGTH, seed)) : road.groundWidth),
    falloff: falloffs ? round(falloffs[index]!) : ROAD_FALLOFF,
  }));
  const layerId = terrain.roadLayer === undefined ? undefined : paintLayer(terrain, terrain.roadLayer);
  if (layerId === undefined) {
    warnOnce(`layer:${terrain.id}`, terrain.roadLayer === undefined
      ? `terrain ${terrain.id} has no road layer; its roads carry no paint`
      : `terrain ${terrain.id} has no paint layer "${terrain.roadLayer}"; its roads carry no paint`);
  }
  const segments: ForgeLandscapeSplineSegment[] = points.slice(1).map((point, index) => (bridges.has(index) ? {
    id: `s${index}`,
    startPointId: points[index]!.id,
    endPointId: point.id,
    deck: { width: round(road.meshWidth), ...(bridgeStyle ? { style: bridgeStyle } : {}) },
    deform: { enabled: false, raiseTerrain: false, lowerTerrain: false, flatten: false },
    ...roadSurface(road, undefined),
  } : {
    id: `s${index}`,
    startPointId: points[index]!.id,
    endPointId: point.id,
    deform: { enabled: true, raiseTerrain: true, lowerTerrain: true, flatten: true },
    ...roadSurface(road, layerId),
  }));
  return { id, name, smooth: true, points, segments, coordinateSpace: "world" };
}

/** What a class draws along a segment: its paint and its recipe's mesh. */
export function roadSurface(road: ResolvedRoadClass, layerId: string | undefined): Pick<ForgeLandscapeSplineSegment, "paint" | "mesh"> {
  return {
    ...(layerId === undefined ? {} : { paint: { enabled: true, layerId, strength: round(road.paintStrength ?? 1),
      ...(road.paint ? { width: round(road.paint.width), falloff: round(road.paint.falloff) } : {}) } }),
    ...(road.meshAsset === undefined || road.roadClass === "path" ? {} : {
      mesh: {
        enabled: true, assetId: road.meshAsset, alignToTerrain: true, deform: true, collision: true,
        ...(road.clear === undefined ? {} : { clear: road.clear.map(([from, to]): [number, number] => [round(from), round(to)]) }),
      },
    }),
  };
}

/** A segment with another section: its mesh, its paint, and on a bridge the deck's width. */
export function withRoadSection(segment: ForgeLandscapeSplineSegment, road: ResolvedRoadClass): ForgeLandscapeSplineSegment {
  return { ...segment, ...roadSurface(road, segment.paint?.layerId), ...(segment.deck ? { deck: { ...segment.deck, width: round(road.meshWidth) } } : {}) };
}

/** A paint layer by id, else by name, case-insensitively. */
function paintLayer(terrain: StageTerrain, name: string): string | undefined {
  const wanted = name.toLowerCase();
  return (terrain.layers.find((layer) => layer.id.toLowerCase() === wanted)
    ?? terrain.layers.find((layer) => layer.name.toLowerCase() === wanted))?.id;
}

export function terrainAt(terrains: readonly StageTerrain[], [x, z]: WorldPoint): StageTerrain | undefined {
  return terrains.find((terrain) => x >= terrain.min[0] && x <= terrain.max[0] && z >= terrain.min[1] && z <= terrain.max[1]);
}

/** Terrain height per route point; off-terrain points copy the nearest sampled one. */
export function routeHeights(
  route: readonly WorldPoint[],
  sampleHeight: StageInput["sampleHeight"],
): { values: number[]; filled: boolean } | null {
  const sampled = route.map(([x, z]) => sampleHeight(x, z));
  if (sampled.every((height) => height === null)) return null;
  const values = sampled.map((height, index) => {
    if (height !== null) return height;
    for (let offset = 1; ; offset += 1) {
      const before = sampled[index - offset];
      if (before !== undefined && before !== null) return before;
      const after = sampled[index + offset];
      if (after !== undefined && after !== null) return after;
    }
  });
  return { values, filled: sampled.includes(null) };
}

function round(value: number): number {
  return Number(value.toFixed(3));
}
