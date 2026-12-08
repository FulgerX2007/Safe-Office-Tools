import { beforeEach, describe, expect, it, vi } from 'vitest';

// pdf.js cannot load in happy-dom (no DOMMatrix/Path2D): always mocked in unit tests.
const getDocument = vi.fn();
vi.mock('pdfjs-dist', () => ({
  getDocument: (...args: unknown[]) => getDocument(...args),
  GlobalWorkerOptions: {},
  PasswordResponses: { NEED_PASSWORD: 1, INCORRECT_PASSWORD: 2 },
}));
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '/assets/pdf.worker.mjs' }));

const { hasPdfSignature, openPdf, PdfCancelledError, PdfInvalidError } = await import('./pdf-loader');
const { resourceUrls } = await import('./pdfjs');

type OnPassword = (update: (pw: string) => void, reason: number) => void;

interface FakeTask {
  promise: Promise<unknown>;
  onPassword: OnPassword | null;
  destroy: ReturnType<typeof vi.fn>;
  passwordsTried: string[];
}

/**
 * Makes getDocument() return a fake loading task that starts "loading" only
 * once getDocument is called — as pdf.js does. Its password check accepts `correct`.
 */
function mockTask(opts: { correct?: string; reject?: unknown; pages?: number } = {}): { task: () => FakeTask } {
  let created: FakeTask | undefined;
  getDocument.mockImplementation(() => {
    let resolve!: (doc: unknown) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    let started = false;
    const start = () => {
      if (opts.reject) return reject(opts.reject);
      if (opts.correct === undefined) return resolve({ numPages: opts.pages ?? 3 });
      const update = (pw: string) => {
        task.passwordsTried.push(pw);
        if (pw === opts.correct) resolve({ numPages: opts.pages ?? 3 });
        else task.onPassword!(update, 2);
      };
      task.onPassword!(update, 1);
    };
    const task: FakeTask = {
      // "Loading" starts when the caller awaits the task, after it has set onPassword.
      get promise() {
        if (!started) {
          started = true;
          queueMicrotask(start);
        }
        return promise;
      },
      onPassword: null,
      destroy: vi.fn(async () => reject(Object.assign(new Error('Worker was destroyed'), { name: 'AbortException' }))),
      passwordsTried: [],
    };
    created = task;
    return task;
  });
  return { task: () => created! };
}

const pdfBlob = (body = 'body') => new Blob([`%PDF-1.7\n${body}`]);
const noPassword = () => Promise.reject(new Error('should not ask'));

beforeEach(() => getDocument.mockReset());

describe('hasPdfSignature', () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  it('finds %PDF at the start', () => expect(hasPdfSignature(enc('%PDF-1.7'))).toBe(true));
  it('finds %PDF after leading junk within 1024 bytes', () => expect(hasPdfSignature(enc(`${'x'.repeat(1000)}%PDF-1.4`))).toBe(true));
  it('ignores %PDF beyond 1024 bytes', () => expect(hasPdfSignature(enc(`${'x'.repeat(1021)}%PDF`))).toBe(false));
  it('rejects other files', () => expect(hasPdfSignature(enc('PK\u0003\u0004'))).toBe(false));
  it('rejects tiny input', () => expect(hasPdfSignature(enc('%P'))).toBe(false));
});

describe('resourceUrls', () => {
  it('builds absolute URLs from the document base', () => {
    const urls = resourceUrls('https://tools.example/app/index.html');
    expect(urls.cMapUrl).toBe('https://tools.example/app/pdfjs/cmaps/');
    expect(urls.standardFontDataUrl).toBe('https://tools.example/app/pdfjs/standard_fonts/');
    expect(urls.wasmUrl).toBe('https://tools.example/app/pdfjs/wasm/');
    expect(urls.iccUrl).toBe('https://tools.example/app/pdfjs/iccs/');
  });
});

