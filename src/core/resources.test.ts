import { afterEach, describe, expect, it, vi } from 'vitest';
import { createScope, liveScopeCount, wipeAll } from './resources';

afterEach(() => wipeAll());

describe('createScope', () => {
  it('revokes every object URL on dispose', () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const scope = createScope();
    const a = scope.objectUrl(new Blob(['a']));
    const b = scope.objectUrl(new Blob(['b']));
    scope.dispose();
    expect(revoke).toHaveBeenCalledWith(a);
    expect(revoke).toHaveBeenCalledWith(b);
  });

  it('revoke() releases one URL immediately and only once', () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    const scope = createScope();
    const url = scope.objectUrl(new Blob(['a']));
    scope.revoke(url);
    scope.dispose();
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it('runs all hooks in reverse order even if one throws', () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const order: string[] = [];
    const scope = createScope();
    scope.onDispose(() => order.push('first'));
    scope.onDispose(() => {
      throw new Error('boom');
    });
    scope.onDispose(() => order.push('third'));
    scope.dispose();
    expect(order).toEqual(['third', 'first']);
    expect(errorLog).toHaveBeenCalledOnce();
  });

  it('a hook can be unregistered', () => {
    const fn = vi.fn();
    const scope = createScope();
    const off = scope.onDispose(fn);
    off();
    scope.dispose();
    expect(fn).not.toHaveBeenCalled();
  });

  it('dispose is idempotent and blocks further use', () => {
    const fn = vi.fn();
    const scope = createScope();
    scope.onDispose(fn);
    scope.dispose();
    scope.dispose();
    expect(fn).toHaveBeenCalledOnce();
    expect(scope.disposed).toBe(true);
    expect(() => scope.objectUrl(new Blob())).toThrow(/disposed/);
    expect(() => scope.onDispose(() => {})).toThrow(/disposed/);
  });
});

describe('wipeAll', () => {
  it('disposes every live scope', () => {
    const a = createScope();
    const b = createScope();
    const fa = vi.fn();
    const fb = vi.fn();
    a.onDispose(fa);
    b.onDispose(fb);
    expect(liveScopeCount()).toBe(2);
    wipeAll();
    expect(fa).toHaveBeenCalledOnce();
    expect(fb).toHaveBeenCalledOnce();
    expect(liveScopeCount()).toBe(0);
  });
});
