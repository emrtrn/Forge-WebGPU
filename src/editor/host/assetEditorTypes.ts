// Public editor extension contracts deliberately contain no three types.
import type { FormField, SchemaRegistry } from "../../core/index.ts";
import type { AssetCatalog } from "../assets/assetCatalog.ts";
import type { SaveResponseBody } from "../../core/index.ts";
import type { AssetPreviewController } from "../../core/index.ts";
export type { AssetPreviewController, AssetPreviewInfo } from "../../core/index.ts";
/** Publishes the checked draft and its derived assets in one revision-checked transaction. */
export type AssetPublisher = (path: string, base: string, document: Readonly<Record<string, unknown>>) => Promise<SaveResponseBody>;
/** The rows of one part of the asset, drawn and edited like the asset's own. */
export interface AssetEditorForm {
  readonly element: HTMLElement;
  /** After a change of the asset. */
  update(): void;
}
export interface AssetEditorFormOptions {
  readonly fields: readonly FormField[];
  /** Where the part is in the asset (`["nodes", 3]`). */
  readonly path: readonly (string | number)[];
  /** Hears an edit first, by its path in the part; true when it made the change itself. */
  readonly edit?: (path: readonly (string | number)[], value: unknown) => boolean;
}
export interface AssetEditorExtensionContext {
  readonly document: Document;
  readonly registry: SchemaRegistry;
  readonly catalog: AssetCatalog;
  readonly fields: readonly FormField[];
  readonly readOnly: boolean;
  value(): Readonly<Record<string, unknown>>;
  edit(label: string, path: readonly (string | number)[], value: unknown, phase?: "input" | "commit"): void;
  form(options: AssetEditorFormOptions): AssetEditorForm;
  preview(): AssetPreviewController | null;
  pickAsset(type: string | null): Promise<string | null>;
  /** An address the page can show a texture asset's file from; null when there is no such picture. */
  imageUrl(asset: string): Promise<string | null>;
  status(message: string): void;
}
export interface AssetEditorExtension {
  readonly element: HTMLElement;
  /** Fills the wide area beside the fields, where a preview stands. */
  readonly pane?: HTMLElement;
  update?(): void;
  dispose?(): void;
}
export interface AssetEditorPresentation {
  readonly assetType: string;
  /** A key registered by an editorRender module, never a renderer in the DOM SDK. */
  readonly preview?: string;
  readonly publish?: { readonly label: string; readonly run: AssetPublisher };
  /** Field paths handled by tools instead of the generated form (large vertex arrays). */
  readonly handledFields?: readonly string[];
  readonly tools?: (context: AssetEditorExtensionContext) => AssetEditorExtension;
}
