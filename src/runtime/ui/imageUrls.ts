import type { AssetUrls } from "../../render/resources/assetUrls.ts";

/** What a page draws by itself; a KTX2 or an HDR texture is the renderer's. */
const PICTURES: Readonly<Record<string, string>> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

/**
 * Addresses CSS can read a texture asset from. The dev server answers only a
 * request with its header, which CSS cannot send, so the file is read once here
 * and kept as an object URL for as long as the page lives.
 */
export function createImageUrls(urls: Pick<AssetUrls, "url" | "type" | "headers">): (asset: string) => Promise<string | null> {
  const known = new Map<string, Promise<string | null>>();
  const read = async (url: string): Promise<string | null> => {
    const type = PICTURES[/\.(\w+)$/.exec(url)?.[1]?.toLowerCase() ?? ""];
    if (!type) return null;
    const response = await fetch(url, { headers: urls.headers });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return URL.createObjectURL(new Blob([await response.arrayBuffer()], { type }));
  };
  return (asset) => {
    const url = urls.url(asset);
    if (url === null || urls.type(asset) !== "forge.texture") return Promise.resolve(null);
    // The file's address, not the asset's id: a picture imported again has a new one.
    const found = known.get(url) ?? read(url);
    known.set(url, found);
    found.catch(() => known.delete(url));
    return found;
  };
}
