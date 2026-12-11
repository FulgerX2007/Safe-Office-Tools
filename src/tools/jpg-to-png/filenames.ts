import { safeBaseName } from '../../core/filenames';

const JPEG_EXTENSIONS = ['jpe?g', 'jfif'];

const base = (name: string) => safeBaseName(name, JPEG_EXTENSIONS, 'image');

/**
 * "IMG 0042.JPG" → "IMG_0042.png". Names stay unique (case-insensitive, as on
 * Windows and macOS): a second "photo.jpg" becomes "photo_2.png".
 */
export function pngFileNames(imageNames: readonly string[]): string[] {
  const taken = new Set<string>();
  return imageNames.map((imageName) => {
    const b = base(imageName);
    let name = `${b}.png`;
    for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${b}_${k}.png`;
    taken.add(name.toLowerCase());
    return name;
  });
}

/** Named after the first image, like the ZIP of PDF → JPG: "IMG_0042_png.zip". */
export function zipFileName(firstImageName: string): string {
  return `${base(firstImageName)}_png.zip`;
}
