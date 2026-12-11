import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { setLocale } from '../../i18n';
import { canvasLimits } from '../pdf-to-jpg/presets';
import { CropError } from './encode';
import { mountCropImage, type ViewDeps } from './view';

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0];
const jpg = (name: string) => new File([new Uint8Array(JPEG)], name, { type: 'image/jpeg' });
const png = (name: string) => new File([new Uint8Array(PNG)], name, { type: 'image/png' });
const text = (name: string) => new File(['hello'], name, { type: 'image/jpeg' });

const flush = async (times = 5) => {
  for (let i = 0; i < times; i++) await new Promise((r) => setTimeout(r, 0));
};

interface Deps extends ViewDeps {
  decode: Mock<ViewDeps['decode']>;
  crop: Mock<ViewDeps['crop']>;
  downloadBlob: Mock<ViewDeps['downloadBlob']>;
}

const bitmap = (width = 400, height = 300) => ({ width, height, close: vi.fn() }) as unknown as ImageBitmap & { close: Mock };

function makeDeps(over: Partial<Deps> = {}): Deps {
  return {
    decode: vi.fn<ViewDeps['decode']>(async () => bitmap()),
    crop: vi.fn<ViewDeps['crop']>(async (_s, _r, type) => new Blob(['out'], { type })),
    downloadBlob: vi.fn<ViewDeps['downloadBlob']>(),
    limits: canvasLimits('Linux', 0),
    ...over,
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
const button = (label: string) => $$<HTMLButtonElement>('button').find((b) => b.textContent === label)!;
const field = (id: string) => $<HTMLInputElement>(`#${id}`);
const values = () => ['crop-x', 'crop-y', 'crop-w', 'crop-h'].map((id) => Number(field(id).value));

async function pick(file: File) {
  const input = $<HTMLInputElement>('#crop-file');
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
  await flush();
}

async function mountWith(file: File, over: Partial<Deps> = {}) {
  const deps = makeDeps(over);
  unmount = mountCropImage(el, deps);
  await pick(file);
  return deps;
}

function type(id: string, value: number) {
  field(id).value = String(value);
  field(id).dispatchEvent(new Event('change'));
}

describe('opening', () => {
  it('offers a picker for JPG, PNG and WebP and a drop zone', () => {
    unmount = mountCropImage(el, makeDeps());
    expect($<HTMLInputElement>('input[type="file"]').accept).toContain('image/webp');
    expect($<HTMLInputElement>('input[type="file"]').multiple).toBe(false);
    expect($('.dropzone').textContent).toContain('Перетащите картинку сюда');
  });

  it('shows the image, its size and the whole image as the first frame', async () => {
    await mountWith(jpg('photo.jpg'));
    expect($('.file-name').textContent).toBe('photo.jpg');
    expect($('.file-card').textContent).toContain('400 × 300 px');
    expect($('canvas.crop-canvas').getAttribute('aria-label')).toMatch(/рамкой обрезки/);
    expect(values()).toEqual([0, 0, 400, 300]);
    expect($('.summary-title').textContent).toBe('Результат: 400 × 300 px, JPG');
    expect($('[data-ratio="free"]').getAttribute('aria-checked')).toBe('true');
  });

  it('refuses a file that is not an image, by content', async () => {
    const deps = await mountWith(text('fake.jpg'));
    expect(deps.decode).not.toHaveBeenCalled();
    expect($('.alert').textContent).toBe('«fake.jpg» — это не JPG, PNG или WebP. Выберите другой файл.');
    expect($('.dropzone')).not.toBeNull();
  });

  it('reports an image the browser cannot decode', async () => {
    await mountWith(jpg('broken.jpg'), { decode: vi.fn(async () => Promise.reject(new CropError('corrupt'))) });
    expect($('.alert').textContent).toBe('«broken.jpg» повреждён или не читается. Выберите другой файл.');
  });

  it('"choose another" releases the image', async () => {
    const b = bitmap();
    await mountWith(jpg('a.jpg'), { decode: vi.fn(async () => b) });
    button('Выбрать другую').click();
    expect(b.close).toHaveBeenCalledOnce();
    expect($('.dropzone')).not.toBeNull();
  });
});

describe('the frame', () => {
  it('a ratio fits the largest centred frame; reset brings it back', async () => {
    await mountWith(jpg('a.jpg'));
    button('1:1').click();
    expect(values()).toEqual([50, 0, 300, 300]);
    expect($('[data-ratio="1:1"]').getAttribute('aria-checked')).toBe('true');
    expect($('[data-ratio="free"]').getAttribute('aria-checked')).toBe('false');
    type('crop-x', 10);
    expect(values()).toEqual([10, 0, 300, 300]);
    button('Сбросить рамку').click();
    expect(values()).toEqual([50, 0, 300, 300]);
  });

  it('typed values are kept inside the image and in ratio', async () => {
    await mountWith(jpg('a.jpg'));
    type('crop-w', 100);
    type('crop-h', 50);
    type('crop-x', 380);
    expect(values()).toEqual([300, 0, 100, 50]);
    button('16:9').click();
    type('crop-h', 90);
    expect(values()).toEqual([0, 37, 160, 90]);
    expect($('.summary-title').textContent).toBe('Результат: 160 × 90 px, JPG');
  });

  it('dragging the inside moves the frame; dragging a corner resizes it', async () => {
    await mountWith(jpg('a.jpg'));
    type('crop-w', 100);
    type('crop-h', 100);
    // happy-dom lays nothing out: one CSS pixel is one image pixel here.
    const canvas = $('canvas');
    const pointer = (kind: string, x: number, y: number) => canvas.dispatchEvent(new PointerEvent(kind, { clientX: x, clientY: y, pointerId: 1, bubbles: true }));
    pointer('pointermove', 50, 50);
    expect(canvas.className).toBe('crop-canvas crop-canvas--move');
    pointer('pointerdown', 50, 50);
    pointer('pointermove', 80, 90);
    pointer('pointerup', 80, 90);
    expect(values()).toEqual([30, 40, 100, 100]);
    pointer('pointerdown', 130, 140);
    expect(canvas.className).toBe('crop-canvas crop-canvas--nwse');
    pointer('pointermove', 150, 150);
    pointer('pointerup', 150, 150);
    expect(values()).toEqual([30, 40, 120, 110]);
    pointer('pointerdown', 390, 290); // outside the frame: nothing happens
    pointer('pointermove', 10, 10);
    expect(values()).toEqual([30, 40, 120, 110]);
  });

  it('arrow keys move the frame, Shift by 10 px', async () => {
    await mountWith(jpg('a.jpg'));
    type('crop-w', 100);
    type('crop-h', 100);
    const canvas = $('canvas');
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }));
    expect(values()).toEqual([1, 10, 100, 100]);
  });
});

