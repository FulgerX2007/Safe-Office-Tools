import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { setLocale } from '../../i18n';
import { MergeError, type Inspection, type MergeOptions, type SourcePdf } from './merge';
import { MEMORY_WARNING_BYTES, mountMergePdf, type ViewDeps } from './view';

const pdf = (name: string) => new File(['%PDF-1.7\n'], name, { type: 'application/pdf' });
const notPdf = (name: string) => new File(['PK\u0003\u0004'], name);

const flush = async (times = 8) => {
  for (let i = 0; i < times; i++) await new Promise((r) => setTimeout(r, 0));
};

interface Deps {
  inspectPdf: Mock<ViewDeps['inspectPdf']>;
  mergePdfs: Mock<ViewDeps['mergePdfs']>;
  downloadBlob: Mock<ViewDeps['downloadBlob']>;
}

/** Page count from a "pN" in the file name; "encrypted"/"broken" in the name → that problem. */
function inspectByName(file: File): Inspection {
  if (file.name.includes('encrypted')) return { ok: false, reason: 'encrypted' };
  if (file.name.includes('broken')) return { ok: false, reason: 'corrupt' };
  return { ok: true, pages: Number(/p(\d+)/.exec(file.name)?.[1] ?? 1) };
}

function makeDeps(overrides: Partial<Deps> = {}): Deps {
  return {
    inspectPdf: vi.fn<ViewDeps['inspectPdf']>(async (file) => inspectByName(file)),
    mergePdfs: vi.fn<ViewDeps['mergePdfs']>(async () => new Uint8Array([37, 80, 68, 70])),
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
const button = (label: string) => $$<HTMLButtonElement>('button').find((b) => (b.getAttribute('aria-label') ?? b.textContent) === label)!;
const names = () => $$('.file-item .file-name').map((n) => n.textContent);
const mergeBtn = () => button('Объединить');

async function pick(files: File[], inputId = 'merge-files') {
  const input = $<HTMLInputElement>(`#${inputId}`);
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  input.dispatchEvent(new Event('change'));
  await flush();
}

async function mountWith(files: File[], overrides: Partial<Deps> = {}) {
  const deps = makeDeps(overrides);
  unmount = mountMergePdf(el, deps);
  await pick(files);
  return deps;
}

describe('adding files', () => {
  it('offers a multi-file PDF picker', () => {
    unmount = mountMergePdf(el, makeDeps());
    const input = $<HTMLInputElement>('input[type="file"]');
    expect(input.multiple).toBe(true);
    expect(input.accept).toContain('application/pdf');
  });

  it('checks each PDF and shows its page count; skips non-PDFs by name', async () => {
    await mountWith([pdf('a-p3.pdf'), notPdf('photo.pdf'), pdf('b-p2.pdf')]);
    expect(names()).toEqual(['a-p3.pdf', 'b-p2.pdf']);
    expect($('[role="alert"]').textContent).toBe('Пропущено — это не PDF: photo.pdf');
    expect($$('.file-item .muted').map((n) => n.textContent?.split(' · ')[0])).toEqual(['3 страницы', '2 страницы']);
    expect($('.summary-title').textContent).toBe('2 файла → 1 PDF, 5 страниц');
    expect(mergeBtn().disabled).toBe(false);
  });

  it('checks files one at a time and shows "checking" meanwhile', async () => {
    let release!: () => void;
    let active = 0;
    let maxActive = 0;
    const inspectPdf = vi.fn<ViewDeps['inspectPdf']>(async (file) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise<void>((r) => (release = r));
      active--;
      return inspectByName(file);
    });
    await mountWith([pdf('a.pdf'), pdf('b.pdf')], { inspectPdf });
    expect($$('.file-item .muted').map((n) => n.textContent?.split(' · ')[0])).toEqual(['Проверяем…', 'Проверяем…']);
    expect(mergeBtn().disabled).toBe(true);
    release();
    await flush();
    release();
    await flush();
    expect(maxActive).toBe(1);
    expect(mergeBtn().disabled).toBe(false);
  });

  it('a protected or broken file is flagged and blocks merging until removed', async () => {
    await mountWith([pdf('a.pdf'), pdf('encrypted.pdf'), pdf('broken.pdf')]);
    const bad = $$('.file-item--bad');
    expect(bad.map((r) => r.querySelector('.file-name')!.textContent)).toEqual(['encrypted.pdf', 'broken.pdf']);
    expect(bad[0]!.textContent).toMatch(/защищён паролем/);
    expect(mergeBtn().disabled).toBe(true);
    expect($('[data-blocker]').textContent).toBe('Уберите файлы с ошибками, чтобы объединить остальные.');
    button('Убрать: encrypted.pdf').click();
    button('Убрать: broken.pdf').click();
    expect($('[data-blocker]').textContent).toBe('Добавьте ещё хотя бы один PDF.');
    await pick([pdf('c.pdf')], 'merge-more');
    expect(mergeBtn().disabled).toBe(false);
  });
});

describe('ordering', () => {
  it('moves, sorts by name and removes', async () => {
    await mountWith([pdf('part 10.pdf'), pdf('part 2.pdf'), pdf('part 1.pdf')]);
    button('Выше: part 2.pdf').click();
    expect(names()).toEqual(['part 2.pdf', 'part 10.pdf', 'part 1.pdf']);
    expect($('.sr-only[aria-live]').textContent).toBe('part 2.pdf теперь на месте 1');
    button('Сортировать по имени').click();
    expect(names()).toEqual(['part 1.pdf', 'part 2.pdf', 'part 10.pdf']);
    button('Очистить').click();
    expect($('.dropzone')).not.toBeNull();
  });
});

describe('merging', () => {
  it('merges in the shown order and downloads <first>_merged.pdf', async () => {
    const deps = await mountWith([pdf('Договор.pdf'), pdf('Приложение.pdf')]);
    button('Ниже: Договор.pdf').click();
    mergeBtn().click();
    await flush();
    expect(deps.mergePdfs.mock.calls[0]![0].map((s: SourcePdf) => s.name)).toEqual(['Приложение.pdf', 'Договор.pdf']);
    const [name, blob] = deps.downloadBlob.mock.calls[0]!;
    expect(name).toBe('Приложение_merged.pdf');
    expect(blob.type).toBe('application/pdf');
    expect($('.result').textContent).toMatch(/^Готово: Приложение_merged\.pdf/);
  });

  it('while busy: locked, progress shown, cancel aborts', async () => {
    let opts!: MergeOptions;
    const mergePdfs = vi.fn<ViewDeps['mergePdfs']>(
      (_s, o) =>
        new Promise<Uint8Array>((_resolve, reject) => {
          opts = o!;
          o!.signal!.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
        }),
    );
    const deps = await mountWith([pdf('a.pdf'), pdf('b.pdf')], { mergePdfs });
    mergeBtn().click();
    await flush();
    expect(mergeBtn().disabled).toBe(true);
    expect(button('Ниже: a.pdf').disabled).toBe(true);
    opts.onProgress!(1, 2);
    expect($('.progress-row .small').textContent).toBe('Файл 1 из 2');
    button('Отменить').click();
    await flush();
    expect($('.result').textContent).toBe('Объединение отменено');
    expect(deps.downloadBlob).not.toHaveBeenCalled();
    expect(mergeBtn().disabled).toBe(false);
  });

  it('a file that fails while merging is named', async () => {
    const mergePdfs = vi.fn<ViewDeps['mergePdfs']>(async () => {
      throw new MergeError('b.pdf', 'corrupt');
    });
    await mountWith([pdf('a.pdf'), pdf('b.pdf')], { mergePdfs });
    mergeBtn().click();
    await flush();
    expect($('.result [role="alert"]').textContent).toBe('«b.pdf»: повреждён или не читается');
  });

  it('other failures get a generic message', async () => {
    await mountWith([pdf('a.pdf'), pdf('b.pdf')], { mergePdfs: vi.fn<ViewDeps['mergePdfs']>(async () => Promise.reject(new Error('x'))) });
    mergeBtn().click();
    await flush();
    expect($('.result [role="alert"]').textContent).toBe('Не удалось объединить файлы.');
  });

  it('warns about memory for heavy files', async () => {
    const big = pdf('big.pdf');
    Object.defineProperty(big, 'size', { value: MEMORY_WARNING_BYTES + 1 });
    await mountWith([big, pdf('b.pdf')]);
    expect($('.warning').textContent).toMatch(/может не хватить памяти/);
  });

  it('has no inline styles (CSP)', async () => {
    await mountWith([pdf('a.pdf'), pdf('broken.pdf')]);
    expect(el.querySelector('[style]')).toBeNull();
  });
});

describe('other languages', () => {
  const CYRILLIC = /[Ѐ-ӿ]/;
  const allText = () => [el.textContent ?? '', ...[...el.querySelectorAll('*')].flatMap((n) => [...n.attributes].map((a) => a.value))].join('\n');

  it.each(['en', 'ro'] as const)('%s: no Russian left in any state of the tool', async (locale) => {
    setLocale(locale);
    let fail = true;
    const mergePdfs = vi.fn<ViewDeps['mergePdfs']>(async () => {
      if (fail) throw new MergeError('a.pdf', 'encrypted');
      return new Uint8Array([1]);
    });
    unmount = mountMergePdf(el, makeDeps({ mergePdfs }));
    expect(CYRILLIC.test(allText())).toBe(false);
    await pick([pdf('a.pdf'), pdf('encrypted.pdf'), notPdf('x.txt')]);
    expect(CYRILLIC.test(allText())).toBe(false); // list, problem, skipped notice, blocker
    $$<HTMLButtonElement>('.file-item-actions .btn--danger')[1]!.click(); // remove encrypted
    await pick([pdf('b.pdf')], 'merge-more');
    $$<HTMLButtonElement>('.btn--primary')[0]!.click();
    await flush();
    expect(CYRILLIC.test(allText())).toBe(false); // error
    fail = false;
    $$<HTMLButtonElement>('.btn--primary')[0]!.click();
    await flush();
    expect($('.result .success')).not.toBeNull();
    expect(CYRILLIC.test(allText())).toBe(false); // done
  });
});
