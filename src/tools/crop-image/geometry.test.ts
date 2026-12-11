import { describe, expect, it } from 'vitest';
import { fitRect, hitTest, moveRect, placeRect, resizeRect, resizeTo, type Rect } from './geometry';

const img = { width: 400, height: 300 };
const r: Rect = { x: 100, y: 100, width: 100, height: 50 };
const ratioOf = (x: Rect) => x.width / x.height;
const inside = (x: Rect) => x.x >= 0 && x.y >= 0 && x.width >= 1 && x.height >= 1 && x.x + x.width <= img.width && x.y + x.height <= img.height;

describe('fitRect', () => {
  it('takes the whole image without a ratio', () => {
    expect(fitRect(img, null)).toEqual({ x: 0, y: 0, width: 400, height: 300 });
  });
  it('takes the largest centred rectangle of a ratio', () => {
    expect(fitRect(img, 1)).toEqual({ x: 50, y: 0, width: 300, height: 300 });
    expect(fitRect(img, 16 / 9)).toEqual({ x: 0, y: 37, width: 400, height: 225 });
    expect(fitRect(img, 9 / 16)).toEqual({ x: 115, y: 0, width: 169, height: 300 });
  });
  it('never returns less than 1 px', () => {
    expect(fitRect({ width: 1, height: 1 }, 16 / 9)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(fitRect({ width: 1000, height: 1 }, 1)).toEqual({ x: 499, y: 0, width: 1, height: 1 });
  });
});

describe('moving', () => {
  it('moves by whole pixels', () => {
    expect(moveRect(r, 10.4, -20.6, img)).toEqual({ ...r, x: 110, y: 79 });
  });
  it('stops at the image edges', () => {
    expect(moveRect(r, -500, 500, img)).toEqual({ ...r, x: 0, y: 250 });
    expect(placeRect(r, 1000, -5, img)).toEqual({ ...r, x: 300, y: 0 });
  });
});

describe('resizeRect, free', () => {
  it('moves only the dragged edges', () => {
    expect(resizeRect(r, 'e', 30, 99, img, null)).toEqual({ x: 100, y: 100, width: 130, height: 50 });
    expect(resizeRect(r, 'nw', -20, -10, img, null)).toEqual({ x: 80, y: 90, width: 120, height: 60 });
    expect(resizeRect(r, 's', 5, 20, img, null)).toEqual({ x: 100, y: 100, width: 100, height: 70 });
  });
  it('stops at the image and at 1 px', () => {
    expect(resizeRect(r, 'se', 1000, 1000, img, null)).toEqual({ x: 100, y: 100, width: 300, height: 200 });
    expect(resizeRect(r, 'w', 500, 0, img, null)).toEqual({ x: 199, y: 100, width: 1, height: 50 });
    expect(resizeRect(r, 'n', 0, -500, img, null)).toEqual({ x: 100, y: 0, width: 100, height: 150 });
  });
});

describe('resizeRect with a ratio', () => {
  const sq: Rect = { x: 100, y: 100, width: 100, height: 100 };
  it('a corner keeps the ratio and the opposite corner', () => {
    const out = resizeRect(sq, 'se', 50, 10, img, 1);
    expect(out).toEqual({ x: 100, y: 100, width: 110, height: 110 });
    const nw = resizeRect(sq, 'nw', -30, -60, img, 1);
    expect(nw.x + nw.width).toBe(200);
    expect(nw.y + nw.height).toBe(200);
    expect(ratioOf(nw)).toBe(1);
  });
  it('a corner stops where the image ends, still in ratio', () => {
    const out = resizeRect(sq, 'se', 1000, 1000, img, 1);
    expect(out).toEqual({ x: 100, y: 100, width: 200, height: 200 });
    const nw = resizeRect(sq, 'nw', -1000, -1000, img, 1);
    expect(nw).toEqual({ x: 0, y: 0, width: 200, height: 200 });
  });
  it('an edge keeps the other axis centred and shifts back inside', () => {
    expect(resizeRect(sq, 'e', 20, 0, img, 1)).toEqual({ x: 100, y: 90, width: 120, height: 120 });
    const tall = resizeRect({ x: 100, y: 0, width: 100, height: 100 }, 'e', 100, 0, img, 1);
    expect(tall).toEqual({ x: 100, y: 0, width: 200, height: 200 });
    expect(inside(resizeRect(sq, 's', 0, 500, img, 1))).toBe(true);
  });
  it('keeps a non-square ratio within a pixel of rounding', () => {
    for (const [handle, dx, dy] of [
      ['se', 37, 5],
      ['nw', -13, -40],
      ['n', 0, -33],
      ['w', -21, 0],
      ['ne', 300, -300],
    ] as const) {
      const out = resizeRect({ x: 120, y: 90, width: 160, height: 90 }, handle, dx, dy, img, 16 / 9);
      expect(inside(out), `${handle} ${JSON.stringify(out)}`).toBe(true);
      expect(Math.abs(out.height * (16 / 9) - out.width), `${handle} ${JSON.stringify(out)}`).toBeLessThanOrEqual(2);
    }
  });
});

describe('resizeTo', () => {
  it('sets one side; a ratio sets the other', () => {
    expect(resizeTo(r, 'width', 150, img, null)).toEqual({ ...r, width: 150 });
    expect(resizeTo(r, 'height', 80, img, 2)).toEqual({ ...r, width: 160, height: 80 });
  });
  it('shifts back inside and caps at the image', () => {
    expect(resizeTo(r, 'width', 380, img, null)).toEqual({ ...r, x: 20, width: 380 });
    expect(resizeTo(r, 'width', 9999, img, 1)).toEqual({ x: 100, y: 0, width: 300, height: 300 });
    expect(resizeTo(r, 'height', 0, img, null)).toEqual({ ...r, height: 1 });
  });
  it('ignores a value that is not a number', () => {
    expect(resizeTo(r, 'width', NaN, img, null)).toBe(r);
  });
});

describe('hitTest', () => {
  it('finds corners, edges, the inside and nothing', () => {
    expect(hitTest(r, { x: 101, y: 99 }, 5)).toBe('nw');
    expect(hitTest(r, { x: 203, y: 152 }, 5)).toBe('se');
    expect(hitTest(r, { x: 150, y: 98 }, 5)).toBe('n');
    expect(hitTest(r, { x: 198, y: 125 }, 5)).toBe('e');
    expect(hitTest(r, { x: 150, y: 125 }, 5)).toBe('move');
    expect(hitTest(r, { x: 50, y: 125 }, 5)).toBeNull();
  });
  it('leaves the middle of a small frame movable', () => {
    const small: Rect = { x: 10, y: 10, width: 8, height: 8 };
    expect(hitTest(small, { x: 14, y: 14 }, 20)).toBe('move');
    expect(hitTest(small, { x: 10, y: 10 }, 20)).toBe('nw');
  });
});
