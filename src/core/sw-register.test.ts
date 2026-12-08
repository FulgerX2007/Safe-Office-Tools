import { describe, expect, it, vi } from 'vitest';
import type { RegisterSWOptions } from 'vite-plugin-pwa/types';
import { startServiceWorker } from './sw-register';

function fakeRegister() {
  let options: RegisterSWOptions = {};
  const updateSW = vi.fn(() => Promise.resolve());
  const register = vi.fn((o: RegisterSWOptions) => {
    options = o;
    return updateSW;
  });
  return { register, updateSW, options: () => options };
}

describe('startServiceWorker', () => {
  it('does nothing (and does not throw) without service worker support', () => {
    const { register } = fakeRegister();
    const ctl = startServiceWorker({ host: document.createElement('div'), register, supported: false });
    expect(register).not.toHaveBeenCalled();
    expect(ctl.status()).toBe('unsupported');
  });

  it('registers immediately and starts as pending', () => {
    const { register, options } = fakeRegister();
    const ctl = startServiceWorker({ host: document.createElement('div'), register, supported: true });
    expect(options().immediate).toBe(true);
    expect(ctl.status()).toBe('pending');
  });

  it('onOfflineReady sets the status to ready and notifies subscribers', () => {
    const { register, options } = fakeRegister();
    const ctl = startServiceWorker({ host: document.createElement('div'), register, supported: true });
    const seen: string[] = [];
    ctl.subscribe((s) => seen.push(s));
    options().onOfflineReady?.();
    expect(ctl.status()).toBe('ready');
    expect(seen).toEqual(['pending', 'ready']);
  });

  it('an already active worker means the app is cached', () => {
    const { register, options } = fakeRegister();
    const ctl = startServiceWorker({ host: document.createElement('div'), register, supported: true });
    options().onRegisteredSW?.('sw.js', { active: {} } as ServiceWorkerRegistration);
    expect(ctl.status()).toBe('ready');
  });

  it('a registration error falls back to unsupported', () => {
    const { register, options } = fakeRegister();
    const ctl = startServiceWorker({ host: document.createElement('div'), register, supported: true });
    options().onRegisterError?.(new Error('blocked'));
    expect(ctl.status()).toBe('unsupported');
  });

  it('onNeedRefresh shows one banner whose button applies the update', () => {
    const host = document.createElement('div');
    const { register, options, updateSW } = fakeRegister();
    startServiceWorker({ host, register, supported: true });
    options().onNeedRefresh?.();
    options().onNeedRefresh?.();
    const banners = host.querySelectorAll('.update-banner');
    expect(banners).toHaveLength(1);
    expect(banners[0]?.textContent).toContain('Доступна новая версия');
    const update = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Обновить')!;
    update.click();
    expect(updateSW).toHaveBeenCalledWith(true);
  });

  it('the banner can be dismissed', () => {
    const host = document.createElement('div');
    const { register, options } = fakeRegister();
    startServiceWorker({ host, register, supported: true });
    options().onNeedRefresh?.();
    host.querySelector<HTMLButtonElement>('[aria-label="Закрыть"]')!.click();
    expect(host.querySelector('.update-banner')).toBeNull();
  });

  it('unsubscribe stops notifications', () => {
    const { register, options } = fakeRegister();
    const ctl = startServiceWorker({ host: document.createElement('div'), register, supported: true });
    const fn = vi.fn();
    const off = ctl.subscribe(fn);
    off();
    options().onOfflineReady?.();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
