import { downloadBlob, downloadSequential } from '../../core/download';
import { createScope, type Scope } from '../../core/resources';
import type { Unmount } from '../../core/tools';
import { t } from '../../i18n';
import { h, icon, ICONS } from '../../ui/dom';
import { acceptDrops, multiFileInput, renderFileList, sortByFileName } from '../../ui/file-list';
import { formatBytes } from '../../ui/format';
import { sniffImage } from '../jpg-to-pdf/image-info';
import { canvasLimits, type CanvasLimits } from '../pdf-to-jpg/presets';
import { convertToPng, ImageConvertError, type ConvertResult } from './convert';

/** PNG is several times larger than JPEG; above this input total a phone may run out of memory for a ZIP. */
export const MEMORY_WARNING_BYTES = 100 * 1024 * 1024;
/** Above this many files, browsers may block separate downloads. */
export const MANY_FILES = 10;

const ACCEPT = 'image/jpeg,.jpg,.jpeg,.jfif';

export interface ViewDeps {
  convert: typeof convertToPng;
  downloadBlob: typeof downloadBlob;
  downloadSequential: typeof downloadSequential;
  limits: CanvasLimits;
}

export const defaultDeps = (): ViewDeps => ({
  convert: convertToPng,
  downloadBlob,
  downloadSequential,
  limits: canvasLimits(navigator.userAgent, navigator.maxTouchPoints),
});

interface Item {
  id: number;
  file: File;
  url: string;
}

/** By content: a PNG or a text file renamed to .jpg is not a JPEG. */
async function isJpeg(file: File): Promise<boolean> {
  return sniffImage(new Uint8Array(await file.slice(0, 16).arrayBuffer())) === 'jpeg';
}

