// Buildings and street props side by side on an asset editor preview (buildings plan PB2, §7): each drawn as a level
// draws it, in a placement colour of its own, beside a person and a post marked every metre. The recipes' live previews
// give it drafts (buildingPreview.ts), the approval page published models (familySheetPreview.ts).

import {
  AmbientLight, BoxGeometry, CapsuleGeometry, Color, DirectionalLight, GridHelper, Group, InstancedMesh, Matrix4, Mesh, MeshStandardNodeMaterial, NoToneMapping,
  PerspectiveCamera, Scene, SRGBColorSpace, Vector3, type BufferGeometry, type Material,
} from "three/webgpu";
import { materialWears, wornInstanceColor } from "../materials/placementColor.ts";
import { setInteriorClock } from "../materials/interiorWindow.ts";
import { sunAngles } from "../../engine/environment/sunPath.ts";
import { WORLD_ENVIRONMENT_DEFAULTS } from "../../engine/environment/worldEnvironment.ts";
import type { AssetPreviewContext } from "./assetPreview.ts";
import { createAssetPreviewControls } from "./assetPreviewControls.ts";
import { createPreviewLabels } from "./previewLabels.ts";

const GAP = 3, PERSON = 1.75;
/** Plausible plaster colours, so the tint mask shows; the world's come from its region profile. */
const COLOURS = ["#f2ece0", "#d9c3a0", "#c9d2cc", "#e0b89a", "#b9c6d0", "#e8d9a8"];

export interface RowModel {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  /** Its front, where the label, the person and the post stand. */
  readonly front: number;
  /** Which of the row's colours it takes. */
  readonly colour: number;
  readonly pieces: ReadonlyArray<{ readonly geometry: BufferGeometry; readonly material: Material | null; readonly tinted: boolean; readonly local?: Matrix4 }>;
}

export interface BuildingRow {
  /** Replaces the row; `release` frees what the models hold once they go. The view is framed anew when `layout` changes. */
  show(models: readonly RowModel[], wear: number, layout: string, release: () => void): void;
  /** Lets the container report ready with what stands there, or with nothing. */
  ready(): void;
  previewHour(hour: number): void;
  focus(): void;
  dispose(): void;
}

export function createBuildingRow(ctx: AssetPreviewContext, surface: HTMLElement): BuildingRow {
  const scene = new Scene(), subject = new Group(), camera = new PerspectiveCamera(35, 1, 0.05, 2000);
  const sky = new Color(ctx.studio ? 0xe7eeea : 0x272d33), dusk = new Color(0x171c2a);
  const background = sky.clone(), ambient = new AmbientLight(0xe3edff, 1.4);
  scene.background = background;
  const sun = new DirectionalLight(0xfff3dc, 2.8); sun.position.set(5, 8, 9);
  const grid = new GridHelper(200, 200, ctx.studio ? 0xaab9af : 0x515960, ctx.studio ? 0xc9d4cd : 0x354048);
  scene.add(subject, grid, ambient, sun);
  const controls = createAssetPreviewControls(surface, camera, { uvw: () => null, edit() {} });
  const labels = createPreviewLabels(surface);
  let ready = false, framed = "", several = false, owned: { dispose(): void }[] = [], held: (() => void) | null = null;
  const release = ctx.host.preview(surface, (renderer, width, height) => {
    camera.aspect = width / height; camera.updateProjectionMatrix();
    const { toneMapping, toneMappingExposure, outputColorSpace } = renderer;
    try {
      // Its own light, not the open level's exposure.
      renderer.toneMapping = NoToneMapping; renderer.toneMappingExposure = 1; renderer.outputColorSpace = SRGBColorSpace;
      renderer.render(scene, camera);
    } finally {
      renderer.toneMapping = toneMapping; renderer.toneMappingExposure = toneMappingExposure; renderer.outputColorSpace = outputColorSpace;
    }
    labels.place(camera, width, height);
    if (ready) ctx.container.dataset.previewReady = "1";
  });
  ctx.host.setCamera(camera);

  const own = <T extends { dispose(): void }>(item: T): T => { owned.push(item); return item; };
  const clear = (): void => { subject.clear(); for (const item of owned.splice(0)) item.dispose(); held?.(); held = null; };

  return {
    show(models, wear, layout, releaseModels) {
      clear(); held = releaseModels;
      const plain = own(new MeshStandardNodeMaterial({ color: new Color(0.55, 0.53, 0.5), roughness: 0.9 })), white = new Color(1, 1, 1);
      const total = models.reduce((sum, { width }) => sum + width + GAP, -GAP), marks: { text: string; position: Vector3 }[] = [];
      let x = -total / 2;
      for (const { label, width, front, colour, pieces } of models) {
        const at = x + width / 2, tint = new Color(COLOURS[colour % COLOURS.length]);
        for (const { geometry, material, tinted, local } of pieces) {
          // The placement's colour is an instance colour, as in a level, and the material says where it shows.
          const mesh = own(new InstancedMesh(geometry, material ?? plain, 1)), shown = tinted ? tint : white, place = new Matrix4().makeTranslation(at, 0, 0);
          mesh.setMatrixAt(0, local ? place.multiply(local) : place);
          mesh.setColorAt(0, materialWears(mesh.material) ? wornInstanceColor(new Color().copy(shown), wear) : shown);
          mesh.frustumCulled = false;
          subject.add(mesh);
        }
        marks.push({ text: label, position: new Vector3(at, 0, front + 0.6) });
        x += width + GAP;
      }
      // A person and a post marked every metre, in front of the row's left end.
      const front = Math.max(...models.map((model) => model.front)), tall = Math.ceil(Math.max(...models.map(({ height }) => height)));
      const person = new Mesh(own(new CapsuleGeometry(0.22, PERSON - 0.44, 4, 12)), own(new MeshStandardNodeMaterial({ color: new Color(0.2, 0.42, 0.62), roughness: 0.8 })));
      person.position.set(-total / 2 - 1.6, PERSON / 2, front);
      subject.add(person);
      const dark = own(new MeshStandardNodeMaterial({ color: new Color(0.05, 0.05, 0.05) })), light = own(new MeshStandardNodeMaterial({ color: new Color(0.9, 0.9, 0.9) })), metre = own(new BoxGeometry(0.08, 1, 0.08));
      for (let y = 0; y < tall; y += 1) {
        const piece = new Mesh(metre, y % 2 ? light : dark);
        piece.position.set(-total / 2 - 0.9, y + 0.5, front);
        subject.add(piece);
      }
      labels.set(marks);
      several = models.length > 1;
      if (framed !== layout) { controls.frame(subject, several); framed = layout; }
      ready = true;
    },
    ready() { ready = true; },
    previewHour(hour) {
      const { elevationDeg } = sunAngles(hour, WORLD_ENVIRONMENT_DEFAULTS.sunPath);
      const day = Math.min(1, Math.max(0, (elevationDeg + 6) / 18));
      setInteriorClock(scene, hour, elevationDeg);
      background.copy(dusk).lerp(sky, day);
      sun.intensity = 2.8 * day;
      ambient.intensity = 0.12 + 1.28 * day;
    },
    focus: () => controls.frame(subject, several),
    dispose() { clear(); controls.dispose(); labels.dispose(); grid.dispose(); release(); scene.clear(); },
  };
}
