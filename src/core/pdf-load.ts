import { PDFDocument } from 'pdf-lib';
import { hasPdfSignature, SIGNATURE_WINDOW } from './pdf-signature';

export type PdfProblem = 'empty' | 'notPdf' | 'encrypted' | 'corrupt';

export class PdfLoadError extends Error {
  readonly reason: PdfProblem;
  constructor(reason: PdfProblem, options?: ErrorOptions) {
    super(reason, options);
    this.name = 'PdfLoadError';
    this.reason = reason;
  }
}

/**
 * Opens a PDF with pdf-lib for editing. Refuses encrypted files: pdf-lib cannot
 * decrypt, even when there is no user password (owner restrictions only).
 * `updateMetadata: false` keeps pdf-lib from stamping its own Producer.
 */
export async function loadPdfDocument(file: Blob): Promise<PDFDocument> {
  if (file.size === 0) throw new PdfLoadError('empty');
  if (!hasPdfSignature(new Uint8Array(await file.slice(0, SIGNATURE_WINDOW).arrayBuffer()))) throw new PdfLoadError('notPdf');
  let doc: PDFDocument;
  try {
    // ignoreEncryption only lets us *see* that it is encrypted (pdf-lib's own
    // EncryptedPDFError does not survive transpilation as a class to test with).
    doc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { updateMetadata: false, ignoreEncryption: true });
    // A broken file can parse and still fail here, so it counts as part of loading.
    doc.getPageCount();
  } catch (e) {
    throw new PdfLoadError('corrupt', { cause: e });
  }
  if (doc.isEncrypted) throw new PdfLoadError('encrypted');
  return doc;
}