export function mountJpgToPng(el: HTMLElement, deps: ViewDeps = defaultDeps()): Unmount {
  const m = t().png;
  /** Object URLs of the previews and the downloads; wiped on "Clear". */
  let scope: Scope = createScope();
  let items: Item[] = [];
  let nextId = 1;
  let converting: AbortController | null = null;
  let notice: string | null = null;

  const root = h('div', { class: 'tool' });
  const status = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  el.replaceChildren(h('div', { class: 'tool-head' }, h('h1', {}, m.title), h('p', { class: 'lead' }, m.lead)), root, status);
  const announce = (text: string) => (status.textContent = text);

  // ---------- adding files ----------
  const fileInput = (id: string) => multiFileInput(id, ACCEPT, (files) => void add(files));
  const dropTarget = (zone: HTMLElement) => acceptDrops(zone, (files) => void add(files));

  async function add(files: File[]) {
    if (converting || files.length === 0) return;
    const checks = await Promise.all(files.map(isJpeg));
    if (scope.disposed) return;
    const good = files.filter((_, i) => checks[i]);
    const bad = files.filter((_, i) => !checks[i]);
    for (const file of good) items.push({ id: nextId++, file, url: scope.objectUrl(file) });
    notice = bad.length ? m.skipped(bad.map((f) => f.name).join(', ')) : null;
    if (good.length) {
      result.replaceChildren();
      announce(m.added(m.images(good.length)));
    }
    render();
  }

  function clearAll() {
    converting?.abort();
    scope.dispose();
    scope = createScope();
    items = [];
    notice = null;
    result.replaceChildren();
    render();
  }

  function remove(index: number) {
    const [item] = items.splice(index, 1);
    if (item) scope.revoke(item.url);
    result.replaceChildren();
    render();
  }

  function sortByName() {
    sortByFileName(items);
    render();
  }

  // ---------- rendering ----------
  const progress = h('progress', { class: 'progress', max: 1, value: 0, hidden: true });
  const progressText = h('span', { class: 'small', hidden: true });
  const cancelBtn = h('button', { type: 'button', class: 'btn', hidden: true, onClick: () => converting?.abort() }, m.stop);
  const progressRow = h('div', { class: 'progress-row' }, progress, progressText, cancelBtn);
  const result = h('div', { class: 'result', 'aria-live': 'polite' });

  function render() {
    const alert = notice ? h('p', { class: 'alert', role: 'alert' }, notice) : null;
    if (items.length === 0) {
      const input = fileInput('png-files');
      const zone = h(
        'label',
        { class: 'dropzone', for: 'png-files' },
        icon(ICONS.file, 40),
        h('span', { class: 'dropzone-title' }, m.drop),
        h('span', { class: 'dropzone-hint' }, m.dropHint),
      );
      dropTarget(zone);
      root.replaceChildren(...(alert ? [alert] : []), input, zone);
      return;
    }

    const busy = converting !== null;
    const list = renderFileList(items, {
      texts: { label: m.listLabel, remove: m.remove },
      busy,
      thumb: (item) => h('img', { class: 'file-thumb', src: item.url, alt: '', loading: 'lazy', decoding: 'async' }),
      meta: (item) => formatBytes(item.file.size),
      onRemove: remove,
    });

    const listPanel = h(
      'section',
      { class: 'panel' },
      h(
        'div',
        { class: 'pages-head' },
        h('h2', { class: 'h2' }, m.listTitle),
        h(
          'div',
          { class: 'row' },
          fileInput('png-more'),
          h('label', { class: 'btn', for: 'png-more', 'aria-disabled': busy ? 'true' : undefined }, m.add),
          h('button', { type: 'button', class: 'btn btn--link', disabled: busy || items.length < 2, onClick: sortByName }, m.sortByName),
          h('button', { type: 'button', class: 'btn btn--link btn--danger', onClick: clearAll }, m.clear),
        ),
      ),
      list,
    );
    dropTarget(listPanel);

    const total = items.reduce((sum, item) => sum + item.file.size, 0);
    const several = items.length > 1;
    const notes = [h('p', { class: 'muted small' }, m.aboutPng)];
    if (several && items.length > MANY_FILES) notes.push(h('p', { class: 'muted small' }, m.manyFiles(MANY_FILES)));
    if (total > MEMORY_WARNING_BYTES) notes.push(h('p', { class: 'warning' }, m.memoryWarning(formatBytes(total))));

    const buttons = several
      ? [
          h('button', { type: 'button', class: 'btn btn--lg', disabled: busy, onClick: () => void run('files') }, m.oneByOne),
          h('button', { type: 'button', class: 'btn btn--primary btn--lg', disabled: busy, onClick: () => void run('zip') }, m.zip),
        ]
      : [h('button', { type: 'button', class: 'btn btn--primary btn--lg', disabled: busy, onClick: () => void run('files') }, m.convert)];

    const actions = h(
      'section',
      { class: 'panel actions', 'aria-label': m.download },
      h('div', { class: 'summary' }, h('div', { class: 'summary-title' }, m.summary(m.images(items.length))), h('div', { class: 'muted small' }, formatBytes(total)), ...notes),
      h('div', { class: 'row' }, ...buttons),
      progressRow,
      result,
    );

    root.replaceChildren(...(alert ? [alert] : []), listPanel, actions);
  }

  // ---------- converting ----------
  function setBusy(busy: boolean) {
    progress.hidden = !busy;
    progressText.hidden = !busy;
    cancelBtn.hidden = !busy;
    if (busy) {
      progress.value = 0;
      progressText.textContent = m.preparing;
    }
    render();
  }

  async function run(output: 'zip' | 'files') {
    if (converting || items.length === 0) return;
    const ctrl = new AbortController();
    converting = ctrl;
    const current = scope;
    result.replaceChildren();
    setBusy(true);
    try {
      const res: ConvertResult = await deps.convert(
        items.map((item) => ({ name: item.file.name, file: item.file })),
        {
          output,
          limits: deps.limits,
          signal: ctrl.signal,
          onProgress: (done, total) => {
            progress.max = total;
            progress.value = done;
            progressText.textContent = done < total ? m.progress(done + 1, total) : m.progressDone;
          },
        },
      );
      if (current.disposed) return;
      let text: string;
      if (res.kind === 'zip') {
        deps.downloadBlob(res.file.name, res.file.blob, current);
        text = m.done(res.file.name, formatBytes(res.file.blob.size));
      } else if (res.files.length === 1) {
        const [file] = res.files;
        deps.downloadBlob(file!.name, file!.blob, current);
        text = m.done(file!.name, formatBytes(file!.blob.size));
      } else {
        const sent = await deps.downloadSequential(res.files, current, 300, ctrl.signal);
        if (current.disposed) return;
        text = m.doneFiles(m.files(sent));
      }
      result.replaceChildren(h('p', { class: 'success' }, text));
      announce(text);
    } catch (e) {
      if (current.disposed) return;
      const aborted = (e as { name?: string } | null)?.name === 'AbortError';
      const message = aborted ? m.cancelled : e instanceof ImageConvertError ? m.removeAndRetry(m.errors[e.reason](e.fileName)) : m.failed;
      result.replaceChildren(h('p', { class: aborted ? 'muted' : 'alert', role: aborted ? 'status' : 'alert' }, message));
      announce(message);
    } finally {
      if (converting === ctrl) {
        converting = null;
        if (!current.disposed) setBusy(false);
      }
    }
  }

  render();

  return () => {
    converting?.abort();
    scope.dispose();
    el.replaceChildren();
  };
}
