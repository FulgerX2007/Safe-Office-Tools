import { registerSW, type RegisterFn } from './pwa-register';
import { t } from '../i18n';
import { h } from '../ui/dom';

/**
 * Offline support. The service worker precaches the whole app (including the
 * pdf.js worker, cMaps, fonts and WASM) so the portal keeps working without a
 * network. It has no runtime caching: nothing the user opens ever goes through it.
 */
export type OfflineStatus = 'unsupported' | 'pending' | 'ready';

export interface ServiceWorkerOptions {
  /** Where the "new version" banner goes. */
  host: HTMLElement;
  register?: RegisterFn;
  supported?: boolean;
}

export interface OfflineController {
  status(): OfflineStatus;
  /** Calls `fn` now and on every change; returns an unsubscribe function. */
  subscribe(fn: (status: OfflineStatus) => void): () => void;
}

export function startServiceWorker({
  host,
  register = registerSW,
  // No sw.js in the dev server: only register in a production build.
  supported = import.meta.env.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
}: ServiceWorkerOptions): OfflineController {
  let status: OfflineStatus = supported ? 'pending' : 'unsupported';
  const listeners = new Set<(s: OfflineStatus) => void>();
  const setStatus = (next: OfflineStatus) => {
    if (next === status) return;
    status = next;
    for (const fn of listeners) fn(status);
  };

  if (supported) {
    let banner: HTMLElement | null = null;
    const updateSW = register({
      immediate: true,
      onOfflineReady: () => setStatus('ready'),
      // An already-installed worker controls the page: the app is cached.
      onRegisteredSW: (_url, registration) => {
        if (registration?.active) setStatus('ready');
      },
      onNeedRefresh: () => {
        if (banner) return;
        banner = updateBanner(
          () => void updateSW(true),
          () => {
            banner?.remove();
            banner = null;
          },
        );
        host.append(banner);
      },
      onRegisterError: () => setStatus('unsupported'),
    });
  }

  return {
    status: () => status,
    subscribe(fn) {
      listeners.add(fn);
      fn(status);
      return () => listeners.delete(fn);
    },
  };
}

function updateBanner(onUpdate: () => void, onClose: () => void): HTMLElement {
  const m = t().update;
  return h(
    'div',
    { class: 'update-banner', role: 'status' },
    h('span', {}, m.available),
    h('button', { type: 'button', class: 'btn btn--primary', onclick: onUpdate }, m.reload),
    h('button', { type: 'button', class: 'btn btn--link', 'aria-label': m.close, onclick: onClose }, '×'),
  );
}
