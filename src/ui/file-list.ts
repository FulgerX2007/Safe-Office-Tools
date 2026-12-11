import { h } from './dom';

/**
 * An ordered list of user files with ↑ / ↓ / × per row, shared by the tools
 * that combine several files (JPG → PDF, merge PDF) and, without the arrows,
 * by JPG → PNG. The caller owns the array and re-renders after every change.
 */
export interface ListItem {
  id: number;
  file: File;
}

export interface FileListTexts {
  label: string;
  remove: (name: string) => string;
}

export interface ReorderTexts {
  up: (name: string) => string;
  down: (name: string) => string;
}

/** With `onMove` every row gets ↑ / ↓; without it the order does not matter and only × is shown. */
export type FileListOptions<T extends ListItem> = FileListBase<T> & ({ texts: ReorderTexts; onMove: (index: number, delta: -1 | 1) => void } | { onMove?: undefined });

interface FileListBase<T extends ListItem> {
  texts: FileListTexts;
  busy: boolean;
  /** Small preview at the start of the row. */
  thumb?: (item: T) => Node | null;
  /** Second line under the file name. */
  meta: (item: T, index: number) => Node | string;
  /** Extra class for a row, e.g. to flag an unusable file. */
  rowClass?: (item: T) => string | null;
  onRemove: (index: number) => void;
}

export function renderFileList<T extends ListItem>(items: readonly T[], o: FileListOptions<T>): HTMLOListElement {
  return h(
    'ol',
    { class: 'file-list', 'aria-label': o.texts.label },
    ...items.map((item, i) => {
      const name = item.file.name;
      const extra = o.rowClass?.(item);
      return h(
        'li',
        { class: extra ? `file-item ${extra}` : 'file-item', 'data-item': item.id },
        o.thumb?.(item) ?? null,
        h('div', { class: 'file-item-meta' }, h('div', { class: 'file-name' }, name), h('div', { class: 'muted small' }, o.meta(item, i))),
        h(
          'div',
          { class: 'file-item-actions' },
          ...(o.onMove ? moveButtons(o.texts, o.onMove, name, i, items.length, o.busy) : []),
          h('button', { type: 'button', class: 'btn btn--icon btn--danger', 'aria-label': o.texts.remove(name), disabled: o.busy, onClick: () => o.onRemove(i) }, '×'),
        ),
      );
    }),
  );
}

function moveButtons(texts: ReorderTexts, onMove: (index: number, delta: -1 | 1) => void, name: string, i: number, length: number, busy: boolean): HTMLButtonElement[] {
  return [
    h('button', { type: 'button', class: 'btn btn--icon', 'data-move': -1, 'aria-label': texts.up(name), disabled: busy || i === 0, onClick: () => onMove(i, -1) }, '↑'),
    h('button', { type: 'button', class: 'btn btn--icon', 'data-move': 1, 'aria-label': texts.down(name), disabled: busy || i === length - 1, onClick: () => onMove(i, 1) }, '↓'),
  ];
}

/** Moves `items[index]` by `delta`; returns the moved item, or null at the edges. */
export function moveItem<T>(items: T[], index: number, delta: -1 | 1): T | null {
  const to = index + delta;
  if (to < 0 || to >= items.length) return null;
  const [item] = items.splice(index, 1);
  items.splice(to, 0, item!);
  return item!;
}

/** The way people number files: "IMG_2" before "IMG_10", case-insensitive. */
export function sortByFileName<T extends ListItem>(items: T[]): void {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  items.sort((a, b) => collator.compare(a.file.name, b.file.name));
}

/** After a re-render, put focus back on the same arrow of the moved row. */
export function focusMoved(root: ParentNode, id: number, delta: -1 | 1): void {
  root.querySelector<HTMLButtonElement>(`[data-item="${id}"] [data-move="${delta}"]`)?.focus();
}

/** Hidden multi-file input; pair it with a <label for={id}>. */
export function multiFileInput(id: string, accept: string, onFiles: (files: File[]) => void): HTMLInputElement {
  const input = h('input', { type: 'file', accept, multiple: true, class: 'sr-only', id });
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    input.value = '';
    onFiles(files);
  });
  return input;
}

/** Let files be dropped onto `zone`. */
export function acceptDrops(zone: HTMLElement, onFiles: (files: File[]) => void): void {
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('dropzone--over');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('dropzone--over'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('dropzone--over');
    onFiles([...(e.dataTransfer?.files ?? [])]);
  });
}
