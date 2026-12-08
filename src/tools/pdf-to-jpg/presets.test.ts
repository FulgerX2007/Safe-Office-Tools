import { describe, expect, it } from 'vitest';
import { canvasLimits, clampScale, DEFAULT_PRESET, estimateBytes, PRESETS } from './presets';

const A4 = { width: 595.276, height: 841.89 };
const DESKTOP = canvasLimits('Mozilla/5.0 (X11; Linux x86_64) Chrome/140', 0);
const IOS = canvasLimits('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5);

describe('presets', () => {
  it('has screen/print/max with print as the default', () => {
    expect(PRESETS.map((p) => [p.id, p.dpi, p.quality])).toEqual([
      ['screen', 72, 0.8],
      ['print', 150, 0.85],
      ['max', 300, 0.95],
    ]);
    expect(DEFAULT_PRESET).toBe('print');
  });
});

describe('canvasLimits', () => {
  it('detects iPhone and iPadOS (desktop UA with touch)', () => {
    expect(IOS.maxPixels).toBe(16_777_216);
    expect(canvasLimits('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 5).maxPixels).toBe(16_777_216);
  });

  it('gives desktops a larger budget', () => {
    expect(DESKTOP.maxPixels).toBe(100_000_000);
    expect(canvasLimits('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 0)).toBe(DESKTOP);
  });
});

describe('clampScale', () => {
  it('A4 at 150 DPI → 1240×1753 (floored: 1753.9)', () => {
    const r = clampScale(A4, 150, DESKTOP);
    expect([r.width, r.height]).toEqual([1240, 1753]);
    expect(r.downscaled).toBe(false);
    expect(r.effectiveDpi).toBe(150);
  });

  it('A4 at 300 DPI is not downscaled on desktop', () => {
    const r = clampScale(A4, 300, DESKTOP);
    expect([r.width, r.height]).toEqual([2480, 3507]);
    expect(r.downscaled).toBe(false);
  });

  it('A4 at 600 DPI is downscaled on iOS and reports the real DPI', () => {
    const r = clampScale(A4, 600, IOS);
    expect(r.downscaled).toBe(true);
    expect(r.width * r.height).toBeLessThanOrEqual(IOS.maxPixels);
    expect(r.effectiveDpi).toBeLessThan(600);
    expect(r.effectiveDpi).toBeGreaterThan(400);
  });

  it('a huge page is downscaled everywhere, respecting the max side', () => {
    const banner = { width: 14_400, height: 1_000 }; // 200 inch wide
    const r = clampScale(banner, 150, DESKTOP);
    expect(r.downscaled).toBe(true);
    expect(Math.max(r.width, r.height)).toBeLessThanOrEqual(DESKTOP.maxSide);
  });

  it('landscape stays landscape', () => {
    const r = clampScale({ width: A4.height, height: A4.width }, 72, DESKTOP);
    expect(r.width).toBeGreaterThan(r.height);
  });

  it('rejects bad input', () => {
    expect(() => clampScale({ width: 0, height: 10 }, 72, DESKTOP)).toThrow(/no size/);
    expect(() => clampScale(A4, 0, DESKTOP)).toThrow(/Invalid DPI/);
  });
});

describe('estimateBytes', () => {
  it('grows with pixels and quality', () => {
    expect(estimateBytes(2_000_000, 0.9)).toBeGreaterThan(estimateBytes(1_000_000, 0.9));
    expect(estimateBytes(1_000_000, 0.95)).toBeGreaterThan(estimateBytes(1_000_000, 0.8));
  });

  it('is in a plausible range for A4 at 150 DPI', () => {
    const bytes = estimateBytes(1240 * 1754, 0.85);
    expect(bytes).toBeGreaterThan(200_000);
    expect(bytes).toBeLessThan(1_500_000);
  });
});
