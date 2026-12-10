// Close the opposite edges in an overlap, first across X, then across Y.
// A cut picks one exposure per pixel so fine marks keep their original width; soft pictures take a `feather`, the
// texels each side of the cut over which the two exposures mix.
import sharp from "sharp";

function percentile(histogram: Uint32Array, count: number): number {
  for (let value = 0; value < 255; value++) {
    count -= histogram[value]!;
    if (count <= 0) return value;
  }
  return 255;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// Estimate illumination from the darkest pixels in each neighbourhood. Bound
// the correction so a large white disc or an opaque frost patch stays intact.
function level(data: Buffer, size: number, whiteQuantile: number, gamma: number): void {
  const cells = 12;
  const hist = Array.from({ length: cells * cells }, () => new Uint32Array(256));
  const counts = new Uint32Array(cells * cells);
  const global = new Uint32Array(256);
  for (let i = 0; i < data.length; i++) {
    const x = Math.floor((i % size) * cells / size);
    const y = Math.floor(Math.floor(i / size) * cells / size);
    hist[y * cells + x]![data[i]!]!++;
    counts[y * cells + x]!++;
    global[data[i]!]!++;
  }
  const black = hist.map((h, i) => Math.min(12, percentile(h, counts[i]! * 0.045)) + 3);
  const white = percentile(global, data.length * whiteQuantile);
  for (let y = 0; y < size; y++) {
    const gy = Math.max(0, Math.min(cells - 1, (y + 0.5) * cells / size - 0.5));
    const row = Math.floor(gy) * cells;
    const next = Math.min(row + cells, cells * (cells - 1));
    for (let x = 0; x < size; x++) {
      const gx = Math.max(0, Math.min(cells - 1, (x + 0.5) * cells / size - 0.5));
      const a = Math.floor(gx), b = Math.min(a + 1, cells - 1);
      const floor = lerp(lerp(black[row+a]!, black[row+b]!, gx-a),
        lerp(black[next+a]!, black[next+b]!, gx-a), gy-Math.floor(gy));
      const i = y * size + x;
      const value = (data[i]! - floor) / Math.max(1, white - floor);
      data[i] = Math.round(255 * Math.pow(Math.min(1, Math.max(0, value)), gamma));
    }
  }
}

// Trace a minimum-error path through overlapping strips. On the second axis
// both ends meet the same column so the first join stays periodic at corners.
function seam(cost: Float32Array, width: number, height: number, closed: boolean): Int32Array {
  function trace(anchor?: number): Int32Array {
    const back = new Int8Array(cost.length);
    let prev = cost.slice(0, width), next = new Float32Array(width);
    if (anchor !== undefined) {
      prev.fill(Infinity);
      prev[anchor] = cost[anchor]!;
    }
    for (let y = 1; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let best = x;
        if (x > 0 && prev[x-1]! + 0.25 < prev[best]!) best = x-1;
        if (x+1 < width && prev[x+1]! + 0.25 < prev[best]!) best = x+1;
        back[y*width+x] = best-x;
        next[x] = cost[y*width+x]! + prev[best]! + (best === x ? 0 : 0.25);
      }
      [prev, next] = [next, prev];
    }
    const path = new Int32Array(height);
    let x = anchor ?? prev.indexOf(Math.min(...prev));
    for (let y = height-1; y >= 0; y--) {
      path[y] = x;
      x += back[y*width+x]!;
    }
    return path;
  }
  const path = trace();
  return closed ? trace(path[0]) : path;
}

function join(data: Buffer, width: number, height: number, overlap: number, closed: boolean, feather: number): Buffer {
  const period = width - overlap;
  const cost = new Float32Array(overlap * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < overlap; x++) {
      const i = y * width + x;
      const left = data[i]!, right = data[i + period]!;
      cost[y*overlap+x] = Math.abs(left-right) + 0.06*Math.min(left,right);
    }
  }
  const path = seam(cost, overlap, height, closed);
  // Transpose while copying; the same row-wise operation closes either axis.
  const out = Buffer.alloc(period * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < period; x++) {
      const here = data[y*width+x]!;
      const other = x < overlap ? data[y*width+x+period]! : here;
      // The far edge itself must be whole at either end of the overlap.
      const reach = Math.max(0.5, Math.min(feather, path[y]!, overlap-path[y]!));
      const t = Math.min(1, Math.max(0, (x-path[y]!)/(2*reach)+0.5));
      out[x*height+y] = feather > 0 ? Math.round(lerp(other, here, t*t*(3-2*t))) : x < path[y]! ? other : here;
    }
  }
  return out;
}

export async function tileMask(path: string, size: number, quantile: number, gamma: number, feather = 0): Promise<Buffer> {
  const { data, info } = await sharp(path).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== info.height || info.width < 256) throw new Error(`Expected a square source: ${path}`);
  const width = info.width;
  level(data, width, quantile, gamma);
  const overlap = Math.round(width * 0.19);
  const period = width - overlap;
  const columns = join(data, width, width, overlap, false, feather);
  const pixels = join(columns, width, period, overlap, true, feather);
  // Scale a wrapped apron too: Lanczos needs neighbouring texels at the edge.
  const pad = 4;
  const apron = Buffer.alloc((period+2*pad)**2);
  for (let y = 0; y < period+2*pad; y++) {
    for (let x = 0; x < period+2*pad; x++) {
      apron[y*(period+2*pad)+x] = pixels[((y+period-pad)%period)*period+(x+period-pad)%period]!;
    }
  }
  const border = Math.round(pad * size / period);
  return sharp(apron, { raw: { width: period+2*pad, height: period+2*pad, channels: 1 } })
    .resize(size+2*border, size+2*border).extract({ left: border, top: border, width: size, height: size })
    .greyscale().raw().toBuffer();
}
