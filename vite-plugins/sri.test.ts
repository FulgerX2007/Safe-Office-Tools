import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { addIntegrity, localPath, sriHash } from './sri';

const files: Record<string, string> = {
  'assets/main-abc.js': 'console.log(1)',
  'assets/vendor-def.js': 'export const x = 1',
  'assets/main-abc.css': 'body{}',
};
const lookup = (name: string) => files[name];
const expected = (src: string) => `sha384-${createHash('sha384').update(src).digest('base64')}`;

const HTML = `<head>
<link rel="manifest" href="./manifest.webmanifest" />
<script type="module" crossorigin src="./assets/main-abc.js"></script>
<link rel="modulepreload" crossorigin href="./assets/vendor-def.js">
<link rel="stylesheet" crossorigin href="./assets/main-abc.css">
<script src="https://cdn.example/x.js"></script>
<link rel="stylesheet" href="//cdn.example/y.css">
</head>`;

describe('sri', () => {
  it('integrity matches the file content', () => {
    const out = addIntegrity(HTML, lookup);
    expect(out).toContain(`src="./assets/main-abc.js" integrity="${expected(files['assets/main-abc.js']!)}"`);
    expect(out).toContain(`href="./assets/main-abc.css" integrity="${expected(files['assets/main-abc.css']!)}"`);
    expect(sriHash('abc')).toBe(expected('abc'));
  });

  it('covers modulepreload', () => {
    const out = addIntegrity(HTML, lookup);
    expect(out).toContain(`href="./assets/vendor-def.js" integrity="${expected(files['assets/vendor-def.js']!)}"`);
  });

  it('leaves external URLs and other links alone', () => {
    const out = addIntegrity(HTML, lookup);
    expect(out).toContain('<script src="https://cdn.example/x.js"></script>');
    expect(out).toContain('<link rel="stylesheet" href="//cdn.example/y.css">');
    expect(out).toContain('<link rel="manifest" href="./manifest.webmanifest" />');
    expect(out.match(/integrity=/g)).toHaveLength(3);
  });

  it('is idempotent', () => {
    const once = addIntegrity(HTML, lookup);
    expect(addIntegrity(once, lookup)).toBe(once);
  });

  it('refuses a local file that is not in the bundle', () => {
    expect(() => addIntegrity('<script src="./assets/gone.js"></script>', lookup)).toThrow(/not in the bundle/);
  });

  it('keeps self-closing tags valid', () => {
    expect(addIntegrity('<link rel="stylesheet" href="/assets/main-abc.css" />', lookup)).toMatch(/integrity="sha384-[^"]+" \/>$/);
  });

  it.each([
    ['./assets/a.js', 'assets/a.js'],
    ['/assets/a.js?v=1', 'assets/a.js'],
    ['assets/a.js', 'assets/a.js'],
    ['https://x.example/a.js', undefined],
    ['//x.example/a.js', undefined],
    ['data:text/javascript,1', undefined],
  ])('localPath(%s) → %s', (url, path) => {
    expect(localPath(url)).toBe(path);
  });

  it('resolves URLs relative to a nested HTML page', () => {
    expect(localPath('../../assets/h.js', '/e2e/harness/index.html')).toBe('assets/h.js');
    expect(localPath('./x.js', '/e2e/harness/index.html')).toBe('e2e/harness/x.js');
    expect(addIntegrity('<script src="../../assets/main-abc.js"></script>', lookup, '/e2e/harness/index.html')).toContain('integrity="sha384-');
  });
});
