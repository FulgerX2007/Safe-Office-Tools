import { downloadBlob } from '../../core/download';
import { createScope, type Scope } from '../../core/resources';
import type { Unmount } from '../../core/tools';
import { t } from '../../i18n';
import { h, icon, ICONS } from '../../ui/dom';
import { formatBytes } from '../../ui/format';
import { buildPdf, ImageError } from './build-pdf';
import { pdfFileName } from './filenames';
import { sniffImage } from './image-info';
import { DEFAULT_MARGIN, DEFAULT_PAGE_SIZE, type MarginId, type PageSizeId } from './page-layout';

/** Above this total, warn that a phone may run out of memory. */
export const MEMORY_WARNING_BYTES = 300 * 1024 * 1024;

const ACCEPT = 'image/jpeg,image/png,.jpg,.jpeg,.jfif,.png';
const PAGE_SIZES: readonly PageSizeId[] = ['a4', 'letter', 'image'];
const MARGIN_IDS: readonly MarginId[] = ['none', 'small', 'large'];

export interface ViewDeps {
  buildPdf: typeof buildPdf;
  downloadBlob: typeof downloadBlob;
}

export const defaultDeps = (): ViewDeps => ({ buildPdf, downloadBlob });

interface Item {
  id: number;
  file: File;
  url: string;
}

/** Reads only the first bytes: enough to tell a JPEG or PNG from anything else. */
async function isSupportedImage(file: File): Promise<boolean> {
  return sniffImage(new Uint8Array(await file.slice(0, 16).arrayBuffer())) !== null;
}

