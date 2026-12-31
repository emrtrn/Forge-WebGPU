// World Builder's regional road candidate. Operates only on a matching, freshly
// generated bake. No geometry is inferred from the name or id of a road.
import { smoothstep, valueNoise } from "../environment/surfaceResponse.ts";
import { corridorLevel, SplineCorridorIndex, splineToPolyline, type LandscapeSplinePolylineSample, type LandscapeSplineSubSegment } from "./landscape.ts";
import { roadPartOf } from "./roadBake.ts";
import { DitchIndex, roadSideReach } from "./roadDitch.ts";
import { DECK_BLEND, roadGroundAt, roadGroundSignature, splineDecks, type RoadGround } from "./roadGround.ts";
import { mix } from "./roadPath.ts";
import type { SurfaceRegion } from "./surfaceRegions.ts";
import type { TerrainWorldBounds, WorldTerrainDef, WorldTerrainSpline } from "./terrainTypes.ts";

const CELL = 12;
const CORRIDOR_CELL = 4;
const fade = (away: number, width: number) => away <= 0 ? 1 : width <= 0 ? 0 : 1 - smoothstep(0, width, away);

function vector({ start: a, end: b }: LandscapeSplineSubSegment) {
  const x = b.position[0] - a.position[0], z = b.position[2] - a.position[2];
  return { x, z, length: Math.hypot(x, z) };
}

const bare = ({ deform, paint }: LandscapeSplineSubSegment["segment"]) => !deform?.enabled && !paint?.enabled;

/** Project onto the complete centreline, including disabled spans. Otherwise the
 * round end caps of two approaches would paint and level the water between them. */
