import { describe, expect, it } from 'vitest';
import { mountApp } from './main';

describe('mountApp', () => {
  it('renders the portal title into the root element', () => {
    const root = document.createElement('div');
    mountApp(root);
    expect(root.querySelector('h1')?.textContent).toBe('Safe Office Tools');
  });

  it('replaces any previous content', () => {
    const root = document.createElement('div');
    root.innerHTML = '<p>old</p>';
    mountApp(root);
    expect(root.querySelector('p')).toBeNull();
  });
});
