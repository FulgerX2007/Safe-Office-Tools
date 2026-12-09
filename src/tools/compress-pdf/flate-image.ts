import { inflateSync, unzlibSync } from 'fflate';

export interface FlateImage {
  width: number;
  height: number;
  /** 1 (gray) or 3 (RGB), 8 bits each. */
  components: 1 | 3;
  /** /DecodeParms /Predictor: 1 = none, 10–15 = PNG row filters. */
  predictor: number;
}

/** zlib stream as PDF writers produce it; a few omit the zlib header. */
function inflate(data: Uint8Array): Uint8Array {
  try {
    return unzlibSync(data);
  } catch {
    return inflateSync(data);
  }
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Undo PNG row filters (each row starts with a filter type byte). */
export function unpredictPng(data: Uint8Array, width: number, height: number, bpp: number): Uint8Array {
  const stride = width * bpp;
  if (data.length < height * (stride + 1)) throw new Error('Image data is shorter than its size');
  const out = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const type = data[y * (stride + 1)]!;
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    const prev = row - stride;
    for (let x = 0; x < stride; x++) {
      const raw = data[src + x]!;
      const left = x >= bpp ? out[row + x - bpp]! : 0;
      const up = y > 0 ? out[prev + x]! : 0;
      const upLeft = y > 0 && x >= bpp ? out[prev + x - bpp]! : 0;
      let value: number;
      switch (type) {
        case 0:
          value = raw;
          break;
        case 1:
          value = raw + left;
          break;
        case 2:
          value = raw + up;
          break;
        case 3:
          value = raw + ((left + up) >> 1);
          break;
        case 4:
          value = raw + paeth(left, up, upLeft);
          break;
        default:
          throw new Error(`Unknown PNG filter ${type}`);
      }
      out[row + x] = value & 0xff;
    }
  }
  return out;
}

/** FlateDecode image samples → RGBA pixels for ImageData. */
export function decodeFlatePixels(compressed: Uint8Array, img: FlateImage): Uint8ClampedArray<ArrayBuffer> {
  const { width, height, components } = img;
  let samples = inflate(compressed);
  if (img.predictor >= 10) samples = unpredictPng(samples, width, height, components);
  else if (img.predictor !== 1) throw new Error(`Unsupported predictor ${img.predictor}`);
  const count = width * height;
  if (samples.length < count * components) throw new Error('Image data is shorter than its size');
  const rgba = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++) {
    const s = i * components;
    const d = i * 4;
    if (components === 1) {
      rgba[d] = rgba[d + 1] = rgba[d + 2] = samples[s]!;
    } else {
      rgba[d] = samples[s]!;
      rgba[d + 1] = samples[s + 1]!;
      rgba[d + 2] = samples[s + 2]!;
    }
    rgba[d + 3] = 255;
  }
  return rgba;
}
