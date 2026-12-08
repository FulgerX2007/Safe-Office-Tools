export function mountApp(root: HTMLElement): void {
  const h1 = document.createElement('h1');
  h1.textContent = 'Safe Office Tools';
  root.replaceChildren(h1);
}

const root = document.getElementById('app');
if (root) mountApp(root);
