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
