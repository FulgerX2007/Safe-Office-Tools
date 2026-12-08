/**
 * Single source of truth for the security headers.
 *
 * The CSP is delivered as an HTTP header (see `_headers` and `preview.headers`)
 * because a <meta> CSP does not apply to dedicated workers such as the pdf.js
 * worker. The <meta> copy in index.html is defence in depth only.
 */

export const CSP_DIRECTIVES: Readonly<Record<string, readonly string[]>> = {
  'default-src': ["'self'"],
  // 'wasm-unsafe-eval': pdf.js decoders (JPX, ICC, JBIG2) are WebAssembly.
  'script-src': ["'self'", "'wasm-unsafe-eval'"],
  'worker-src': ["'self'"],
  // pdf.js fetches cMaps, standard fonts and WASM from our own origin.
  'connect-src': ["'self'"],
  'img-src': ["'self'", 'blob:', 'data:'],
  'style-src': ["'self'"],
  'font-src': ["'self'"],
  'manifest-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
  'frame-ancestors': ["'none'"],
};

/** Directives that browsers ignore (and warn about) inside a <meta> CSP. */
const HEADER_ONLY_DIRECTIVES = new Set(['frame-ancestors', 'report-uri', 'sandbox']);

function serialize(directives: Readonly<Record<string, readonly string[]>>, skip: Set<string>): string {
  return Object.entries(directives)
    .filter(([name]) => !skip.has(name))
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}

export function cspHeader(): string {
  return serialize(CSP_DIRECTIVES, new Set());
}

export function cspMeta(): string {
  return serialize(CSP_DIRECTIVES, HEADER_ONLY_DIRECTIVES);
}

export function securityHeaders(): Record<string, string> {
  return {
    'Content-Security-Policy': cspHeader(),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  };
}

/** `_headers` file for Cloudflare Pages / Netlify. */
export function headersFile(): string {
  const lines = Object.entries(securityHeaders()).map(([k, v]) => `  ${k}: ${v}`);
  // The service worker must be revalidated, or users stay on an old version.
  return ['/*', ...lines, '', '/sw.js', '  Cache-Control: no-cache', ''].join('\n');
}
