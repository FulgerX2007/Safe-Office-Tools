import { afterEach, describe, expect, it } from 'vitest';
import type { Router } from './core/router';
import { mountApp } from './main';

let router: Router | undefined;
afterEach(() => {
  router?.stop();
  history.replaceState(null, '', '#/');
});

describe('mountApp', () => {
  it('renders the shell and the home page', () => {
    const root = document.createElement('div');
    history.replaceState(null, '', '#/');
    router = mountApp(root);
    expect(root.querySelector('.brand')?.textContent).toContain('Safe Office Tools');
    expect(root.querySelector('main h1')?.textContent).toMatch(/без отправки на сервер/);
  });

  it('replaces any previous content', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p id="old">old</p>';
    router = mountApp(root);
    expect(root.querySelector('#old')).toBeNull();
  });
});

describe('"Стереть сейчас"', () => {
  it('unmounts the tool, wipes every scope, then mounts it fresh', async () => {
    const { ToolRegistry } = await import('./core/tools');
    const { createScope } = await import('./core/resources');
    const order: string[] = [];
    const registry = new ToolRegistry();
    registry.register({
      id: 'stub',
      title: 'Stub',
      description: '',
      accepts: [],
      status: 'ready',
      mount: (el) => {
        order.push('mount');
        el.textContent = 'stub';
        const scope = createScope();
        scope.onDispose(() => order.push('wipe'));
        return () => order.push('unmount');
      },
    });
    history.replaceState(null, '', '#/stub');
    const root = document.createElement('div');
    router = mountApp(root, registry);
    order.length = 0;
    const btn = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Стереть сейчас')!;
    btn.click();
    expect(order).toEqual(['unmount', 'wipe', 'mount']);
    expect(root.querySelector('main')?.textContent).toBe('stub');
  });
});

describe('trust panel slot', () => {
  it('puts the given trust panel into the footer', () => {
    const root = document.createElement('div');
    const trust = document.createElement('section');
    trust.className = 'trust';
    router = mountApp(root, undefined, { trust });
    expect(root.querySelector('footer .trust')).toBe(trust);
  });
});
