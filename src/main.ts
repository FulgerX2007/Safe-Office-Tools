import './styles.css';
import { APP_COMMIT, APP_VERSION } from './core/build-info';
import { createRequestMonitor } from './core/request-monitor';
import { wipeAll } from './core/resources';
import { createRouter, type Router } from './core/router';
import { startServiceWorker } from './core/sw-register';
import type { ToolRegistry } from './core/tools';
import { detectLocale, setLocale, t, type Locale } from './i18n';
import { createCatalog } from './tools/catalog';
import { homePage } from './ui/home';
import { renderLayout } from './ui/layout';
import { securityPage } from './ui/security-page';
import { trustPanel } from './ui/trust-panel';

export interface AppOptions {
  trust?: HTMLElement;
}

export function mountApp(root: HTMLElement, registry: ToolRegistry = createCatalog(), { trust }: AppOptions = {}): Router {
  let router: Router | null = null;
  const layout = renderLayout(root, {
    registry,
    trust,
    // "Erase now": unmount the view, release everything, start it fresh.
    onWipe: () => router?.remount(wipeAll),
  });
  router = createRouter({
    outlet: layout.outlet,
    registry,
    home: homePage(registry),
    pages: { security: securityPage },
    onRoute: (route) => layout.setActive(route),
  });
  router.start();
  return router;
}

/** Switch the UI language and the document's `lang` / `<title>`. Call before mounting. */
export function applyLocale(locale: Locale, doc: Document = document): void {
  setLocale(locale);
  doc.documentElement.lang = locale;
  doc.title = t().meta.title;
}

const root = document.getElementById('app');
if (root) {
  applyLocale(detectLocale(location.search, navigator.languages ?? [navigator.language]));
  const offline = startServiceWorker({ host: document.body });
  const panel = trustPanel({ monitor: createRequestMonitor(), offline, version: APP_VERSION, commit: APP_COMMIT });
  mountApp(root, createCatalog(), { trust: panel.el });
}
