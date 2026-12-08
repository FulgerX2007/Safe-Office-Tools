import { concatTransformationMatrix, drawObject, PDFDocument, type PDFImage, popGraphicsState, pushGraphicsState } from 'pdf-lib';
import { jpegOrientation, sniffImage } from './image-info';
import { displaySize, orientationMatrix, placeImage, type MarginId, type PageSizeId } from './page-layout';

export type ImageErrorReason = 'unsupported' | 'empty' | 'corrupt';

/** One input image could not be used; `fileName` says which. */
export class ImageError extends Error {
  readonly fileName: string;
  readonly reason: ImageErrorReason;
  constructor(fileName: string, reason: ImageErrorReason, options?: ErrorOptions) {
    super(`${fileName}: ${reason}`, options);
    this.name = 'ImageError';
    this.fileName = fileName;
    this.reason = reason;
  }
}

export interface SourceImage {
  name: string;
  file: Blob;
}

export interface BuildOptions {
  pageSize: PageSizeId;
  margin: MarginId;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

const PRODUCER = 'Safe Office Tools';

const abortError = () => new DOMException('PDF creation cancelled', 'AbortError');

/**
 * One page per image, in order. JPEGs are embedded as they are (no
 * re-compression, no quality loss); EXIF orientation is applied with the
 * page's transformation matrix, so the image data stays untouched.
 */
export async function buildPdf(images: readonly SourceImage[], opts: BuildOptions): Promise<Uint8Array> {
  // updateMetadata: false, or save() would stamp "pdf-lib (…)" over our producer.
  const doc = await PDFDocument.create({ updateMetadata: false });
  // Never put file names into the metadata.
  const now = new Date();
  doc.setProducer(PRODUCER);
  doc.setCreator(PRODUCER);
  doc.setCreationDate(now);
  doc.setModificationDate(now);

  for (const [i, source] of images.entries()) {
    if (opts.signal?.aborted) throw abortError();
    const bytes = new Uint8Array(await source.file.arrayBuffer());
    if (bytes.length === 0) throw new ImageError(source.name, 'empty');
    const kind = sniffImage(bytes);
    if (kind === null) throw new ImageError(source.name, 'unsupported');

    let image: PDFImage;
    try {
      image = kind === 'jpeg' ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
    } catch (e) {
      throw new ImageError(source.name, 'corrupt', { cause: e });
    }
    const orientation = kind === 'jpeg' ? jpegOrientation(bytes) : 1;
    const [width, height] = displaySize(image.width, image.height, orientation);
    const place = placeImage(width, height, opts.pageSize, opts.margin);

    const page = doc.addPage([place.pageWidth, place.pageHeight]);
    const xObject = page.node.newXObject('Image', image.ref);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...orientationMatrix(orientation, place)), drawObject(xObject), popGraphicsState());
    opts.onProgress?.(i + 1, images.length);
  }

  if (opts.signal?.aborted) throw abortError();
  return doc.save();
}
