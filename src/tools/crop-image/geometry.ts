/** Crop geometry in image pixels (after EXIF orientation). Pure, so it is unit-tested without a canvas. */

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type Handle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** The whole image without a ratio; with one, the largest centred rectangle of that ratio. */
export function fitRect(img: Size, ratio: number | null): Rect {
  if (!ratio) return { x: 0, y: 0, width: img.width, height: img.height };
  let width = img.width;
  let height = Math.round(width / ratio);
  if (height > img.height) {
    height = img.height;
    width = Math.round(height * ratio);
  }
  width = clamp(width, 1, img.width);
  height = clamp(height, 1, img.height);
  return { x: Math.floor((img.width - width) / 2), y: Math.floor((img.height - height) / 2), width, height };
}

/** Move to (x, y), kept inside the image. */
export function placeRect(r: Rect, x: number, y: number, img: Size): Rect {
  return { ...r, x: clamp(Math.round(x), 0, img.width - r.width), y: clamp(Math.round(y), 0, img.height - r.height) };
}

export const moveRect = (r: Rect, dx: number, dy: number, img: Size): Rect => placeRect(r, r.x + dx, r.y + dy, img);

/**
 * Drag a handle of `start` by (dx, dy). The opposite edge or corner stays put;
 * with a ratio, an edge handle keeps the rectangle centred on the other axis
 * (shifted back inside the image when needed).
 */
export function resizeRect(start: Rect, handle: Handle, dx: number, dy: number, img: Size, ratio: number | null): Rect {
  const west = handle.includes('w');
  const east = handle.includes('e');
  const north = handle.includes('n');
  const south = handle.includes('s');
  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;
  if (west) left = clamp(left + dx, 0, right - 1);
  if (east) right = clamp(right + dx, left + 1, img.width);
  if (north) top = clamp(top + dy, 0, bottom - 1);
  if (south) bottom = clamp(bottom + dy, top + 1, img.height);

  if (!ratio) return rounded(left, top, right - left, bottom - top);

  const horizontal = west || east;
  const vertical = north || south;
  let width = right - left;
  let height = bottom - top;
  // Room from the fixed side: a corner may grow only towards the image edge it is dragged to.
  const maxWidth = west ? start.x + start.width : east ? img.width - start.x : img.width;
  const maxHeight = north ? start.y + start.height : south ? img.height - start.y : img.height;

  if (horizontal && vertical) {
    if (width / height > ratio) width = height * ratio;
    else height = width / ratio;
  } else if (horizontal) {
    height = width / ratio;
  } else {
    width = height * ratio;
  }
  if (width > maxWidth) {
    width = maxWidth;
    height = width / ratio;
  }
  if (height > maxHeight) {
    height = maxHeight;
    width = height * ratio;
  }
  width = Math.max(1, width);
  height = Math.max(1, height);

  const x = west ? start.x + start.width - width : east ? start.x : start.x + (start.width - width) / 2;
  const y = north ? start.y + start.height - height : south ? start.y : start.y + (start.height - height) / 2;
  const r = rounded(x, y, width, height);
  return placeRect(r, r.x, r.y, img);
}

/** A new width (or height) typed in; the position shifts back inside the image if needed. */
export function resizeTo(r: Rect, side: 'width' | 'height', value: number, img: Size, ratio: number | null): Rect {
  if (!Number.isFinite(value)) return r;
  let width = side === 'width' ? clamp(Math.round(value), 1, img.width) : r.width;
  let height = side === 'height' ? clamp(Math.round(value), 1, img.height) : r.height;
  if (ratio) {
    if (side === 'width') height = Math.round(width / ratio);
    else width = Math.round(height * ratio);
    if (width > img.width) {
      width = img.width;
      height = Math.round(width / ratio);
    }
    if (height > img.height) {
      height = img.height;
      width = Math.round(height * ratio);
    }
    width = clamp(width, 1, img.width);
    height = clamp(height, 1, img.height);
  }
  return placeRect({ ...r, width, height }, r.x, r.y, img);
}

/** What a pointer at `p` would grab: a corner, an edge, the inside, or nothing. `tolerance` is in image pixels. */
export function hitTest(r: Rect, p: Point, tolerance: number): Handle | 'move' | null {
  // On a small rectangle the edges must not cover the inside, or it could not be moved.
  tolerance = Math.max(0.5, Math.min(tolerance, r.width / 4, r.height / 4));
  const nearX = (x: number) => Math.abs(p.x - x) <= tolerance;
  const nearY = (y: number) => Math.abs(p.y - y) <= tolerance;
  const inX = p.x >= r.x - tolerance && p.x <= r.x + r.width + tolerance;
  const inY = p.y >= r.y - tolerance && p.y <= r.y + r.height + tolerance;
  if (!inX || !inY) return null;
  const w = nearX(r.x);
  const e = !w && nearX(r.x + r.width);
  const n = nearY(r.y);
  const s = !n && nearY(r.y + r.height);
  const v = n ? 'n' : s ? 's' : '';
  const hz = w ? 'w' : e ? 'e' : '';
  if (v || hz) return (v + hz) as Handle;
  return 'move';
}

function rounded(x: number, y: number, width: number, height: number): Rect {
  const left = Math.round(x);
  const top = Math.round(y);
  return { x: left, y: top, width: Math.max(1, Math.round(x + width) - left), height: Math.max(1, Math.round(y + height) - top) };
}
