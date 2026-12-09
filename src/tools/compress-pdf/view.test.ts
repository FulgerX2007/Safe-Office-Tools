import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { PdfLoadError } from '../../core/pdf-load';
import { setLocale } from '../../i18n';
import type { CompressOptions, CompressResult } from './compress';
import { mountCompressPdf, type ViewDeps } from './view';

const flush = async (times = 6) => {
  for (let i = 0; i < times; i++) await new Promise((r) => setTimeout(r, 0));
};

interface Deps {
  analyzePdf: Mock<ViewDeps['analyzePdf']>;
  compressPdf: Mock<ViewDeps['compressPdf']>;
  downloadBlob: Mock<ViewDeps['downloadBlob']>;
}

const result = (before: number, after: number): CompressResult => ({
  bytes: new Uint8Array(after),
  before,
  after,
  images: { total: 5, recompressed: 3, kept: 2 },
  skipped: { colorspace: 1, mask: 1 },
});

function makeDeps(overrides: Partial<Deps> = {}): Deps {
  return {
    analyzePdf: vi.fn<ViewDeps['analyzePdf']>(async () => ({ pages: 3, candidates: 3 })),
    compressPdf: vi.fn<ViewDeps['compressPdf']>(async () => result(1_000_000, 250_000)),
    downloadBlob: vi.fn<ViewDeps['downloadBlob']>(),
    ...overrides,
  };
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
  setLocale('ru');
});

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => el.querySelector<T>(sel)!;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string) => [...el.querySelectorAll<T>(sel)];
const button = (label: string) => $$<HTMLButtonElement>('button').find((b) => b.textContent === label)!;

function pickFile(name: string) {
  const input = $<HTMLInputElement>('input[type="file"]');
  Object.defineProperty(input, 'files', { value: [new File(['%PDF-1.7'], name, { type: 'application/pdf' })], configurable: true });
  input.dispatchEvent(new Event('change'));
}

async function openWith(overrides: Partial<Deps> = {}, name = 'Отчёт 2026.pdf') {
  const deps = makeDeps(overrides);
  unmount = mountCompressPdf(el, deps);
  pickFile(name);
  await flush();
  return deps;
}

describe('opening', () => {
  it('shows pages, size and what can be recompressed; "medium" is preselected', async () => {
    await openWith();
    expect($('.file-name').textContent).toBe('Отчёт 2026.pdf');
    expect($('.file-card .muted').textContent).toMatch(/^3 страницы · .+ · можно пережать 3 картинки$/);
    expect($('[data-preset="balanced"]').getAttribute('aria-checked')).toBe('true');
    expect($$('.preset-size').map((n) => n.textContent)).toEqual(['до 100 DPI · качество 60%', 'до 150 DPI · качество 75%', 'до 200 DPI · качество 85%']);
  });

  it('says so when there is nothing to recompress', async () => {
    await openWith({ analyzePdf: vi.fn<ViewDeps['analyzePdf']>(async () => ({ pages: 1, candidates: 0 })) });
    expect($('.file-card .muted').textContent).toMatch(/картинок, которые можно пережать, нет/);
  });

  it.each([
    ['encrypted', /защищён паролем/],
    ['notPdf', /Это не PDF-файл\. Выберите другой файл\./],
  ] as const)('a %s file goes back to the picker with the reason', async (reason, text) => {
    await openWith({ analyzePdf: vi.fn<ViewDeps['analyzePdf']>(async () => Promise.reject(new PdfLoadError(reason))) });
    expect($('[role="alert"]').textContent).toMatch(text);
    expect($('.dropzone')).not.toBeNull();
  });

  it('"Clear" returns to the picker', async () => {
    await openWith();
    button('Очистить').click();
    expect($('.dropzone')).not.toBeNull();
  });
});

