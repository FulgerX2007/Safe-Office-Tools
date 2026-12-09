import { describe, expect, it } from 'vitest';
import { pdfFileName } from './filenames';

describe('pdfFileName', () => {
  it.each([
    ['IMG 0042.JPG', 'IMG_0042.pdf'],
    ['scan.jpeg', 'scan.pdf'],
    ['photo.jfif', 'photo.pdf'],
    ['chart.png', 'chart.pdf'],
    ['Счёт: март.jpg', 'Счёт_март.pdf'],
    ['.jpg', 'images.pdf'],
  ])('%s → %s', (input, expected) => expect(pdfFileName(input)).toBe(expected));
});