describe('cropping', () => {
  it('a JPEG is cropped to JPEG and downloaded', async () => {
    const deps = await mountWith(jpg('IMG 1.jpg'));
    type('crop-w', 200);
    button('Обрезать и скачать').click();
    await flush();
    expect(deps.crop).toHaveBeenCalledOnce();
    const [, rect, outType] = deps.crop.mock.calls[0]!;
    expect(rect).toEqual({ x: 0, y: 0, width: 200, height: 300 });
    expect(outType).toBe('image/jpeg');
    expect(deps.downloadBlob.mock.calls[0]![0]).toBe('IMG_1_crop.jpg');
    expect($('.result').textContent).toMatch(/^Готово: IMG_1_crop\.jpg/);
  });

  it('a PNG stays PNG', async () => {
    const deps = await mountWith(png('logo.png'));
    expect($('.summary-title').textContent).toBe('Результат: 400 × 300 px, PNG');
    button('Обрезать и скачать').click();
    await flush();
    expect(deps.crop.mock.calls[0]![2]).toBe('image/png');
    expect(deps.downloadBlob.mock.calls[0]![0]).toBe('logo_crop.png');
  });

  it('too large for the browser, or another failure', async () => {
    let error: unknown = new CropError('tooLarge');
    await mountWith(jpg('a.jpg'), { crop: vi.fn(async () => Promise.reject(error)) });
    button('Обрезать и скачать').click();
    await flush();
    expect($('.result').textContent).toBe('Область слишком большая для этого браузера. Уменьшите её и попробуйте снова.');
    expect(button('Обрезать и скачать').disabled).toBe(false);
    error = new Error('boom');
    button('Обрезать и скачать').click();
    await flush();
    expect($('.result').textContent).toBe('Не удалось обрезать картинку.');
  });

  it('controls are disabled while cropping', async () => {
    await mountWith(jpg('a.jpg'), { crop: vi.fn(() => new Promise<Blob>(() => {})) });
    button('Обрезать и скачать').click();
    await flush();
    expect(button('Обрезать и скачать').disabled).toBe(true);
    expect(field('crop-w').disabled).toBe(true);
    expect($('.result').textContent).toBe('Обрезаем…');
  });

  it('unmount releases the image', async () => {
    const b = bitmap();
    await mountWith(jpg('a.jpg'), { decode: vi.fn(async () => b) });
    unmount!();
    unmount = undefined;
    expect(b.close).toHaveBeenCalledOnce();
    expect(el.childElementCount).toBe(0);
  });
});

describe('other languages', () => {
  const CYRILLIC = /[Ѐ-ӿ]/;
  const allText = () => [el.textContent ?? '', ...[...el.querySelectorAll('*')].flatMap((n) => [...n.attributes].map((a) => a.value))].join('\n');

  it.each(['en', 'ro'] as const)('%s: no Russian left in any state of the tool', async (locale) => {
    setLocale(locale);
    let fail = true;
    const crop = vi.fn<ViewDeps['crop']>(async () => {
      if (fail) throw new CropError('tooLarge');
      return new Blob(['out']);
    });
    unmount = mountCropImage(el, makeDeps({ crop }));
    expect(CYRILLIC.test(allText())).toBe(false); // empty
    await pick(text('c.txt'));
    expect(CYRILLIC.test(allText())).toBe(false); // not an image
    await pick(jpg('a.jpg'));
    expect(CYRILLIC.test(allText())).toBe(false); // editor
    $<HTMLButtonElement>('.btn--primary').click();
    await flush();
    expect($('.result').textContent).not.toBe('');
    expect(CYRILLIC.test(allText())).toBe(false); // error
    fail = false;
    $<HTMLButtonElement>('.btn--primary').click();
    await flush();
    expect(CYRILLIC.test(allText())).toBe(false); // done
  });
});
