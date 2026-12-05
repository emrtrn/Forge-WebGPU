import { expect, test } from "vitest";
import { createFlatWorldTerrain } from "../terrain/worldTerrainCreate.ts";
import { stableHex } from "./ids.ts";
import { importWaterActors } from "./waters.ts";

test("Forge shore wetness defaults and explicit lake and river values survive import", () => {
  const { def } = createFlatWorldTerrain({ name: "Wet shores", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 1, baseHeight: 0, heightMin: -10, heightMax: 10 });
  def.splines = [{
    id: "channel", name: "Channel", coordinateSpace: "world",
    points: [{ id: "start", position: [0, 2, 0], width: 2, falloff: 0 }, { id: "end", position: [10, 1, 0], width: 2, falloff: 0 }],
    segments: [{ id: "reach", startPointId: "start", endPointId: "end" }],
  }];
  const lake = { kind: "lake", terrainRef: "terrain", seed: [1, 2], surfaceLevel: 3 };
  const river = { landscapeRef: "terrain", splineRef: "channel" };
  const noted: string[] = [];
  const actorId = (key: string) => `act_${stableHex(key)}` as const;
  const actors = importWaterActors({
    waterBodies: [{ ...lake, id: "lake-default" }, { ...lake, id: "lake-authored",
      appearance: {
        shoreWetnessEnabled: true, shoreWetnessWidth: 2.75, shoreWetnessStrength: 0,
        wheelRipplesEnabled: false, wheelRippleStrength: 3, wheelRippleSpeed: 2, wheelRippleWidth: 1,
        wheelRippleWavelength: 0.6, wheelRippleLifetime: 4, wheelRippleInterval: 0.12,
      } }],
    riverWaters: [{ ...river, id: "river-default" }, { ...river, id: "river-authored",
      shoreWetness: { enabled: false, width: 0.4, strength: 0.9 } }],
  }, new Map([["terrain", { id: actorId("terrain"), position: [0, 0, 0], def }]]), actorId, (field) => noted.push(field));
  expect(noted).toEqual([]);
  const data = actors.map((actor) => actor.class === null ? actor.components.water : null);
  expect(data[0]).toMatchObject({ shoreWetness: false, shoreWetnessWidth: 1, shoreWetnessStrength: 0.65,
    wheelRipples: { enabled: true, strength: 2, speed: 1.8, width: 0.45, wavelength: 0.35, lifetime: 1.6, interval: 0.12 },
  });
  expect(data[1]).toMatchObject({ shoreWetness: true, shoreWetnessWidth: 2.75, shoreWetnessStrength: 0,
    wheelRipples: { enabled: false, strength: 3, speed: 2, width: 1, wavelength: 0.6, lifetime: 4, interval: 0.12 },
  });
  expect(data[2]).toMatchObject({ shoreWetness: false, shoreWetnessWidth: 1, shoreWetnessStrength: 0.65 });
  expect(data[3]).toMatchObject({ shoreWetness: false, shoreWetnessWidth: 0.4, shoreWetnessStrength: 0.9 });
});
