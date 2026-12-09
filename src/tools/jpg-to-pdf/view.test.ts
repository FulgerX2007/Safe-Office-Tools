import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { setLocale } from '../../i18n';
import { ImageError, type BuildOptions, type SourceImage } from './build-pdf';
import { MEMORY_WARNING_BYTES, mountJpgToPdf, type ViewDeps } from './view';

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0];
const jpg = (name: string) => new File([new Uint8Array(JPEG)], name, { type: 'image/jpeg' });
const png = (name: string) => new File([new Uint8Array(PNG)], name, { type: 'image/png' });
const text = (name: string) => new File(['hello'], name, { type: 'image/jpeg' });

const flush = async (times = 5) => {
  for (let i = 0; i < times; i++) await new Promise((r) => setTimeout(r, 0));
};

interface Deps {
  buildPdf: Mock<ViewDeps['buildPdf']>;
  downloadBlob: Mock<ViewDeps['downloadBlob']>;
}

function makeDeps(overrides: { buildPdf?: Mock<ViewDeps['buildPdf']> } = {}): Deps {
  return {
    buildPdf: overrides.buildPdf ?? vi.fn<ViewDeps['buildPdf']>(async () => new Uint8Array([37, 80, 68, 70])),
    downloadBlob: vi.fn<ViewDeps['downloadBlob']>(),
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
const button = (label: string | RegExp) =>
  $$<HTMLButtonElement>('button').find((b) => {
    const name = b.getAttribute('aria-label') ?? b.textContent ?? '';
    return typeof label === 'string' ? name === label : label.test(name);
  })!;
const names = () => $$('.file-item .file-name').map((n) => n.textContent);

async function pick(files: File[], inputId = 'img-files') {
  const input = $<HTMLInputElement>(`#${inputId}`);
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  input.dispatchEvent(new Event('change'));
  await flush();
}

async function mountWith(files: File[], overrides: { buildPdf?: Mock<ViewDeps['buildPdf']> } = {}) {
  const deps = makeDeps(overrides);
  unmount = mountJpgToPdf(el, deps);
  await pick(files);
  return deps;
}

describe('empty state', () => {
  it('offers a multi-file image picker and a drop zone', () => {
    unmount = mountJpgToPdf(el, makeDeps());
    const input = $<HTMLInputElement>('input[type="file"]');
    expect(input.multiple).toBe(true);
    expect(input.accept).toContain('image/jpeg');
    expect(input.accept).toContain('image/png');
    expect($('.dropzone').textContent).toMatch(/Перетащите картинки/);
  });

  it('has no inline style attributes (CSP)', async () => {
    await mountWith([jpg('a.jpg')]);
    expect(el.querySelector('[style]')).toBeNull();
  });
});

describe('adding images', () => {
  it('keeps JPEG and PNG (by content) and names the files it skipped', async () => {
    await mountWith([jpg('a.jpg'), text('fake.jpg'), png('b.png'), text('notes.txt')]);
    expect(names()).toEqual(['a.jpg', 'b.png']);
    expect($('[role="alert"]').textContent).toBe('Пропущено — это не JPG и не PNG: fake.jpg, notes.txt');
    expect($$<HTMLImageElement>('.file-thumb').every((img) => img.src.startsWith('blob:'))).toBe(true);
    expect($('.summary-title').textContent).toBe('2 картинки → 1 PDF');
  });

  it('only non-images: stays on the picker with the message', async () => {
    await mountWith([text('fake.jpg')]);
    expect($('.dropzone')).not.toBeNull();
    expect($('[role="alert"]').textContent).toMatch(/fake\.jpg/);
  });

  it('"Add more" appends to the list', async () => {
    await mountWith([jpg('a.jpg')]);
    await pick([jpg('b.jpg')], 'img-more');
    expect(names()).toEqual(['a.jpg', 'b.jpg']);
  });
});

describe('ordering', () => {
  it('moves images up and down and renumbers the pages', async () => {
    await mountWith([jpg('a.jpg'), jpg('b.jpg'), jpg('c.jpg')]);
    expect(button('Выше: a.jpg').disabled).toBe(true);
    expect(button('Ниже: c.jpg').disabled).toBe(true);
    button('Ниже: a.jpg').click();
    expect(names()).toEqual(['b.jpg', 'a.jpg', 'c.jpg']);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Ниже: a.jpg');
    expect($('.sr-only[aria-live]').textContent).toBe('a.jpg теперь на странице 2');
    button('Выше: c.jpg').click();
    expect(names()).toEqual(['b.jpg', 'c.jpg', 'a.jpg']);
    expect($$('.file-item .muted').map((n) => n.textContent?.split(' · ')[0])).toEqual(['Стр. 1', 'Стр. 2', 'Стр. 3']);
  });

  it('sorts by name the way people number files (2 before 10)', async () => {
    await mountWith([jpg('IMG_10.jpg'), jpg('img_2.jpg'), jpg('IMG_1.jpg')]);
    button('Сортировать по имени').click();
    expect(names()).toEqual(['IMG_1.jpg', 'img_2.jpg', 'IMG_10.jpg']);
  });

  it('removing an image releases its preview; removing the last one returns to the picker', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    await mountWith([jpg('a.jpg'), jpg('b.jpg')]);
    const url = $<HTMLImageElement>('.file-thumb').src;
    button('Убрать: a.jpg').click();
    expect(revoke).toHaveBeenCalledWith(url);
    expect(names()).toEqual(['b.jpg']);
    button('Убрать: b.jpg').click();
    expect($('.dropzone')).not.toBeNull();
  });

  it('"Clear" releases every preview', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    await mountWith([jpg('a.jpg'), jpg('b.jpg')]);
    button('Очистить').click();
    expect(revoke).toHaveBeenCalledTimes(2);
    expect($('.dropzone')).not.toBeNull();
  });
});

