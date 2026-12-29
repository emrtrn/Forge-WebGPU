import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "vitest";
import { SplineCorridorIndex, splineToPolyline } from "../../terrain/landscape.ts";
import { padWeight, type TerrainPad } from "../../terrain/terrainPads.ts";
import { paintedPiece } from "../../terrain/terrainSplines.ts";
import { terrainTileLayerWeight, type TerrainTileData } from "../../terrain/terrainTypes.ts";
import { createBriefTerrain, WATER_BANK, WATER_BED_MARGIN } from "../briefTerrain.ts";
import { normalizeGeologyProfile, worldGeologySelection } from "../geologyProfile.ts";
import { createGeologyPaint } from "../geologySurface.ts";
import { groundCoverForTerrain, normalizeGroundCover } from "../groundCover.ts";
import { oceanLandDistance } from "../island.ts";
import { PAD_FALLOFF } from "../buildings.ts";
import { COVERS, randomWorldBrief } from "../randomWorld.ts";
import { PACK_ROAD_RECIPES, resolvedRegionProfile } from "../regionProfileTestFixture.ts";
import { normalizeWorldBrief } from "../worldBrief.ts";
import { buildWorldFromBrief, type WorldBuild } from "./worldBuild.ts";

const data = (label: string): unknown => JSON.parse(readFileSync(label.slice(7), "utf8")).data;
const roadRecipes = (): unknown[] => readdirSync(PACK_ROAD_RECIPES).filter((file) => file.endsWith(".roadrecipe.json"))
  .map((file) => JSON.parse(readFileSync(`${PACK_ROAD_RECIPES}/${file}`, "utf8")));

function checkSeams({ def, ground, tiles }: WorldBuild): void {
  const equal = (a: TerrainTileData, i: number, b: TerrainTileData, j: number) =>
    a.heights[i] === b.heights[j] && def.layers.every((_, layer) => terrainTileLayerWeight(a, layer, i) === terrainTileLayerWeight(b, layer, j));
  for (const [key, tile] of tiles) {
    const { x, z, size } = tile;
    const east = tiles.get(`${x + 1}_${z}`), south = tiles.get(`${x}_${z + 1}`);
    for (let n = 0; n < size; n += 1) {
      if (east) assert.ok(equal(tile, n * size + size - 1, east, n * size), `east edge of ${key}`);
      if (south) assert.ok(equal(tile, (size - 1) * size + n, south, n), `south edge of ${key}`);
    }
  }

  const { origin, spacing, tileQuads, tilesX, tilesZ } = def;
  const span = spacing * tileQuads;
  const tileIndex = (point: number, axis: number) => Math.floor((point - origin[axis * 2]!) / span);
  assert.ok(def.geology!.landforms!.some((form) => form.kind === "gully" && form.points.some(({ at }, i) => i > 0
    && at.some((value, axis) => tileIndex(value, axis) !== tileIndex(form.points[i - 1]!.at[axis]!, axis)))), "a gully crosses a tile edge");

  const lastI = tileQuads * tilesX, lastJ = tileQuads * tilesZ, stride = lastI + 1;
  const change = Float32Array.from({ length: stride * (lastJ + 1) }, (_, index) =>
    ground.erosion!(origin[0] + index % stride * spacing, origin[2] + Math.floor(index / stride) * spacing));
  // Second differences by distance from the tile edge: a gully may run along any one line by chance, so the
  // edge has to be no rougher than the roughest line inside the tiles.
  const squares = new Float64Array(tileQuads), counts = new Float64Array(tileQuads);
  const measure = (index: number, step: number, axis: number): void => {
    squares[axis % tileQuads]! += (change[index - step]! - 2 * change[index]! + change[index + step]!) ** 2;
    counts[axis % tileQuads]! += 1;
  };
  for (let j = 1; j < lastJ; j += 1) {
    for (let i = 1; i < lastI; i += 1) {
      const k = j * stride + i;
      measure(k, 1, i);
      measure(k, stride, j);
    }
  }
  const [edge, ...interior] = [...squares].map((sum, line) => Math.sqrt(sum / counts[line]!));
  assert.ok(edge! > 0 && edge! <= Math.max(...interior), `tile-edge curvature RMS ${edge}, roughest inside ${Math.max(...interior)}`);
}

