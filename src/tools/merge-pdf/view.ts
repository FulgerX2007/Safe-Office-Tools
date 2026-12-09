import { downloadBlob } from '../../core/download';
import { hasPdfSignature, SIGNATURE_WINDOW } from '../../core/pdf-signature';
import { createScope, type Scope } from '../../core/resources';
import type { Unmount } from '../../core/tools';
import { t } from '../../i18n';
import { h, icon, ICONS } from '../../ui/dom';
import { acceptDrops, focusMoved, moveItem, multiFileInput, renderFileList, sortByFileName } from '../../ui/file-list';
import { formatBytes } from '../../ui/format';
import { inspectPdf, MergeError, mergedFileName, mergePdfs, type Inspection } from './merge';

/** Above this total, warn that a phone may run out of memory. */
export const MEMORY_WARNING_BYTES = 300 * 1024 * 1024;

const ACCEPT = 'application/pdf,.pdf';

export interface ViewDeps {
  inspectPdf: typeof inspectPdf;
  mergePdfs: typeof mergePdfs;
  downloadBlob: typeof downloadBlob;
}

export const defaultDeps = (): ViewDeps => ({ inspectPdf, mergePdfs, downloadBlob });

interface Item {
  id: number;
  file: File;
  /** null while it is being checked. */
  info: Inspection | null;
}

async function looksLikePdf(file: File): Promise<boolean> {
  return hasPdfSignature(new Uint8Array(await file.slice(0, SIGNATURE_WINDOW).arrayBuffer()));
}

