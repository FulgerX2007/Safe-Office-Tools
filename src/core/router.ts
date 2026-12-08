import type { Mount, ToolRegistry, Unmount } from './tools';

export interface RouterOptions {
  outlet: HTMLElement;
  registry: ToolRegistry;
  home: Mount;
  /** Extra non-tool pages, keyed by path without the leading slash, e.g. `security`. */
  pages?: Readonly<Record<string, Mount>>;
  /** Called after each navigation with the resolved route key (`''` = home). */
  onRoute?: (route: string) => void;
}

export interface Router {
  start(): void;
  stop(): void;
  /** Unmount the current view, run `between`, then mount it again. */
  remount(between?: () => void): void;
  current(): string;
}

/** `#/pdf-to-jpg` → `pdf-to-jpg`; anything else → `''`. */
export function routeFromHash(hash: string): string {
  const m = /^#\/([a-z0-9-]*)\/?$/.exec(hash);
  return m?.[1] ?? '';
}

export function createRouter(opts: RouterOptions): Router {
  let route = '';
  let unmount: Unmount | null = null;

  const resolve = (key: string): Mount | null => {
    if (key === '') return opts.home;
    const page = opts.pages?.[key];
    if (page) return page;
    const tool = opts.registry.get(key);
    return tool?.status === 'ready' && tool.mount ? tool.mount : null;
  };

  const teardown = () => {
    const fn = unmount;
    unmount = null;
    opts.outlet.replaceChildren();
    fn?.();
  };

  const show = (key: string) => {
    teardown();
    route = key;
    unmount = resolve(key)!(opts.outlet);
    opts.onRoute?.(key);
  };

  const onHashChange = () => {
    const key = routeFromHash(location.hash);
    if (key !== '' && !resolve(key)) {
      // Unknown or not-yet-available route: fall back to home without a history entry.
      history.replaceState(null, '', '#/');
      show('');
      return;
    }
    show(key);
  };

  return {
    start() {
      addEventListener('hashchange', onHashChange);
      onHashChange();
    },
    stop() {
      removeEventListener('hashchange', onHashChange);
      teardown();
    },
    remount(between) {
      teardown();
      between?.();
      show(route);
    },
    current: () => route,
  };
}
