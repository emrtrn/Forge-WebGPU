import { FramebufferTexture, ViewportTextureNode, type Texture } from "three/webgpu";
import { screenUV } from "three/tsl";

type Reference = Parameters<ViewportTextureNode["getTextureForReference"]>[0];
type Copies = Map<Texture, () => void>;
interface TargetLifetime {
  addEventListener(type: "dispose", listener: () => void): void;
  removeEventListener(type: "dispose", listener: () => void): void;
}

/** Share colour between water materials without resizing the main view's
 * texture inside a planar reflection or an editor material warmup pass. */
class WaterSceneColorNode extends ViewportTextureNode {
  private readonly copies: Copies;

  constructor(framebuffer: Texture, copies: Copies) {
    super(screenUV, null, framebuffer);
    this.copies = copies;
  }

  override getTextureForReference(reference?: Reference): Texture {
    const copy = super.getTextureForReference(reference);
    if (!this.copies.has(copy)) {
      const target: TargetLifetime | null | undefined = reference;
      const release = () => {
        target?.removeEventListener("dispose", release);
        this.copies.delete(copy);
        copy.dispose();
      };
      target?.addEventListener("dispose", release);
      this.copies.set(copy, release);
    }
    return copy;
  }

  override clone(): this {
    // TextureNode.sample attaches the clone to the source's render-target cache.
    const copy = new WaterSceneColorNode(this.value, this.copies);
    // `.level()` clones a sample once more: without these it would read the fragment's own place.
    copy.uvNode = this.uvNode;
    copy.levelNode = this.levelNode;
    return copy as this;
  }

  override updateBefore(frame: Parameters<ViewportTextureNode["updateBefore"]>[0]) {
    // three also runs node updates during compileAsync, outside a render.
    // There is no populated framebuffer to copy until a render ID is active.
    return frame.renderId === 0 ? false : super.updateBefore(frame);
  }
}

export function createWaterSceneColor() {
  const copies: Copies = new Map();
  const capture = new WaterSceneColorNode(new FramebufferTexture(1, 1), copies);
  capture.getTextureForReference();
  return { capture, dispose() { for (const release of copies.values()) release(); } };
}
