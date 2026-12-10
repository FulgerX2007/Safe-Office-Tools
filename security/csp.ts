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

/**
 * Cache rules on top of `securityHeaders()`. Everything else is revalidated by ETag.
 * - `/sw.js` must be revalidated, or users stay on an old version.
 * - `/assets/*` names carry a content hash (Vite), so they never change.
 */
export const CACHE_RULES: Readonly<Record<string, string>> = {
  '/sw.js': 'no-cache',
  '/assets/*': 'public, max-age=31536000, immutable',
};

/**
 * `_headers` file (Netlify format). Read by Cloudflare Pages / Netlify and by
 * the Go server of the Docker image (`server/headers.go`), which accepts only
 * this subset: exact paths, `/dir/*` and `/*`; rules that match are combined.
 */
export function headersFile(): string {
  const lines = Object.entries(securityHeaders()).map(([k, v]) => `  ${k}: ${v}`);
  const cache = Object.entries(CACHE_RULES).flatMap(([path, value]) => ['', path, `  Cache-Control: ${value}`]);
  return ['/*', ...lines, ...cache, ''].join('\n');
}