describe('creating the PDF', () => {
  it('builds with the images in order and the chosen settings, then downloads', async () => {
    const deps = await mountWith([jpg('scan 1.jpg'), png('scan 2.png')]);
    button('Ниже: scan 1.jpg').click();
    $('[data-value="letter"]').click();
    $('[data-value="none"]').click();
    expect($('[data-value="letter"]').getAttribute('aria-checked')).toBe('true');
    button('Создать PDF').click();
    await flush();
    const [images, opts] = deps.buildPdf.mock.calls[0]!;
    expect(images.map((i) => i.name)).toEqual(['scan 2.png', 'scan 1.jpg']);
    expect(opts).toMatchObject({ pageSize: 'letter', margin: 'none' });
    const [name, blob] = deps.downloadBlob.mock.calls[0]!;
    expect(name).toBe('scan_2.pdf');
    expect((blob as Blob).type).toBe('application/pdf');
    expect($('.result').textContent).toMatch(/^Готово: scan_2\.pdf/);
  });

  it('defaults to A4 with narrow margins', async () => {
    const deps = await mountWith([jpg('a.jpg')]);
    button('Создать PDF').click();
    await flush();
    expect(deps.buildPdf.mock.calls[0]![1]).toMatchObject({ pageSize: 'a4', margin: 'small' });
  });

  it('while busy: controls are locked, progress is shown, cancel aborts', async () => {
    let signal!: AbortSignal;
    let report!: (done: number, total: number) => void;
    const buildPdf = vi.fn<ViewDeps['buildPdf']>(
      (_images: readonly SourceImage[], opts: BuildOptions) =>
        new Promise<Uint8Array>((_resolve, reject) => {
          signal = opts.signal!;
          report = opts.onProgress!;
          signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
        }),
    );
    const deps = await mountWith([jpg('a.jpg'), jpg('b.jpg')], { buildPdf });
    button('Создать PDF').click();
    await flush();
    expect(button('Создать PDF').disabled).toBe(true);
    expect(button('Ниже: a.jpg').disabled).toBe(true);
    expect($<HTMLButtonElement>('[data-value="a4"]').disabled).toBe(true);
    report(1, 2);
    expect($('.progress-row .small').textContent).toBe('Картинка 1 из 2');
    button('Отменить').click();
    await flush();
    expect(signal.aborted).toBe(true);
    expect($('.result').textContent).toBe('Создание PDF отменено');
    expect(button('Создать PDF').disabled).toBe(false);
    expect(deps.downloadBlob).not.toHaveBeenCalled();
  });

  it('a bad image is named in the error', async () => {
    const buildPdf = vi.fn<ViewDeps['buildPdf']>(async () => {
      throw new ImageError('broken.jpg', 'corrupt');
    });
    await mountWith([jpg('broken.jpg')], { buildPdf });
    button('Создать PDF').click();
    await flush();
    expect($('.result [role="alert"]').textContent).toBe('«broken.jpg» повреждён или не читается. Уберите этот файл и попробуйте снова.');
  });

  it('any other failure gets a generic message', async () => {
    await mountWith([jpg('a.jpg')], { buildPdf: vi.fn<ViewDeps['buildPdf']>(async () => Promise.reject(new Error('boom'))) });
    button('Создать PDF').click();
    await flush();
    expect($('.result [role="alert"]').textContent).toBe('Не удалось создать PDF.');
  });

  it('warns when the images are heavy for a phone', async () => {
    const big = jpg('big.jpg');
    Object.defineProperty(big, 'size', { value: MEMORY_WARNING_BYTES + 1 });
    await mountWith([big]);
    expect($('.warning').textContent).toMatch(/На телефоне может не хватить памяти/);
  });

  it('unmount aborts a running build', async () => {
    let signal!: AbortSignal;
    const buildPdf = vi.fn<ViewDeps['buildPdf']>((_i: readonly SourceImage[], opts: BuildOptions) => {
      signal = opts.signal!;
      return new Promise<Uint8Array>(() => {});
    });
    await mountWith([jpg('a.jpg')], { buildPdf });
    button('Создать PDF').click();
    await flush();
    unmount!();
    unmount = undefined;
    expect(signal.aborted).toBe(true);
  });
});

describe('other languages', () => {
  const CYRILLIC = /[Ѐ-ӿ]/;
  const allText = () => [el.textContent ?? '', ...[...el.querySelectorAll('*')].flatMap((n) => [...n.attributes].map((a) => a.value))].join('\n');

  it.each(['en', 'ro'] as const)('%s: no Russian left in any state of the tool', async (locale) => {
    setLocale(locale);
    let fail = true;
    const buildPdf = vi.fn<ViewDeps['buildPdf']>(async () => {
      if (fail) throw new ImageError('a.jpg', 'unsupported');
      return new Uint8Array([1]);
    });
    unmount = mountJpgToPdf(el, makeDeps({ buildPdf }));
    expect(CYRILLIC.test(allText())).toBe(false); // empty
    await pick([jpg('a.jpg'), jpg('b.jpg'), text('c.txt')]);
    expect(CYRILLIC.test(allText())).toBe(false); // list + skipped notice
    $$<HTMLButtonElement>('.btn--primary')[0]!.click();
    await flush();
    expect($('.result').textContent).not.toBe('');
    expect(CYRILLIC.test(allText())).toBe(false); // error
    fail = false;
    $$<HTMLButtonElement>('.btn--primary')[0]!.click();
    await flush();
    expect(CYRILLIC.test(allText())).toBe(false); // done
  });
});
