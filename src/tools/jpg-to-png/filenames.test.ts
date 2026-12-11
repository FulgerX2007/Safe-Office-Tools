import { describe, expect, it } from 'vitest';
import { pngFileNames, zipFileName } from './filenames';

describe('pngFileNames', () => {
  it('swaps the JPEG extension for .png and makes the name safe', () => {
    expect(pngFileNames(['IMG 0042.JPG', 'scan.jpeg', 'фото: лето.jfif', 'no-extension'])).toEqual(['IMG_0042.png', 'scan.png', 'фото_лето.png', 'no-extension.png']);
  });

  it('keeps names unique, ignoring case', () => {
    expect(pngFileNames(['photo.jpg', 'Photo.JPG', 'photo.jpeg', 'photo_2.jpg'])).toEqual(['photo.png', 'Photo_2.png', 'photo_3.png', 'photo_2_2.png']);
  });

  it('falls back to "image" for a name with nothing left', () => {
    expect(pngFileNames(['???.jpg'])).toEqual(['image.png']);
  });
});

describe('zipFileName', () => {
  it('is named after the first image', () => {
    expect(zipFileName('IMG 0042.JPG')).toBe('IMG_0042_png.zip');
  });
});
