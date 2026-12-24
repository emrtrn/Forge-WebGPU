import { createServiceKey, type ActorId, type AssetId, type Vec2, type Vec3, type Vec4 } from "../../core/index.ts";
import type { UiLocaleTable } from "./uiLocale.ts";
import type { UiThemeDef } from "./uiTheme.ts";
import type { UiFieldValue } from "./uiViewModel.ts";

export interface WidgetHandle {
  /**
   * Fits the widget to a rectangle of the game view: left, top, right, bottom,
   * 0..1 from its top-left (`InputService.pointerPosition`'s space). Null hides it.
   * An anchored widget follows its anchor instead.
   */
  setArea(area: Readonly<Vec4> | null): void;
  dispose(): void;
}

export interface WidgetOptions {
  /**
   * True: the widget takes the mouse everywhere on the view (a menu). "hud": only
   * where it stands, its buttons and its top nodes with a background or a
   * picture; a press there does not reach the game, one beside them does.
   * Without it the widget never takes the mouse.
   */
  readonly interactive?: boolean | "hud";
  readonly onMessage?: (message: string, node: string) => void;
  readonly theme?: UiThemeDef;
  readonly anchor?: WidgetAnchor;
  /** The first `setArea`; without it the widget covers the whole view. */
  readonly area?: Readonly<Vec4> | null;
}

export interface WidgetAnchor {
  readonly actor?: ActorId;
  /** An absolute point, or a local offset when an actor is supplied. */
  readonly position?: Readonly<Vec3>;
  readonly offset?: Readonly<Vec2>;
  readonly maxDistance?: number;
}

export interface UiService {
  show(asset: AssetId, options?: WidgetOptions): Promise<WidgetHandle | null>;
  set(fields: Readonly<Record<string, UiFieldValue>>): void;
  registerLocale(table: UiLocaleTable): void;
  setLocale(locale: string): void;
}

export const UiServiceKey = createServiceKey<UiService>("forge.ui");
