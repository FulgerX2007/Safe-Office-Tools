import type { RequestMonitor } from '../core/request-monitor';
import type { OfflineController, OfflineStatus } from '../core/sw-register';
import { h } from './dom';
import { plural } from './format';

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

const OFFLINE_TEXT: Record<OfflineStatus, string> = {
  ready: 'готов',
  pending: 'готовится…',
  unsupported: 'недоступен в этом браузере',
};

/** Live "what is this page doing" facts, shown in the footer. */
export function trustPanel({ monitor, offline, version, commit }: TrustPanelOptions): TrustPanel {
  const requests = h('dd', { 'data-trust': 'requests' });
  const offlineValue = h('dd', { 'data-trust': 'offline' });

  const item = (label: string, value: HTMLElement) => h('div', { class: 'trust-item' }, h('dt', {}, label), value);

  const el = h(
    'section',
    { class: 'trust', 'aria-label': 'Что делает эта страница' },
    h(
      'dl',
      { class: 'trust-list' },
      item('Запросы на другие хосты', requests),
      item('Офлайн-режим', offlineValue),
      item('Версия', h('dd', { 'data-trust': 'version' }, `${version} · ${commit}`)),
    ),
    h('a', { class: 'trust-link', href: '#/security' }, 'Как это проверить?'),
  );

  const renderRequests = () => {
    requests.classList.remove('trust-bad');
    if (!monitor.supported) {
      // Unknown is not the same as zero: never show a false "0".
      requests.textContent = 'браузер не сообщает';
      return;
    }
    const n = monitor.count();
    if (n === 0) {
      requests.textContent = '0';
      return;
    }
    requests.classList.add('trust-bad');
    requests.textContent = `${n} ${plural(n, 'запрос', 'запроса', 'запросов')}: ${monitor.hosts().join(', ')}`;
  };

  renderRequests();
  const offRequests = monitor.subscribe(renderRequests);
  const offOffline = offline.subscribe((status) => {
    offlineValue.textContent = OFFLINE_TEXT[status];
  });

  return {
    el,
    dispose() {
      offRequests();
      offOffline();
    },
  };
}