describe('compressing', () => {
  it('uses the chosen preset, downloads <name>_compressed.pdf and reports the saving', async () => {
    const deps = await openWith();
    $('[data-preset="strong"]').click();
    button('Сжать PDF').click();
    await flush();
    expect(deps.compressPdf.mock.calls[0]![1]).toMatchObject({ dpi: 100, quality: 0.6 });
    const [name, blob] = deps.downloadBlob.mock.calls[0]!;
    expect(name).toBe('Отчёт_2026_compressed.pdf');
    expect(blob.type).toBe('application/pdf');
    expect($('.result .success').textContent).toMatch(/^Готово: Отчёт_2026_compressed\.pdf — было .+, стало .+ \(−75%\)$/);
    expect($('.result .muted').textContent).toBe('Пережато картинок: 3 из 5.');
  });

  it('no image line when the PDF has no images', async () => {
    await openWith({ compressPdf: vi.fn<ViewDeps['compressPdf']>(async () => ({ ...result(1000, 600), images: { total: 0, recompressed: 0, kept: 0 } })) });
    button('Сжать PDF').click();
    await flush();
    expect($('.result .success')).not.toBeNull();
    expect($('.result').textContent).not.toMatch(/Пережато/);
  });

  it('no download when the file would not get smaller', async () => {
    const deps = await openWith({ compressPdf: vi.fn<ViewDeps['compressPdf']>(async () => result(1_000_000, 995_000)) });
    button('Сжать PDF').click();
    await flush();
    expect(deps.downloadBlob).not.toHaveBeenCalled();
    expect($('.result').textContent).toMatch(/^Сжать не получилось/);
  });

  it('while busy: presets locked, progress shown, cancel aborts', async () => {
    let opts!: CompressOptions;
    const compressPdf = vi.fn<ViewDeps['compressPdf']>(
      (_f, o) =>
        new Promise<CompressResult>((_resolve, reject) => {
          opts = o;
          o.signal!.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
        }),
    );
    const deps = await openWith({ compressPdf });
    button('Сжать PDF').click();
    await flush();
    expect(button('Сжать PDF').disabled).toBe(true);
    expect($<HTMLButtonElement>('[data-preset="light"]').disabled).toBe(true);
    opts.onProgress!(2, 3);
    expect($('.progress-row .small').textContent).toBe('Картинка 2 из 3');
    button('Отменить').click();
    await flush();
    expect($('.result').textContent).toBe('Сжатие отменено');
    expect(button('Сжать PDF').disabled).toBe(false);
    expect(deps.downloadBlob).not.toHaveBeenCalled();
  });

  it('other failures get a generic message', async () => {
    await openWith({ compressPdf: vi.fn<ViewDeps['compressPdf']>(async () => Promise.reject(new Error('x'))) });
    button('Сжать PDF').click();
    await flush();
    expect($('.result [role="alert"]').textContent).toBe('Не удалось сжать файл.');
  });

  it('unmount aborts a running compression', async () => {
    let signal!: AbortSignal;
    const compressPdf = vi.fn<ViewDeps['compressPdf']>((_f, o) => {
      signal = o.signal!;
      return new Promise<CompressResult>(() => {});
    });
    await openWith({ compressPdf });
    button('Сжать PDF').click();
    await flush();
    unmount!();
    unmount = undefined;
    expect(signal.aborted).toBe(true);
  });

  it('has no inline styles (CSP)', async () => {
    await openWith();
    expect(el.querySelector('[style]')).toBeNull();
  });
});

describe('other languages', () => {
  const CYRILLIC = /[Ѐ-ӿ]/;
  const allText = () => [el.textContent ?? '', ...[...el.querySelectorAll('*')].flatMap((n) => [...n.attributes].map((a) => a.value))].join('\n');

  it.each(['en', 'ro'] as const)('%s: no Russian left in any state of the tool', async (locale) => {
    setLocale(locale);
    let call = 0;
    const compressPdf = vi.fn<ViewDeps['compressPdf']>(async () => {
      call++;
      if (call === 1) throw new Error('x');
      return call === 2 ? result(100, 99) : result(100, 50);
    });
    const deps = makeDeps({ compressPdf, analyzePdf: vi.fn<ViewDeps['analyzePdf']>(async () => ({ pages: 1, candidates: 0 })) });
    unmount = mountCompressPdf(el, deps);
    expect(CYRILLIC.test(allText())).toBe(false);
    pickFile('a.pdf');
    await flush();
    expect(CYRILLIC.test(allText())).toBe(false); // ready, nothing to shrink
    for (let i = 0; i < 3; i++) {
      $<HTMLButtonElement>('.btn--primary').click();
      await flush();
      expect($('.result').textContent).not.toBe('');
      expect(CYRILLIC.test(allText()), `run ${i + 1}`).toBe(false); // error, no gain, done
    }
  });
});
