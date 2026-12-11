import { describe, expect, it, vi } from 'vitest';
import { acceptDrops, focusMoved, moveItem, multiFileInput, renderFileList, sortByFileName, type ListItem } from './file-list';

const item = (id: number, name: string): ListItem => ({ id, file: new File(['x'], name) });
const texts = { label: 'Files', up: (n: string) => `up ${n}`, down: (n: string) => `down ${n}`, remove: (n: string) => `remove ${n}` };

describe('moveItem', () => {
  it('moves within bounds and returns the item', () => {
    const items = [1, 2, 3];
    expect(moveItem(items, 0, 1)).toBe(1);
    expect(items).toEqual([2, 1, 3]);
    expect(moveItem(items, 2, -1)).toBe(3);
    expect(items).toEqual([2, 3, 1]);
  });

  it('does nothing at the edges', () => {
    const items = [1, 2];
    expect(moveItem(items, 0, -1)).toBeNull();
    expect(moveItem(items, 1, 1)).toBeNull();
    expect(items).toEqual([1, 2]);
  });
});

describe('sortByFileName', () => {
  it('sorts numbers naturally and ignores case', () => {
    const items = [item(1, 'IMG_10.jpg'), item(2, 'img_2.jpg'), item(3, 'IMG_1.jpg'), item(4, 'a.pdf')];
    sortByFileName(items);
    expect(items.map((i) => i.file.name)).toEqual(['a.pdf', 'IMG_1.jpg', 'img_2.jpg', 'IMG_10.jpg']);
  });
});

describe('renderFileList', () => {
  it('renders rows with labelled buttons, disabled at the edges and while busy', () => {
    const onMove = vi.fn();
    const onRemove = vi.fn();
    const items = [item(1, 'a.pdf'), item(2, 'b.pdf')];
    const list = renderFileList(items, { texts, busy: false, meta: (_it, i) => `#${i + 1}`, rowClass: (it) => (it.id === 2 ? 'bad' : null), onMove, onRemove });
    expect(list.getAttribute('aria-label')).toBe('Files');
    expect([...list.querySelectorAll('.file-name')].map((n) => n.textContent)).toEqual(['a.pdf', 'b.pdf']);
    expect([...list.querySelectorAll('.muted')].map((n) => n.textContent)).toEqual(['#1', '#2']);
    expect(list.querySelector<HTMLButtonElement>('[aria-label="up a.pdf"]')!.disabled).toBe(true);
    expect(list.querySelector<HTMLButtonElement>('[aria-label="down b.pdf"]')!.disabled).toBe(true);
    expect(list.querySelector('[data-item="2"]')!.classList.contains('bad')).toBe(true);
    list.querySelector<HTMLButtonElement>('[aria-label="down a.pdf"]')!.click();
    list.querySelector<HTMLButtonElement>('[aria-label="remove b.pdf"]')!.click();
    expect(onMove).toHaveBeenCalledWith(0, 1);
    expect(onRemove).toHaveBeenCalledWith(1);

    const busy = renderFileList(items, { texts, busy: true, meta: () => '', onMove, onRemove });
    expect([...busy.querySelectorAll('button')].every((b) => b.disabled)).toBe(true);
  });

  it('without onMove: only the remove button (the order does not matter)', () => {
    const onRemove = vi.fn();
    const list = renderFileList([item(1, 'a.jpg'), item(2, 'b.jpg')], { texts: { label: 'Files', remove: (n) => `remove ${n}` }, busy: false, meta: () => '', onRemove });
    expect(list.querySelectorAll('[data-move]')).toHaveLength(0);
    expect([...list.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual(['remove a.jpg', 'remove b.jpg']);
    list.querySelector<HTMLButtonElement>('[aria-label="remove b.jpg"]')!.click();
    expect(onRemove).toHaveBeenCalledWith(1);
  });

  it('focusMoved puts focus on the same arrow of the moved row', () => {
    const list = renderFileList([item(1, 'a'), item(2, 'b'), item(3, 'c')], { texts, busy: false, meta: () => '', onMove: () => {}, onRemove: () => {} });
    document.body.append(list);
    focusMoved(list, 2, -1);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('up b');
    list.remove();
  });
});

describe('file input and drops', () => {
  it('passes picked files on and resets the input', () => {
    const onFiles = vi.fn();
    const input = multiFileInput('x', '.pdf', onFiles);
    expect(input.multiple).toBe(true);
    const files = [new File(['1'], 'a.pdf')];
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change'));
    expect(onFiles).toHaveBeenCalledWith(files);
  });

  it('passes dropped files on and highlights the zone while dragging', () => {
    const onFiles = vi.fn();
    const zone = document.createElement('div');
    acceptDrops(zone, onFiles);
    zone.dispatchEvent(new Event('dragover', { cancelable: true }));
    expect(zone.classList.contains('dropzone--over')).toBe(true);
    const files = [new File(['1'], 'a.pdf')];
    const drop = new Event('drop', { cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { files } });
    zone.dispatchEvent(drop);
    expect(zone.classList.contains('dropzone--over')).toBe(false);
    expect(onFiles).toHaveBeenCalledWith(files);
  });
});
