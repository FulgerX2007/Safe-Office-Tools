import { describe, expect, it } from 'vitest';
import { cspHeader, cspMeta, headersFile, securityHeaders } from './csp';

describe('csp', () => {
  it('header policy blocks foreign connections and framing', () => {
    const csp = cspHeader();
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toMatch(/'unsafe-eval'/);
  });

  it('meta policy omits header-only directives', () => {
    const meta = cspMeta();
    expect(meta).not.toContain('frame-ancestors');
    expect(meta).toContain("connect-src 'self'");
  });

  it('worker-src does not allow blob: workers', () => {
    expect(cspHeader()).toMatch(/worker-src 'self';/);
  });

  it('security headers include CSP and hardening headers', () => {
    const h = securityHeaders();
    expect(h['Content-Security-Policy']).toBe(cspHeader());
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['Referrer-Policy']).toBe('no-referrer');
  });

  it('_headers file applies every header to all paths', () => {
    const file = headersFile();
    const [all, sw, assets] = file.trim().split('\n\n');
    const lines = all!.split('\n');
    expect(lines[0]).toBe('/*');
    expect(lines).toHaveLength(1 + Object.keys(securityHeaders()).length);
    // `/*` also covers sw.js; it additionally must not be cached.
    expect(sw).toBe('/sw.js\n  Cache-Control: no-cache');
    // Vite puts a content hash into every name under assets/.
    expect(assets).toBe('/assets/*\n  Cache-Control: public, max-age=31536000, immutable');
    expect(file).toContain(`  Content-Security-Policy: ${cspHeader()}`);
  });
});
