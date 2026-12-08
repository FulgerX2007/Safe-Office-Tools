import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// pdf.js never loads in unit tests.
vi.mock('pdfjs-dist', () => ({ getDocument: vi.fn(), GlobalWorkerOptions: {}, PasswordResponses: { NEED_PASSWORD: 1, INCORRECT_PASSWORD: 2 } }));
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '/worker.mjs' }));

const { mountPdfToJpg, MANY_FILES } = await import('./view');
const { PdfInvalidError, PdfCancelledError } = await import('./pdf-loader');
const { PageConvertError } = await import('./convert');
const { canvasLimits } = await import('./presets');
type ViewDeps = import('./view').ViewDeps;
type OpenPdfOptions = import('./pdf-loader').OpenPdfOptions;

const flush = async (times = 5) => {
  for (let i = 0; i < times; i++) await new Promise((r) => setTimeout(r, 0));
};

function fakePdf(pageCount = 4, encrypted = false) {
  return {
    doc: {
      getPage: vi.fn(async () => ({ getViewport: () => ({ width: 595.28, height: 841.89 }), cleanup: vi.fn() })),
    },
    pageCount,
    encrypted,
    destroy: vi.fn(async () => {}),
  };
}

function makeDeps(overrides: Partial<ViewDeps> = {}) {
  const pdf = fakePdf();
  const deps = {
    openPdf: vi.fn(async () => pdf),
    convert: vi.fn(async () => ({ kind: 'zip', file: { name: 'report_jpg.zip', blob: new Blob(['zip']) }, downscaledPages: [], minEffectiveDpi: 150 })),
    renderThumbnail: vi.fn(async () => {}),
    downloadBlob: vi.fn(),
    downloadSequential: vi.fn(async (files: unknown[]) => files.length),
    limits: canvasLimits('Linux', 0),
    pixelRatio: 1,
    ...overrides,
  };
  return { deps: deps as unknown as ViewDeps, mocks: deps, pdf };
}

let el: HTMLElement;
let unmount: (() => void) | undefined;

beforeEach(() => {
  el = document.createElement('div');
  document.body.append(el);
});
afterEach(() => {
  unmount?.();
  unmount = undefined;
  el.remove();
  vi.unstubAllGlobals();
});

const $ = <T extends Element = HTMLElement>(sel: string) => el.querySelector<T & HTMLElement>(sel)!;
const $$ = <T extends Element = HTMLElement>(sel: string) => [...el.querySelectorAll<T & HTMLElement>(sel)];
const button = (text: string | RegExp) => $$<HTMLButtonElement>('button').find((b) => (typeof text === 'string' ? b.textContent === text : text.test(b.textContent ?? '')))!;
const checkboxes = () => $$<HTMLInputElement>('input.thumb-check');
const checkedPages = () => checkboxes().filter((c) => c.checked).map((c) => Number(c.dataset.page));

