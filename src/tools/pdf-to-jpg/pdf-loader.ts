import type { PDFDocumentProxy } from 'pdfjs-dist';
import { t } from '../../i18n';
import { pdfjs, resourceUrls } from './pdfjs';

export class PdfInvalidError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PdfInvalidError';
  }
}

export class PdfCancelledError extends Error {
  constructor() {
    super(t().pdf.errors.cancelled);
    this.name = 'PdfCancelledError';
  }
}

export type PasswordReason = 'need' | 'incorrect';

export interface OpenPdfOptions {
  /** Resolve with the password, or null to cancel. Called again after a wrong password. */
  askPassword: (reason: PasswordReason) => Promise<string | null>;
  signal?: AbortSignal;
}

export interface OpenedPdf {
  readonly doc: PDFDocumentProxy;
  readonly pageCount: number;
  readonly encrypted: boolean;
  /** Terminates the pdf.js worker and drops the document. */
  destroy(): Promise<void>;
}

const SIGNATURE = [0x25, 0x50, 0x44, 0x46]; // %PDF
const SIGNATURE_WINDOW = 1024;

/** PDF readers accept the header anywhere in the first 1024 bytes. */
export function hasPdfSignature(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length, SIGNATURE_WINDOW) - SIGNATURE.length;
  outer: for (let i = 0; i <= end; i++) {
    for (let j = 0; j < SIGNATURE.length; j++) if (bytes[i + j] !== SIGNATURE[j]) continue outer;
    return true;
  }
  return false;
}

export async function openPdf(file: Blob, opts: OpenPdfOptions): Promise<OpenedPdf> {
  if (opts.signal?.aborted) throw new PdfCancelledError();
  if (file.size === 0) throw new PdfInvalidError(t().pdf.errors.empty);

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasPdfSignature(bytes)) throw new PdfInvalidError(t().pdf.errors.notPdf);

  // The buffer is transferred to the worker: it is used exactly once.
  const task = pdfjs.getDocument({
    data: bytes,
    ...resourceUrls(),
    useSystemFonts: false,
    enableXfa: false,
    disableWorkerRendering: true,
    verbosity: 0,
  });

  let encrypted = false;
  let cancelled = false;
  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    void task.destroy();
  };

  // One loading task, one buffer: pdf.js asks again with INCORRECT_PASSWORD.
  task.onPassword = (updatePassword: (password: string) => void, reason: number) => {
    encrypted = true;
    const why: PasswordReason = reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD ? 'incorrect' : 'need';
    opts.askPassword(why).then(
      (password) => (password === null || cancelled ? cancel() : updatePassword(password)),
      () => cancel(),
    );
  };
  opts.signal?.addEventListener('abort', cancel, { once: true });

  let doc: PDFDocumentProxy;
  try {
    doc = await task.promise;
  } catch (e) {
    if (cancelled) throw new PdfCancelledError();
    const name = (e as { name?: string } | null)?.name;
    if (name === 'InvalidPDFException') throw new PdfInvalidError(t().pdf.errors.corrupt, { cause: e });
    throw new PdfInvalidError(t().pdf.errors.failed, { cause: e });
  } finally {
    opts.signal?.removeEventListener('abort', cancel);
  }
  if (cancelled) {
    await task.destroy();
    throw new PdfCancelledError();
  }

  return {
    doc,
    pageCount: doc.numPages,
    encrypted,
    destroy: () => task.destroy(),
  };
}
