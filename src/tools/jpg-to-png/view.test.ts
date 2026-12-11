import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { setLocale } from '../../i18n';
import { canvasLimits } from '../pdf-to-jpg/presets';
import { ImageConvertError, type ConvertOptions, type ConvertResult } from './convert';
import { EncodeError } from './encode';
import { MANY_FILES, MEMORY_WARNING_BYTES, mountJpgToPng, type ViewDeps } from './view';

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0];
const jpg = (name: string) => new File([new Uint8Array(JPEG)], name, { type: 'image/jpeg' });
const png = (name: string) => new File([new Uint8Array(PNG)], name, { type: 'image/png' });
const text = (name: string) => new File(['hello'], name, { type: 'image/jpeg' });

const flush = async (times = 5) => {
  for (let i = 0; i < times; i++) await new Promise((r) => setTimeout(r, 0));
};

interface Deps extends ViewDeps {
  convert: Mock<ViewDeps['convert']>;
  downloadBlob: Mock<ViewDeps['downloadBlob']>;
  downloadSequential: Mock<ViewDeps['downloadSequential']>;
}

const pngBlob = () => new Blob([new Uint8Array(PNG)], { type: 'image/png' });

function makeDeps(convert?: Mock<ViewDeps['convert']>): Deps {
  return {
    convert:
      convert ??
      vi.fn<ViewDeps['convert']>(async (images, opts): Promise<ConvertResult> => {
        if (opts.output === 'zip') return { kind: 'zip', file: { name: 'a_png.zip', blob: new Blob(['zip'], { type: 'application/zip' }) } };
        return { kind: 'files', files: images.map((img) => ({ name: img.name.replace(/\.jpe?g$/i, '.png'), blob: pngBlob() })) };
      }),
    downloadBlob: vi.fn<ViewDeps['downloadBlob']>(),
    downloadSequential: vi.fn<ViewDeps['downloadSequential']>(async (files) => files.length),
    limits: canvasLimits('Linux', 0),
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
  vi.restoreAllMocks();
});

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => el.querySelector<T>(sel)!;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string) => [...el.querySelectorAll<T>(sel)];
const button = (label: string | RegExp) =>
  $$<HTMLButtonElement>('button').find((b) => {
    const name = b.getAttribute('aria-label') ?? b.textContent ?? '';
    return typeof label === 'string' ? name === label : label.test(name);
  })!;
const names = () => $$('.file-item .file-name').map((n) => n.textContent);

async function pick(files: File[], inputId = 'png-files') {
  const input = $<HTMLInputElement>(`#${inputId}`);
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  input.dispatchEvent(new Event('change'));
  await flush();
}

async function mountWith(files: File[], convert?: Mock<ViewDeps['convert']>) {
  const deps = makeDeps(convert);
  unmount = mountJpgToPng(el, deps);
  await pick(files);
  return deps;
}

describe('empty state', () => {
  it('offers a multi-file JPEG picker and a drop zone', () => {
    unmount = mountJpgToPng(el, makeDeps());
    const input = $<HTMLInputElement>('input[type="file"]');
    expect(input.multiple).toBe(true);
    expect(input.accept).toContain('image/jpeg');
    expect(input.accept).not.toContain('image/png');
    expect($('.dropzone').textContent).toMatch(/Перетащите JPG/);
  });

  it('has no inline style attributes (CSP)', async () => {
    await mountWith([jpg('a.jpg')]);
    expect(el.querySelector('[style]')).toBeNull();
  });
});

describe('adding images', () => {
  it('keeps only JPEG (by content) and names the files it skipped', async () => {
    await mountWith([jpg('a.jpg'), text('fake.jpg'), png('b.png'), jpg('renamed.png')]);
    expect(names()).toEqual(['a.jpg', 'renamed.png']);
    expect($('[role="alert"]').textContent).toBe('Пропущено — это не JPG: fake.jpg, b.png');
    expect($$<HTMLImageElement>('.file-thumb').every((img) => img.src.startsWith('blob:'))).toBe(true);
    expect($('.summary-title').textContent).toBe('2 картинки → PNG');
  });

  it('the order does not matter: no ↑ / ↓, only ×', async () => {
    await mountWith([jpg('a.jpg'), jpg('b.jpg')]);
    expect($$('[data-move]')).toHaveLength(0);
    expect(button('Убрать: a.jpg')).toBeDefined();
  });

  it('only non-images: stays on the picker with the message', async () => {
    await mountWith([text('fake.jpg')]);
    expect($('.dropzone')).not.toBeNull();
    expect($('[role="alert"]').textContent).toMatch(/fake\.jpg/);
  });

  it('"Add more" appends; sort by name puts 2 before 10', async () => {
    await mountWith([jpg('IMG_10.jpg')]);
    await pick([jpg('img_2.jpg')], 'png-more');
    expect(names()).toEqual(['IMG_10.jpg', 'img_2.jpg']);
    button('Сортировать по имени').click();
    expect(names()).toEqual(['img_2.jpg', 'IMG_10.jpg']);
  });

  it('removing releases the preview; "Clear" releases every preview', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    await mountWith([jpg('a.jpg'), jpg('b.jpg'), jpg('c.jpg')]);
    const url = $<HTMLImageElement>('.file-thumb').src;
    button('Убрать: a.jpg').click();
    expect(revoke).toHaveBeenCalledWith(url);
    expect(names()).toEqual(['b.jpg', 'c.jpg']);
    button('Очистить').click();
    expect(revoke).toHaveBeenCalledTimes(3);
    expect($('.dropzone')).not.toBeNull();
  });
});

