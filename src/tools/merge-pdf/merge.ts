import { PDFDocument } from 'pdf-lib';
import { safeBaseName } from '../../core/filenames';
import { hasPdfSignature, SIGNATURE_WINDOW } from '../../core/pdf-signature';

export type PdfProblem = 'empty' | 'notPdf' | 'encrypted' | 'corrupt';

/** A file that cannot be merged; `fileName` says which. */
export class MergeError extends Error {
  readonly fileName: string;
  readonly reason: PdfProblem;
  constructor(fileName: string, reason: PdfProblem, options?: ErrorOptions) {
    super(`${fileName}: ${reason}`, options);
    this.name = 'MergeError';
    this.fileName = fileName;
    this.reason = reason;
  }
}

export interface SourcePdf {
  name: string;
  file: Blob;
}

export type Inspection = { ok: true; pages: number } | { ok: false; reason: PdfProblem };

const PRODUCER = 'Safe Office Tools';

/** pdf-lib stamps its own producer on load/save unless told not to. */
const LOAD_OPTIONS = { updateMetadata: false } as const;

async function load(name: string, file: Blob): Promise<PDFDocument> {
  if (file.size === 0) throw new MergeError(name, 'empty');
  if (!hasPdfSignature(new Uint8Array(await file.slice(0, SIGNATURE_WINDOW).arrayBuffer()))) throw new MergeError(name, 'notPdf');
  let doc: PDFDocument;
  try {
    // ignoreEncryption only lets us *see* that it is encrypted (pdf-lib's own
    // EncryptedPDFError does not survive transpilation as a class to test with).
    doc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { ...LOAD_OPTIONS, ignoreEncryption: true });
    // A broken file can parse and still fail here, so it counts as part of loading.
    doc.getPageCount();
  } catch (e) {
    throw new MergeError(name, 'corrupt', { cause: e });
  }
  // pdf-lib cannot decrypt: any encrypted PDF, even one without a user password, is refused.
  if (doc.isEncrypted) throw new MergeError(name, 'encrypted');
  return doc;
}

/** Checked as soon as a file is added, so problems show up before merging. */
export async function inspectPdf(file: File): Promise<Inspection> {
  try {
    const doc = await load(file.name, file);
    return { ok: true, pages: doc.getPageCount() };
  } catch (e) {
    if (e instanceof MergeError) return { ok: false, reason: e.reason };
    throw e;
  }
}

export interface MergeOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

const abortError = () => new DOMException('Merge cancelled', 'AbortError');

/**
 * All pages of every file, in order. Page content, rotation and links are
 * copied; document-level parts (bookmarks, form fields, metadata of the
 * sources) are not. Nothing about the source files goes into the metadata.
 */
export async function mergePdfs(sources: readonly SourcePdf[], opts: MergeOptions = {}): Promise<Uint8Array> {
  const out = await PDFDocument.create(LOAD_OPTIONS);
  const now = new Date();
  out.setProducer(PRODUCER);
  out.setCreator(PRODUCER);
  out.setCreationDate(now);
  out.setModificationDate(now);

  for (const [i, source] of sources.entries()) {
    if (opts.signal?.aborted) throw abortError();
    const doc = await load(source.name, source.file);
    const pages = await out.copyPages(doc, doc.getPageIndices());
    for (const page of pages) out.addPage(page);
    opts.onProgress?.(i + 1, sources.length);
  }
  if (opts.signal?.aborted) throw abortError();
  return out.save();
}

/** Named after the first file: "Договор.pdf" → "Договор_merged.pdf". */
export function mergedFileName(firstName: string): string {
  return `${safeBaseName(firstName, ['pdf'], 'merged')}_merged.pdf`;
}