export function mountMergePdf(el: HTMLElement, deps: ViewDeps = defaultDeps()): Unmount {
  const m = t().merge;
  /** Holds the result download; wiped on "Clear" and unmount. */
  let scope: Scope = createScope();
  let items: Item[] = [];
  let nextId = 1;
  let merging: AbortController | null = null;
  let notice: string | null = null;
  /** Files are checked one at a time (each check parses the whole PDF). */
  let checking: Promise<void> = Promise.resolve();

  const root = h('div', { class: 'tool' });
  const status = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  el.replaceChildren(h('div', { class: 'tool-head' }, h('h1', {}, m.title), h('p', { class: 'lead' }, m.lead)), root, status);
  const announce = (text: string) => (status.textContent = text);

  // ---------- adding files ----------
  const fileInput = (id: string) => multiFileInput(id, ACCEPT, (files) => void add(files));
  const dropTarget = (zone: HTMLElement) => acceptDrops(zone, (files) => void add(files));

  async function add(files: File[]) {
    if (merging || files.length === 0) return;
    const current = scope;
    const checks = await Promise.all(files.map((f) => (f.size === 0 ? Promise.resolve(true) : looksLikePdf(f))));
    if (current.disposed) return;
    const good = files.filter((_, i) => checks[i]);
    const bad = files.filter((_, i) => !checks[i]);
    const added = good.map((file): Item => ({ id: nextId++, file, info: null }));
    items.push(...added);
    notice = bad.length ? m.skipped(bad.map((f) => f.name).join(', ')) : null;
    if (good.length) announce(m.added(m.files(good.length)));
    render();
    for (const item of added) {
      checking = checking.then(async () => {
        if (current.disposed || !items.includes(item)) return;
        item.info = await deps.inspectPdf(item.file).catch((): Inspection => ({ ok: false, reason: 'corrupt' }));
        if (!current.disposed) render();
      });
    }
  }

  function clearAll() {
    merging?.abort();
    scope.dispose();
    scope = createScope();
    items = [];
    notice = null;
    render();
  }

  function move(index: number, delta: -1 | 1) {
    const item = moveItem(items, index, delta);
    if (!item) return;
    render();
    announce(m.moved(item.file.name, index + delta + 1));
    focusMoved(root, item.id, delta);
  }

  function remove(index: number) {
    items.splice(index, 1);
    render();
  }

  function sortByName() {
    sortByFileName(items);
    render();
  }

  // ---------- rendering ----------
  const meta = (item: Item) => {
    const size = formatBytes(item.file.size);
    if (item.info === null) return `${m.checking} · ${size}`;
    if (!item.info.ok) return h('span', { class: 'error-text' }, m.problems[item.info.reason]);
    return `${m.pages(item.info.pages)} · ${size}`;
  };

  function render() {
    const alert = notice ? h('p', { class: 'alert', role: 'alert' }, notice) : null;
    if (items.length === 0) {
      const input = fileInput('merge-files');
      const zone = h(
        'label',
        { class: 'dropzone', for: 'merge-files' },
        icon(ICONS.file, 40),
        h('span', { class: 'dropzone-title' }, m.drop),
        h('span', { class: 'dropzone-hint' }, m.dropHint),
      );
      dropTarget(zone);
      root.replaceChildren(...(alert ? [alert] : []), input, zone);
      return;
    }

    const busy = merging !== null;
    const list = renderFileList(items, {
      texts: { label: m.listLabel, up: m.up, down: m.down, remove: m.remove },
      busy,
      thumb: () => h('div', { class: 'file-badge', 'aria-hidden': 'true' }, 'PDF'),
      meta,
      rowClass: (item) => (item.info && !item.info.ok ? 'file-item--bad' : null),
      onMove: move,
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
          fileInput('merge-more'),
          h('label', { class: 'btn', for: 'merge-more', 'aria-disabled': busy ? 'true' : undefined }, m.add),
          h('button', { type: 'button', class: 'btn btn--link', disabled: busy || items.length < 2, onClick: sortByName }, m.sortByName),
          h('button', { type: 'button', class: 'btn btn--link btn--danger', onClick: clearAll }, m.clear),
        ),
      ),
      list,
      h('p', { class: 'muted small' }, m.note),
    );
    dropTarget(listPanel);

    const pending = items.some((i) => i.info === null);
    const broken = items.some((i) => i.info !== null && !i.info.ok);
    const pages = items.reduce((sum, i) => sum + (i.info?.ok ? i.info.pages : 0), 0);
    const total = items.reduce((sum, i) => sum + i.file.size, 0);
    const blocker = broken ? m.fixProblems : items.length < 2 ? m.needTwo : null;
    const createBtn = h('button', { type: 'button', class: 'btn btn--primary btn--lg', disabled: busy || pending || blocker !== null, onClick: () => void create() }, m.create);
    const actions = h(
      'section',
      { class: 'panel actions', 'aria-label': m.create },
      h(
        'div',
        { class: 'summary' },
        h('div', { class: 'summary-title' }, m.summary(m.files(items.length), m.pages(pages))),
        h('div', { class: 'muted small' }, formatBytes(total)),
        blocker ? h('p', { class: 'muted small', 'data-blocker': '' }, blocker) : null,
        total > MEMORY_WARNING_BYTES ? h('p', { class: 'warning' }, m.memoryWarning(formatBytes(total))) : null,
      ),
      h('div', { class: 'row' }, createBtn),
      progressRow,
      result,
    );

    root.replaceChildren(...(alert ? [alert] : []), listPanel, actions);
  }

  // ---------- merging ----------
  const progress = h('progress', { class: 'progress', max: 1, value: 0, hidden: true });
  const progressText = h('span', { class: 'small', hidden: true });
  const cancelBtn = h('button', { type: 'button', class: 'btn', hidden: true, onClick: () => merging?.abort() }, m.stop);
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
    if (merging || items.length < 2) return;
    const ctrl = new AbortController();
    merging = ctrl;
    const current = scope;
    result.replaceChildren();
    setBusy(true);
    try {
      const bytes = await deps.mergePdfs(
        items.map((item) => ({ name: item.file.name, file: item.file })),
        {
          signal: ctrl.signal,
          onProgress: (done, total) => {
            progress.max = total;
            progress.value = done;
            progressText.textContent = m.progress(done, total);
          },
        },
      );
      if (current.disposed) return;
      const name = mergedFileName(items[0]!.file.name);
      const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
      deps.downloadBlob(name, blob, current);
      const text = m.done(name, formatBytes(blob.size));
      result.replaceChildren(h('p', { class: 'success' }, text));
      announce(text);
    } catch (e) {
      if (current.disposed) return;
      const aborted = (e as { name?: string } | null)?.name === 'AbortError';
      const message = aborted ? m.cancelled : e instanceof MergeError ? m.fileFailed(e.fileName, m.problems[e.reason]) : m.failed;
      result.replaceChildren(h('p', { class: aborted ? 'muted' : 'alert', role: aborted ? 'status' : 'alert' }, message));
      announce(message);
    } finally {
      if (merging === ctrl) {
        merging = null;
        if (!current.disposed) setBusy(false);
      }
    }
  }

  render();

  return () => {
    merging?.abort();
    scope.dispose();
    el.replaceChildren();
  };
}
