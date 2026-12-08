import { describe, expect, it } from 'vitest';
import type { Orientation } from './image-info';
import { displaySize, MARGINS, orientationMatrix, PAGE_SIZES, placeImage } from './page-layout';

describe('placeImage', () => {
  const [a4w, a4h] = PAGE_SIZES.a4;

  it('portrait image on A4 portrait, fitted inside the margins and centred', () => {
    const p = placeImage(1000, 2000, 'a4', 'small');
    expect([p.pageWidth, p.pageHeight]).toEqual([a4w, a4h]);
    expect(p.height).toBeCloseTo(a4h - 2 * MARGINS.small);
    expect(p.width).toBeCloseTo(p.height / 2);
    expect(p.x).toBeCloseTo((a4w - p.width) / 2);
    expect(p.y).toBeCloseTo(MARGINS.small);
  });

  it('landscape image turns the page landscape', () => {
    const p = placeImage(3000, 2000, 'letter', 'none');
    expect([p.pageWidth, p.pageHeight]).toEqual([792, 612]);
    // Width is the limit: 792 / 3000 < 612 / 2000.
    expect(p.width).toBeCloseTo(792);
    expect(p.height).toBeCloseTo(528);
    expect(p.y).toBeCloseTo((612 - 528) / 2);
  });

  it('small images are scaled up to fill the page too', () => {
    const p = placeImage(10, 10, 'a4', 'none');
    expect(p.width).toBeCloseTo(a4w);
  });

  it('"image" size: the page is the image at 96 DPI plus margins', () => {
    const p = placeImage(960, 480, 'image', 'large');
    expect(p.width).toBe(720);
    expect(p.height).toBe(360);
    expect(p.pageWidth).toBeCloseTo(720 + 2 * MARGINS.large);
    expect([p.x, p.y]).toEqual([MARGINS.large, MARGINS.large]);
  });
});

describe('displaySize', () => {
  it('swaps width and height for orientations 5–8', () => {
    expect(displaySize(60, 40, 1)).toEqual([60, 40]);
    expect(displaySize(60, 40, 3)).toEqual([60, 40]);
    expect(displaySize(60, 40, 6)).toEqual([40, 60]);
    expect(displaySize(60, 40, 8)).toEqual([40, 60]);
  });
});

describe('orientationMatrix', () => {
  const rect = { x: 10, y: 20, width: 100, height: 50 };
  const apply = ([a, b, c, d, e, f]: number[], u: number, v: number) => [a! * u + c! * v + e!, b! * u + d! * v + f!];
  // Display corners of `rect` (PDF y grows upwards).
  const TL = [10, 70];
  const TR = [110, 70];
  const BL = [10, 20];
  const BR = [110, 20];
  // Where the stored image's top-left / top-right / bottom-left corner must be seen (EXIF spec).
  const expected: Record<Orientation, number[][]> = {
    1: [TL, TR, BL],
    2: [TR, TL, BR],
    3: [BR, BL, TR],
    4: [BL, BR, TL],
    5: [TL, BL, TR],
    6: [TR, BR, TL],
    7: [BR, TR, BL],
    8: [BL, TL, BR],
  };

  it.each(Object.entries(expected))('orientation %s puts the stored corners where EXIF says', (o, [tl, tr, bl]) => {
    const m = orientationMatrix(Number(o) as Orientation, rect);
    // Image space: stored top-left is (0,1), top-right (1,1), bottom-left (0,0).
    expect(apply(m, 0, 1)).toEqual(tl);
    expect(apply(m, 1, 1)).toEqual(tr);
    expect(apply(m, 0, 0)).toEqual(bl);
  });
});
