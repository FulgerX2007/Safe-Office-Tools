import { afterEach, describe, expect, it } from 'vitest';
import type { Router } from './core/router';
import { setLocale } from './i18n';
import { applyLocale, mountApp } from './main';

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

describe('languages', () => {
  const CYRILLIC = /[\u0400-\u04FF]/;
  afterEach(() => setLocale('ru'));

  it.each(['en', 'ro'] as const)('%s: the shell, home and security pages have no Russian left', async (locale) => {
    applyLocale(locale);
    expect(document.documentElement.lang).toBe(locale);
    expect(CYRILLIC.test(document.title)).toBe(false);
    const root = document.createElement('div');
    for (const route of ['', 'security']) {
      history.replaceState(null, '', `#/${route}`);
      router?.stop();
      router = mountApp(root);
      const attrs = [...root.querySelectorAll('*')].flatMap((n) => [...n.attributes].map((a) => a.value));
      // The language switcher names Русский in its own language, on purpose.
      const text = [root.textContent, ...attrs].join('\n').replace('Русский', '');
      expect(CYRILLIC.test(text), `#/${route}`).toBe(false);
    }
  });

  it('the switcher marks the current language and keeps the route in its links', () => {
    applyLocale('ro');
    history.replaceState(null, '', '#/pdf-to-jpg');
    const root = document.createElement('div');
    router = mountApp(root);
    const links = [...root.querySelectorAll<HTMLAnchorElement>('.lang-link')];
    expect(links.map((a) => a.textContent)).toEqual(['RU', 'RO', 'EN']);
    expect(links.map((a) => a.getAttribute('aria-current'))).toEqual([null, 'true', null]);
    expect(links[2]!.getAttribute('href')).toBe('?lang=en#/pdf-to-jpg');
    expect(links[0]!.getAttribute('lang')).toBe('ru');
  });
});