export function roadCorridor(spline: WorldTerrainSpline, padding = 0) {
  const pieces = splineToPolyline(spline);
  const vectors = pieces.map(vector);
  const wearByPiece = vectors.map((dir, i) => {
    const { start, end } = pieces[i]!;
    const slope = (end.position[1] - start.position[1]) / Math.max(dir.length, 1e-6);
    const prev = vectors[i - 1] ?? dir, next = vectors[i + 1] ?? dir;
    const turn = (prev.x * next.z - prev.z * next.x) / Math.max(1e-6, prev.length * next.length);
    return Math.min(1, Math.abs(slope) * 3 + Math.abs(turn) * 2);
  });
  const stations = new Map<LandscapeSplinePolylineSample, { piece: LandscapeSplineSubSegment; from: number; index: number }>();
  const partOf = roadPartOf(pieces);
  const ditches = new DitchIndex(pieces.filter(p => p.segment.deform?.enabled), CORRIDOR_CELL);
  const boxes: TerrainWorldBounds[] = [];
  const bridgeEnds: number[] = [];
  const gradingEnds: number[] = [];
  let length = 0;
  const index = new SplineCorridorIndex(pieces.map((piece, i) => {
    const { start, end, segment } = piece;
    const previous = pieces[i - 1]?.segment;
    if (previous && !!previous.deform?.enabled !== !!segment.deform?.enabled) gradingEnds.push(length);
    // A deck's own mesh does not touch the ground: the road that meets it does.
    if (previous && bare(previous) !== bare(segment) && (bare(segment) ? previous : segment).mesh?.enabled) bridgeEnds.push(length);
    const half = Math.max(start.width, end.width, segment.paint?.width ?? 0) / 2;
    const reach = half + roadSideReach(segment, Math.max(start.falloff, end.falloff, segment.paint?.falloff ?? 0)) + padding;
    const a = start.position, b = end.position;
    boxes.push({ minX: Math.min(a[0], b[0]) - reach, minZ: Math.min(a[2], b[2]) - reach,
      maxX: Math.max(a[0], b[0]) + reach, maxZ: Math.max(a[2], b[2]) + reach });
    const wide = { ...start, width: reach * 2, falloff: 0 };
    stations.set(wide, { piece, from: length, index: i });
    length += vectors[i]!.length;
    return { segment, start: wide, end: { ...end, width: wide.width, falloff: 0 } };
  }), CORRIDOR_CELL);

  function sample(x: number, z: number, heightOnly = false, detail = false, paintOnly = false) {
    const hit = index.sample(x, z);
    if (!hit) return null;
    const { segment, t } = hit;
    const { piece, from, index: i } = stations.get(hit.start)!;
    const { start, end } = piece;
    const { paint, deform } = segment;
    const level = deform?.enabled && (deform.flatten || deform.raiseTerrain || deform.lowerTerrain);
    const a = start.position, b = end.position;
    const ox = x - mix(a[0], b[0], t), oz = z - mix(a[2], b[2], t);
    const distance = Math.hypot(ox, oz), dir = vectors[i]!;
    const across = (ox * dir.z - oz * dir.x < 0 ? -1 : 1) * distance;
    const width = mix(start.width, end.width, t), falloff = mix(start.falloff, end.falloff, t);
    const along = from + dir.length * t;
    let bridgeDistance = Infinity;
    for (const end of bridgeEnds) bridgeDistance = Math.min(bridgeDistance, Math.abs(along - end));
    // A fitted mesh needs the existing approach support. Ease the regional
    // correction out on both sides of the cut, using the saved graded cap.
    const bridgeHold = fade(bridgeDistance - width / 2 - falloff, Math.max(width / 2, falloff));
    // Unmeshed roads have no fitted cap. Still ease fine detail into the opening.
    let detailHold = deform?.enabled ? 1 : bridgeHold;
    if (detail && detailHold < 1) {
      for (const end of gradingEnds) detailHold = Math.max(detailHold, fade(Math.abs(along - end), padding));
    }
    if (!level && !paint?.enabled && !bridgeHold && !(detail && detailHold)) return null;
    const paintWidth = paint?.width ?? width, paintFalloff = paint?.falloff ?? falloff;
    const wear = wearByPiece[i]!;
    const mesh = segment.mesh?.enabled ? segment.mesh : undefined;
    const noise = heightOnly && mesh ? 0 :
      (valueNoise(x / 2.8, z / 2.8) - 0.5) * 0.56 + (valueNoise(x / 0.48, z / 0.48) - 0.5) * 0.24;
    const edge = distance - width / 2;
    // Finish the bank inside the authored falloff. On a fill, blending to the
    // low ground before the lip even peaks would swallow the entire shoulder.
    const shoulder = mesh ? 0 : Math.min(0.12, falloff * 0.25);
    const ground = level ? fade(edge - shoulder, falloff - shoulder) : 0;
    const beside = level ? ditches.sample(x, z) : null;
    const ditch = beside && beside.influence >= ground ? beside : null;
    const target = corridorLevel({ start, end, t }, x, z) + (deform?.targetOffset ?? 0);
    // Path centre is worn down, the displaced soil forms a low lip at either
    // side. Mesh roads already own their crown, wheel ruts and edge strip.
    const depth = Math.min(1, width / 2) * (0.052 + 0.018 * wear);
    const bowl = depth * fade(distance, width * (0.66 + noise * 0.35));
    const lip = Math.max(0, 0.014 + 0.014 * wear + noise * 0.075) * fade(Math.abs(edge - shoulder - noise * 0.65), Math.min(width * 0.42, 0.58));
    const height = ditch?.level ?? target + (mesh ? 0 : lip - bowl);
    const strips = mesh?.clear;
    // Keep the centre clear right up to the mesh clearance strips. Blend
    // towards the outside only. The two wheel surfaces own their relief.
    let mask = 1;
    if (!heightOnly && strips && strips.length > 1) {
      mask = 0;
      for (const [lo, hi] of strips) {
        const inner = hi < 0 ? hi - across : across - lo;
        const outer = hi < 0 ? lo - across : across - hi;
        mask = Math.max(mask, smoothstep(0, Math.min(0.15, (hi - lo) / 2), inner) * fade(outer, Math.min(0.55, paintFalloff)));
      }
    }
    const shift = noise * (1 + wear) * Math.min(1, paintFalloff, paintWidth * 0.5);
    // Leave a wider range of partially painted soil for plants at the rim.
    // The full-strength centre and the authored outer extent stay intact.
    const coverage = heightOnly ? 0 : fade(distance - paintWidth / 2 - shift, paintFalloff) ** (mesh ? 1.35 : 1.8) * mask
      * smoothstep(0, Math.max(0.25, Math.min(1.5, paintFalloff)), bridgeDistance);
    const strength = paint?.enabled ? paint.strength : 0;
    return {
      segment, along, across, distance, width, falloff, paintWidth, paintFalloff, bridgeHold, detailHold,
      part: paintOnly ? "body" as const : partOf({ ...hit, start, end }), target, height, influence: ditch?.influence ?? ground,
      paint: Math.max(coverage, ditch?.paint ?? 0) * strength, ditch: !!ditch,
    };
  }
  return { boxes, sample };
}

