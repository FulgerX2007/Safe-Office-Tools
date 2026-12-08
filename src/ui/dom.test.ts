import { describe, expect, it, vi } from 'vitest';
import { h, icon } from './dom';

describe('h', () => {
  it('sets attributes, class and children', () => {
    const el = h('a', { href: '#/x', class: 'card', 'aria-current': 'page' }, 'text', h('span', {}, 'inner'), null, false);
    expect(el.getAttribute('href')).toBe('#/x');
    expect(el.className).toBe('card');
    expect(el.getAttribute('aria-current')).toBe('page');
    expect(el.textContent).toBe('textinner');
  });

  it('treats booleans as presence attributes', () => {
    const el = h('button', { disabled: true, hidden: false });
    expect(el.hasAttribute('disabled')).toBe(true);
    expect(el.hasAttribute('hidden')).toBe(false);
  });

  it('wires event listeners', () => {
    const onClick = vi.fn();
    const el = h('button', { onClick });
    el.click();
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('refuses inline styles (blocked by CSP)', () => {
    expect(() => h('div', { style: 'color: red' })).toThrow(/CSP/);
  });
});

describe('icon', () => {
  it('is decorative', () => {
    const svg = icon(['M0 0']);
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.querySelectorAll('path')).toHaveLength(1);
  });
});
