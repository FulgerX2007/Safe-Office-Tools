import type { PDFDocumentProxy } from 'pdfjs-dist';
import { downloadBlob, downloadSequential } from '../../core/download';
import { createScope, type Scope } from '../../core/resources';
import type { Unmount } from '../../core/tools';
import { h, icon, ICONS } from '../../ui/dom';
import { filesWord, formatBytes, pagesWord } from '../../ui/format';
import { convert, PageConvertError, type ConvertResult } from './convert';
import { baseName } from './filenames';
import { formatPageRange, parsePageRange } from './page-range';
import { openPdf, PdfCancelledError, PdfInvalidError, type OpenedPdf, type PasswordReason } from './pdf-loader';
import {
  canvasLimits,
  clampScale,
  DEFAULT_PRESET,
  DPI_MAX,
  DPI_MIN,
  estimateBytes,
  MEMORY_WARNING_BYTES,
  PRESETS,
  type CanvasLimits,
  type PresetId,
  type Size,
} from './presets';
import { releaseCanvas, renderThumbnail } from './render';

/** Above this many files, "one by one" suggests the ZIP instead (browsers block bursts). */
export const MANY_FILES = 10;
const THUMB_WIDTH = 160;
const THUMB_CONCURRENCY = 2;

export interface ViewDeps {
  openPdf: typeof openPdf;
  convert: typeof convert;
  renderThumbnail: typeof renderThumbnail;
  downloadBlob: typeof downloadBlob;
  downloadSequential: typeof downloadSequential;
  limits: CanvasLimits;
  pixelRatio: number;
}

export function defaultDeps(): ViewDeps {
  return {
    openPdf,
    convert,
    renderThumbnail,
    downloadBlob,
    downloadSequential,
    limits: canvasLimits(navigator.userAgent, navigator.maxTouchPoints),
    pixelRatio: Math.min(2, globalThis.devicePixelRatio || 1),
  };
}

interface Settings {
  preset: PresetId | 'custom';
  dpi: number;
  /** 50…100 */
  qualityPct: number;
}

/** Renders thumbnails a few at a time; can be paused while converting. */
class ThumbQueue {
  private pending: number[] = [];
  private running = 0;
  private paused = false;
  private stopped = false;
  constructor(private readonly run: (page: number) => Promise<void>) {}
  push(page: number) {
    if (this.stopped || this.pending.includes(page)) return;
    this.pending.push(page);
    this.pump();
  }
  pause() {
    this.paused = true;
  }
  resume() {
    this.paused = false;
    this.pump();
  }
  stop() {
    this.stopped = true;
    this.pending = [];
  }
  private pump() {
    while (!this.paused && !this.stopped && this.running < THUMB_CONCURRENCY && this.pending.length) {
      const page = this.pending.shift()!;
      this.running++;
      this.run(page)
        .catch(() => {})
        .finally(() => {
          this.running--;
          this.pump();
        });
    }
  }
}

