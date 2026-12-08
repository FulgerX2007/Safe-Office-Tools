import type { RequestMonitor } from '../core/request-monitor';
import type { OfflineController } from '../core/sw-register';
import { h } from './dom';
import { t } from '../i18n';

export interface TrustPanelOptions {
  monitor: RequestMonitor;
  offline: OfflineController;
  version: string;
  commit: string;
}

export interface TrustPanel {
  el: HTMLElement;
  dispose(): void;
}

/** Live "what is this page doing" facts, shown in the footer. */
export function trustPanel({ monitor, offline, version, commit }: TrustPanelOptions): TrustPanel {
  const m = t().trust;
  const requests = h('dd', { 'data-trust': 'requests' });
  const offlineValue = h('dd', { 'data-trust': 'offline' });

  const item = (label: string, value: HTMLElement) => h('div', { class: 'trust-item' }, h('dt', {}, label), value);

  const el = h(
    'section',
    { class: 'trust', 'aria-label': m.label },
    h(
      'dl',
      { class: 'trust-list' },
      item(m.requests, requests),
      item(m.offline, offlineValue),
      item(m.version, h('dd', { 'data-trust': 'version' }, `${version} · ${commit}`)),
    ),
    h('a', { class: 'trust-link', href: '#/security' }, t().layout.verify),
  );

  const renderRequests = () => {
    requests.classList.remove('trust-bad');
    if (!monitor.supported) {
      // Unknown is not the same as zero: never show a false "0".
      requests.textContent = m.unknown;
      return;
    }
    const n = monitor.count();
    if (n === 0) {
      requests.textContent = '0';
      return;
    }
    requests.classList.add('trust-bad');
    requests.textContent = m.foreign(n, monitor.hosts().join(', '));
  };

  renderRequests();
  const offRequests = monitor.subscribe(renderRequests);
  const offOffline = offline.subscribe((status) => {
    offlineValue.textContent = m.offlineStatus[status];
  });

  return {
    el,
    dispose() {
      offRequests();
      offOffline();
    },
  };
}
