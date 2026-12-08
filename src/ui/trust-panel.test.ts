import { describe, expect, it } from 'vitest';
import type { RequestMonitor } from '../core/request-monitor';
import type { OfflineController, OfflineStatus } from '../core/sw-register';
import { trustPanel } from './trust-panel';

function fakeMonitor(supported = true) {
  let n = 0;
  const hosts: string[] = [];
  const fns = new Set<() => void>();
  const monitor: RequestMonitor = {
    supported,
    count: () => n,
    hosts: () => hosts,
    subscribe: (fn) => (fns.add(fn), () => fns.delete(fn)),
    stop: () => {},
  };
  return {
    monitor,
    hit(host: string) {
      n++;
      if (!hosts.includes(host)) hosts.push(host);
      for (const fn of fns) fn();
    },
  };
}

function fakeOffline(initial: OfflineStatus = 'pending') {
  let status = initial;
  const fns = new Set<(s: OfflineStatus) => void>();
  const offline: OfflineController = {
    status: () => status,
    subscribe: (fn) => (fns.add(fn), fn(status), () => fns.delete(fn)),
  };
  return {
    offline,
    set(s: OfflineStatus) {
      status = s;
      for (const fn of fns) fn(s);
    },
  };
}

const value = (el: HTMLElement, key: string) => el.querySelector(`[data-trust="${key}"]`)!;

describe('trustPanel', () => {
  it('shows 0 requests, the offline status and the build', () => {
    const { el } = trustPanel({ monitor: fakeMonitor().monitor, offline: fakeOffline('ready').offline, version: '0.1.0', commit: 'abc1234' });
    expect(value(el, 'requests').textContent).toBe('0');
    expect(value(el, 'offline').textContent).toBe('готов');
    expect(value(el, 'version').textContent).toBe('0.1.0 · abc1234');
    expect(el.querySelector('a')?.getAttribute('href')).toBe('#/security');
  });

  it('a cross-origin request updates the count and names the host', () => {
    const m = fakeMonitor();
    const { el } = trustPanel({ monitor: m.monitor, offline: fakeOffline().offline, version: '1', commit: 'x' });
    m.hit('evil.example');
    m.hit('evil.example');
    const requests = value(el, 'requests');
    expect(requests.textContent).toBe('2 запроса: evil.example');
    expect(requests.classList.contains('trust-bad')).toBe(true);
  });

  it('without PerformanceObserver it is neutral, never a false "0"', () => {
    const { el } = trustPanel({ monitor: fakeMonitor(false).monitor, offline: fakeOffline().offline, version: '1', commit: 'x' });
    expect(value(el, 'requests').textContent).toBe('браузер не сообщает');
  });

  it('follows the offline status', () => {
    const o = fakeOffline('pending');
    const { el } = trustPanel({ monitor: fakeMonitor().monitor, offline: o.offline, version: '1', commit: 'x' });
    expect(value(el, 'offline').textContent).toBe('готовится…');
    o.set('ready');
    expect(value(el, 'offline').textContent).toBe('готов');
  });

  it('dispose stops updates', () => {
    const m = fakeMonitor();
    const panel = trustPanel({ monitor: m.monitor, offline: fakeOffline().offline, version: '1', commit: 'x' });
    panel.dispose();
    m.hit('evil.example');
    expect(value(panel.el, 'requests').textContent).toBe('0');
  });
});