export function mountPdfToJpg(el: HTMLElement, deps: ViewDeps = defaultDeps()): Unmount {
  /** Everything tied to the current file; replaced on "Очистить"/new file. */
  let session: Scope | null = null;
  let disposed = false;

  const root = h('div', { class: 'tool' });
  const status = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  el.replaceChildren(
    h('div', { class: 'tool-head' }, h('h1', {}, 'PDF в JPG'), h('p', { class: 'lead' }, 'Каждая страница превращается в отдельную картинку. Обработка идёт на вашем устройстве — документ никуда не отправляется.')),
    root,
    status,
  );

  const announce = (text: string) => (status.textContent = text);

  const endSession = () => {
    session?.dispose();
    session = null;
  };

  // ---------- empty ----------
  const showEmpty = (error?: string) => {
    endSession();
    const input = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'sr-only', id: 'pdf-file' });
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.value = '';
      if (file) void load(file);
    });
    const zone = h(
      'label',
      { class: 'dropzone', for: 'pdf-file' },
      icon(ICONS.file, 40),
      h('span', { class: 'dropzone-title' }, 'Перетащите PDF сюда или нажмите, чтобы выбрать'),
      h('span', { class: 'dropzone-hint' }, 'Файл открывается только в этой вкладке и никуда не загружается'),
    );
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      zone.classList.add('dropzone--over');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('dropzone--over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('dropzone--over');
      const file = e.dataTransfer?.files[0];
      if (file) void load(file);
    });
    root.replaceChildren(...(error ? [h('p', { class: 'alert', role: 'alert' }, error)] : []), input, zone);
  };

  // ---------- password ----------
  const askPassword = (reason: PasswordReason): Promise<string | null> =>
    new Promise((resolve) => {
      if (disposed) return resolve(null);
      const input = h('input', { type: 'password', id: 'pdf-password', autocomplete: 'off', class: 'input', required: true });
      const finish = (value: string | null) => {
        input.value = '';
        root.replaceChildren(h('p', { class: 'muted' }, 'Проверяем пароль…'));
        resolve(value);
      };
      const form = h(
        'form',
        { class: 'panel password-form' },
        h('h2', {}, 'Файл защищён паролем'),
        reason === 'incorrect' ? h('p', { class: 'alert', role: 'alert' }, 'Неверный пароль. Попробуйте ещё раз.') : null,
        h('label', { for: 'pdf-password', class: 'field-label' }, 'Пароль'),
        input,
        h('p', { class: 'muted small' }, 'Пароль используется только чтобы открыть файл в этой вкладке. Мы его не сохраняем.'),
        h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn btn--primary' }, 'Открыть'), h('button', { type: 'button', class: 'btn', onClick: () => finish(null) }, 'Отмена')),
      );
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        finish(input.value);
      });
      root.replaceChildren(form);
      input.focus();
    });

  // ---------- loading ----------
  const load = async (file: File) => {
    endSession();
    const scope = createScope();
    session = scope;
    root.replaceChildren(h('p', { class: 'muted' }, `Открываем ${file.name}…`));
    const ctrl = new AbortController();
    scope.onDispose(() => ctrl.abort());
    let pdf: OpenedPdf;
    try {
      pdf = await deps.openPdf(file, { askPassword, signal: ctrl.signal });
    } catch (e) {
      if (session !== scope) return;
      if (e instanceof PdfCancelledError) return showEmpty();
      return showEmpty(e instanceof PdfInvalidError ? `${e.message}. Выберите другой файл.` : 'Не удалось открыть файл.');
    }
    if (session !== scope) {
      void pdf.destroy();
      return;
    }
    scope.onDispose(() => void pdf.destroy());
    const first = await pdf.doc.getPage(1);
    const vp = first.getViewport({ scale: 1 });
    first.cleanup();
    if (session !== scope) return;
    showReady(scope, file, pdf, { width: vp.width, height: vp.height });
  };

  // ---------- ready / converting ----------
  const showReady = (scope: Scope, file: File, pdf: OpenedPdf, firstPage: Size) => {
    const total = pdf.pageCount;
    const base = baseName(file.name);
    let selected = new Set<number>(Array.from({ length: total }, (_, i) => i + 1));
    let rangeValid = true;
    const settings: Settings = { preset: DEFAULT_PRESET, ...presetValues(DEFAULT_PRESET) };
    let converting: AbortController | null = null;

    // File card
    const fileCard = h(
      'section',
      { class: 'panel file-card', 'aria-label': 'Файл' },
      h('div', { class: 'file-badge', 'aria-hidden': 'true' }, 'PDF'),
      h(
        'div',
        { class: 'file-meta' },
        h('div', { class: 'file-name' }, file.name),
        h('div', { class: 'muted small' }, `${total} ${pagesWord(total)} · ${formatBytes(file.size)}${pdf.encrypted ? ' · защищён паролем' : ''}`),
      ),
      h('button', { type: 'button', class: 'btn', onClick: () => showEmpty() }, 'Заменить файл'),
      h('button', { type: 'button', class: 'btn btn--danger', onClick: () => showEmpty() }, 'Очистить'),
    );

    // Presets
    const presetButtons = PRESETS.map((p) =>
      h(
        'button',
        { type: 'button', role: 'radio', class: 'preset', 'data-preset': p.id, onClick: () => applyPreset(p.id) },
        h('span', { class: 'preset-title' }, p.title),
        h('span', { class: 'preset-meta' }, `${p.dpi} DPI · качество ${Math.round(p.quality * 100)}%`),
        h('span', { class: 'preset-size muted' }),
      ),
    );
    const dpiInput = h('input', { type: 'number', id: 'dpi', class: 'input', min: DPI_MIN, max: DPI_MAX, step: 1 });
    const qualityInput = h('input', { type: 'range', id: 'quality', min: 50, max: 100, step: 1 });
    const qualityOut = h('output', { for: 'quality', class: 'accent' });
    const warnings = h('div', { class: 'warnings', 'aria-live': 'polite' });
    const settingsPanel = h(
      'section',
      { class: 'panel', 'aria-label': 'Настройки' },
      h('h2', { class: 'h2' }, 'Для чего нужны картинки?'),
      h('div', { class: 'presets', role: 'radiogroup', 'aria-label': 'Назначение' }, ...presetButtons),
      h(
        'details',
        { class: 'fine' },
        h('summary', {}, 'Тонкая настройка DPI и качества'),
        h(
          'div',
          { class: 'fine-grid' },
          h('div', { class: 'field' }, h('label', { for: 'dpi', class: 'field-label' }, `Разрешение, DPI (${DPI_MIN}–${DPI_MAX})`), dpiInput),
          h('div', { class: 'field' }, h('label', { for: 'quality', class: 'field-label' }, 'Качество JPEG ', qualityOut), qualityInput),
        ),
      ),
      warnings,
    );

    // Page range + thumbnails
    const rangeInput = h('input', { type: 'text', id: 'range', class: 'input', inputmode: 'numeric', autocomplete: 'off', 'aria-describedby': 'range-hint', spellcheck: 'false' });
    const rangeHint = h('p', { id: 'range-hint', class: 'muted small' }, 'Например: 1-3, 5, 8-12. Пусто — все страницы.');
    const checkboxes: HTMLInputElement[] = [];
    const thumbCanvases: HTMLCanvasElement[] = [];
    const tiles = Array.from({ length: total }, (_, i) => {
      const n = i + 1;
      const cb = h('input', { type: 'checkbox', class: 'thumb-check', 'data-page': n });
      cb.addEventListener('change', () => {
        if (cb.checked) selected.add(n);
        else selected.delete(n);
        rangeInput.value = formatPageRange([...selected]);
        setRangeError(null);
        refresh();
      });
      checkboxes.push(cb);
      const canvas = h('canvas', { class: 'thumb-canvas', 'aria-hidden': 'true' });
      thumbCanvases.push(canvas);
      return h('label', { class: 'thumb', 'data-page': n }, h('span', { class: 'thumb-frame' }, canvas), h('span', { class: 'thumb-label' }, cb, `Стр. ${n}`));
    });
    const selectAll = h('button', { type: 'button', class: 'btn btn--link', onClick: () => setSelection(Array.from({ length: total }, (_, i) => i + 1)) }, 'Выбрать все');
    const selectNone = h('button', { type: 'button', class: 'btn btn--link', onClick: () => setSelection([]) }, 'Снять выбор');
    const pagesPanel = h(
      'section',
      { class: 'pages', 'aria-label': 'Страницы документа' },
      h('div', { class: 'pages-head' }, h('h2', { class: 'h2' }, 'Страницы'), h('div', { class: 'row' }, selectAll, selectNone)),
      h('div', { class: 'field range-field' }, h('label', { for: 'range', class: 'field-label' }, 'Какие страницы конвертировать'), rangeInput, rangeHint),
      h('div', { class: 'thumbs' }, ...tiles),
    );

    // Actions
    const summary = h('div', { class: 'summary-title' });
    const summaryMeta = h('div', { class: 'muted small' });
    const zipBtn = h('button', { type: 'button', class: 'btn btn--primary btn--lg', onClick: () => void run('zip') }, 'Конвертировать и скачать ZIP');
    const filesBtn = h('button', { type: 'button', class: 'btn btn--lg', onClick: () => void run('files') }, 'Скачать по одной');
    const manyHint = h('p', { class: 'muted small', hidden: true }, `Больше ${MANY_FILES} файлов браузер может заблокировать — удобнее скачать ZIP.`);
    const progress = h('progress', { class: 'progress', max: 1, value: 0, hidden: true });
    const progressText = h('span', { class: 'small', hidden: true });
    const cancelBtn = h('button', { type: 'button', class: 'btn', hidden: true, onClick: () => converting?.abort() }, 'Отменить');
    const result = h('div', { class: 'result', 'aria-live': 'polite' });
    const actions = h(
      'section',
      { class: 'panel actions', 'aria-label': 'Скачать' },
      h('div', { class: 'summary' }, summary, summaryMeta, manyHint),
      h('div', { class: 'row' }, filesBtn, zipBtn),
      h('div', { class: 'progress-row' }, progress, progressText, cancelBtn),
      result,
    );

    root.replaceChildren(fileCard, settingsPanel, pagesPanel, actions);

    // ----- behaviour -----
    function presetValues(id: PresetId) {
      const p = PRESETS.find((x) => x.id === id)!;
      return { dpi: p.dpi, qualityPct: Math.round(p.quality * 100) };
    }

    function applyPreset(id: PresetId) {
      Object.assign(settings, { preset: id }, presetValues(id));
      refresh();
    }

    dpiInput.addEventListener('input', () => {
      const v = Number(dpiInput.value);
      if (Number.isFinite(v) && v >= DPI_MIN && v <= DPI_MAX) {
        settings.dpi = Math.round(v);
        settings.preset = matchPreset();
        dpiInput.removeAttribute('aria-invalid');
      } else dpiInput.setAttribute('aria-invalid', 'true');
      refresh({ keepDpi: true });
    });
    qualityInput.addEventListener('input', () => {
      settings.qualityPct = Number(qualityInput.value);
      settings.preset = matchPreset();
      refresh({ keepDpi: true });
    });

    function matchPreset(): Settings['preset'] {
      return PRESETS.find((p) => p.dpi === settings.dpi && Math.round(p.quality * 100) === settings.qualityPct)?.id ?? 'custom';
    }

    rangeInput.addEventListener('input', () => {
      const r = parsePageRange(rangeInput.value, total);
      if (r.ok) {
        selected = new Set(r.value);
        setRangeError(null);
      } else setRangeError(r.error.message);
      refresh();
    });

    function setRangeError(message: string | null) {
      rangeValid = message === null;
      rangeHint.textContent = message ?? 'Например: 1-3, 5, 8-12. Пусто — все страницы.';
      rangeHint.classList.toggle('error-text', !rangeValid);
      if (rangeValid) rangeInput.removeAttribute('aria-invalid');
      else rangeInput.setAttribute('aria-invalid', 'true');
    }

    function setSelection(pages: number[]) {
      selected = new Set(pages);
      rangeInput.value = formatPageRange(pages);
      setRangeError(null);
      refresh();
    }

    function refresh(opts: { keepDpi?: boolean } = {}) {
      for (const b of presetButtons) b.setAttribute('aria-checked', String(b.dataset.preset === settings.preset));
      if (!opts.keepDpi) dpiInput.value = String(settings.dpi);
      qualityInput.value = String(settings.qualityPct);
      qualityOut.textContent = `${settings.qualityPct}%`;

      for (const [i, cb] of checkboxes.entries()) {
        cb.checked = selected.has(i + 1);
        tiles[i]!.classList.toggle('thumb--off', !cb.checked);
      }

      for (const [i, p] of PRESETS.entries()) {
        const size = clampScale(firstPage, p.dpi, deps.limits);
        presetButtons[i]!.querySelector('.preset-size')!.textContent = `≈ ${formatBytes(estimateBytes(size.width * size.height, p.quality))} на страницу`;
      }

      const count = rangeValid ? selected.size : 0;
      summary.textContent = rangeValid ? `Выбрано ${count} из ${total}` : 'Исправьте список страниц';
      summaryMeta.textContent = `${count} ${filesWord(count)} JPG · ${settings.dpi} DPI · качество ${settings.qualityPct}%`;
      const busy = converting !== null;
      zipBtn.disabled = busy || count === 0;
      filesBtn.disabled = busy || count === 0;
      manyHint.hidden = count <= MANY_FILES;

      const size = clampScale(firstPage, settings.dpi, deps.limits);
      const est = estimateBytes(size.width * size.height, settings.qualityPct / 100) * count;
      const warn: HTMLElement[] = [];
      if (size.downscaled) warn.push(h('p', { class: 'warning' }, `На этом устройстве браузер не может нарисовать такую большую картинку — разрешение будет уменьшено примерно до ${size.effectiveDpi} DPI.`));
      if (est > MEMORY_WARNING_BYTES) warn.push(h('p', { class: 'warning' }, `Результат займёт около ${formatBytes(est)} памяти. На телефоне может не хватить — уменьшите DPI или выберите меньше страниц.`));
      warnings.replaceChildren(...warn);
    }

    // ----- thumbnails -----
    const thumbCtrl = new AbortController();
    const queue = new ThumbQueue(async (n) => {
      const page = await pdf.doc.getPage(n);
      await deps.renderThumbnail(page, thumbCanvases[n - 1]!, THUMB_WIDTH, deps.pixelRatio, thumbCtrl.signal);
    });
    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            queue.push(Number((entry.target as HTMLElement).dataset.page));
            observer?.unobserve(entry.target);
          }
        },
        { rootMargin: '400px' },
      );
      for (const tile of tiles) observer.observe(tile);
    } else {
      for (let n = 1; n <= total; n++) queue.push(n);
    }
    scope.onDispose(() => {
      queue.stop();
      thumbCtrl.abort();
      observer?.disconnect();
      converting?.abort();
      for (const c of thumbCanvases) releaseCanvas(c);
    });

    // ----- convert -----
    async function run(output: 'zip' | 'files') {
      if (converting || !rangeValid || selected.size === 0) return;
      const ctrl = new AbortController();
      converting = ctrl;
      const pages = [...selected].sort((a, b) => a - b);
      const work = document.createElement('canvas');
      queue.pause();
      setBusy(true);
      result.replaceChildren();
      try {
        const res: ConvertResult = await deps.convert({
          doc: pdf.doc as PDFDocumentProxy,
          pages,
          pageCount: total,
          baseName: base,
          dpi: settings.dpi,
          quality: settings.qualityPct / 100,
          output,
          canvas: work,
          limits: deps.limits,
          signal: ctrl.signal,
          onProgress: (p) => {
            progress.max = p.total;
            progress.value = p.done;
            progressText.textContent = p.current === null ? 'Готово' : `Страница ${p.current} (${p.done + 1} из ${p.total})`;
          },
        });
        if (scope.disposed) return;
        let doneText: string;
        if (res.kind === 'zip') {
          deps.downloadBlob(res.file.name, res.file.blob, scope);
          doneText = `Готово: ${res.file.name} (${formatBytes(res.file.blob.size)})`;
        } else {
          const sent = await deps.downloadSequential(res.files, scope, 300, ctrl.signal);
          doneText = `Готово: скачано ${sent} ${filesWord(sent)}`;
        }
        const notes: HTMLElement[] = [h('p', { class: 'success' }, doneText)];
        if (res.downscaledPages.length) {
          notes.push(h('p', { class: 'warning' }, `Страницы ${formatPageRange(res.downscaledPages)} уменьшены до ${res.minEffectiveDpi} DPI — ограничение браузера на этом устройстве.`));
        }
        result.replaceChildren(...notes);
        announce(doneText);
      } catch (e) {
        if (scope.disposed) return;
        const aborted = (e as { name?: string } | null)?.name === 'AbortError';
        const message = aborted ? 'Конвертация отменена' : e instanceof PageConvertError ? `${e.message}. Попробуйте меньшее разрешение или пропустите эту страницу.` : 'Не удалось сконвертировать файл.';
        result.replaceChildren(h('p', { class: aborted ? 'muted' : 'alert', role: aborted ? 'status' : 'alert' }, message));
        announce(message);
      } finally {
        releaseCanvas(work);
        if (!scope.disposed) {
          converting = null;
          setBusy(false);
          queue.resume();
        }
      }
    }

    function setBusy(busy: boolean) {
      for (const control of [rangeInput, dpiInput, qualityInput, selectAll, selectNone, ...presetButtons, ...checkboxes]) control.disabled = busy;
      progress.hidden = !busy;
      progressText.hidden = !busy;
      cancelBtn.hidden = !busy;
      if (busy) {
        progress.value = 0;
        progressText.textContent = 'Подготовка…';
      }
      refresh({ keepDpi: true });
    }

    rangeInput.value = formatPageRange([...selected]);
    refresh();
    announce(`Файл открыт: ${total} ${pagesWord(total)}`);
  };

  showEmpty();

  return () => {
    disposed = true;
    endSession();
    el.replaceChildren();
  };
}
