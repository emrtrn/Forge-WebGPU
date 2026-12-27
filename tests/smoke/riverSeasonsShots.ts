import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodePng } from "../../tools/procgen/png.ts";
import type { Pose } from "./lakeMeasurePage.ts";
import { RENDER_REFS } from "./renderPaths.ts";
import { RIVER_SEASON_LEVELS, type RiverSeasonLevel } from "./riverEcosystemScene.ts";
import { RIVER_POSES, type RiverPose } from "./riverReference.ts";

export const RIVER_SEASON_STATES = [
  { id: "summer", season: "summer", snowCoverage: 0, label: "Yaz" },
  { id: "autumn", season: "autumn", snowCoverage: 0, label: "Sonbahar" },
  { id: "winter", season: "winter", snowCoverage: 0, label: "Kış" },
  { id: "winter-snow", season: "winter", snowCoverage: 1, label: "Karlı kış" },
  { id: "spring", season: "spring", snowCoverage: 0, label: "İlkbahar" },
] as const;
export type RiverSeasonState = typeof RIVER_SEASON_STATES[number];
export const RIVER_SEASON_CANDIDATES = join(RENDER_REFS, "candidates", "pre15");
export const riverSeasonKey = ({ profile, seed }: RiverSeasonLevel) => `${profile}-${seed}`;

export function riverPose(id: RiverPose["id"]): RiverPose {
  const pose = RIVER_POSES.find((pose) => pose.id === id);
  if (!pose) throw new Error(`Missing river pose ${id}`);
  return pose;
}

export interface RiverPlantGroup { id: string; label: string; layerIds: readonly string[] }

export const RIVER_PLANT_GROUPS: Record<RiverSeasonLevel["profile"], readonly RiverPlantGroup[]> = {
  VegetatedStream: [
    { id: "crowfoot", label: "Akarsu düğün çiçeği", layerIds: ["crowfoot-7", "crowfoot-19", "crowfoot-31"] },
    { id: "starwort-watercress", label: "Su yıldızı ve su teresi", layerIds: ["starwort-13", "watercress-13"] },
    { id: "mint-iris", label: "Su nanesi ve süsen", layerIds: ["water-mint-a", "water-mint-b", "iris", "water-edge-iris"] },
  ],
  WetlandRiver: [
    { id: "lily-duckweed", label: "Nilüfer ve su mercimeği", layerIds: ["calm-lily-a", "calm-lily-b", "calm-duckweed"] },
    { id: "marigold-iris", label: "Bataklık nergisi ve süsen", layerIds: ["marigold", "marsh-flowers", "iris", "water-edge-iris"] },
    { id: "reed-cattail", label: "Kamış ve hasırotu", layerIds: ["reed", "cattail", "calm-reed", "calm-cattail"] },
  ],
  ForestCreek: [
    { id: "fern", label: "Eğrelti otu", layerIds: ["fern-a", "fern-b"] },
    { id: "butterbur", label: "Öksürük otu", layerIds: ["butterbur-a", "butterbur-b"] },
    { id: "marigold", label: "Bataklık nergisi", layerIds: ["marigold"] },
  ],
  MountainRiver: [
    { id: "horsetail", label: "Atkuyruğu", layerIds: ["horsetail-a", "horsetail-b"] },
    { id: "alpine-tussock", label: "Alpin yumak otu", layerIds: ["tussock-a", "tussock-b", "turf-grass-a", "turf-grass-b", "bar-grass-a", "bar-grass-b"] },
    { id: "wild-rose", label: "Yabani gül", layerIds: ["turf-shrub-b"] },
  ],
  MediterraneanRiver: [
    { id: "dry-needlegrass", label: "Kuru iğne otu", layerIds: ["dry-tuft-a", "dry-tuft-b", "karst-tuft", "bar-tuft"] },
    { id: "oleander", label: "Zakkum", layerIds: ["oleander-a", "oleander-b"] },
  ],
  BraidedRiver: [
    { id: "alpine-tussock", label: "Alpin yumak otu", layerIds: ["bank-tuft", "isle-tuft"] },
    { id: "rush", label: "Kofa otu", layerIds: ["bar-rush"] },
  ],
  TemperateRiver: [
    { id: "mint-iris", label: "Su nanesi ve süsen", layerIds: ["water-mint-a", "water-mint-b", "iris"] },
    { id: "reed", label: "Kamış", layerIds: ["reed", "calm-reed"] },
  ],
};

export function riverSeasonPoses({ profile, seed }: RiverSeasonLevel): readonly Pose[] {
  if (seed === 11) return [riverPose("G1")];
  if (profile === "VegetatedStream") return [riverPose("G2"), riverPose("G3")];
  return [riverPose("G2")];
}

