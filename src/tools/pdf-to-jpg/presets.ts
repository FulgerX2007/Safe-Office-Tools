export type PresetId = 'screen' | 'print' | 'max';

export interface Preset {
  readonly id: PresetId;
  readonly title: string;
  readonly dpi: number;
  readonly quality: number;
}

export const PRESETS: readonly Preset[] = [
  { id: 'screen', title: 'Для экрана и почты', dpi: 72, quality: 0.8 },
  { id: 'print', title: 'Для печати', dpi: 150, quality: 0.85 },
  { id: 'max', title: 'Максимум', dpi: 300, quality: 0.95 },
];

export const DEFAULT_PRESET: PresetId = 'print';
export const DPI_MIN = 50;
export const DPI_MAX = 600;
export const QUALITY_MIN = 0.5;
export const QUALITY_MAX = 1;

/** PDF user space unit is 1/72 inch. */
const POINTS_PER_INCH = 72;

export interface CanvasLimits {
  readonly maxPixels: number;
  readonly maxSide: number;
}

const IOS_LIMITS: CanvasLimits = { maxPixels: 16_777_216, maxSide: 16_384 };
const DESKTOP_LIMITS: CanvasLimits = { maxPixels: 100_000_000, maxSide: 16_384 };

/** iOS/iPadOS Safari refuses canvases above ~16.7 MP; other browsers allow far more. */
export function canvasLimits(userAgent: string, maxTouchPoints: number): CanvasLimits {
  const ios = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  return ios ? IOS_LIMITS : DESKTOP_LIMITS;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface RenderSize extends Size {
  /** Scale to pass to page.getViewport(). */
  readonly scale: number;
  /** DPI actually achieved (lower than requested when downscaled). */
  readonly effectiveDpi: number;
  readonly downscaled: boolean;
}

/**
 * Pixel size for rendering a page at `dpi`, shrunk to fit the canvas limits.
 * `pageSize` is the page viewport at scale 1 (points, rotation already applied).
 */
export function clampScale(pageSize: Size, dpi: number, limits: CanvasLimits): RenderSize {
  if (!(pageSize.width > 0 && pageSize.height > 0)) throw new Error('Page has no size');
  if (!(dpi > 0)) throw new Error(`Invalid DPI: ${dpi}`);

  let scale = dpi / POINTS_PER_INCH;
  const fits = (s: number) => {
    const w = Math.floor(pageSize.width * s);
    const h = Math.floor(pageSize.height * s);
    return w * h <= limits.maxPixels && Math.max(w, h) <= limits.maxSide;
  };

  const downscaled = !fits(scale);
  if (downscaled) {
    const byArea = Math.sqrt(limits.maxPixels / (pageSize.width * pageSize.height));
    const bySide = limits.maxSide / Math.max(pageSize.width, pageSize.height);
    scale = Math.min(byArea, bySide);
    while (!fits(scale)) scale *= 0.999;
  }

  return {
    scale,
    width: Math.max(1, Math.floor(pageSize.width * scale)),
    height: Math.max(1, Math.floor(pageSize.height * scale)),
    effectiveDpi: Math.floor(scale * POINTS_PER_INCH),
    downscaled,
  };
}

/**
 * Rough JPEG size of a document page. Only used for "≈ N КБ" hints;
 * real size depends heavily on content.
 */
export function estimateBytes(pixels: number, quality: number): number {
  const bytesPerPixel = 0.05 + 0.35 * quality ** 3;
  return Math.round(pixels * bytesPerPixel);
}

/** Above this, the UI warns that the archive may not fit in memory (phones). */
export const MEMORY_WARNING_BYTES = 500 * 1024 * 1024;