type Corridor = ReturnType<typeof roadCorridor>;

/** One spatial lookup for the entire ordered network. Keep the halo where the
 * saved 2 m grid still interpolates road into the surrounding terrain. */
function roadIndex(corridors: readonly Corridor[]) {
  const cells = new Map<string, Set<Corridor>>();
  const bounds = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  const cell = (x: number) => Math.floor(x / CELL);
  for (const corridor of corridors) {
    for (const box of corridor.boxes) {
      bounds.minX = Math.min(box.minX, bounds.minX);
      bounds.minZ = Math.min(box.minZ, bounds.minZ);
      bounds.maxX = Math.max(box.maxX, bounds.maxX);
      bounds.maxZ = Math.max(box.maxZ, bounds.maxZ);
      for (let j = cell(box.minZ); j <= cell(box.maxZ); j++) for (let i = cell(box.minX); i <= cell(box.maxX); i++) {
        const key = i + "_" + j;
        let bucket = cells.get(key);
        if (!bucket) cells.set(key, bucket = new Set());
        bucket.add(corridor);
      }
    }
  }
  // Adjacent paint samples tend to fall in the same network cell.
  let lastX = NaN, lastZ = NaN, last: Set<Corridor> | undefined;
  return {
    bounds,
    intersects(b: TerrainWorldBounds) {
      for (let j = cell(b.minZ); j <= cell(b.maxZ); j++) for (let i = cell(b.minX); i <= cell(b.maxX); i++) {
        if (cells.has(i + "_" + j)) return true;
      }
      return false;
    },
    at(x: number, z: number) {
      const cx = cell(x), cz = cell(z);
      if (lastX !== cx || lastZ !== cz) {
        lastX = cx; lastZ = cz;
        last = cells.get(cx + "_" + cz);
      }
      return last;
    },
  };
}

/** Painted corridors without explicit mesh clearance strips still own their
 * core, including bridge approaches where the road paint fades out. */
export function roadCoreExclusion(def: WorldTerrainDef, ground: RoadGround): (x: number, z: number) => boolean {
  const ids = new Set(ground.order);
  const paths = (def.splines ?? []).filter((s): s is WorldTerrainSpline =>
    s.coordinateSpace === "world" && ids.has(s.id) && !s.hidden);
  const network = roadIndex(paths.map(path => roadCorridor(path)));
  return (x, z) => {
    for (const corridor of network.at(x, z) ?? []) {
      const hit = corridor.sample(x, z);
      if (hit && !(hit.segment.mesh?.enabled && hit.segment.mesh.clear?.length) && hit.segment.paint?.enabled && hit.segment.paint.strength > 0
        && hit.distance <= hit.paintWidth / 2) return true;
    }
    return false;
  };
}

/** Whether a box can meet any road of the ground, for callers that keep edits out of it. */
export function roadReach(def: WorldTerrainDef, ground: RoadGround): (box: TerrainWorldBounds) => boolean {
  const ids = new Set(ground.order);
  const roads = (def.splines ?? []).filter((s): s is WorldTerrainSpline => s.coordinateSpace === "world" && ids.has(s.id));
  const network = roadIndex(roads.map(road => roadCorridor(road, Math.SQRT2 * def.spacing)));
  return box => network.intersects(box);
}