describe('converting', () => {
  it('one image: a single button, the PNG is downloaded directly', async () => {
    const deps = await mountWith([jpg('photo.jpg')]);
    expect(button('Конвертировать и скачать ZIP')).toBeUndefined();
    button('Конвертировать в PNG').click();
    await flush();
    const [images, opts] = deps.convert.mock.calls[0]!;
    expect(images.map((i) => i.name)).toEqual(['photo.jpg']);
    expect(opts).toMatchObject({ output: 'files', limits: deps.limits });
    const [name, blob] = deps.downloadBlob.mock.calls[0]!;
    expect(name).toBe('photo.png');
    expect(blob.type).toBe('image/png');
    expect(deps.downloadSequential).not.toHaveBeenCalled();
    expect($('.result').textContent).toMatch(/^Готово: photo\.png/);
  });

  it('several images as a ZIP, in list order', async () => {
    const deps = await mountWith([jpg('a.jpg'), jpg('b.jpg')]);
    button('Конвертировать и скачать ZIP').click();
    await flush();
    const [images, opts] = deps.convert.mock.calls[0]!;
    expect(images.map((i) => i.name)).toEqual(['a.jpg', 'b.jpg']);
    expect(opts.output).toBe('zip');
    expect(deps.downloadBlob.mock.calls[0]![0]).toBe('a_png.zip');
    expect($('.result').textContent).toMatch(/^Готово: a_png\.zip/);
  });

  it('several images one by one', async () => {
    const deps = await mountWith([jpg('a.jpg'), jpg('b.jpg')]);
    button('Скачать по одной').click();
    await flush();
    expect(deps.convert.mock.calls[0]![1].output).toBe('files');
    expect(deps.downloadSequential.mock.calls[0]![0].map((f) => f.name)).toEqual(['a.png', 'b.png']);
    expect($('.result').textContent).toBe('Готово: скачано 2 файла');
  });

  it('suggests the ZIP above the download limit', async () => {
    await mountWith(Array.from({ length: MANY_FILES + 1 }, (_, i) => jpg(`${i}.jpg`)));
    expect(el.textContent).toMatch(/браузер может заблокировать/);
  });

  it('while busy: controls are locked, progress is shown, cancel aborts', async () => {
    let signal!: AbortSignal;
    let report!: (done: number, total: number) => void;
    const convert = vi.fn<ViewDeps['convert']>(
      (_images, opts: ConvertOptions) =>
        new Promise<ConvertResult>((_resolve, reject) => {
          signal = opts.signal!;
          report = opts.onProgress!;
          signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
        }),
    );
    const deps = await mountWith([jpg('a.jpg'), jpg('b.jpg')], convert);
    button('Конвертировать и скачать ZIP').click();
    await flush();
    expect(button('Конвертировать и скачать ZIP').disabled).toBe(true);
    expect(button('Убрать: a.jpg').disabled).toBe(true);
    report(1, 2);
    expect($('.progress-row .small').textContent).toBe('Картинка 2 из 2');
    button('Отменить').click();
    await flush();
    expect(signal.aborted).toBe(true);
    expect($('.result').textContent).toBe('Конвертация отменена');
    expect(button('Конвертировать и скачать ZIP').disabled).toBe(false);
    expect(deps.downloadBlob).not.toHaveBeenCalled();
  });

  it.each([
    ['tooLarge', '«huge.jpg» слишком большая для этого браузера. Уберите этот файл и попробуйте снова.'],
    ['corrupt', '«huge.jpg» повреждён или не читается. Уберите этот файл и попробуйте снова.'],
  ] as const)('a bad image is named in the error (%s)', async (reason, message) => {
    const convert = vi.fn<ViewDeps['convert']>(async () => Promise.reject(new ImageConvertError('huge.jpg', new EncodeError(reason))));
    await mountWith([jpg('huge.jpg')], convert);
    button('Конвертировать в PNG').click();
    await flush();
    expect($('.result [role="alert"]').textContent).toBe(message);
  });

  it('any other failure gets a generic message', async () => {
    await mountWith([jpg('a.jpg')], vi.fn<ViewDeps['convert']>(async () => Promise.reject(new Error('boom'))));
    button('Конвертировать в PNG').click();
    await flush();
    expect($('.result [role="alert"]').textContent).toBe('Не удалось сконвертировать картинки.');
  });

  it('warns when the images are heavy for a phone', async () => {
    const big = jpg('big.jpg');
    Object.defineProperty(big, 'size', { value: MEMORY_WARNING_BYTES + 1 });
    await mountWith([big]);
    expect($('.warning').textContent).toMatch(/На телефоне может не хватить памяти/);
  });

  it('unmount aborts a running conversion', async () => {
    let signal!: AbortSignal;
    const convert = vi.fn<ViewDeps['convert']>((_i, opts: ConvertOptions) => {
      signal = opts.signal!;
      return new Promise<ConvertResult>(() => {});
    });
    await mountWith([jpg('a.jpg')], convert);
    button('Конвертировать в PNG').click();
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
    const convert = vi.fn<ViewDeps['convert']>(async () => {
      if (fail) throw new ImageConvertError('a.jpg', new EncodeError('tooLarge'));
      return { kind: 'zip', file: { name: 'a_png.zip', blob: new Blob(['zip']) } };
    });
    unmount = mountJpgToPng(el, makeDeps(convert));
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
