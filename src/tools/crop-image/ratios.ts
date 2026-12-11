import type { Size } from './geometry';

export type RatioId = 'free' | 'original' | '1:1' | '4:3' | '3:4' | '3:2' | '2:3' | '16:9' | '9:16';

export const RATIOS: readonly RatioId[] = ['free', 'original', '1:1', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16'];

/** Width / height, or null for a free rectangle. */
export function ratioValue(id: RatioId, img: Size): number | null {
  if (id === 'free') return null;
  if (id === 'original') return img.width / img.height;
  const [w, h] = id.split(':').map(Number);
  return w! / h!;
}
