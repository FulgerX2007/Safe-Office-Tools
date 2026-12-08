import { describe, expect, it } from 'vitest';
import { injectCspMeta } from './csp';

const HTML = '<!doctype html><html><head>\n<meta charset="utf-8" />\n<title>x</title></head><body></body></html>';

describe('injectCspMeta', () => {
  it('puts the CSP meta first in <head>', () => {
    const out = injectCspMeta(HTML, "default-src 'self'");
    const head = out.slice(out.indexOf('<head>') + '<head>'.length).trimStart();
    expect(head.startsWith('<meta http-equiv="Content-Security-Policy" content="default-src \'self\'" />')).toBe(true);
  });

  it('is idempotent: replaces an existing CSP meta', () => {
    const once = injectCspMeta(HTML, 'a');
    const twice = injectCspMeta(once, 'b');
    expect(twice.match(/Content-Security-Policy/g)).toHaveLength(1);
    expect(twice).toContain('content="b"');
  });

  it('handles <head> with attributes', () => {
    const out = injectCspMeta('<html><head lang="ru"><title>x</title></head></html>', 'a');
    expect(out).toMatch(/<head lang="ru">\s*<meta http-equiv/);
  });

  it('throws without <head>', () => {
    expect(() => injectCspMeta('<html><body></body></html>', 'a')).toThrow(/no <head>/);
  });
});
