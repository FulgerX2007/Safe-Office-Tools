import { describe, expect, it, vi } from 'vitest';
import { ToolRegistry } from '../core/tools';
import { homePage } from './home';
import { renderLayout } from './layout';

function registry() {
  const r = new ToolRegistry();
  r.register({ id: 'ready-one', title: 'Ready', description: 'does things', accepts: [], status: 'ready', mount: () => () => {} });
  r.register({ id: 'later-one', title: 'Later', description: 'soon', accepts: [], status: 'soon' });
  return r;
}

describe('renderLayout', () => {
  it('builds the navigation from the registry', () => {
    const root = document.createElement('div');
    renderLayout(root, { registry: registry(), onWipe: () => {} });
    const nav = root.querySelector('nav')!;
    const link = nav.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('#/ready-one');
    const soon = nav.querySelector('[aria-disabled="true"]')!;
    expect(soon.textContent).toContain('Later');
    expect(soon.textContent).toContain('скоро');
    expect(nav.querySelectorAll('a')).toHaveLength(1);
  });

  it('marks the active route', () => {
    const root = document.createElement('div');
    const layout = renderLayout(root, { registry: registry(), onWipe: () => {} });
    layout.setActive('ready-one');
    expect(root.querySelector('a[href="#/ready-one"]')?.getAttribute('aria-current')).toBe('page');
    layout.setActive('security');
    expect(root.querySelector('a[href="#/ready-one"]')?.hasAttribute('aria-current')).toBe(false);
    expect(root.querySelector('a[href="#/security"]')?.getAttribute('aria-current')).toBe('page');
  });

  it('calls onWipe from the "Стереть сейчас" button', () => {
    const root = document.createElement('div');
    const onWipe = vi.fn();
    renderLayout(root, { registry: registry(), onWipe });
    const btn = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Стереть сейчас')!;
    btn.click();
    expect(onWipe).toHaveBeenCalledOnce();
  });

  it('renders no inline style attributes (CSP)', () => {
    const root = document.createElement('div');
    renderLayout(root, { registry: registry(), onWipe: () => {} });
    expect(root.querySelector('[style]')).toBeNull();
  });
});

describe('homePage', () => {
  it('links ready tools and disables upcoming ones', () => {
    const el = document.createElement('div');
    homePage(registry())(el);
    const cards = el.querySelectorAll('.card');
    expect(cards).toHaveLength(2);
    expect(cards[0]!.tagName).toBe('A');
    expect(cards[0]!.getAttribute('href')).toBe('#/ready-one');
    expect(cards[1]!.tagName).toBe('DIV');
    expect(cards[1]!.textContent).toContain('Скоро');
  });
});