export const CLEAR_RGB_DELTA = 12;
export function decodeSeasonShot(bytes: Uint8Array) {
  const image = decodePng(bytes);
  if (!image) throw new Error("Could not decode the season screenshot");
  return image;
}

export function changedPixelShare(summer: ReturnType<typeof decodeSeasonShot>, bytes: Uint8Array): number {
  const shot = decodeSeasonShot(bytes);
  if (shot.width !== summer.width || shot.height !== summer.height) throw new Error("Season screenshots differ in size");
  let changed = 0;
  for (let i = 0; i < shot.rgba.length; i += 4) {
    // Ignore alpha and small RGB changes between screenshots.
    if (Math.abs(shot.rgba[i]! - summer.rgba[i]!) >= CLEAR_RGB_DELTA
      || Math.abs(shot.rgba[i + 1]! - summer.rgba[i + 1]!) >= CLEAR_RGB_DELTA
      || Math.abs(shot.rgba[i + 2]! - summer.rgba[i + 2]!) >= CLEAR_RGB_DELTA) changed += 1;
  }
  return changed / (shot.width * shot.height);
}

const profileLabels: Record<RiverSeasonLevel["profile"], string> = {
  ForestCreek: "Orman deresi",
  MountainRiver: "Dağ nehri",
  TemperateRiver: "Ilıman bölge nehri",
  WetlandRiver: "Sulak alan nehri",
  MediterraneanRiver: "Akdeniz nehri",
  BraidedRiver: "Örgülü nehir",
  VegetatedStream: "Bitkili akarsu",
};
const poseLabels: Record<string, string> = {
  G1: "G1 · Dağ kıyısı",
  G2: "G2 · Vadi kıyısı",
  G3: "G3 · Sığ akarsu",
};

type CloseupShots = Record<string, string[]>;

export function writeRiverCloseupShots(fixture: RiverSeasonLevel, shots: CloseupShots): void {
  const folder = join(RIVER_SEASON_CANDIDATES, riverSeasonKey(fixture));
  mkdirSync(folder, { recursive: true });
  // A filtered run must not mix older close-ups with this run's camera poses.
  writeFileSync(join(folder, "closeups.json"), JSON.stringify(shots), "utf8");
}

export function writeRiverSeasonGallery(root = RIVER_SEASON_CANDIDATES): void {
  const columns = RIVER_SEASON_STATES.map(({ label }) => `<th scope="col">${label}</th>`).join("");
  const profiles = RIVER_SEASON_LEVELS.flatMap((fixture) => {
    const folder = riverSeasonKey(fixture);
    const label = profileLabels[fixture.profile];
    const manifest = join(root, folder, "closeups.json");
    const closeups = existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8")) as CloseupShots : {};
    const views = [
      ...riverSeasonPoses(fixture).map(({ id }) => ({ id, label: poseLabels[id]! })),
      ...RIVER_PLANT_GROUPS[fixture.profile].filter(({ id }) => closeups[id]?.length),
    ];
    const rows = views.flatMap(({ id, label: pose }) => {
      const images = RIVER_SEASON_STATES.map((state) => {
        if (closeups[id] && !closeups[id].includes(state.id)) return null;
        const path = `${folder}/${id}-${state.id}.png`;
        if (!existsSync(join(root, path))) return null;
        return `<a href="${path}"><img src="${path}" width="1920" height="1080" loading="lazy" alt="${label}, ${pose}, ${state.label}"></a>`;
      });
      if (images.every((image) => image === null)) return [];
      return `<tr><th scope="row">${pose}</th>${images.map((image) => `<td>${image ?? "—"}</td>`).join("")}</tr>`;
    });
    if (!rows.length) return [];
    return `<section><h2>${label} · ${fixture.seed}</h2><table><thead><tr><th scope="col">Kamera</th>${columns}</tr></thead><tbody>${rows.join("\n")}</tbody></table></section>`;
  });
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "index.html"), `<!doctype html>
<html lang="tr">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Nehirlerde mevsimler</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 1.5rem; color-scheme: light dark; }
  section { overflow-x: auto; margin-block-end: 2rem; }
  table { border-collapse: collapse; width: 100%; min-width: 58rem; table-layout: fixed; }
  th, td { padding: .3rem; text-align: center; }
  th:first-child { text-align: start; width: 8rem; }
  img { display: block; width: 100%; height: auto; }
</style>
<h1>Nehirlerde mevsimler</h1>
${profiles.join("\n") || "<p>Henüz çekim yok.</p>"}
</html>
`, "utf8");
}