test.each([["hills", 1203], ["island", 111]] as const)("%s erosion respects water, the baked road and building pads", (landform, seed) => {
  const island = landform === "island";
  const geology = worldGeologySelection("rugged", "granite", undefined, 3);
  const { brief, issues } = normalizeWorldBrief(randomWorldBrief({
    id: "erosion", name: "Erosion", seed, size: "1km", landform, mountainHeight: "medium",
    cover: "meadow", settlements: [{ type: "village" }], rivers: island ? 0 : 1, lakes: 1, geology,
  }).brief);
  assert.deepEqual(issues, []);
  assert.ok(brief);
  const base = createBriefTerrain(brief);
  assert.equal(brief.settlements.length, 1);
  assert.equal(base.courses.length, island ? 0 : 1);
  assert.equal(base.lakes.length, 1);
  assert.equal(!!base.ocean, island);
  const { cover } = normalizeGroundCover(data(COVERS.meadow));
  const input = {
    brief, cover, profile: resolvedRegionProfile(data(brief.regionProfile!), roadRecipes()),
    geologyProfile: normalizeGeologyProfile(data(geology.profile)), assetIdForFile: () => null,
  };
  const build = buildWorldFromBrief(input);
  const { def, ground, tiles, tileBytes, recipe } = build;
  assert.ok(def.layers.length <= 8);
  const { erosion } = ground;
  assert.ok(erosion);
  assert.deepEqual(buildWorldFromBrief(input).tileBytes, tileBytes);
  checkSeams(build);

  const { spacing, origin, tileQuads } = def;
  const palette = groundCoverForTerrain(cover!, island);
  const deferred = createGeologyPaint(brief, ground, palette, def.geology!, { deferErosion: true });
  const layer = (id: string) => def.layers.findIndex((entry) => entry.id === id);
  const { bed, seabed, pad, rock } = palette.roles;
  const [bedLayer, seaLayer, padLayer, rockLayer] = [layer(bed), layer(seabed ?? ""), layer(pad), layer(rock)];
  const courses = new Set(base.courses.map(({ id }) => id));
  const roadPieces = def.splines!.filter((spline) => !courses.has(spline.id)).flatMap((spline) => splineToPolyline(spline));
  const roads = new SplineCorridorIndex(roadPieces, spacing * 4);
  const painted = new SplineCorridorIndex(roadPieces.map(paintedPiece), spacing * 4);
  const pads: TerrainPad[] = recipe.generated.pads.map(({ polygon, height, falloff }) => ({ polygon, height, falloff: falloff ?? PAD_FALLOFF }));
  const padBounds = pads.map((shape) => {
    const xs = shape.polygon.map(([x]) => x), zs = shape.polygon.map(([, z]) => z);
    return { shape, left: Math.min(...xs) - shape.falloff, right: Math.max(...xs) + shape.falloff,
      top: Math.min(...zs) - shape.falloff, bottom: Math.max(...zs) + shape.falloff };
  });
  let sea = 0, beach = 0, lakeBank = 0, riverBank = 0, road = 0, buildings = 0, soilGain = 0, rockGain = 0;
  for (const tile of tiles.values()) {
    const left = origin[0] + tile.x * tileQuads * spacing, top = origin[2] + tile.z * tileQuads * spacing;
    const span = tileQuads * spacing;
    const tilePads = padBounds.filter((pad) => pad.left <= left + span && pad.right >= left
      && pad.top <= top + span && pad.bottom >= top).map(({ shape }) => shape);
    for (let j = 0; j < tile.size; j += 1) {
      const gj = tile.z * tileQuads + j, z = origin[2] + gj * spacing;
      for (let i = 0; i < tile.size; i += 1) {
        const gi = tile.x * tileQuads + i, x = origin[0] + gi * spacing;
        const k = j * tile.size + i;
        const change: number = erosion(x, z);
        const depth = base.ocean?.distance(x, z) ?? Infinity;
        const onBeach = !!base.ocean && depth > 0 && oceanLandDistance(base.ocean, x, z) <= 8;
        const lake = base.lake(x, z), river = base.water(x, z);
        const lakeShore = !!lake && lake.inside <= 0;
        const riverShore = !!river && river.distance > river.course.width / 2
          && river.distance <= river.course.width / 2 + WATER_BED_MARGIN + WATER_BANK;
        const protectedWater = depth <= 0 || onBeach || !!lake || riverShore
          || (!!river && river.distance <= river.course.width / 2);
        if (!protectedWater && change === 0 && tilePads.length === 0) continue;
        const street = roads.sample(x, z);
        const building = tilePads.find((shape) => padWeight(shape, x, z) === 1);
        const padBlend = !!building || tilePads.some((shape) => padWeight(shape, x, z) > 0);
        if (building) {
          assert.equal(tile.heights[k], Math.fround(building.height));
          assert.equal(terrainTileLayerWeight(tile, padLayer, k), 1);
          buildings += 1;
        }
        if (protectedWater) {
          assert.equal(change, 0, `water erosion at ${x}, ${z}`);
          if (!street && !padBlend) {
            assert.equal(tile.heights[k], Math.fround(base.height(x, z)), `water height at ${x}, ${z}`);
            const bytes = deferred.atVertex(gi, gj);
            assert.equal(terrainTileLayerWeight(tile, bedLayer, k), bytes[bedLayer]! / 255);
            if (island) assert.equal(terrainTileLayerWeight(tile, seaLayer, k), bytes[seaLayer]! / 255);
            if (depth <= 0) sea += 1;
            if (onBeach) beach += 1;
            if (lakeShore) lakeBank += 1;
            if (riverShore) riverBank += 1;
          }
        }
        if (!change || padBlend) continue;
        // A road may paint less than the ground it levels.
        const stroke = painted.sample(x, z), roadPaint = stroke?.segment.paint;
        if (stroke?.influence === 1 && roadPaint?.enabled && Math.abs(change) > 0.15) {
          const weight = terrainTileLayerWeight(tile, layer(roadPaint.layerId), k);
          assert.ok(weight >= Math.min(0.9, Math.round(roadPaint.strength * 255) / 255), `road weight ${weight} at ${x}, ${z}`);
          road += 1;
        }
        if (!street) {
          const bytes = deferred.atVertex(gi, gj);
          if (change > 0 && terrainTileLayerWeight(tile, padLayer, k) > bytes[padLayer]! / 255) soilGain += 1;
          if (change < 0 && terrainTileLayerWeight(tile, rockLayer, k) > bytes[rockLayer]! / 255) rockGain += 1;
        }
      }
    }
  }
  assert.ok((island ? sea && beach : riverBank) && lakeBank && road && buildings && soilGain && rockGain,
    JSON.stringify({ sea, beach, lakeBank, riverBank, road, buildings, soilGain, rockGain }));
}, 90_000);