describe('openPdf', () => {
  it('opens a plain PDF with local resources and safe options', async () => {
    mockTask({ pages: 5 });
    const pdf = await openPdf(pdfBlob(), { askPassword: noPassword });
    expect(pdf.pageCount).toBe(5);
    expect(pdf.encrypted).toBe(false);
    const params = getDocument.mock.calls[0]![0];
    expect(params.data).toBeInstanceOf(Uint8Array);
    expect(params.cMapUrl).toMatch(/^https?:\/\/.+\/pdfjs\/cmaps\/$/);
    expect(params.enableXfa).toBe(false);
  });

  it('asks for a password and uses one loading task and one buffer', async () => {
    mockTask({ correct: 'secret' });
    const askPassword = vi.fn().mockResolvedValue('secret');
    const pdf = await openPdf(pdfBlob(), { askPassword });
    expect(askPassword).toHaveBeenCalledWith('need');
    expect(pdf.encrypted).toBe(true);
    expect(getDocument).toHaveBeenCalledTimes(1);
  });

  it('asks again after a wrong password', async () => {
    const { task } = mockTask({ correct: 'right' });
    const askPassword = vi.fn().mockResolvedValueOnce('wrong').mockResolvedValueOnce('right');
    await openPdf(pdfBlob(), { askPassword });
    expect(askPassword.mock.calls.map((c) => c[0])).toEqual(['need', 'incorrect']);
    expect(task().passwordsTried).toEqual(['wrong', 'right']);
    expect(getDocument).toHaveBeenCalledTimes(1);
  });

  it('cancelling the password prompt destroys the task', async () => {
    const { task } = mockTask({ correct: 'x' });
    await expect(openPdf(pdfBlob(), { askPassword: async () => null })).rejects.toBeInstanceOf(PdfCancelledError);
    expect(task().destroy).toHaveBeenCalled();
  });

  it('aborting via signal destroys the task', async () => {
    const { task } = mockTask({ correct: 'x' });
    const ctrl = new AbortController();
    const pending = openPdf(pdfBlob(), { askPassword: () => new Promise(() => {}), signal: ctrl.signal });
    await new Promise((r) => setTimeout(r, 0));
    ctrl.abort();
    await expect(pending).rejects.toBeInstanceOf(PdfCancelledError);
    expect(task().destroy).toHaveBeenCalled();
  });

  it('an already aborted signal never reads the file', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(openPdf(pdfBlob(), { askPassword: noPassword, signal: ctrl.signal })).rejects.toBeInstanceOf(PdfCancelledError);
    expect(getDocument).not.toHaveBeenCalled();
  });

  it('rejects an empty file', async () => {
    await expect(openPdf(new Blob([]), { askPassword: noPassword })).rejects.toThrow(new PdfInvalidError('Файл пустой'));
    expect(getDocument).not.toHaveBeenCalled();
  });

  it('rejects a file without a PDF signature', async () => {
    await expect(openPdf(new Blob(['PK\u0003\u0004zip']), { askPassword: noPassword })).rejects.toThrow('Это не PDF-файл');
    expect(getDocument).not.toHaveBeenCalled();
  });

  it('maps InvalidPDFException to a readable error', async () => {
    mockTask({ reject: Object.assign(new Error('Invalid PDF structure.'), { name: 'InvalidPDFException' }) });
    const err = await openPdf(pdfBlob(), { askPassword: noPassword }).catch((e) => e);
    expect(err).toBeInstanceOf(PdfInvalidError);
    expect(err.message).toBe('Файл повреждён или это не PDF');
    expect(err.cause.name).toBe('InvalidPDFException');
  });

  it('maps other failures to a generic error', async () => {
    mockTask({ reject: new Error('boom') });
    await expect(openPdf(pdfBlob(), { askPassword: noPassword })).rejects.toThrow('Не удалось открыть PDF');
  });

  it('destroy() releases the worker', async () => {
    const { task } = mockTask();
    const pdf = await openPdf(pdfBlob(), { askPassword: noPassword });
    await pdf.destroy();
    expect(task().destroy).toHaveBeenCalled();
  });
});