/** Opt-in only. Unknown history, an edited world or a missing source keeps the saved tiles. */
export function roadRegions(def: WorldTerrainDef, ground?: RoadGround): SurfaceRegion[] {
  if (!ground?.order.length || ground.signature !== roadGroundSignature(def)) return [];
  const byId = new Map(def.splines?.map(s => [s.id, s]));
  const roads: WorldTerrainSpline[] = [];
  for (const id of ground.order) {
    const road = byId.get(id);
    if (road?.coordinateSpace !== "world") return [];
    roads.push({ ...road, coordinateSpace: "world" });
  }
  const layers = new Map(def.layers.map((l, i) => [l.id, i]));
  const restore = roadGroundAt(def, ground);
  const decks = [...ground.bridgeDecks ?? [], ...splineDecks(roads)].map(deck => {
    const [x, z] = deck.center, [dx, dz] = deck.direction;
    const rx = Math.abs(dx) * deck.halfLength + Math.abs(dz) * deck.halfWidth + DECK_BLEND;
    const rz = Math.abs(dz) * deck.halfLength + Math.abs(dx) * deck.halfWidth + DECK_BLEND;
    return { ...deck, bounds: { minX: x-rx, maxX: x+rx, minZ: z-rz, maxZ: z+rz } };
  });
  const overlaps = (a: TerrainWorldBounds, b: TerrainWorldBounds) =>
    a.minX <= b.maxX && a.maxX >= b.minX && a.minZ <= b.maxZ && a.maxZ >= b.minZ;
  const regions: SurfaceRegion[] = [];
  const corridors = new Map<WorldTerrainSpline, Corridor>();
  for (const geometry of [true, false]) {
    const active = roads.filter(r => r.segments.some(s => geometry ? s.deform?.enabled : s.paint?.enabled && layers.has(s.paint.layerId)));
    if (!active.length) continue;
    for (const road of active) if (!corridors.has(road)) corridors.set(road, roadCorridor(road, Math.SQRT2 * def.spacing));
    const network = roadIndex(active.map(r => corridors.get(r)!));
    const bounds = geometry ? decks.reduce((b, { bounds: d }) => ({
      minX: Math.min(b.minX, d.minX), minZ: Math.min(b.minZ, d.minZ),
      maxX: Math.max(b.maxX, d.maxX), maxZ: Math.max(b.maxZ, d.maxZ),
    }), network.bounds) : network.bounds;
    const id = geometry ? "roads:section" : "roads:coverage";
    regions.push({
      id, source: id, version: 1, priority: 0, transition: def.spacing, discardOnEdit: true,
      bounds, intersects: b => network.intersects(b) || (geometry && decks.some(d => overlaps(b, d.bounds))),
      ...(geometry ? { geometrySpacing: 0.25, heightRange: [def.origin[1] + def.heightMin, def.origin[1] + def.heightMax] as const }
        : { paintSpacing: 0.125, paintCandidate: (x: number, z: number) => network.at(x, z) !== undefined }),
      sample(x, z, base, generatedDelta = 0) {
        const candidates = network.at(x, z);
        if (!base || (!candidates && !(geometry && decks.some(d => overlaps({ minX: x, maxX: x, minZ: z, maxZ: z }, d.bounds))))) return null;
        const hits: NonNullable<ReturnType<Corridor["sample"]>>[] = [];
        const protection = { height: 0, paint: 0 };
        for (const corridor of candidates ?? []) {
          const hit = corridor.sample(x, z, geometry, geometry && generatedDelta !== 0, !geometry);
          if (hit) hits.push(hit);
        }
        if (geometry) {
          let height = base.height + restore(x, z, undefined, protection);
          let hold = 0, meshInfluence = 0;
          for (const h of hits) {
            hold = Math.max(hold, h.bridgeHold);
            if (!h.segment.mesh?.enabled) continue;
            hold = Math.max(hold, Math.min(meshInfluence, h.influence));
            meshInfluence = Math.max(meshInfluence, h.influence);
          }
          for (const part of ["ends", "body"]) for (const h of hits) {
            if (h.part !== part || !h.influence) continue;
            const d = h.segment.deform!;
            // The module was fitted to the saved triangles. Even a few cm of
            // re-levelling under it can poke through a turn. Keep that support
            // through the rim, then hand over to the ditch and cut/fill slope.
            if (h.segment.mesh?.enabled) hold = Math.max(hold, fade(h.distance - h.width / 2, Math.max(0.65, Math.min(1.5, h.falloff * 0.55))));
            if (d.flatten || (h.height > height ? d.raiseTerrain : d.lowerTerrain)) height = mix(height, h.height, h.influence);
          }
          height = mix(height, base.height, Math.max(hold, protection.height));
          // Keep the saved approach even where its correction is zero. Outside
          // the corridor, return the fine bed through the padded search halo.
          if (generatedDelta) {
            let mask = protection.height;
            for (const h of hits) {
              const rim = h.distance - h.width / 2 - h.falloff;
              const side = fade(rim, def.spacing);
              mask = Math.max(mask, h.influence, side * h.detailHold);
            }
            height += (1 - mask) * generatedDelta;
          }
          // Keep the bank under the actual deck surface, including the ends
          // where the saved coarse approach can protrude a few centimetres.
          // Never raise the riverbed, and ease the cut outside the rectangle.
          for (const deck of decks) {
            const [cx, cz] = deck.center, [dx, dz] = deck.direction;
            const vx = x - cx, vz = z - cz;
            const along = Math.max(0, Math.abs(vx*dx + vz*dz) - deck.halfLength);
            const across = Math.max(0, Math.abs(vx*dz - vz*dx) - deck.halfWidth);
            const limit = Math.min(height, deck.top - 0.045);
            height = mix(height, limit, fade(Math.hypot(along, across), DECK_BLEND));
          }
          return height === base.height + generatedDelta ? null : { id, distance: 0, influence: 1, targetHeight: height };
        }
        const weights = [...base.weights];
        restore(x, z, weights, protection);
        const sum = weights.reduce((a, b) => a + b, 0);
        if (!sum) return null;
        for (let i = 0; i < weights.length; i++) weights[i] = weights[i]! / sum;
        // Only intersections between different paint layers need an ordered map.
        let coverage: Map<number, number> | undefined;
        let firstLayer = -1, firstPaint = 0;
        for (const h of hits) {
          if (!h.paint) continue;
          const layer = layers.get(h.segment.paint!.layerId);
          if (layer === undefined) continue;
          if (!coverage && (firstLayer === -1 || firstLayer === layer)) {
            firstLayer = layer;
            firstPaint = Math.max(firstPaint, h.paint);
            continue;
          }
          coverage ??= new Map([[firstLayer, firstPaint]]);
          const strongest = Math.max(coverage.get(layer) ?? 0, h.paint);
          coverage.delete(layer);
          coverage.set(layer, strongest);
        }
        const apply = (layer: number, paint: number) => {
          const old = weights[layer]!, target = Math.min(1, old + paint);
          if (target <= old) return;
          const scale = (1 - target) / (1 - old);
          for (let i = 0; i < weights.length; i++) weights[i] = i === layer ? target : weights[i]! * scale;
        };
        if (coverage) for (const [layer, paint] of coverage) apply(layer, paint);
        else if (firstLayer >= 0) apply(firstLayer, firstPaint);
        if (protection.paint) {
          for (let i = 0; i < weights.length; i++) weights[i] = mix(weights[i]!, base.weights[i]!, protection.paint);
        }
        return { id, distance: 0, influence: 1, targetWeights: weights };
      },
    });
  }
  return regions;
}
