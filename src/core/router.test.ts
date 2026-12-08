import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRouter, routeFromHash, type Router } from './router';
import { ToolRegistry } from './tools';

function setHash(hash: string) {
  history.replaceState(null, '', hash);
  dispatchEvent(new HashChangeEvent('hashchange'));
}

function setup() {
  const outlet = document.createElement('main');
  const homeUnmount = vi.fn();
  const toolUnmount = vi.fn();
  const pageUnmount = vi.fn();
  const registry = new ToolRegistry();
  const toolMount = vi.fn((el: HTMLElement) => {
    el.textContent = 'tool';
    return toolUnmount;
  });
  registry.register({ id: 'pdf-to-jpg', title: '', description: '', accepts: [], status: 'ready', mount: toolMount });
  registry.register({ id: 'later', title: '', description: '', accepts: [], status: 'soon' });
  const home = vi.fn((el: HTMLElement) => {
    el.textContent = 'home';
    return homeUnmount;
  });
  const page = vi.fn((el: HTMLElement) => {
    el.textContent = 'security';
    return pageUnmount;
  });
  const router = createRouter({ outlet, registry, home, pages: { security: page } });
  return { outlet, router, home, homeUnmount, toolMount, toolUnmount, page, pageUnmount };
}

let router: Router | undefined;
afterEach(() => {
  router?.stop();
  history.replaceState(null, '', '#/');
});

describe('routeFromHash', () => {
  it.each([
    ['', ''],
    ['#', ''],
    ['#/', ''],
    ['#/pdf-to-jpg', 'pdf-to-jpg'],
    ['#/pdf-to-jpg/', 'pdf-to-jpg'],
    ['#/a/b', ''],
    ['#/UPPER', ''],
  ])('%s → %s', (hash, key) => expect(routeFromHash(hash)).toBe(key));
});

describe('router', () => {
  it('shows home for an empty hash', () => {
    const s = setup();
    router = s.router;
    history.replaceState(null, '', '#/');
    s.router.start();
    expect(s.outlet.textContent).toBe('home');
    expect(s.router.current()).toBe('');
  });

  it('mounts a ready tool and unmounts the previous view', () => {
    const s = setup();
    router = s.router;
    s.router.start();
    setHash('#/pdf-to-jpg');
    expect(s.homeUnmount).toHaveBeenCalledOnce();
    expect(s.outlet.textContent).toBe('tool');
    setHash('#/');
    expect(s.toolUnmount).toHaveBeenCalledOnce();
    expect(s.outlet.textContent).toBe('home');
  });

  it('mounts extra pages', () => {
    const s = setup();
    router = s.router;
    s.router.start();
    setHash('#/security');
    expect(s.outlet.textContent).toBe('security');
  });

  it.each(['#/unknown', '#/later'])('falls back to home for %s', (hash) => {
    const s = setup();
    router = s.router;
    s.router.start();
    setHash(hash);
    expect(s.outlet.textContent).toBe('home');
    expect(location.hash).toBe('#/');
  });

  it('remount: unmount → between → mount the same view again', () => {
    const s = setup();
    router = s.router;
    s.router.start();
    setHash('#/pdf-to-jpg');
    const order: string[] = [];
    s.toolUnmount.mockImplementation(() => order.push('unmount'));
    s.toolMount.mockImplementation((el) => {
      order.push('mount');
      el.textContent = 'fresh';
      return s.toolUnmount;
    });
    s.router.remount(() => order.push('wipe'));
    expect(order).toEqual(['unmount', 'wipe', 'mount']);
    expect(s.outlet.textContent).toBe('fresh');
  });

  it('stop() unmounts and ignores later hash changes', () => {
    const s = setup();
    s.router.start();
    s.router.stop();
    expect(s.homeUnmount).toHaveBeenCalledOnce();
    setHash('#/pdf-to-jpg');
    expect(s.toolMount).not.toHaveBeenCalled();
  });
});
