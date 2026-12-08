import { beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (event: { isUpdate?: boolean; isExternal?: boolean }) => void;

const wb = vi.hoisted(() => ({
  instance: null as null | {
    url: string;
    handlers: Map<string, Handler[]>;
    register: ReturnType<typeof vi.fn>;
    messageSkipWaiting: ReturnType<typeof vi.fn>;
    emit(type: string, event?: { isUpdate?: boolean; isExternal?: boolean }): void;
  },
  registerResult: Promise.resolve({ active: {} }) as Promise<unknown>,
}));

vi.mock('workbox-window', () => ({
  Workbox: class {
    url: string;
    handlers = new Map<string, Handler[]>();
    register = vi.fn(() => wb.registerResult);
    messageSkipWaiting = vi.fn();
    constructor(url: string) {
      this.url = url;
      wb.instance = this as never;
    }
    addEventListener(type: string, fn: Handler) {
      this.handlers.set(type, [...(this.handlers.get(type) ?? []), fn]);
    }
    emit(type: string, event = {}) {
      for (const fn of this.handlers.get(type) ?? []) fn(event);
    }
  },
}));

const { registerSW } = await import('./pwa-register');

beforeEach(() => {
  wb.registerResult = Promise.resolve({ active: {} });
});

describe('registerSW', () => {
  it('registers ./sw.js and reports the registration', async () => {
    const onRegisteredSW = vi.fn();
    registerSW({ immediate: true, onRegisteredSW });
    expect(wb.instance!.url).toBe('./sw.js');
    expect(wb.instance!.register).toHaveBeenCalledWith({ immediate: true });
    await vi.waitFor(() => expect(onRegisteredSW).toHaveBeenCalledWith('./sw.js', { active: {} }));
  });

  it('first install → offline ready', () => {
    const onOfflineReady = vi.fn();
    registerSW({ onOfflineReady });
    wb.instance!.emit('installed', { isUpdate: false });
    expect(onOfflineReady).toHaveBeenCalledTimes(1);
  });

  it('a waiting update → prompt; accepting it skips waiting', async () => {
    const onNeedRefresh = vi.fn();
    const onOfflineReady = vi.fn();
    const update = registerSW({ onNeedRefresh, onOfflineReady });
    wb.instance!.emit('waiting');
    expect(onNeedRefresh).toHaveBeenCalledTimes(1);
    // After a prompt, a later "installed" is not a first install.
    wb.instance!.emit('installed', {});
    expect(onOfflineReady).not.toHaveBeenCalled();
    await update(true);
    expect(wb.instance!.messageSkipWaiting).toHaveBeenCalled();
  });

  it('an update installed by another tab also prompts', () => {
    const onNeedRefresh = vi.fn();
    registerSW({ onNeedRefresh });
    wb.instance!.emit('installed', { isExternal: true });
    expect(onNeedRefresh).toHaveBeenCalledTimes(1);
  });

  it('registration failure is reported, not thrown', async () => {
    wb.registerResult = Promise.reject(new Error('blocked'));
    const onRegisterError = vi.fn();
    registerSW({ onRegisterError });
    await vi.waitFor(() => expect(onRegisterError).toHaveBeenCalledWith(new Error('blocked')));
  });
});
