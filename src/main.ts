import './styles.css';
import { wipeAll } from './core/resources';
import { createRouter, type Router } from './core/router';
import { startServiceWorker } from './core/sw-register';
import type { ToolRegistry } from './core/tools';
import { createCatalog } from './tools/catalog';
import { homePage } from './ui/home';
import { renderLayout } from './ui/layout';
import { securityPage } from './ui/security-page';

export function mountApp(root: HTMLElement, registry: ToolRegistry = createCatalog()): Router {
  let router: Router | null = null;
  const layout = renderLayout(root, {
    registry,
    // "Стереть сейчас": unmount the view, release everything, start it fresh.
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

const root = document.getElementById('app');
if (root) {
  mountApp(root);
  startServiceWorker({ host: document.body });
}
