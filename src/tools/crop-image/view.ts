import { downloadBlob } from '../../core/download';
import { createScope, type Scope } from '../../core/resources';
import type { Unmount } from '../../core/tools';
import { t } from '../../i18n';
import { h, icon, ICONS } from '../../ui/dom';
import { formatBytes } from '../../ui/format';
import { canvasLimits, type CanvasLimits } from '../pdf-to-jpg/presets';
import { cropToBlob, CropError, decodeImage, outputTypeFor, sniffInput, type Cropper, type Decoder, type InputKind } from './encode';
import { croppedFileName } from './filenames';
import { fitRect, hitTest, moveRect, placeRect, resizeRect, resizeTo, type Handle, type Point, type Rect, type Size } from './geometry';
import { RATIOS, ratioValue, type RatioId } from './ratios';

const ACCEPT = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.jfif,.png,.webp';
/** The on-screen copy is at most this many pixels on its long side; the crop uses the full image. */
export const PREVIEW_MAX_SIDE = 1600;
/** How close (in CSS pixels) a pointer must be to an edge or corner to grab it. */
const GRAB_CSS_PX = 14;
const HANDLE_CSS_PX = 12;

export interface ViewDeps {
  decode: Decoder;
  crop: Cropper;
  downloadBlob: typeof downloadBlob;
  limits: CanvasLimits;
}

export const defaultDeps = (): ViewDeps => ({
  decode: decodeImage,
  crop: cropToBlob,
  downloadBlob,
  limits: canvasLimits(navigator.userAgent, navigator.maxTouchPoints),
});

const CURSORS: Record<Handle | 'move', string> = { n: 'ns', s: 'ns', e: 'ew', w: 'ew', ne: 'nesw', sw: 'nesw', nw: 'nwse', se: 'nwse', move: 'move' };

