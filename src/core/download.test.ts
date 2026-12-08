import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadBlob, downloadSequential, REVOKE_AFTER_MS } from './download';
import { createScope, wipeAll } from './resources';

let clicks: { name: string; href: string }[];

beforeEach(() => {
  vi.useFakeTimers();
  clicks = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicks.push({ name: this.download, href: this.href });
  });
  let n = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:test/${++n}`);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

afterEach(() => {
  wipeAll();
  vi.useRealTimers();
});

describe('downloadBlob', () => {
  it('clicks a temporary link with the file name and removes it', () => {
    downloadBlob('page_01.jpg', new Blob(['x']), createScope());
    expect(clicks).toEqual([{ name: 'page_01.jpg', href: 'blob:test/1' }]);
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('does not revoke the URL immediately, only after the delay', () => {
    downloadBlob('a.jpg', new Blob(['x']), createScope());
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(REVOKE_AFTER_MS - 1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test/1');
  });

  it('revokes early when the scope is disposed, and only once', () => {
    const scope = createScope();
    downloadBlob('a.jpg', new Blob(['x']), scope);
    scope.dispose();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(REVOKE_AFTER_MS);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  });
});

describe('downloadSequential', () => {
  const files = ['a', 'b', 'c'].map((name) => ({ name: `${name}.jpg`, blob: new Blob([name]) }));

  it('sends files one by one with a pause', async () => {
    const done = downloadSequential(files, createScope(), 300);
    await vi.advanceTimersByTimeAsync(0);
    expect(clicks.map((c) => c.name)).toEqual(['a.jpg']);
    await vi.advanceTimersByTimeAsync(300);
    expect(clicks.map((c) => c.name)).toEqual(['a.jpg', 'b.jpg']);
    await vi.advanceTimersByTimeAsync(300);
    await expect(done).resolves.toBe(3);
  });

  it('stops when the scope is wiped mid-way', async () => {
    const scope = createScope();
    const done = downloadSequential(files, scope, 300);
    await vi.advanceTimersByTimeAsync(0);
    scope.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    await expect(done).resolves.toBe(1);
  });

  it('stops on abort', async () => {
    const ctrl = new AbortController();
    const done = downloadSequential(files, createScope(), 300, ctrl.signal);
    await vi.advanceTimersByTimeAsync(0);
    ctrl.abort();
    await vi.advanceTimersByTimeAsync(1000);
    await expect(done).resolves.toBe(1);
  });
});
