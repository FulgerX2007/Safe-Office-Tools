import { downloadBlob } from '../../core/download';
import { PdfLoadError } from '../../core/pdf-load';
import { createScope, type Scope } from '../../core/resources';
import type { Unmount } from '../../core/tools';
import { t } from '../../i18n';
import { h, icon, ICONS } from '../../ui/dom';
import { formatBytes } from '../../ui/format';
import { analyzePdf, compressedFileName, compressPdf, DEFAULT_PRESET, PRESETS, type Analysis, type PresetId } from './compress';

/** Below this saving, the result is not worth a download. */
const MIN_FILE_GAIN = 0.02;

export interface ViewDeps {
  analyzePdf: typeof analyzePdf;
  compressPdf: typeof compressPdf;
  downloadBlob: typeof downloadBlob;
}

export const defaultDeps = (): ViewDeps => ({ analyzePdf, compressPdf, downloadBlob });

export function mountCompressPdf(el: HTMLElement, deps: ViewDeps = defaultDeps()): Unmount {
  const m = t().compress;
  /** The current file and its result download; replaced on a new file / "Clear". */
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
    const input = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'sr-only', id: 'compress-file' });
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.value = '';
      if (file) void open(file);
    });
    const zone = h('label', { class: 'dropzone', for: 'compress-file' }, icon(ICONS.file, 40), h('span', { class: 'dropzone-title' }, m.drop), h('span', { class: 'dropzone-hint' }, m.dropHint));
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
  };

  // ---------- opening ----------
  const open = async (file: File) => {
    endSession();
    const scope = createScope();
    session = scope;
    root.replaceChildren(h('p', { class: 'muted' }, m.opening(file.name)));
    let analysis: Analysis;
    try {
      analysis = await deps.analyzePdf(file);
    } catch (e) {
      if (session !== scope) return;
      return showEmpty(m.chooseAnother(e instanceof PdfLoadError ? m.problems[e.reason] : m.problems.corrupt));
    }
    if (session !== scope) return;
    showReady(scope, file, analysis);
  };

  // ---------- ready / compressing ----------
  const showReady = (scope: Scope, file: File, analysis: Analysis) => {
    let preset: PresetId = DEFAULT_PRESET;
    let running: AbortController | null = null;
    scope.onDispose(() => running?.abort());

    const shrink = analysis.candidates > 0 ? m.canShrink(m.images(analysis.candidates)) : m.nothingToShrink;
    const fileCard = h(
      'section',
      { class: 'panel file-card', 'aria-label': m.file },
      h('div', { class: 'file-badge', 'aria-hidden': 'true' }, 'PDF'),
      h('div', { class: 'file-meta' }, h('div', { class: 'file-name' }, file.name), h('div', { class: 'muted small' }, `${m.pages(analysis.pages)} · ${formatBytes(file.size)} · ${shrink}`)),
      h('button', { type: 'button', class: 'btn', onClick: () => showEmpty() }, m.replace),
      h('button', { type: 'button', class: 'btn btn--danger', onClick: () => showEmpty() }, m.clear),
    );

    const presetButtons = PRESETS.map((p) =>
      h(
        'button',
        {
          type: 'button',
          role: 'radio',
          class: 'preset',
          'data-preset': p.id,
          onClick: () => {
            preset = p.id;
            refresh();
          },
        },
        h('span', { class: 'preset-title' }, m.presetNames[p.id]),
        h('span', { class: 'preset-meta' }, m.presetHints[p.id]),
        h('span', { class: 'preset-size muted' }, m.dpiQuality(p.dpi, Math.round(p.quality * 100))),
      ),
    );
    const settings = h(
      'section',
      { class: 'panel', 'aria-label': m.level },
      h('h2', { class: 'h2' }, m.level),
      h('div', { class: 'presets', role: 'radiogroup', 'aria-label': m.level }, ...presetButtons),
      h('p', { class: 'muted small' }, m.note),
    );

    const runBtn = h('button', { type: 'button', class: 'btn btn--primary btn--lg', onClick: () => void run() }, m.create);
    const progress = h('progress', { class: 'progress', max: 1, value: 0, hidden: true });
    const progressText = h('span', { class: 'small', hidden: true });
    const cancelBtn = h('button', { type: 'button', class: 'btn', hidden: true, onClick: () => running?.abort() }, m.stop);
    const result = h('div', { class: 'result', 'aria-live': 'polite' });
    const actions = h('section', { class: 'panel actions', 'aria-label': m.create }, h('div', { class: 'row' }, runBtn), h('div', { class: 'progress-row' }, progress, progressText, cancelBtn), result);

    root.replaceChildren(fileCard, settings, actions);

    function refresh() {
      const busy = running !== null;
      for (const b of presetButtons) {
        b.setAttribute('aria-checked', String(b.dataset.preset === preset));
        b.disabled = busy;
      }
      runBtn.disabled = busy;
      progress.hidden = progressText.hidden = cancelBtn.hidden = !busy;
    }

    async function run() {
      if (running) return;
      const ctrl = new AbortController();
      running = ctrl;
      const { dpi, quality } = PRESETS.find((p) => p.id === preset)!;
      result.replaceChildren();
      progress.value = 0;
      progressText.textContent = m.preparing;
      refresh();
      try {
        const res = await deps.compressPdf(file, {
          dpi,
          quality,
          signal: ctrl.signal,
          onProgress: (done, total) => {
            progress.max = total;
            progress.value = done;
            progressText.textContent = m.progress(done, total);
          },
        });
        if (scope.disposed) return;
        if (res.after > res.before * (1 - MIN_FILE_GAIN)) {
          result.replaceChildren(h('p', { class: 'muted', role: 'status' }, m.noGain));
          announce(m.noGain);
          return;
        }
        const name = compressedFileName(file.name);
        deps.downloadBlob(name, new Blob([res.bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), scope);
        const percent = Math.round((1 - res.after / res.before) * 100);
        const text = m.done(name, formatBytes(res.before), formatBytes(res.after), percent);
        const details = res.images.total > 0 ? h('p', { class: 'muted small' }, m.recompressed(res.images.recompressed, res.images.total)) : null;
        result.replaceChildren(h('p', { class: 'success' }, text), ...(details ? [details] : []));
        announce(text);
      } catch (e) {
        if (scope.disposed) return;
        const aborted = (e as { name?: string } | null)?.name === 'AbortError';
        const message = aborted ? m.cancelled : e instanceof PdfLoadError ? m.problems[e.reason] : m.failed;
        result.replaceChildren(h('p', { class: aborted ? 'muted' : 'alert', role: aborted ? 'status' : 'alert' }, message));
        announce(message);
      } finally {
        if (running === ctrl) {
          running = null;
          if (!scope.disposed) refresh();
        }
      }
    }

    refresh();
  };

  showEmpty();

  return () => {
    endSession();
    el.replaceChildren();
  };
}