export function mountJpgToPdf(el: HTMLElement, deps: ViewDeps = defaultDeps()): Unmount {
  const m = t().img;
  /** Object URLs of the previews and the result download; wiped on "Clear". */
  let scope: Scope = createScope();
  let items: Item[] = [];
  let nextId = 1;
  let pageSize: PageSizeId = DEFAULT_PAGE_SIZE;
  let margin: MarginId = DEFAULT_MARGIN;
  let building: AbortController | null = null;
  let notice: string | null = null;

  const root = h('div', { class: 'tool' });
  const status = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  el.replaceChildren(h('div', { class: 'tool-head' }, h('h1', {}, m.title), h('p', { class: 'lead' }, m.lead)), root, status);
  const announce = (text: string) => (status.textContent = text);

  // ---------- adding files ----------
  const fileInput = (id: string) => {
    const input = h('input', { type: 'file', accept: ACCEPT, multiple: true, class: 'sr-only', id });
    input.addEventListener('change', () => {
      const files = [...(input.files ?? [])];
      input.value = '';
      void add(files);
    });
    return input;
  };

  const acceptDrops = (zone: HTMLElement) => {
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      zone.classList.add('dropzone--over');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('dropzone--over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('dropzone--over');
      void add([...(e.dataTransfer?.files ?? [])]);
    });
  };

  async function add(files: File[]) {
    if (building || files.length === 0) return;
    const checks = await Promise.all(files.map(isSupportedImage));
    if (scope.disposed) return;
    const good = files.filter((_, i) => checks[i]);
    const bad = files.filter((_, i) => !checks[i]);
    for (const file of good) items.push({ id: nextId++, file, url: scope.objectUrl(file) });
    notice = bad.length ? m.skipped(bad.map((f) => f.name).join(', ')) : null;
    if (good.length) announce(m.added(m.images(good.length)));
    render();
  }

  function clearAll() {
    building?.abort();
    scope.dispose();
    scope = createScope();
    items = [];
    notice = null;
    render();
  }

  function move(index: number, delta: number) {
    const to = index + delta;
    if (to < 0 || to >= items.length) return;
    const [item] = items.splice(index, 1);
    items.splice(to, 0, item!);
    render();
    announce(m.moved(item!.file.name, to + 1));
    // Keep keyboard focus on the same button of the moved item.
    root.querySelector<HTMLButtonElement>(`[data-item="${item!.id}"] [data-move="${delta}"]`)?.focus();
  }

  function remove(index: number) {
    const [item] = items.splice(index, 1);
    if (item) scope.revoke(item.url);
    render();
  }

  // ---------- rendering ----------
  function render() {
    const alert = notice ? h('p', { class: 'alert', role: 'alert' }, notice) : null;
    if (items.length === 0) {
      const input = fileInput('img-files');
      const zone = h(
        'label',
        { class: 'dropzone', for: 'img-files' },
        icon(ICONS.file, 40),
        h('span', { class: 'dropzone-title' }, m.drop),
        h('span', { class: 'dropzone-hint' }, m.dropHint),
      );
      acceptDrops(zone);
      root.replaceChildren(...(alert ? [alert] : []), input, zone);
      return;
    }

    const busy = building !== null;
    const list = h(
      'ol',
      { class: 'img-list', 'aria-label': m.listLabel },
      ...items.map((item, i) =>
        h(
          'li',
          { class: 'img-item', 'data-item': item.id },
          h('img', { class: 'img-thumb', src: item.url, alt: '', loading: 'lazy', decoding: 'async' }),
          h('div', { class: 'img-meta' }, h('div', { class: 'file-name' }, item.file.name), h('div', { class: 'muted small' }, `${m.page(i + 1)} · ${formatBytes(item.file.size)}`)),
          h(
            'div',
            { class: 'img-actions' },
            h('button', { type: 'button', class: 'btn btn--icon', 'data-move': -1, 'aria-label': m.up(item.file.name), disabled: busy || i === 0, onClick: () => move(i, -1) }, '↑'),
            h('button', { type: 'button', class: 'btn btn--icon', 'data-move': 1, 'aria-label': m.down(item.file.name), disabled: busy || i === items.length - 1, onClick: () => move(i, 1) }, '↓'),
            h('button', { type: 'button', class: 'btn btn--icon btn--danger', 'aria-label': m.remove(item.file.name), disabled: busy, onClick: () => remove(i) }, '×'),
          ),
        ),
      ),
    );

    const addInput = fileInput('img-more');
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
          addInput,
          h('label', { class: 'btn', for: 'img-more', 'aria-disabled': busy ? 'true' : undefined }, m.add),
          h('button', { type: 'button', class: 'btn btn--link', disabled: busy || items.length < 2, onClick: sortByName }, m.sortByName),
          h('button', { type: 'button', class: 'btn btn--link btn--danger', onClick: clearAll }, m.clear),
        ),
      ),
      list,
    );
    acceptDrops(listPanel);

    const settings = h(
      'section',
      { class: 'panel', 'aria-label': m.settings },
      h('div', { class: 'fine-grid' }, choice('page-size', m.pageSize, PAGE_SIZES, m.pageSizes, pageSize, busy, (v) => (pageSize = v)), choice('margin', m.margins, MARGIN_IDS, m.marginNames, margin, busy, (v) => (margin = v))),
    );

    const total = items.reduce((sum, item) => sum + item.file.size, 0);
    const warning = total > MEMORY_WARNING_BYTES ? h('p', { class: 'warning' }, m.memoryWarning(formatBytes(total))) : null;
    const createBtn = h('button', { type: 'button', class: 'btn btn--primary btn--lg', disabled: busy, onClick: () => void create() }, m.create);
    const actions = h(
      'section',
      { class: 'panel actions', 'aria-label': m.create },
      h('div', { class: 'summary' }, h('div', { class: 'summary-title' }, m.summary(m.images(items.length))), h('div', { class: 'muted small' }, formatBytes(total)), warning),
      h('div', { class: 'row' }, createBtn),
      progressRow,
      result,
    );

    root.replaceChildren(...(alert ? [alert] : []), listPanel, settings, actions);
  }

  /** A small radio group of buttons (same pattern as the presets of PDF → JPG). */
  function choice<T extends string>(name: string, label: string, values: readonly T[], names: Record<T, string>, current: T, busy: boolean, set: (v: T) => void) {
    return h(
      'div',
      { class: 'field' },
      h('span', { class: 'field-label', id: `${name}-label` }, label),
      h(
        'div',
        { class: 'segmented', role: 'radiogroup', 'aria-labelledby': `${name}-label` },
        ...values.map((value) =>
          h(
            'button',
            {
              type: 'button',
              role: 'radio',
              class: 'segment',
              'data-value': value,
              'aria-checked': String(value === current),
              disabled: busy,
              onClick: () => {
                set(value);
                render();
              },
            },
            names[value],
          ),
        ),
      ),
    );
  }

  function sortByName() {
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    items.sort((a, b) => collator.compare(a.file.name, b.file.name));
    render();
  }

  // ---------- building ----------
  const progress = h('progress', { class: 'progress', max: 1, value: 0, hidden: true });
  const progressText = h('span', { class: 'small', hidden: true });
  const cancelBtn = h('button', { type: 'button', class: 'btn', hidden: true, onClick: () => building?.abort() }, m.stop);
  const progressRow = h('div', { class: 'progress-row' }, progress, progressText, cancelBtn);
  const result = h('div', { class: 'result', 'aria-live': 'polite' });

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

  async function create() {
    if (building || items.length === 0) return;
    const ctrl = new AbortController();
    building = ctrl;
    const current = scope;
    result.replaceChildren();
    setBusy(true);
    try {
      const bytes = await deps.buildPdf(
        items.map((item) => ({ name: item.file.name, file: item.file })),
        {
          pageSize,
          margin,
          signal: ctrl.signal,
          onProgress: (done, total) => {
            progress.max = total;
            progress.value = done;
            progressText.textContent = m.progress(done, total);
          },
        },
      );
      if (current.disposed) return;
      const name = pdfFileName(items[0]!.file.name);
      const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
      deps.downloadBlob(name, blob, current);
      const text = m.done(name, formatBytes(blob.size));
      result.replaceChildren(h('p', { class: 'success' }, text));
      announce(text);
    } catch (e) {
      if (current.disposed) return;
      const aborted = (e as { name?: string } | null)?.name === 'AbortError';
      const message = aborted ? m.cancelled : e instanceof ImageError ? m.removeAndRetry(m.errors[e.reason](e.fileName)) : m.failed;
      result.replaceChildren(h('p', { class: aborted ? 'muted' : 'alert', role: aborted ? 'status' : 'alert' }, message));
      announce(message);
    } finally {
      if (building === ctrl) {
        building = null;
        if (!current.disposed) setBusy(false);
      }
    }
  }

  render();

  return () => {
    building?.abort();
    scope.dispose();
    el.replaceChildren();
  };
}