async function pickFile(name = 'report.pdf') {
  const input = $<HTMLInputElement>('input[type="file"]');
  const file = new File(['%PDF-1.7'], name, { type: 'application/pdf' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
  await flush();
}

function type(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

async function openReady(overrides: Partial<ViewDeps> = {}) {
  const ctx = makeDeps(overrides);
  unmount = mountPdfToJpg(el, ctx.deps);
  await pickFile();
  return ctx;
}

describe('empty state', () => {
  it('offers a PDF picker and a drop zone', () => {
    unmount = mountPdfToJpg(el, makeDeps().deps);
    expect($<HTMLInputElement>('input[type="file"]').accept).toBe('application/pdf,.pdf');
    expect($('.dropzone').textContent).toMatch(/Перетащите PDF/);
  });

  it('has no inline style attributes (CSP)', async () => {
    await openReady();
    expect(el.querySelector('[style]')).toBeNull();
  });
});

describe('ready state', () => {
  it('shows the file, all pages selected and the print preset', async () => {
    await openReady();
    expect($('.file-name').textContent).toBe('report.pdf');
    expect($('.file-meta').textContent).toMatch(/4 страницы/);
    expect(checkedPages()).toEqual([1, 2, 3, 4]);
    expect($<HTMLInputElement>('#range').value).toBe('1-4');
    expect($('.summary-title').textContent).toBe('Выбрано 4 из 4');
    expect($('[data-preset="print"]').getAttribute('aria-checked')).toBe('true');
    expect($<HTMLInputElement>('#dpi').value).toBe('150');
  });

  it('page range → checkboxes', async () => {
    await openReady();
    type($<HTMLInputElement>('#range'), '2-3');
    expect(checkedPages()).toEqual([2, 3]);
    expect($('.summary-title').textContent).toBe('Выбрано 2 из 4');
  });

  it('checkboxes → page range', async () => {
    await openReady();
    const cb = checkboxes()[1]!;
    cb.checked = false;
    cb.dispatchEvent(new Event('change'));
    expect($<HTMLInputElement>('#range').value).toBe('1, 3-4');
  });

  it('shows a range error next to the field and blocks converting', async () => {
    await openReady();
    const range = $<HTMLInputElement>('#range');
    type(range, '9');
    expect(range.getAttribute('aria-invalid')).toBe('true');
    expect($('#range-hint').textContent).toMatch(/от 1 до 4/);
    expect(button(/ZIP/).disabled).toBe(true);
    expect($('.summary-title').textContent).toBe('Исправьте список страниц');
    type(range, '1');
    expect(range.hasAttribute('aria-invalid')).toBe(false);
    expect(button(/ZIP/).disabled).toBe(false);
  });

  it('select none disables the buttons; select all re-enables them', async () => {
    await openReady();
    button('Снять выбор').click();
    expect(checkedPages()).toEqual([]);
    expect(button(/ZIP/).disabled).toBe(true);
    expect(button('Скачать по одной').disabled).toBe(true);
    button('Выбрать все').click();
    expect(checkedPages()).toEqual([1, 2, 3, 4]);
    expect(button(/ZIP/).disabled).toBe(false);
  });

  it('a preset sets DPI and quality; manual values deselect presets', async () => {
    await openReady();
    $('[data-preset="max"]').click();
    expect($('[data-preset="max"]').getAttribute('aria-checked')).toBe('true');
    expect($<HTMLInputElement>('#dpi').value).toBe('300');
    expect($<HTMLInputElement>('#quality').value).toBe('95');
    type($<HTMLInputElement>('#dpi'), '200');
    expect($$('[aria-checked="true"]')).toHaveLength(0);
    expect($('.summary .muted').textContent).toMatch(/200 DPI/);
  });

  it('flags an out-of-range DPI without applying it', async () => {
    await openReady();
    const dpi = $<HTMLInputElement>('#dpi');
    type(dpi, '5000');
    expect(dpi.getAttribute('aria-invalid')).toBe('true');
    expect($('.summary .muted').textContent).toMatch(/150 DPI/);
  });

  it('warns about downscaling on small canvas budgets', async () => {
    await openReady({ limits: canvasLimits('iPhone', 5) });
    type($<HTMLInputElement>('#dpi'), '600');
    expect($('.warnings').textContent).toMatch(/разрешение будет уменьшено/);
  });

  it('warns about memory for a 250-page document at maximum quality', async () => {
    const pdf = fakePdf(250);
    await openReady({ openPdf: vi.fn(async () => pdf) as unknown as ViewDeps['openPdf'] });
    const memoryWarning = () => /займёт около .* памяти/.test($('.warnings').textContent ?? '');
    expect(memoryWarning()).toBe(false); // 250 × A4 @ 150 DPI ≈ 140 MB
    $('[data-preset="max"]').click();
    expect(memoryWarning()).toBe(true); // 250 × A4 @ 300 DPI ≈ 760 MB
    type($<HTMLInputElement>('#range'), '1-10');
    expect(memoryWarning()).toBe(false);
  });

  it('suggests the ZIP for many files', async () => {
    const pdf = fakePdf(MANY_FILES + 2);
    await openReady({ openPdf: vi.fn(async () => pdf) as unknown as ViewDeps['openPdf'] });
    const hint = $$('p').find((p) => /удобнее скачать ZIP/.test(p.textContent ?? ''))!;
    expect(hint.hidden).toBe(false);
    type($<HTMLInputElement>('#range'), '1-3');
    expect(hint.hidden).toBe(true);
  });

  it('renders thumbnails (fallback without IntersectionObserver)', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    const { mocks } = await openReady();
    await flush(10);
    expect(mocks.renderThumbnail).toHaveBeenCalledTimes(4);
  });
});

describe('opening files', () => {
  it('asks for a password, retries after a wrong one and clears the field', async () => {
    const pdf = fakePdf(3, true);
    let seen: string[] = [];
    const openPdf = vi.fn(async (_file: Blob, opts: OpenPdfOptions) => {
      seen = [];
      let pw = await opts.askPassword('need');
      seen.push(pw ?? '<null>');
      while (pw !== 'right') {
        pw = await opts.askPassword('incorrect');
        seen.push(pw ?? '<null>');
        if (pw === null) throw new PdfCancelledError();
      }
      return pdf;
    });
    unmount = mountPdfToJpg(el, makeDeps({ openPdf: openPdf as unknown as ViewDeps['openPdf'] }).deps);
    await pickFile();

    const pw = () => $<HTMLInputElement>('#pdf-password');
    expect($('form h2').textContent).toBe('Файл защищён паролем');
    pw().value = 'wrong';
    $<HTMLFormElement>('form').requestSubmit();
    await flush();
    expect($('[role="alert"]').textContent).toMatch(/Неверный пароль/);
    expect(pw().value).toBe('');
    pw().value = 'right';
    $<HTMLFormElement>('form').requestSubmit();
    await flush();
    expect(seen).toEqual(['wrong', 'right']);
    expect($('.file-meta').textContent).toMatch(/защищён паролем/);
  });

  it('cancelling the password returns to the picker', async () => {
    const openPdf = vi.fn(async (_file: Blob, opts: OpenPdfOptions) => {
      await opts.askPassword('need');
      throw new PdfCancelledError();
    });
    unmount = mountPdfToJpg(el, makeDeps({ openPdf: openPdf as unknown as ViewDeps['openPdf'] }).deps);
    await pickFile();
    button('Отмена').click();
    await flush();
    expect($('.dropzone')).toBeTruthy();
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows a readable error for a bad file', async () => {
    const openPdf = vi.fn(async () => {
      throw new PdfInvalidError('Это не PDF-файл');
    });
    unmount = mountPdfToJpg(el, makeDeps({ openPdf }).deps);
    await pickFile('photo.pdf');
    expect($('[role="alert"]').textContent).toBe('Это не PDF-файл. Выберите другой файл.');
    expect($('.dropzone')).toBeTruthy();
  });

  it('"Очистить" releases the document and returns to the picker', async () => {
    const { pdf } = await openReady();
    button('Очистить').click();
    await flush();
    expect(pdf.destroy).toHaveBeenCalled();
    expect($('.dropzone')).toBeTruthy();
  });

  it('unmount releases the document and shrinks thumbnail canvases', async () => {
    const { pdf } = await openReady();
    const canvases = $$<HTMLCanvasElement>('canvas');
    for (const c of canvases) c.width = 100;
    unmount!();
    unmount = undefined;
    expect(pdf.destroy).toHaveBeenCalled();
    expect(canvases.every((c) => c.width === 0)).toBe(true);
    expect(el.children).toHaveLength(0);
  });
});

describe('converting', () => {
  it('ZIP: converts the selected pages with the chosen settings and downloads', async () => {
    const { mocks } = await openReady();
    type($<HTMLInputElement>('#range'), '1, 3');
    button(/ZIP/).click();
    await flush();
    const convertMock = mocks.convert as unknown as ReturnType<typeof vi.fn>;
    expect(convertMock).toHaveBeenCalledOnce();
    expect(convertMock.mock.calls[0]![0]).toMatchObject({ pages: [1, 3], pageCount: 4, baseName: 'report', dpi: 150, quality: 0.85, output: 'zip' });
    expect(mocks.downloadBlob).toHaveBeenCalledWith('report_jpg.zip', expect.any(Blob), expect.anything());
    expect($('.result').textContent).toMatch(/Готово: report_jpg\.zip/);
  });

  it('one by one: downloads files sequentially', async () => {
    const files = [{ name: 'report_p02.jpg', blob: new Blob(['x']) }];
    const { mocks } = await openReady({
      convert: vi.fn(async () => ({ kind: 'files', files, downscaledPages: [], minEffectiveDpi: 150 })) as unknown as ViewDeps['convert'],
    });
    type($<HTMLInputElement>('#range'), '2');
    button('Скачать по одной').click();
    await flush();
    expect(mocks.downloadSequential).toHaveBeenCalledWith(files, expect.anything(), 300, expect.any(AbortSignal));
    expect($('.result').textContent).toMatch(/скачано 1 файл/);
  });

  it('while busy: controls are locked, progress and cancel are shown; cancel aborts', async () => {
    let signal!: AbortSignal;
    const convert = vi.fn(
      (opts: { signal: AbortSignal; onProgress: (p: unknown) => void }) =>
        new Promise((_, reject) => {
          signal = opts.signal;
          opts.onProgress({ done: 1, total: 4, current: 2 });
          opts.signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
        }),
    );
    await openReady({ convert: convert as unknown as ViewDeps['convert'] });
    button(/ZIP/).click();
    await flush();
    expect($<HTMLInputElement>('#range').disabled).toBe(true);
    expect(button(/ZIP/).disabled).toBe(true);
    expect($<HTMLProgressElement>('progress').hidden).toBe(false);
    expect($('.progress-row').textContent).toMatch(/Страница 2 \(2 из 4\)/);
    button('Отменить').click();
    await flush();
    expect(signal.aborted).toBe(true);
    expect($('.result').textContent).toBe('Конвертация отменена');
    expect(button(/ZIP/).disabled).toBe(false);
    expect(button('Отменить').hidden).toBe(true);
  });

  it('reports which page failed', async () => {
    const convert = vi.fn(async () => {
      throw new PageConvertError(3, new Error('x'));
    });
    await openReady({ convert: convert as unknown as ViewDeps['convert'] });
    button(/ZIP/).click();
    await flush();
    expect($('.result [role="alert"]').textContent).toMatch(/Не удалось обработать страницу 3/);
  });

  it('reports downscaled pages after converting', async () => {
    const convert = vi.fn(async () => ({ kind: 'zip', file: { name: 'r.zip', blob: new Blob(['z']) }, downscaledPages: [2, 3], minEffectiveDpi: 410 }));
    await openReady({ convert: convert as unknown as ViewDeps['convert'] });
    button(/ZIP/).click();
    await flush();
    expect($('.result').textContent).toMatch(/Страницы 2-3 уменьшены до 410 DPI/);
  });
});

describe('other languages', () => {
  const CYRILLIC = /[Ѐ-ӿ]/;
  /** Visible text and every attribute value. */
  const allText = () => [el.textContent ?? '', ...[...el.querySelectorAll('*')].flatMap((n) => [...n.attributes].map((a) => a.value))].join('\n');

  afterEach(async () => (await import('../../i18n')).setLocale('ru'));

  it.each(['en', 'ro'] as const)('%s: no Russian left in any state of the tool', async (locale) => {
    (await import('../../i18n')).setLocale(locale);
    let passwordShown!: () => void;
    const askedTwice = new Promise<void>((r) => (passwordShown = r));
    const openPdf = vi.fn(async (_file: File, opts: OpenPdfOptions) => {
      await opts.askPassword('need');
      queueMicrotask(passwordShown);
      await opts.askPassword('incorrect');
      return fakePdf(MANY_FILES + 2, true);
    });
    const ctx = makeDeps({ openPdf: openPdf as unknown as ViewDeps['openPdf'], limits: canvasLimits('iPhone', 5) });
    unmount = mountPdfToJpg(el, ctx.deps);
    expect(CYRILLIC.test(allText())).toBe(false); // empty state

    await pickFile();
    expect(CYRILLIC.test(allText())).toBe(false); // password form
    $<HTMLInputElement>('#pdf-password').value = 'x';
    $<HTMLFormElement>('form').requestSubmit();
    await askedTwice;
    await flush();
    expect(CYRILLIC.test(allText())).toBe(false); // wrong password
    $<HTMLInputElement>('#pdf-password').value = 'y';
    $<HTMLFormElement>('form').requestSubmit();
    await flush();

    type($<HTMLInputElement>('#dpi'), '600'); // downscale + memory warnings
    expect($('.warnings').children.length).toBeGreaterThan(0);
    expect(CYRILLIC.test(allText())).toBe(false); // ready

    type($<HTMLInputElement>('#range'), '99'); // range error
    expect(CYRILLIC.test(allText())).toBe(false);
    type($<HTMLInputElement>('#range'), '');

    button(locale === 'en' ? 'Convert and download ZIP' : 'Convertește și descarcă ZIP').click();
    await flush();
    expect($('.result').textContent).not.toBe('');
    expect(CYRILLIC.test(allText())).toBe(false); // result
  });
});