export function mountCropImage(el: HTMLElement, deps: ViewDeps = defaultDeps()): Unmount {
  const m = t().crop;
  /** Everything of the open image: the decoded bitmap, the preview canvases, download URLs. */
  let session: Scope | null = null;

  const root = h('div', { class: 'tool' });
  const status = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  el.replaceChildren(h('div', { class: 'tool-head' }, h('h1', {}, m.title), h('p', { class: 'lead' }, m.lead)), root, status);
  const announce = (text: string) => (status.textContent = text);

  const endSession = () => {
    session?.dispose();
    session = null;
  };

  // ---------- empty ----------
  const showEmpty = (error?: string) => {
    endSession();
    const input = h('input', { type: 'file', accept: ACCEPT, class: 'sr-only', id: 'crop-file' });
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.value = '';
      if (file) void open(file);
    });
    const zone = h('label', { class: 'dropzone', for: 'crop-file' }, icon(ICONS.file, 40), h('span', { class: 'dropzone-title' }, m.drop), h('span', { class: 'dropzone-hint' }, m.dropHint));
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      zone.classList.add('dropzone--over');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('dropzone--over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('dropzone--over');
      const file = e.dataTransfer?.files[0];
      if (file) void open(file);
    });
    root.replaceChildren(...(error ? [h('p', { class: 'alert', role: 'alert' }, error)] : []), input, zone);
    if (error) announce(error);
  };

  // ---------- opening ----------
  const open = async (file: File) => {
    endSession();
    const scope = createScope();
    session = scope;
    root.replaceChildren(h('p', { class: 'muted' }, m.opening(file.name)));
    const kind = sniffInput(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
    if (session !== scope) return;
    if (!kind) return showEmpty(m.notImage(file.name));
    let bitmap: ImageBitmap;
    try {
      bitmap = await deps.decode(file);
    } catch {
      if (session === scope) showEmpty(m.corrupt(file.name));
      return;
    }
    if (session !== scope) {
      bitmap.close();
      return;
    }
    scope.onDispose(() => bitmap.close());
    if (bitmap.width < 1 || bitmap.height < 1) return showEmpty(m.corrupt(file.name));
    showEditor(scope, file, kind, bitmap);
  };

  // ---------- editing ----------
  const showEditor = (scope: Scope, file: File, kind: InputKind, bitmap: ImageBitmap) => {
    const img: Size = { width: bitmap.width, height: bitmap.height };
    const type = outputTypeFor(kind);
    const format = type === 'image/jpeg' ? 'JPG' : 'PNG';
    let ratioId: RatioId = 'free';
    let rect: Rect = fitRect(img, null);
    let busy = false;
    const ratio = () => ratioValue(ratioId, img);

    // The preview: a scaled copy drawn once, then the frame on top of it on every change.
    const scale = Math.min(1, PREVIEW_MAX_SIDE / Math.max(img.width, img.height));
    const canvas = h('canvas', { class: 'crop-canvas', tabindex: 0, role: 'img', 'aria-label': m.canvasLabel });
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const cache = document.createElement('canvas');
    cache.width = canvas.width;
    cache.height = canvas.height;
    cache.getContext('2d')?.drawImage(bitmap, 0, 0, cache.width, cache.height);
    scope.onDispose(() => {
      canvas.width = canvas.height = 0;
      cache.width = cache.height = 0;
    });

    /** Image pixels per CSS pixel of the preview as laid out now. */
    const imagePerCss = () => {
      const box = canvas.getBoundingClientRect();
      return box.width > 0 ? img.width / box.width : 1 / scale;
    };
    const toImage = (e: PointerEvent): Point => {
      const box = canvas.getBoundingClientRect();
      const k = box.width > 0 ? img.width / box.width : 1 / scale;
      return { x: (e.clientX - box.left) * k, y: (e.clientY - box.top) * k };
    };

    function draw() {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const W = canvas.width;
      const H = canvas.height;
      const px = scale * imagePerCss(); // canvas pixels per CSS pixel
      const x = rect.x * scale;
      const y = rect.y * scale;
      const w = rect.width * scale;
      const hh = rect.height * scale;
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(cache, 0, 0);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.rect(x, y, w, hh);
      ctx.fill('evenodd');
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.lineWidth = px;
      ctx.beginPath();
      for (const f of [1 / 3, 2 / 3]) {
        ctx.moveTo(x + w * f, y);
        ctx.lineTo(x + w * f, y + hh);
        ctx.moveTo(x, y + hh * f);
        ctx.lineTo(x + w, y + hh * f);
      }
      ctx.stroke();
      // A dark line under a light one: the frame shows on white and on black pictures alike.
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
      ctx.lineWidth = 3 * px;
      ctx.strokeRect(x, y, w, hh);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5 * px;
      ctx.strokeRect(x, y, w, hh);
      const s = HANDLE_CSS_PX * px;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.8)';
      ctx.lineWidth = px;
      for (const [cx, cy] of [
        [x, y],
        [x + w / 2, y],
        [x + w, y],
        [x + w, y + hh / 2],
        [x + w, y + hh],
        [x + w / 2, y + hh],
        [x, y + hh],
        [x, y + hh / 2],
      ] as const) {
        // Kept whole on the canvas when the frame touches the image edge.
        const hx = Math.min(Math.max(cx - s / 2, 0), W - s);
        const hy = Math.min(Math.max(cy - s / 2, 0), H - s);
        ctx.fillRect(hx, hy, s, s);
        ctx.strokeRect(hx, hy, s, s);
      }
    }

    // ---------- pointer and keyboard ----------
    let drag: { grip: Handle | 'move'; start: Rect; origin: Point } | null = null;
    const setCursor = (grip: Handle | 'move' | null) => (canvas.className = grip ? `crop-canvas crop-canvas--${CURSORS[grip]}` : 'crop-canvas');

    canvas.addEventListener('pointerdown', (e) => {
      if (busy) return;
      const p = toImage(e);
      const grip = hitTest(rect, p, GRAB_CSS_PX * imagePerCss());
      if (!grip) return;
      e.preventDefault();
      canvas.focus();
      canvas.setPointerCapture?.(e.pointerId);
      drag = { grip, start: rect, origin: p };
      setCursor(grip);
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = toImage(e);
      if (!drag) return void setCursor(hitTest(rect, p, GRAB_CSS_PX * imagePerCss()));
      const dx = p.x - drag.origin.x;
      const dy = p.y - drag.origin.y;
      rect = drag.grip === 'move' ? moveRect(drag.start, dx, dy, img) : resizeRect(drag.start, drag.grip, dx, dy, img, ratio());
      update();
    });
    const endDrag = () => {
      if (!drag) return;
      drag = null;
      announce(summaryText());
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 10 : 1;
      const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      const d = delta[e.key];
      if (!d || busy) return;
      e.preventDefault();
      rect = moveRect(rect, d[0], d[1], img);
      update();
    });
    const onResize = () => draw();
    window.addEventListener('resize', onResize);
    scope.onDispose(() => window.removeEventListener('resize', onResize));

    // ---------- fields ----------
    const numberField = (id: string, label: string, onSet: (value: number) => Rect) => {
      const input = h('input', { type: 'number', class: 'input', id, min: 0, step: 1, inputmode: 'numeric' });
      input.addEventListener('change', () => {
        const v = input.valueAsNumber;
        if (Number.isFinite(v)) rect = onSet(v);
        update();
        announce(summaryText());
      });
      return { input, field: h('div', { class: 'field' }, h('label', { class: 'field-label', for: id }, label), input) };
    };
    const fx = numberField('crop-x', m.x, (v) => placeRect(rect, v, rect.y, img));
    const fy = numberField('crop-y', m.y, (v) => placeRect(rect, rect.x, v, img));
    const fw = numberField('crop-w', m.width, (v) => resizeTo(rect, 'width', v, img, ratio()));
    const fh = numberField('crop-h', m.height, (v) => resizeTo(rect, 'height', v, img, ratio()));
    fw.input.min = fh.input.min = '1';
    fx.input.max = fw.input.max = String(img.width);
    fy.input.max = fh.input.max = String(img.height);

    const ratioButtons = RATIOS.map((id) =>
      h(
        'button',
        {
          type: 'button',
          role: 'radio',
          class: 'chip',
          'data-ratio': id,
          onClick: () => {
            ratioId = id;
            rect = fitRect(img, ratio());
            update();
            announce(summaryText());
          },
        },
        m.ratioNames[id],
      ),
    );

    const fileCard = h(
      'section',
      { class: 'panel file-card', 'aria-label': m.file },
      h('div', { class: 'file-badge', 'aria-hidden': 'true' }, kind === 'jpeg' ? 'JPG' : kind.toUpperCase()),
      h('div', { class: 'file-meta' }, h('div', { class: 'file-name' }, file.name), h('div', { class: 'muted small' }, m.imageMeta(img.width, img.height, formatBytes(file.size)))),
      h('button', { type: 'button', class: 'btn', onClick: () => showEmpty() }, m.replace),
    );

    const resetBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--link',
        onClick: () => {
          rect = fitRect(img, ratio());
          update();
          announce(summaryText());
        },
      },
      m.reset,
    );
    const editor = h(
      'section',
      { class: 'panel crop-editor', 'aria-label': m.editor },
      h('div', { class: 'crop-stage' }, canvas),
      h('div', { class: 'pages-head' }, h('h2', { class: 'h2' }, m.ratio), resetBtn),
      h('div', { class: 'chips', role: 'radiogroup', 'aria-label': m.ratio }, ...ratioButtons),
      h('fieldset', { class: 'crop-fields' }, h('legend', { class: 'field-label' }, m.area), fx.field, fy.field, fw.field, fh.field),
    );

    const summary = h('div', { class: 'summary-title' });
    const cropBtn = h('button', { type: 'button', class: 'btn btn--primary btn--lg', onClick: () => void run() }, m.crop);
    const result = h('div', { class: 'result', 'aria-live': 'polite' });
    const actions = h(
      'section',
      { class: 'panel actions', 'aria-label': m.download },
      h('div', { class: 'summary' }, summary, h('p', { class: 'muted small' }, m.about)),
      h('div', { class: 'row' }, cropBtn),
      result,
    );

    root.replaceChildren(fileCard, editor, actions);

    function summaryText() {
      return m.summary(rect.width, rect.height, format);
    }

    function update() {
      fx.input.value = String(rect.x);
      fy.input.value = String(rect.y);
      fw.input.value = String(rect.width);
      fh.input.value = String(rect.height);
      for (const b of ratioButtons) b.setAttribute('aria-checked', String(b.dataset.ratio === ratioId));
      for (const b of [cropBtn, resetBtn, ...ratioButtons]) b.disabled = busy;
      for (const f of [fx, fy, fw, fh]) f.input.disabled = busy;
      summary.textContent = summaryText();
      if (!busy) result.replaceChildren();
      draw();
    }

    async function run() {
      if (busy) return;
      busy = true;
      update();
      result.replaceChildren(h('p', { class: 'muted' }, m.working));
      const crop = rect;
      try {
        const blob = await deps.crop(bitmap, crop, type, deps.limits);
        if (scope.disposed) return;
        const name = croppedFileName(file.name, type);
        deps.downloadBlob(name, blob, scope);
        const text = m.done(name, formatBytes(blob.size));
        busy = false;
        update();
        result.replaceChildren(h('p', { class: 'success' }, text));
        announce(text);
      } catch (e) {
        if (scope.disposed) return;
        const text = e instanceof CropError && e.reason === 'tooLarge' ? m.tooLarge : m.failed;
        busy = false;
        update();
        result.replaceChildren(h('p', { class: 'alert', role: 'alert' }, text));
        announce(text);
      }
    }

    update();
    announce(m.imageMeta(img.width, img.height, formatBytes(file.size)));
  };

  showEmpty();

  return () => {
    endSession();
    el.replaceChildren();
  };
}
